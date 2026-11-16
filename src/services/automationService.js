import cron from "node-cron";
import Device from "../models/Device.js";
import DeviceModel from "../models/DeviceModel.js";
import ComponentModel from "../models/ComponentModel.js";
import ThresholdRule, { RULE_OPERATORS } from "../models/ThresholdRule.js";
import Schedule from "../models/Schedule.js";
import DataUpstream from "../models/DataUpstream.js";
import { HttpError } from "../utils/httpError.js";
import { getViewableDevice } from "../utils/deviceAccess.js";
import { ONLINE_TIMEOUT_MS } from "../utils/online.js";
import { checkCommand, issueCommand } from "./commandService.js";
import { env } from "../config/env.js";
import { clearAlertRules } from "./alertService.js";

const log = (...args) => console.log("[auto]", ...args);

// ---- Kiểm tra dữ liệu nhập ----

const toNum = (v) => (v === null || v === "" || typeof v === "boolean" ? NaN : Number(v));

// action: { component_model_id | model, mode, val } -> dạng lưu trong DB (đã kiểm tra như một lệnh thật)
async function normalizeAction(device, action) {
  if (!action || typeof action !== "object") throw new HttpError(400, "Thiếu 'action'");
  const { model, payload } = await checkCommand(device, {
    componentModelId: action.component_model_id,
    model: action.model,
    mode: action.mode,
    val: action.val,
  });
  return { component_model_id: model._id, mode: payload.mode, val: payload.val };
}

// Cảm biến của quy tắc phải nằm trong mẫu của thiết bị
async function resolveSensor(device, { sensor_model_id, sensor }) {
  if (!sensor_model_id && !sensor) throw new HttpError(400, "Thiếu sensor_model_id");
  const model = sensor_model_id ? await ComponentModel.findById(sensor_model_id) : await ComponentModel.findOne({ name: String(sensor) });
  if (!model) throw new HttpError(400, "Không tìm thấy loại linh kiện cảm biến");
  if (model.kind !== "sensor") throw new HttpError(400, "Điều kiện phải dựa trên một cảm biến (sensor)");
  if (!(await DeviceModel.exists({ _id: device.device_model_id, components: model._id }))) {
    throw new HttpError(400, "Thiết bị không có cảm biến này");
  }
  return model;
}

function checkCondition(operator, threshold) {
  if (!RULE_OPERATORS.includes(operator)) throw new HttpError(400, `operator phải là một trong: ${RULE_OPERATORS.join(" ")}`);
  const t = toNum(threshold);
  if (!Number.isFinite(t)) throw new HttpError(400, "threshold phải là số");
  return t;
}

const toCommandBody = (a) => ({ componentModelId: a.component_model_id, mode: a.mode, val: a.val });

async function findOwned(Model, deviceId, id, what) {
  let doc = null;
  try {
    doc = await Model.findOne({ _id: id, device_id: deviceId });
  } catch {
    /* id sai định dạng */
  }
  if (!doc) throw new HttpError(404, `Không tìm thấy ${what}`);
  return doc;
}

// ---- Quy tắc theo ngưỡng (CRUD) ----

export async function listRules(deviceId, user) {
  const device = await getViewableDevice(deviceId, user);
  return ThresholdRule.find({ device_id: device._id }).sort({ created_at: 1 });
}

export async function createRule(deviceId, body, user) {
  const device = await getViewableDevice(deviceId, user);
  const sensor = await resolveSensor(device, body);
  const threshold = checkCondition(body.operator, body.threshold);
  return ThresholdRule.create({
    device_id: device._id,
    name: body.name || `${sensor.label || sensor.name} ${body.operator} ${threshold}`,
    enabled: body.enabled ?? true,
    sensor_model_id: sensor._id,
    operator: body.operator,
    threshold,
    action: await normalizeAction(device, body.action),
    cooldown_seconds: body.cooldown_seconds ?? 60,
    created_by: user._id,
  });
}

export async function updateRule(deviceId, ruleId, body, user) {
  const device = await getViewableDevice(deviceId, user);
  const rule = await findOwned(ThresholdRule, device._id, ruleId, "quy tắc");
  if (body.name !== undefined) rule.name = body.name;
  if (body.enabled !== undefined) rule.enabled = Boolean(body.enabled);
  if (body.cooldown_seconds !== undefined) rule.cooldown_seconds = body.cooldown_seconds;
  if (body.sensor_model_id !== undefined || body.sensor !== undefined) rule.sensor_model_id = (await resolveSensor(device, body))._id;
  if (body.operator !== undefined || body.threshold !== undefined) {
    rule.threshold = checkCondition(body.operator ?? rule.operator, body.threshold ?? rule.threshold);
    if (body.operator !== undefined) rule.operator = body.operator;
  }
  if (body.action !== undefined) rule.action = await normalizeAction(device, body.action);
  // Đổi điều kiện / bật lại thì đánh giá lại từ đầu ở lần đo kế tiếp
  if (rule.isModified("sensor_model_id") || rule.isModified("operator") || rule.isModified("threshold") || rule.isModified("enabled")) {
    rule.last_state = false;
  }
  await rule.save();
  return rule;
}

