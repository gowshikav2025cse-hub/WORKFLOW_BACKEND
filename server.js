const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const connectDB = require('./config/db');
const Workflow = require('./models/Workflow');
const { executeWorkflow, executeSingleNode } = require('./engine/executor');

dotenv.config();

const app = express();

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Database
connectDB();

// Routes
app.use('/api/workflows', require('./routes/workflows'));
app.use('/api/executions', require('./routes/executions'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/linkedin', require('./routes/linkedin'));

// ═══════════════ WEBHOOK RECEIVER ═══════════════
// Handles incoming webhooks and triggers associated workflows

async function handleWebhook(req, res) {
  const webhookPath = req.params.path || req.params[0] || '';

  try {
    // Find workflows with a webhook_trigger node whose path matches
    const workflows = await Workflow.find({ active: true });

    const matchingWorkflow = workflows.find(w => {
      const nodes = w.nodes || [];
      return nodes.some(n => {
        const nodeType = n.data?.nodeType || n.type;
        if (nodeType !== 'webhook_trigger' && nodeType !== 'webhook') return false;

        const config = n.data?.config || {};
        const configPath = (config.path || '').replace(/^\//, '');
        return configPath === webhookPath;
      });
    });

    if (!matchingWorkflow) {
      return res.status(404).json({ error: 'No workflow found for this webhook path', path: webhookPath });
    }

    // Check webhook config for allowed methods
    const webhookNode = matchingWorkflow.nodes.find(n => {
      const t = n.data?.nodeType || n.type;
      return (t === 'webhook_trigger' || t === 'webhook') &&
             (n.data?.config?.path || '').replace(/^\//, '') === webhookPath;
    });

    const config = webhookNode?.data?.config || {};

    // Check HTTP method allowance
    if (config.httpMethod) {
      const allowedMethods = Array.isArray(config.httpMethod) ? config.httpMethod : [config.httpMethod];
      if (allowedMethods.length > 0 && !allowedMethods.includes(req.method)) {
        return res.status(405).json({ error: `Method ${req.method} not allowed`, allowed: allowedMethods });
      }
    }

    // Check basic authentication if configured
    if (config.authentication === 'basic' && config.basicUsername && config.basicPassword) {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Basic ')) {
        return res.status(401).json({ error: 'Basic authentication required' });
      }
      const decoded = Buffer.from(authHeader.replace('Basic ', ''), 'base64').toString();
      const [user, pass] = decoded.split(':');
      if (user !== config.basicUsername || pass !== config.basicPassword) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }
    }

    // Check header authentication if configured
    if (config.authentication === 'header' && config.headerAuthName && config.headerAuthValue) {
      if (req.headers[config.headerAuthName.toLowerCase()] !== config.headerAuthValue) {
        return res.status(401).json({ error: 'Invalid authentication header' });
      }
    }

    // Build trigger data from the request
    const triggerData = {
      method: req.method,
      path: `/${webhookPath}`,
      headers: req.headers,
      query: req.query,
      body: req.body,
      params: req.params,
      timestamp: new Date().toISOString(),
    };

    // If configured to respond immediately, send response right away
    if (config.respond === 'immediately') {
      const statusCode = Number(config.responseCode) || 200;
      res.status(statusCode).json({
        status: 'received',
        message: 'Workflow triggered',
        timestamp: new Date().toISOString(),
      });

      // Execute workflow in background
      executeWorkflow(matchingWorkflow, triggerData).then(execution => {
        matchingWorkflow.executionCount = (matchingWorkflow.executionCount || 0) + 1;
        matchingWorkflow.lastExecutedAt = new Date();
        matchingWorkflow.save().catch(() => {});
      }).catch(console.error);

      return;
    }

    // Execute workflow and wait for result
    const execution = await executeWorkflow(matchingWorkflow, triggerData);

    // Update workflow stats
    matchingWorkflow.executionCount = (matchingWorkflow.executionCount || 0) + 1;
    matchingWorkflow.lastExecutedAt = new Date();
    await matchingWorkflow.save();

    // If workflow has a respond_webhook node, use its response
    if (execution._webhookResponse) {
      const wr = execution._webhookResponse;
      if (wr.headers) {
        Object.entries(wr.headers).forEach(([k, v]) => res.setHeader(k, v));
      }
      return res.status(wr.statusCode || 200).json(wr.body || { status: execution.status });
    }

    // Default response: return execution summary
    const statusCode = Number(config.responseCode) || 200;
    res.status(statusCode).json({
      status: execution.status,
      executionId: execution._id,
      steps: execution.steps.length,
      duration: execution.duration,
      output: execution.steps.length > 0 ? execution.steps[execution.steps.length - 1].output : null,
    });

  } catch (err) {
    console.error('Webhook error:', err);
    res.status(500).json({ error: 'Webhook execution failed', message: err.message });
  }
}

// Support all HTTP methods for webhooks
app.all('/webhook/:path(*)', handleWebhook);
app.all('/api/webhook/:path(*)', handleWebhook);

// ═══════════════ SINGLE NODE EXECUTION ═══════════════
// Executes a single node with given input (for "Test Step" in the UI)

app.post('/api/nodes/execute', async (req, res) => {
  try {
    const { node, inputData } = req.body;

    if (!node) {
      return res.status(400).json({ error: 'Node data is required' });
    }

    const result = await executeSingleNode(node, inputData || {});
    res.json({ success: true, output: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ═══════════════ WEBHOOK MANAGEMENT ═══════════════
// List all active webhooks for the management UI

app.get('/api/webhooks', async (req, res) => {
  try {
    const workflows = await Workflow.find({ active: true });
    const webhooks = [];

    workflows.forEach(w => {
      (w.nodes || []).forEach(n => {
        const nodeType = n.data?.nodeType || n.type;
        if (nodeType === 'webhook_trigger' || nodeType === 'webhook') {
          const config = n.data?.config || {};
          const path = (config.path || '').replace(/^\//, '');
          if (path) {
            const baseUrl = `${req.protocol}://${req.get('host')}`;
            webhooks.push({
              workflowId: w._id,
              workflowName: w.name,
              nodeId: n.id,
              path: `/${path}`,
              fullUrl: `${baseUrl}/webhook/${path}`,
              methods: config.httpMethod || ['POST'],
              authentication: config.authentication || 'none',
              respond: config.respond || 'lastNode',
              active: true,
            });
          }
        }
      });
    });

    res.json(webhooks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ═══════════════ SYSTEM STATS ═══════════════
app.get('/api/system/stats', (req, res) => {
  const os = require('os');
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const processMem = process.memoryUsage();
  res.json({
    ram: {
      total: totalMem,
      free: freeMem,
      used: usedMem,
      usagePercent: Math.round((usedMem / totalMem) * 100 * 10) / 10,
    },
    process: {
      heapUsed: processMem.heapUsed,
      heapTotal: processMem.heapTotal,
      rss: processMem.rss,
      external: processMem.external,
    },
    uptime: process.uptime(),
    platform: os.platform(),
    cpus: os.cpus().length,
    nodeVersion: process.version,
  });
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Error handler
app.use(require('./middleware/errorHandler'));

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`📡 Webhook endpoint: http://localhost:${PORT}/webhook/:path`);
});
