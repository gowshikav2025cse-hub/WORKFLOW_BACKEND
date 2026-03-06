const mongoose = require('mongoose');

const nodeSchema = new mongoose.Schema({
  id: { type: String, required: true },
  type: { type: String, default: 'customNode' },
  position: {
    x: { type: Number, required: true },
    y: { type: Number, required: true },
  },
  data: {
    label: { type: String, default: '' },
    nodeType: { type: String, required: true },
    category: { type: String, enum: ['trigger', 'action', 'condition', 'output'], required: true },
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
}, { _id: false });

const edgeSchema = new mongoose.Schema({
  id: { type: String, required: true },
  source: { type: String, required: true },
  target: { type: String, required: true },
  sourceHandle: { type: String, default: null },
  targetHandle: { type: String, default: null },
  animated: { type: Boolean, default: true },
}, { _id: false });

const workflowSchema = new mongoose.Schema({
  name: { type: String, required: true, default: 'Untitled Workflow' },
  description: { type: String, default: '' },
  nodes: [nodeSchema],
  edges: [edgeSchema],
  status: {
    type: String,
    enum: ['draft', 'active', 'paused', 'archived'],
    default: 'draft',
  },
  tags: [String],
  lastExecutedAt: { type: Date, default: null },
  executionCount: { type: Number, default: 0 },
}, { timestamps: true });

module.exports = mongoose.model('Workflow', workflowSchema);
