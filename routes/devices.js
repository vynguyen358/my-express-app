const express = require('express');
const router = express.Router();
const Component = require('../models/Component');
const mqttClient = require('../mqttClient');

// 3. POST /api/devices/:id/toggle
router.post('/:id/toggle', async (req, res) => {
  try {
    const { id } = req.params;
    const { value, mode } = req.body;

    if (value === undefined) {
      return res.status(400).json({ success: false, message: 'Trường "value" là bắt buộc.' });
    }

    const component = await Component.findById(id);
    if (!component) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy Component/Thiết bị.' });
    }

    const payloadStr = typeof value === 'object' ? JSON.stringify(value) : String(value);
    mqttClient.publish(component.topic, payloadStr);

    component.value = value;
    if (mode) component.mode = mode;
    component.value_at = new Date();
    await component.save();

    return res.status(200).json({
      success: true,
      message: `Đã gửi lệnh thành công tới topic: ${component.topic}`,
      data: component
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;