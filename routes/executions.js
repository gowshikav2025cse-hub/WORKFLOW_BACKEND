const express = require('express');
const router = express.Router();
const Execution = require('../models/Execution');
const Workflow = require('../models/Workflow');
const { executeWorkflow } = require('../engine/executor');
const { analyzeExecution, applyFix } = require('../engine/selfHealing');

// GET /api/executions – list all (most recent first)
router.get('/', async (req, res, next) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    const executions = await Execution.find()
      .sort({ startedAt: -1 })
      .limit(limit);
    res.json(executions);
  } catch (err) {
    next(err);
  }
});

// GET /api/executions/:id – single execution
router.get('/:id', async (req, res, next) => {
  try {
    const execution = await Execution.findById(req.params.id);
    if (!execution) return res.status(404).json({ error: 'Execution not found' });
    res.json(execution);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/executions/:id
router.delete('/:id', async (req, res, next) => {
  try {
    await Execution.findByIdAndDelete(req.params.id);
    res.json({ message: 'Execution deleted' });
  } catch (err) {
    next(err);
  }
});

// ── Time Machine: Replay execution from a specific step ──
router.post('/:id/replay', async (req, res, next) => {
  try {
    const execution = await Execution.findById(req.params.id);
    if (!execution) return res.status(404).json({ error: 'Execution not found' });

    const workflow = await Workflow.findById(execution.workflowId);
    if (!workflow) return res.status(404).json({ error: 'Associated workflow not found' });

    const { fromStepIndex = 0, overrideInputs = {} } = req.body;

    const replayed = await executeWorkflow(workflow, execution.triggerData, {
      fromStepIndex,
      overrideInputs,
    });

    res.json(replayed);
  } catch (err) {
    next(err);
  }
});

// ── Self-Healing: Analyze a failed execution ──
router.get('/:id/heal', async (req, res, next) => {
  try {
    const execution = await Execution.findById(req.params.id);
    if (!execution) return res.status(404).json({ error: 'Execution not found' });

    const report = analyzeExecution(execution);
    res.json(report);
  } catch (err) {
    next(err);
  }
});

// ── Self-Healing: Apply fix to workflow ──
router.post('/:id/heal/apply', async (req, res, next) => {
  try {
    const execution = await Execution.findById(req.params.id);
    if (!execution) return res.status(404).json({ error: 'Execution not found' });

    const workflow = await Workflow.findById(execution.workflowId);
    if (!workflow) return res.status(404).json({ error: 'Associated workflow not found' });

    const { nodeId, fixIndex } = req.body;
    if (!nodeId && fixIndex === undefined) {
      return res.status(400).json({ error: 'nodeId and fixIndex are required' });
    }

    // Find the healing suggestion
    const healingReport = analyzeExecution(execution);
    const stepHealing = healingReport.steps.find((s) => s.nodeId === nodeId);
    if (!stepHealing) return res.status(404).json({ error: 'No healing suggestion for this node' });

    // Flatten all fixes from all suggestions for the step
    const allFixes = stepHealing.suggestions.flatMap((s) => s.fixes);
    const fix = allFixes[fixIndex || 0];
    if (!fix) return res.status(404).json({ error: 'Fix not found at specified index' });

    // Apply fix to the workflow
    const nodeIndex = workflow.nodes.findIndex((n) => n.id === nodeId);
    if (nodeIndex === -1) return res.status(404).json({ error: 'Node not found in workflow' });

    const fixedNode = applyFix(workflow.nodes[nodeIndex], fix);
    workflow.nodes[nodeIndex] = fixedNode;
    await workflow.save();

    res.json({
      message: 'Fix applied successfully',
      fix,
      updatedNode: fixedNode,
      workflow,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
