const mongoose = require('mongoose');

const stepLogSchema = new mongoose.Schema({
  nodeId: String,
  nodeName: String,
  nodeType: String,
  status: {
    type: String,
    enum: ['pending', 'running', 'completed', 'failed', 'skipped'],
    default: 'pending',
  },
  startedAt: Date,
  completedAt: Date,
  input: mongoose.Schema.Types.Mixed,
  output: mongoose.Schema.Types.Mixed,
  error: String,
  duration: Number,
}, { _id: false });

const executionSchema = new mongoose.Schema({
  workflowId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Workflow',
    required: true,
  },
  workflowName: String,
  status: {
    type: String,
    enum: ['running', 'completed', 'failed', 'cancelled'],
    default: 'running',
  },
  triggerType: String,
  triggerData: mongoose.Schema.Types.Mixed,
  steps: [stepLogSchema],
  selfHealingSuggestions: [mongoose.Schema.Types.Mixed],
  startedAt: { type: Date, default: Date.now },
  completedAt: Date,
  duration: Number,
  error: String,
}, { timestamps: true });

module.exports = mongoose.model('Execution', executionSchema);