export async function deleteRule(deviceId, ruleId, user) {
  const device = await getViewableDevice(deviceId, user);
  const rule = await findOwned(ThresholdRule, device._id, ruleId, "quy tắc");
  await rule.deleteOne();
}

// ---- Đánh giá quy tắc khi có số đo mới (gọi từ mqttService.handleData) ----

function compare(value, op, threshold) {
  switch (op) {
    case ">": return value > threshold;
    case ">=": return value >= threshold;
    case "<": return value < threshold;
    case "<=": return value <= threshold;
    default: return false;
  }
}

// Kích hoạt khi điều kiện chuyển từ sai sang đúng. Chưa gửi được (chế độ thiết bị không phải custom,
// đang trong thời gian chờ, lỗi gửi) thì giữ last_state = false để thử lại ở lần đo sau.
export async function evaluateRules(device, sensorModel, value, now = new Date()) {
  const rules = await ThresholdRule.find({ device_id: device._id, sensor_model_id: sensorModel._id, enabled: true });
  const fired = [];
  for (const rule of rules) {
    const hit = compare(value, rule.operator, rule.threshold);
    if (!hit) {
      if (rule.last_state) await ThresholdRule.updateOne({ _id: rule._id }, { $set: { last_state: false } }, { timestamps: false });
      continue;
    }
    if (rule.last_state) continue; // vẫn đúng như lần trước: không gửi lặp
    if (device.mode !== "custom") continue; // thiết bị đang ép bật/tắt: bỏ qua tự động
    if (isPaused(device, now)) continue; // vừa điều khiển tay: hết thời gian ngắt thì đánh giá lại
    const last = rule.last_triggered_at?.getTime();
    if (last && now.getTime() - last < rule.cooldown_seconds * 1000) continue;

    // Giữ chỗ nguyên tử: hai số đo xử lý cùng lúc không gửi lệnh hai lần
    const claimed = await ThresholdRule.updateOne(
      { _id: rule._id, last_state: false, last_triggered_at: rule.last_triggered_at },
      { $set: { last_state: true, last_triggered_at: now } },
      { timestamps: false }
    );
    if (!claimed.modifiedCount) continue;
    try {
      await issueCommand(device, toCommandBody(rule.action), { source: "automation", ruleId: rule._id });
      log(`quy tắc "${rule.name}": ${sensorModel.name}=${value} ${rule.operator} ${rule.threshold} -> ${rule.action.mode} ${rule.action.val ?? ""}`);
      fired.push(rule._id);
    } catch (err) {
      log(`quy tắc "${rule.name}" không gửi được lệnh:`, err.message);
      await ThresholdRule.updateOne(
        { _id: rule._id },
        { $set: { last_state: false, last_triggered_at: rule.last_triggered_at } },
        { timestamps: false }
      );
    }
  }
  return fired;
}

// ---- Khởi động lại bo / điều khiển tay ----

const isPaused = (device, now = new Date()) =>
  Boolean(device.auto_paused_until && device.auto_paused_until.getTime() > now.getTime());

// Quên trạng thái cũ của mọi quy tắc (kể cả thời gian chờ): lần đánh giá kế tiếp kích hoạt nếu điều kiện đúng
export async function resetRules(deviceId) {
  await ThresholdRule.updateMany(
    { device_id: deviceId },
    { $set: { last_state: false, last_triggered_at: null } },
    { timestamps: false }
  );
}

// Đánh giá lại quy tắc bằng số đo gần nhất của từng cảm biến (không chờ bo gửi lần sau)
async function reevaluate(deviceId, now = new Date()) {
  const device = await Device.findById(deviceId);
  if (!device || isPaused(device, now)) return;
  const sensorIds = await ThresholdRule.distinct("sensor_model_id", { device_id: device._id, enabled: true });
  for (const sensorId of sensorIds) {
    const [row, sensor] = await Promise.all([
      DataUpstream.findOne({
        "meta.deviceId": device._id,
        "meta.componentModelId": sensorId,
        ts: { $gte: new Date(now.getTime() - ONLINE_TIMEOUT_MS) },
      }).sort({ ts: -1 }),
      ComponentModel.findById(sensorId),
    ]);
    if (row && sensor) await evaluateRules(device, sensor, row.value, now);
  }
}

const resumeTimers = new Map();

