const express = require('express');
const router = express.Router();
const Component = require('../models/Component');
const SensorReading = require('../models/SensorReading');

// 1. GET /api/sensors/latest
router.get('/latest', async (req, res) => {
  try {
    const sensors = await Component.find({}, 'name value value_at topic mode place_id device_id');
    return res.status(200).json({ success: true, data: sensors });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// 2. GET /api/sensors/history
router.get('/history', async (req, res) => {
  try {
    const { component_id, limit = 50 } = req.query;
    const filter = component_id ? { 'meta.component_id': component_id } : {};

    const history = await SensorReading.find(filter)
      .sort({ ts: -1 })
      .limit(parseInt(limit));

    return res.status(200).json({ success: true, count: history.length, data: history });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;