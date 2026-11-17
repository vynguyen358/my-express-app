import mqtt from "mqtt";
import Device from "../models/Device.js";
import DeviceModel from "../models/DeviceModel.js";
import ComponentModel from "../models/ComponentModel.js";
import DataUpstream from "../models/DataUpstream.js";
import ControlUpstream, { CONTROL_MODES, CONTROL_SOURCES } from "../models/ControlUpstream.js";
import { env } from "../config/env.js";
import { evaluateRules, pauseAutomation, resetRules } from "./automationService.js";
import { evaluateAlertRules, evaluateSystemRules } from "./alertService.js";
import { deviceInfo, emitDeviceStatus, emitToDevice } from "./realtimeService.js";
import { isOnline } from "../utils/online.js";

const log = (...args) => console.log("[mqtt]", ...args);

let client = null;

// ---- Kết nối Adafruit IO ----

// Subscribe `<user>/feeds/#` một lần: mọi model (kể cả model tạo sau này) đều được nhận,
// vì tên model lấy từ chính topic rồi tra trong DB.
export function startMqtt() {
  const { url, username, key } = env.mqtt;
  if (!username || !key) {
    log("Thiếu ADAFRUIT_UP_USER / ADAFRUIT_UP_KEY trong .env – bỏ qua kết nối MQTT");
    return null;
  }
  client = mqtt.connect(url, { username, password: key, reconnectPeriod: 5000 });
  client.on("connect", () => {
    log("đã kết nối", url);
    client.subscribe(`${username}/feeds/#`, (err) => {
      if (err) log("subscribe lỗi:", err.message);
      else log(`đang nhận ${username}/feeds/#`);
    });
  });
  client.on("message", (topic, payload) => {
    handleMessage(topic, payload).catch((err) => log("lỗi xử lý", topic, "-", err.message));
  });
  client.on("error", (err) => log("lỗi kết nối:", err.message));
  return client;
}

export async function stopMqtt() {
  if (client) await client.endAsync();
  client = null;
}

// ---- Định tuyến theo group của topic: <user>/feeds/<group>.<feed> ----

export async function handleMessage(topic, raw, now = new Date()) {
  const m = topic.match(/^[^/]+\/feeds\/([^./]+)\.([^/]+)$/);
  if (!m) return null; // bỏ qua topic khác (vd .../json)
  const [, group, feed] = m;
  const known = group === "data" || group === "control" || (group === "status" && feed === "heartbeat");
  if (!known) return null;

  let payload;
  try {
    payload = JSON.parse(raw.toString());
  } catch {
    return reject(topic, "payload không phải JSON");
  }
  if (!payload || typeof payload !== "object") return reject(topic, "payload không phải object");

  if (group === "status") return handleHeartbeat(payload, now);
  return group === "data" ? handleData(feed, payload, now) : handleControl(feed, payload, now);
}

function reject(where, reason) {
  log(`bỏ qua ${where}: ${reason}`);
  return null;
}

// Tên model (từ topic) + deviceId (từ payload) -> device và loại linh kiện hợp lệ
async function resolve(feed, deviceId) {
  if (!deviceId) return reject(feed, "thiếu deviceId");
  const model = await ComponentModel.findOne({ name: feed });
  if (!model) return reject(feed, `model '${feed}' không tồn tại`);

  let device = null;
  try {
    device = await Device.findById(deviceId);
  } catch {
    /* deviceId sai định dạng */
  }
  if (!device) return reject(feed, `deviceId '${deviceId}' không tồn tại`);

  // Mẫu của thiết bị phải có loại linh kiện này
  if (device.device_model_id && !(await DeviceModel.exists({ _id: device.device_model_id, components: model._id }))) {
    return reject(feed, `thiết bị không có linh kiện '${feed}'`);
  }
  return { device, model };
}

// Mọi tin hợp lệ đều chứng tỏ thiết bị còn sống
async function touchDevice(device, now) {
  const wasOnline = isOnline(device, now.getTime());
  await Device.updateOne({ _id: device._id }, { $set: { last_seen: now, status: 1 } }, { timestamps: false });
  if (!wasOnline) emitDeviceStatus(device, true, now);
}

// Bo gửi kèm mã phiên `boot` (đổi mỗi lần khởi động). Mã mới = linh kiện vừa về 0,
// nên quên trạng thái quy tắc để tự động kích hoạt lại ngay ở số đo đầu tiên.
// Cập nhật có điều kiện: nhiều tin cùng phiên tới đồng thời chỉ đặt lại một lần.
async function checkBoot(device, boot) {
  if (typeof boot !== "string" || !boot || boot === device.boot_id) return;
  const changed = await Device.updateOne(
    { _id: device._id, boot_id: { $ne: boot } },
    { $set: { boot_id: boot, auto_paused_until: null } },
    { timestamps: false }
  );
  if (!changed.modifiedCount) return;
  device.boot_id = boot;
  device.auto_paused_until = null;
  await resetRules(device._id);
  log(`thiết bị ${device._id} vừa khởi động (phiên ${boot})`);
}

