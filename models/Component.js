const mongoose = require('mongoose');

const ComponentSchema = new mongoose.Schema({
  device_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Device' },
  place_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Place' },
  name: { type: String, required: true },
  mode: { type: String, enum: ['on', 'off'], default: 'off' },
  value: { type: mongoose.Schema.Types.Mixed, default: 0 },
  value_at: { type: Date, default: Date.now },
  topic: { type: String, required: true, unique: true },
  status_topic: { type: String },
}, { timestamps: true });

module.exports = mongoose.model('Component', ComponentSchema);