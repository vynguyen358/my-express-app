import mqtt from "mqtt";
import { env } from "../config/env.js";
import { HttpError } from "../utils/httpError.js";

// Kết nối MQTT thứ hai tới tài khoản DOWNSTREAM của Adafruit IO: backend publish lệnh điều khiển,
// mỗi thiết bị một feed `<DOWN_USER>/feeds/<deviceId>` nên bo chỉ nhận lệnh của chính nó.

const CONNECT_TIMEOUT_MS = 5000;
// Adafruit IO gói Free: 30 điểm dữ liệu/phút/tài khoản → giữ dưới mức này để không bị chặn
const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 25;

let client = null;
let connected = null;
const sentAt = [];

const log = (...args) => console.log("[mqtt-down]", ...args);

function getClient() {
  if (client) return client;
  const { url, downUsername, downKey } = env.mqtt;
  if (!downUsername || !downKey) {
    throw new HttpError(503, "Chưa cấu hình gửi lệnh xuống bo (ADAFRUIT_DOWN_USER, ADAFRUIT_DOWN_KEY)");
  }
  client = mqtt.connect(url, { username: downUsername, password: downKey, reconnectPeriod: 5000 });
  connected = new Promise((resolve) => client.once("connect", resolve));
  client.on("connect", () => log("đã kết nối", url));
  client.on("error", (err) => log("lỗi kết nối:", err.message));
  return client;
}

export const downstreamTopic = (deviceId) => `${env.mqtt.downUsername}/feeds/${deviceId}`;

// Giới hạn tốc độ gửi trong tiến trình (trả 429 thay vì để Adafruit âm thầm bỏ tin)
function takeSlot(now = Date.now()) {
  while (sentAt.length && now - sentAt[0] > WINDOW_MS) sentAt.shift();
  if (sentAt.length >= MAX_PER_WINDOW) {
    throw new HttpError(429, "Gửi lệnh quá nhanh (giới hạn của Adafruit IO), thử lại sau ít giây");
  }
  sentAt.push(now);
}

// payload ví dụ: { model: "fan-dc", mode: "on", val: 60 }
export async function publishCommand(deviceId, payload) {
  const c = getClient();
  takeSlot();
  const topic = downstreamTopic(deviceId);
  try {
    if (connected) {
      await Promise.race([
        connected,
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), CONNECT_TIMEOUT_MS)),
      ]);
    }
    await c.publishAsync(topic, JSON.stringify(payload));
  } catch (err) {
    sentAt.pop(); // không tính lượt gửi thất bại
    throw new HttpError(503, `Không gửi được lệnh tới Adafruit IO: ${err.message}`);
  }
  return topic;
}

export async function stopDownstream() {
  if (client?.endAsync) await client.endAsync();
  client = null;
  connected = null;
}

// Thay client (dùng khi test với broker giả)
export function setDownstreamClient(c) {
  client = c;
  connected = null;
  sentAt.length = 0;
}
