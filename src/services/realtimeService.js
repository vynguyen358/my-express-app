import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import User from "../models/User.js";
import Device from "../models/Device.js";
import { env } from "../config/env.js";
import { ONLINE_TIMEOUT_MS } from "../utils/online.js";

// Đẩy sự kiện thời gian thực xuống web qua Socket.IO (cùng cổng với API, đường dẫn /socket.io).
// - Web kết nối kèm access token: io({ auth: { token } }). Token sai / hết hạn → từ chối kết nối.
// - Mỗi người dùng vào phòng `user:<id>`; admin vào thêm phòng `admins`.
// - Sự kiện của một thiết bị gửi cho: chủ, người được chia sẻ, kỹ thuật viên đã lắp và admin.
//
// Sự kiện (tên → dữ liệu):
//   device:data     { deviceId, componentModelId, value, ts, device }  số đo / giá trị hiện tại mới
//   device:control  { deviceId, componentModelId, mode, val, source, ts, device }  actuator vừa đổi trạng thái
//                   (device = { name, mode, place_id } để web hiển thị mà không cần hỏi lại)
//   device:status   { deviceId, online, mode, last_seen }             thiết bị online / offline
//   alert           { alert, created }                                 cảnh báo mới / được xác nhận / đã đóng
//   command         { command }                                        lệnh vừa gửi xuống bo

const OFFLINE_CHECK_MS = 10 * 1000;
const log = (...args) => console.log("[realtime]", ...args);

let io = null;
let offlineTimer = null;

export function startRealtime(httpServer) {
  io = new Server(httpServer, { cors: { origin: true } });

  io.use(async (socket, next) => {
    try {
      const payload = jwt.verify(String(socket.handshake.auth?.token ?? ""), env.jwtSecret);
      const user = await User.findOne({ _id: payload.sub, is_deleted: false });
      if (!user || user.is_active === false) return next(new Error("unauthorized"));
      socket.data.user = user;
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    const user = socket.data.user;
    socket.join(`user:${user._id}`);
    if (user.role === "admin") socket.join("admins");
  });

  // Thiết bị offline không tự gửi gì: định kỳ tìm thiết bị vừa quá hạn để báo cho web
  let lastCheck = Date.now();
  offlineTimer = setInterval(() => {
    const now = Date.now();
    const from = new Date(lastCheck - ONLINE_TIMEOUT_MS);
    const to = new Date(now - ONLINE_TIMEOUT_MS);
    lastCheck = now;
    Device.find({ last_seen: { $gt: from, $lte: to } })
      .then((devices) => devices.forEach((d) => emitDeviceStatus(d, false)))
      .catch((err) => log("lỗi kiểm tra offline:", err.message));
  }, OFFLINE_CHECK_MS);
  offlineTimer.unref?.();

  log("Socket.IO sẵn sàng tại /socket.io");
}

export async function stopRealtime() {
  clearInterval(offlineTimer);
  offlineTimer = null;
  if (io) await new Promise((resolve) => io.close(() => resolve()));
  io = null;
}

// Phòng nhận sự kiện của một thiết bị
function roomsOf(device) {
  const ids = [device.owner_id, ...(device.shared_with ?? []), device.installed_by].filter(Boolean).map(String);
  return [...new Set(ids)].map((id) => `user:${id}`).concat("admins");
}

export function emitToDevice(device, event, data) {
  if (!io || !device) return;
  io.to(roomsOf(device)).emit(event, data);
}

export function emitToDevices(devices, event, data) {
  if (!io || !devices.length) return;
  io.to([...new Set(devices.flatMap(roomsOf))]).emit(event, data);
}

export const deviceInfo = (d) => ({ name: d.device_name, mode: d.mode, place_id: d.place_id ?? null });

export function emitDeviceStatus(device, online, lastSeen = device.last_seen) {
  emitToDevice(device, "device:status", { deviceId: String(device._id), online, mode: device.mode, last_seen: lastSeen ?? null });
}

// Cảnh báo liên quan tới nhiều thiết bị (cảm biến + thiết bị tự động điều khiển)
export async function emitAlert(alert, { created = false } = {}) {
  if (!io || !alert) return;
  try {
    const devices = await Device.find({ _id: { $in: alert.device_ids ?? [] } });
    emitToDevices(devices, "alert", { alert: alert.toJSON?.() ?? alert, created });
  } catch (err) {
    log("không phát được cảnh báo:", err.message);
  }
}