function toNumber(val) {
  if (val === null || val === "" || typeof val === "boolean") return NaN;
  return Number(val);
}

// Nhịp tim: bo gửi khi lâu không có tin nào – chỉ để cập nhật last_seen (online)
// topic: <user>/feeds/status.heartbeat   payload: {"deviceId":"<uuid>","online":1,"errors":[]}
export async function handleHeartbeat(payload, now = new Date()) {
  let device = null;
  try {
    device = payload.deviceId ? await Device.findById(payload.deviceId) : null;
  } catch {
    /* deviceId sai định dạng */
  }
  if (!device) return reject("status.heartbeat", `deviceId '${payload.deviceId}' không tồn tại`);
  await touchDevice(device, now);
  return device;
}

// ---- Hàm 1: ghi data_upstream (số đo cảm biến / giá trị hiện tại của actuator) ----
// topic: <user>/feeds/data.<model.name>   payload: {"deviceId":"<uuid>","val":29.5}
export async function handleData(feed, payload, now = new Date()) {
  const r = await resolve(feed, payload.deviceId);
  if (!r) return null;
  await touchDevice(r.device, now);
  await checkBoot(r.device, payload.boot);

  const value = toNumber(payload.val);
  if (!Number.isFinite(value)) return reject(`data.${feed}`, `val '${payload.val}' không phải số`);
  if (value < r.model.range.min || value > r.model.range.max) {
    return reject(`data.${feed}`, `val ${value} ngoài dải ${r.model.range.min}…${r.model.range.max}`);
  }

  const row = await DataUpstream.create({
    ts: now,
    meta: { deviceId: r.device._id, componentModelId: r.model._id },
    value,
  });
  emitToDevice(r.device, "device:data", { deviceId: String(r.device._id), componentModelId: String(r.model._id), value, ts: now, device: deviceInfo(r.device) });
  // Quy tắc tự động theo ngưỡng của cảm biến này (lỗi ở đây không làm mất số đo đã ghi)
  if (r.model.kind === "sensor") {
    await evaluateRules(r.device, r.model, value, now).catch((err) => log("lỗi quy tắc tự động:", err.message));
    await evaluateAlertRules(r.device, r.model, value, now).catch((err) => log("lỗi ngưỡng cảnh báo:", err.message));
    await evaluateSystemRules(r.device, r.model, value, now).catch((err) => log("lỗi ngưỡng chung:", err.message));
  }
  return row;
}

// ---- Hàm 2: ghi control_upstream (trạng thái thật của actuator) ----
// topic: <user>/feeds/control.<model.name>
// payload: {"deviceId":"<uuid>","model":"fan-dc","mode":"on","val":60,"source":"command"}
export async function handleControl(feed, payload, now = new Date()) {
  if (payload.model && payload.model !== feed) return reject(`control.${feed}`, "model trong payload khác tên feed");
  const r = await resolve(feed, payload.deviceId);
  if (!r) return null;
  if (r.model.kind !== "actuator") return reject(`control.${feed}`, "chỉ thiết bị chấp hành mới có control");
  await touchDevice(r.device, now);

  if (!CONTROL_MODES.includes(payload.mode)) return reject(`control.${feed}`, `mode '${payload.mode}' không hợp lệ`);
  if (!CONTROL_SOURCES.includes(payload.source)) return reject(`control.${feed}`, `source '${payload.source}' không hợp lệ`);
  // mode = off thì giá trị luôn là 0
  const val = payload.mode === "off" ? 0 : toNumber(payload.val);
  if (!Number.isFinite(val)) return reject(`control.${feed}`, `val '${payload.val}' không phải số`);
  if (payload.mode === "on" && (val < r.model.range.min || val > r.model.range.max)) {
    return reject(`control.${feed}`, `val ${val} ngoài dải ${r.model.range.min}…${r.model.range.max}`);
  }

  const row = await ControlUpstream.create({
    ts: now,
    meta: { deviceId: r.device._id, componentModelId: r.model._id },
    mode: payload.mode,
    val,
    source: payload.source,
  });
  emitToDevice(r.device, "device:control", {
    deviceId: String(r.device._id),
    componentModelId: String(r.model._id),
    mode: payload.mode,
    val,
    source: payload.source,
    ts: now,
    device: deviceInfo(r.device),
  });
  // Bấm nút A/B tại bo = điều khiển tay: tạm ngắt tự động
  if (payload.source === "button") {
    await pauseAutomation(r.device._id, now).catch((err) => log("lỗi ngắt tự động:", err.message));
  }
  return row;
}
