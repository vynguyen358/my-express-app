require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');

// Khởi chạy MQTT Client lắng nghe Adafruit IO
require('./mqttClient');

const app = express();
app.use(express.json());

// Đăng ký các Routes
app.use('/api/sensors', require('./routes/sensors'));
app.use('/api/devices', require('./routes/devices'));

app.get('/', (req, res) => {
  res.send('Smart Home Express API đang hoạt động!');
});

const PORT = process.env.PORT || 5000;

mongoose.connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('✅ Kết nối MongoDB thành công!');
    app.listen(PORT, () => {
      console.log(`🚀 Server đang chạy tại http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('❌ Lỗi kết nối MongoDB:', err.message);
  });