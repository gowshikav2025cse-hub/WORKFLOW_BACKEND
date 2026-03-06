const express = require('express');
const router = express.Router();
const cron = require('node-cron');
const Integration = require('../models/Integration');
const Workflow = require('../models/Workflow');
const Execution = require('../models/Execution');
const { executeWorkflow } = require('../engine/executor');

// In-memory schedule registry  { scheduleId: cronTask }
const scheduledTasks = new Map();

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/linkedin/schedule  — create a scheduled post
// Body: { content, scheduledAt (ISO string), repeat (none|daily|weekly) }
// ─────────────────────────────────────────────────────────────────────────────
router.post('/schedule', async (req, res) => {
  try {
    const { content, scheduledAt, repeat = 'none', imageUrl } = req.body;
    if (!content) return res.status(400).json({ error: 'content is required' });
    if (!scheduledAt) return res.status(400).json({ error: 'scheduledAt (ISO datetime) is required' });

    const postDate = new Date(scheduledAt);
    if (isNaN(postDate.getTime())) {
      return res.status(400).json({ error: 'scheduledAt must be a valid ISO date string' });
    }

    // Build the demo workflow definition
    const workflow = new Workflow({
      name: `LinkedIn Post — ${postDate.toLocaleString()}`,
      description: `Scheduled LinkedIn post at ${postDate.toISOString()}`,
      status: 'active',
      tags: ['linkedin', 'scheduled', 'auto-post'],
      nodes: [
        {
          id: 'trigger_1',
          type: 'customNode',
          position: { x: 100, y: 250 },
          data: {
            label: 'Schedule Trigger',
            nodeType: 'schedule_trigger',
            category: 'trigger',
            config: { cron: dateToCron(postDate), timezone: 'UTC', once: repeat === 'none' },
          },
        },
        {
          id: 'linkedin_1',
          type: 'customNode',
          position: { x: 500, y: 250 },
          data: {
            label: 'Post to LinkedIn',
            nodeType: 'linkedin_post',
            category: 'action',
            config: { text: content, imageUrl: imageUrl || '' },
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'trigger_1', target: 'linkedin_1', animated: true },
      ],
    });

    await workflow.save();

    // Schedule cron job
    const cronExpr = dateToCron(postDate, repeat);
    const task = cron.schedule(cronExpr, async () => {
      try {
        const wf = await Workflow.findById(workflow._id);
        if (!wf) { task.stop(); scheduledTasks.delete(String(workflow._id)); return; }

        await executeWorkflow(wf, { scheduledAt: new Date().toISOString() });
        await Workflow.findByIdAndUpdate(workflow._id, { $inc: { executionCount: 1 }, lastExecutedAt: new Date() });

        // If one-off, clean up
        if (repeat === 'none') {
          task.stop();
          scheduledTasks.delete(String(workflow._id));
          await Workflow.findByIdAndUpdate(workflow._id, { status: 'archived' });
        }
      } catch (err) {
        console.error('Scheduled LinkedIn post failed:', err.message);
      }
    }, { timezone: 'UTC' });

    scheduledTasks.set(String(workflow._id), task);

    res.status(201).json({
      message: 'LinkedIn post scheduled successfully',
      workflowId: workflow._id,
      scheduledAt: postDate.toISOString(),
      repeat,
      cronExpression: cronExpr,
      content,
    });
  } catch (err) {
    console.error('Schedule error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/linkedin/post-now  — post immediately
// ─────────────────────────────────────────────────────────────────────────────
router.post('/post-now', async (req, res) => {
  try {
    const { content, imageUrl } = req.body;
    if (!content) return res.status(400).json({ error: 'content is required' });

    const workflow = new Workflow({
      name: `LinkedIn Immediate Post — ${new Date().toLocaleString()}`,
      status: 'active',
      tags: ['linkedin', 'immediate'],
      nodes: [
        {
          id: 'trigger_1',
          type: 'customNode',
          position: { x: 100, y: 250 },
          data: { label: 'Manual Trigger', nodeType: 'manual_trigger', category: 'trigger', config: {} },
        },
        {
          id: 'linkedin_1',
          type: 'customNode',
          position: { x: 500, y: 250 },
          data: {
            label: 'Post to LinkedIn',
            nodeType: 'linkedin_post',
            category: 'action',
            config: { text: content, imageUrl: imageUrl || '' },
          },
        },
      ],
      edges: [{ id: 'e1', source: 'trigger_1', target: 'linkedin_1', animated: true }],
    });

    await workflow.save();
    const execution = await executeWorkflow(workflow, {});
    await Workflow.findByIdAndUpdate(workflow._id, { $inc: { executionCount: 1 }, lastExecutedAt: new Date() });

    res.json({ message: 'Post submitted', execution, workflowId: workflow._id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/linkedin/scheduled  — list scheduled workflows
// ─────────────────────────────────────────────────────────────────────────────
router.get('/scheduled', async (req, res) => {
  try {
    const workflows = await Workflow.find({
      tags: 'linkedin',
      status: { $in: ['active', 'draft'] },
    }).sort({ createdAt: -1 });

    const list = await Promise.all(
      workflows.map(async (w) => {
        const lastExec = await Execution.findOne({ workflowId: w._id }).sort({ startedAt: -1 });
        return {
          _id: w._id,
          name: w.name,
          scheduledAt: w.nodes[0]?.data?.config?.scheduledAt || null,
          content: w.nodes[1]?.data?.config?.text || '',
          status: w.status,
          executionCount: w.executionCount,
          lastRun: lastExec ? { status: lastExec.status, at: lastExec.startedAt } : null,
          isRunning: scheduledTasks.has(String(w._id)),
        };
      })
    );

    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /api/linkedin/scheduled/:id  — cancel a scheduled post
// ─────────────────────────────────────────────────────────────────────────────
router.delete('/scheduled/:id', async (req, res) => {
  try {
    const task = scheduledTasks.get(req.params.id);
    if (task) { task.stop(); scheduledTasks.delete(req.params.id); }
    await Workflow.findByIdAndUpdate(req.params.id, { status: 'archived' });
    res.json({ message: 'Scheduled post cancelled' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function dateToCron(date, repeat = 'none') {
  const m = date.getUTCMinutes();
  const h = date.getUTCHours();
  const dom = date.getUTCDate();
  const mon = date.getUTCMonth() + 1;
  const dow = date.getUTCDay();

  if (repeat === 'daily')  return `${m} ${h} * * *`;
  if (repeat === 'weekly') return `${m} ${h} * * ${dow}`;
  return `${m} ${h} ${dom} ${mon} *`; // one-off
}

module.exports = router;