// Người dùng bật/tắt tay (web hoặc nút trên bo): ngắt tự động `autoPauseSeconds` giây rồi tự chạy lại
export async function pauseAutomation(deviceId, now = new Date()) {
  const ms = env.autoPauseSeconds * 1000;
  await Device.updateOne(
    { _id: deviceId },
    { $set: { auto_paused_until: new Date(now.getTime() + ms) } },
    { timestamps: false }
  );
  await resetRules(deviceId);

  const key = String(deviceId);
  clearTimeout(resumeTimers.get(key));
  const timer = setTimeout(() => {
    resumeTimers.delete(key);
    log(`thiết bị ${key}: hết ${env.autoPauseSeconds}s ngắt tự động`);
    reevaluate(deviceId).catch((err) => log("lỗi đánh giá lại quy tắc:", err.message));
  }, ms + 100);
  timer.unref?.();
  resumeTimers.set(key, timer);
  log(`thiết bị ${key}: điều khiển tay, ngắt tự động ${env.autoPauseSeconds}s`);
}

// ---- Lịch hẹn giờ (CRUD) ----

function checkDays(days) {
  if (days === undefined || days === null) return [];
  if (!Array.isArray(days)) throw new HttpError(400, "days phải là mảng số 0…6 (0 = Chủ nhật)");
  return [...new Set(days.map(Number))].sort();
}

export async function listSchedules(deviceId, user) {
  const device = await getViewableDevice(deviceId, user);
  return Schedule.find({ device_id: device._id }).sort({ time: 1 });
}

export async function createSchedule(deviceId, body, user) {
  const device = await getViewableDevice(deviceId, user);
  return Schedule.create({
    device_id: device._id,
    name: body.name || `Hẹn giờ ${body.time}`,
    enabled: body.enabled ?? true,
    time: body.time,
    days: checkDays(body.days),
    action: await normalizeAction(device, body.action),
    created_by: user._id,
  });
}

export async function updateSchedule(deviceId, scheduleId, body, user) {
  const device = await getViewableDevice(deviceId, user);
  const s = await findOwned(Schedule, device._id, scheduleId, "lịch hẹn");
  if (body.name !== undefined) s.name = body.name;
  if (body.enabled !== undefined) s.enabled = Boolean(body.enabled);
  if (body.time !== undefined) s.time = body.time;
  if (body.days !== undefined) s.days = checkDays(body.days);
  if (body.action !== undefined) s.action = await normalizeAction(device, body.action);
  await s.save();
  return s;
}

export async function deleteSchedule(deviceId, scheduleId, user) {
  const device = await getViewableDevice(deviceId, user);
  const s = await findOwned(Schedule, device._id, scheduleId, "lịch hẹn");
  await s.deleteOne();
}

// Thiết bị đổi chủ hoặc bị xóa: bỏ tự động hóa của chủ cũ
export async function clearAutomation(deviceId) {
  await Promise.all([
    ThresholdRule.deleteMany({ device_id: deviceId }),
    Schedule.deleteMany({ device_id: deviceId }),
    clearAlertRules(deviceId),
  ]);
}

// ---- Chạy lịch hẹn mỗi phút ----

const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// Giờ:phút và thứ trong tuần theo múi giờ lịch hẹn
export function localTime(now, timeZone = env.scheduleTz) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  return { time: `${parts.hour}:${parts.minute}`, day: WEEKDAYS[parts.weekday] };
}

export async function runDueSchedules(now = new Date()) {
  const { time, day } = localTime(now);
  const due = await Schedule.find({ enabled: true, time, $or: [{ days: { $size: 0 } }, { days: day }] });
  const ran = [];
  for (const s of due) {
    // Mỗi lịch chạy tối đa một lần trong một phút (kể cả khi tác vụ bị gọi lặp)
    const claimed = await Schedule.updateOne(
      { _id: s._id, $or: [{ last_run_at: null }, { last_run_at: { $lt: new Date(now.getTime() - 50 * 1000) } }] },
      { $set: { last_run_at: now } },
      { timestamps: false }
    );
    if (!claimed.modifiedCount) continue;
    const device = await Device.findById(s.device_id);
    if (!device) continue;
    if (device.mode !== "custom") {
      log(`lịch "${s.name}": bỏ qua vì thiết bị đang ở chế độ ${device.mode}`);
      continue;
    }
    if (isPaused(device, now)) {
      log(`lịch "${s.name}": bỏ qua vì vừa điều khiển tay`);
      continue;
    }
    try {
      await issueCommand(device, toCommandBody(s.action), { source: "schedule", ruleId: s._id });
      log(`lịch "${s.name}" (${time}) -> ${s.action.mode} ${s.action.val ?? ""}`);
      ran.push(s._id);
    } catch (err) {
      log(`lịch "${s.name}" không gửi được lệnh:`, err.message);
    }
  }
  return ran;
}

let task = null;

export function startScheduler() {
  task = cron.schedule("* * * * *", () => runDueSchedules().catch((err) => log("lỗi chạy lịch:", err.message)), {
    timezone: env.scheduleTz,
    noOverlap: true,
  });
  log(`đang chạy lịch hẹn giờ (múi giờ ${env.scheduleTz})`);
}

export function stopScheduler() {
  task?.stop();
  task = null;
}
