const mongoose = require('mongoose');

const SensorReadingSchema = new mongoose.Schema({
  ts: { type: Date, default: Date.now, index: true },
  meta: {
    component_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Component' },
    device_id: { type: mongoose.Schema.Types.ObjectId },
    place_id: { type: mongoose.Schema.Types.ObjectId },
    metric: { type: String }
  },
  value: { type: Number, required: true },
  source: { type: String, enum: ['mqtt', 'http'], default: 'mqtt' }
});

module.exports = mongoose.model('SensorReading', SensorReadingSchema);