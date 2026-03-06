const mongoose = require('mongoose');

const integrationSchema = new mongoose.Schema({
  provider: { type: String, required: true },      // 'linkedin'
  providerUserId: { type: String },                 // LinkedIn member URN
  displayName: { type: String },
  email: { type: String },
  profilePicture: { type: String },
  accessToken: { type: String, required: true },
  refreshToken: { type: String },
  expiresAt: { type: Date },
  scope: { type: String },
  raw: { type: mongoose.Schema.Types.Mixed },
}, { timestamps: true });

integrationSchema.index({ provider: 1 }, { unique: false });

module.exports = mongoose.model('Integration', integrationSchema);
