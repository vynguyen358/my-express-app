import "dotenv/config";

const required = ["MONGODB_URI", "JWT_SECRET"];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Thiếu biến môi trường trong .env: ${missing.join(", ")}`);
  process.exit(1);
}

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || "development",
  mongoUri: process.env.MONGODB_URI,
  dbName: process.env.DB_NAME || "smarthome",
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1d",
  // Múi giờ dùng để chạy lịch hẹn giờ (giờ trong lịch là giờ địa phương)
  scheduleTz: process.env.SCHEDULE_TZ || "Asia/Ho_Chi_Minh",
  // Điều khiển tay thì tạm ngắt tự động hóa của thiết bị trong chừng này giây
  autoPauseSeconds: Number(process.env.AUTO_PAUSE_SECONDS) || 10,
  // Bot Telegram (tạo bằng @BotFather): gửi cảnh báo kèm nút "Đã biết" và liên kết tài khoản qua t.me/<bot>?start=<mã>.
  // Server tự đọc tin nhắn tới bot (long-polling), không cần webhook. Trống thì kênh telegram báo lỗi.
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || null,
  // Adafruit IO tài khoản UPSTREAM (bo -> server). Thiếu user/key thì server bỏ qua kết nối MQTT.
  // Lưu ảnh trên S3. Key lấy từ AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY (SDK tự đọc từ môi trường).
  s3: {
    bucket: process.env.S3_BUCKET,
    region: process.env.S3_REGION,
    // Mọi ảnh luôn nằm trong một thư mục (mặc định `smarthome/`): bỏ "/" thừa và không bao giờ để trống
    prefix: `${(process.env.S3_PREFIX || "smarthome").replace(/^\/+|\/+$/g, "") || "smarthome"}/`,
    hasCredentials: Boolean(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY),
  },
  mqtt: {
    url: process.env.MQTT_URL || "mqtts://io.adafruit.com",
    username: process.env.ADAFRUIT_UP_USER,
    key: process.env.ADAFRUIT_UP_KEY,
    // Tài khoản DOWNSTREAM (server -> bo): backend publish lệnh điều khiển tại đây
    downUsername: process.env.ADAFRUIT_DOWN_USER,
    downKey: process.env.ADAFRUIT_DOWN_KEY,
  },
};
