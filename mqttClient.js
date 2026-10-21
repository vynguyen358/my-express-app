const mqtt = require('mqtt');
const Component = require('./models/Component');
const SensorReading = require('./models/SensorReading');

const username = process.env.ADAFRUIT_IO_USERNAME;
const key = process.env.ADAFRUIT_IO_KEY;

if (!username || !key) {
  console.warn('Thiếu ADAFRUIT_IO_USERNAME hoặc ADAFRUIT_IO_KEY trong file .env');
}

const client = mqtt.connect(`mqtts://${username}:${key}@io.adafruit.com`, {
  port: 8883,
  rejectUnauthorized: false
});

client.on('connect', () => {
  console.log('Kết nối thành công tới Adafruit IO MQTT Broker!');
  client.subscribe(`${username}/feeds/+`, (err) => {
    if (err) {
      console.error('Subscribe feeds thất bại:', err);
    } else {
      console.log(`📡 Đã subscribe topic: ${username}/feeds/+`);
    }
  });
});

client.on('message', async (topic, message) => {
  try {
    const rawValue = message.toString().trim();
    const numericValue = parseFloat(rawValue);

    const component = await Component.findOne({ topic });
    if (!component) return;

    component.value = isNaN(numericValue) ? rawValue : numericValue;
    component.value_at = new Date();
    await component.save();

    if (!isNaN(numericValue)) {
      await SensorReading.create({
        ts: new Date(),
        meta: {
          component_id: component._id,
          device_id: component.device_id,
          place_id: component.place_id,
          metric: component.name
        },
        value: numericValue,
        source: 'mqtt'
      });
    }
  } catch (err) {
    console.error('Lỗi xử lý dữ liệu MQTT:', err.message);
  }
});

client.on('error', (err) => {
  console.error('Lỗi kết nối MQTT:', err.message);
});

module.exports = client;