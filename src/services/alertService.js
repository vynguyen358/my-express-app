import Device from "../models/Device.js";
import DeviceModel from "../models/DeviceModel.js";
import ComponentModel from "../models/ComponentModel.js";
import Place from "../models/Place.js";
import User from "../models/User.js";
import AlertRule, { ALERT_CHANNELS } from "../models/AlertRule.js";
import Alert from "../models/Alert.js";
import { HttpError } from "../utils/httpError.js";
import { toUuid } from "../utils/refs.js";
import { getViewableDevice } from "../utils/deviceAccess.js";
import { isOnline } from "../utils/online.js";
import { checkCommand, issueCommand } from "./commandService.js";
import { env } from "../config/env.js";
import { getSettings } from "./settingsService.js";
import { editMessage, escapeHtml, sendMessage } from "./telegramService.js";
import { writeAudit } from "./auditService.js";
import { emitAlert } from "./realtimeService.js";

// Ngưỡng cảnh báo (alert_rules) và cảnh báo (alerts).
// - Số đo ngoài [min, max] liên tiếp BREACH_COUNT lần → mở cảnh báo, gửi qua các kênh của quy tắc.
// - Trở lại trong ngưỡng (trừ một khoảng trễ nhỏ) → tự đóng cảnh báo.
// - auto_action: vượt ngưỡng thì gửi on_breach tới actuator, bình thường lại thì gửi on_resolve.

export const BREACH_COUNT = 3;
// Khoảng trễ khi đóng cảnh báo = 2% dải đo của cảm biến, tránh đóng/mở liên tục quanh ngưỡng
const HYSTERESIS_RATIO = 0.02;

const log = (...args) => console.log("[alert]", ...args);

// ---- Quyền xem: thiết bị user sở hữu hoặc được chia sẻ ----

async function myDeviceIds(user) {
  const devices = await Device.find({ $or: [{ owner_id: user._id }, { shared_with: user._id }] }, { _id: 1 });
  return devices.map((d) => d._id);
}

// ---- Kiểm tra dữ liệu nhập ----

const toNumOrNull = (v) => (v === undefined || v === null || v === "" ? null : Number(v));

async function sensorOf(device, sensorModelId) {
  let model = null;
  try {
    model = await ComponentModel.findById(sensorModelId);
  } catch {
    /* id sai định dạng */
  }
  if (!model || model.kind !== "sensor") return null;
  if (!(await DeviceModel.exists({ _id: device.device_model_id, components: model._id }))) return null;
  return model;
}

async function loadDevice(id, user) {
  if (!id) return null;
  try {
    return await getViewableDevice(id, user);
  } catch (err) {
    if (err.status === 404 || err.status === 403 || err.name === "CastError") return null;
    throw err;
  }
}

// body → dữ liệu lưu; gom lỗi theo từng ô để web hiện đúng chỗ (details.fields)
async function normalizeRule(body, user, current = null) {
  const fields = {};
  const merged = { ...(current?.toObject?.() ?? {}), ...body };

  const name = String(merged.name ?? "").trim();
  if (!name) fields.name = "Đặt tên cho quy tắc";

  const device = await loadDevice(merged.device_id, user);
  const sensor = device ? await sensorOf(device, merged.sensor_model_id) : null;
  if (!sensor) fields.component_id = "Chọn cảm biến";

  const min = toNumOrNull(merged.min);
  const max = toNumOrNull(merged.max);
  if (min === null && max === null) fields.min = fields.max = "Nhập ít nhất một ngưỡng";
  if (min !== null && !Number.isFinite(min)) fields.min = "Phải là số";
  if (max !== null && !Number.isFinite(max)) fields.max = "Phải là số";
  if (sensor) {
    const { min: lo, max: hi } = sensor.range;
    if (!fields.min && min !== null && (min < lo || min > hi)) fields.min = `Trong khoảng ${lo} – ${hi}`;
    if (!fields.max && max !== null && (max < lo || max > hi)) fields.max = `Trong khoảng ${lo} – ${hi}`;
  }
  if (!fields.min && !fields.max && min !== null && max !== null && min >= max) fields.max = "Ngưỡng trên phải lớn hơn ngưỡng dưới";

  const channels = [...new Set(["dashboard", ...(Array.isArray(merged.channels) ? merged.channels : [])])];
  if (channels.some((c) => !ALERT_CHANNELS.includes(c))) fields.channels = `Kênh hợp lệ: ${ALERT_CHANNELS.join(", ")}`;

  let auto_action = null;
  const aa = merged.auto_action;
  if (aa && typeof aa === "object") {
    const target = await loadDevice(aa.device_id, user);
    if (!target) fields.target = "Chọn thiết bị chấp hành";
    else {
      try {
        const breach = await checkCommand(target, { componentModelId: aa.component_model_id, mode: aa.on_breach?.mode, val: aa.on_breach?.val });
        let resolve = null;
        if (aa.on_resolve) {
          resolve = (await checkCommand(target, { componentModelId: aa.component_model_id, mode: aa.on_resolve.mode, val: aa.on_resolve.val })).payload;
        }
        auto_action = {
          enabled: aa.enabled !== false,
          device_id: target._id,
          component_model_id: breach.model._id,
          on_breach: { mode: breach.payload.mode, val: breach.payload.val },
          on_resolve: resolve ? { mode: resolve.mode, val: resolve.val } : null,
        };
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
        fields.target = err.message;
      }
    }
  }

  if (Object.keys(fields).length) throw new HttpError(400, "Quy tắc chưa hợp lệ", { fields });

  // Một actuator chỉ do một quy tắc tự động đang bật điều khiển
  const enabled = merged.enabled !== false;
  if (auto_action?.enabled && enabled) {
    const other = await AlertRule.findOne({
      _id: { $ne: current?._id ?? null },
      enabled: true,
      "auto_action.enabled": true,
      "auto_action.device_id": auto_action.device_id,
      "auto_action.component_model_id": auto_action.component_model_id,
    });
    if (other) throw new HttpError(409, `Thiết bị đã được quy tắc "${other.name}" điều khiển. Tắt quy tắc đó hoặc chọn thiết bị khác.`);
  }

  if (channels.includes("telegram") && !user.telegram_chat_id) {
    throw new HttpError(400, "Bạn chưa liên kết Telegram. Vào trang Thông tin cá nhân để liên kết hoặc bỏ chọn Telegram.");
  }

  return {
    name,
    enabled,
    device_id: device._id,
    sensor_model_id: sensor._id,
    min,
    max,
    severity: merged.severity === "danger" ? "danger" : "warning",
    channels,
    auto_action,
  };
}

// Kèm metric/unit của cảm biến để web hiển thị
async function withSensorInfo(rules) {
  const ids = [...new Set(rules.map((r) => String(r.sensor_model_id)))];
  const models = await ComponentModel.find({ _id: { $in: ids } });
  const by = new Map(models.map((m) => [String(m._id), m]));
  return rules.map((r) => {
    const m = by.get(String(r.sensor_model_id));
    return { ...r.toJSON(), metric: m?.metric ?? null, unit: m?.unit ?? null };
  });
}

// ---- CRUD quy tắc ----

export async function listAlertRules(user) {
  const ids = await myDeviceIds(user);
  return withSensorInfo(await AlertRule.find({ device_id: { $in: ids } }).sort({ created_at: 1 }));
}

async function findRule(id, user) {
  let rule = null;
  try {
    rule = await AlertRule.findById(id);
  } catch {
    /* id sai định dạng */
  }
  if (!rule || !(await loadDevice(rule.device_id, user))) throw new HttpError(404, "Không tìm thấy quy tắc");
  return rule;
}

export async function createAlertRule(body, user) {
  const data = await normalizeRule(body, user);
  const rule = await AlertRule.create({ ...data, owner_id: user._id });
  return (await withSensorInfo([rule]))[0];
}

export async function updateAlertRule(id, body, user) {
  const rule = await findRule(id, user);
  const data = await normalizeRule(body, user, rule);
  const conditionChanged =
    String(data.sensor_model_id) !== String(rule.sensor_model_id) || String(data.device_id) !== String(rule.device_id) || data.min !== rule.min || data.max !== rule.max;
  rule.set(data);
  if (conditionChanged || !data.enabled) {
    rule.state.breach_count = 0;
    rule.state.auto_active = false;
  }
  await rule.save();
  // Tắt quy tắc / đổi điều kiện: đóng cảnh báo đang mở của nó
  if (rule.state.alert_id && (conditionChanged || !data.enabled)) {
    await closeAlert(rule.state.alert_id, data.enabled ? "Quy tắc đã đổi ngưỡng" : "Quy tắc bị tắt");
    rule.state.alert_id = null;
    await rule.save();
  }
  return (await withSensorInfo([rule]))[0];
}

export async function deleteAlertRule(id, user) {
  const rule = await findRule(id, user);
  if (rule.state.alert_id) await closeAlert(rule.state.alert_id, "Quy tắc đã bị xóa");
  await rule.deleteOne();
}

// Thiết bị bị xóa / đổi chủ: bỏ quy tắc dùng thiết bị đó
export async function clearAlertRules(deviceId) {
  await AlertRule.deleteMany({ $or: [{ device_id: deviceId }, { "auto_action.device_id": deviceId }] });
}

// ---- Gửi thông báo ----

// Tin văn bản thường (vd tin thử của admin)
export const sendTelegram = (chatId, text) => sendMessage(chatId, escapeHtml(text));

const TG_KEEP_MESSAGES = 20;
const fmtNum = (v) => (v === null || v === undefined ? "–" : Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
const fmtTime = (d) =>
  new Intl.DateTimeFormat("vi-VN", { timeZone: env.scheduleTz, hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(d));

// "Nhà của tôi › Tầng 1 › Phòng khách"
async function placePath(placeId) {
  if (!placeId) return null;
  const place = await Place.findById(placeId);
  if (!place) return null;
  const parents = place.ancestors?.length ? await Place.find({ _id: { $in: place.ancestors } }) : [];
  const byId = new Map(parents.map((p) => [String(p._id), p.name]));
  return [...place.ancestors.map((id) => byId.get(String(id))).filter(Boolean), place.name].join(" › ");
}

// Nội dung tin Telegram của một cảnh báo (HTML); footer = dòng trạng thái thêm khi đã xác nhận / đóng
async function alertHtml(alert, { reminder = false, footer = "" } = {}) {
  const [device, sensor, path] = await Promise.all([
    alert.device_id ? Device.findById(alert.device_id) : null,
    alert.sensor_model_id ? ComponentModel.findById(alert.sensor_model_id) : null,
    placePath(alert.place_id),
  ]);
  const unit = sensor?.unit ? ` ${sensor.unit}` : "";
  const label = sensor?.label || sensor?.name || alert.metric || "Giá trị";
  const { breached, min, max } = alert.threshold ?? {};
  const limit = breached === "max" ? `vượt ngưỡng trên ${fmtNum(max)}${unit}` : breached === "min" ? `dưới ngưỡng dưới ${fmtNum(min)}${unit}` : "";
  const worst = alert.worst_value !== null && alert.worst_value !== alert.value ? ` · ${breached === "min" ? "thấp" : "cao"} nhất ${fmtNum(alert.worst_value)}${unit}` : "";
  const lines = [
    ...(reminder ? ["🔔 <b>Nhắc lại</b> · chưa ai xác nhận"] : []),
    alert.severity === "danger" ? "🔴 <b>CẢNH BÁO NGUY HIỂM</b>" : "🟠 <b>Cảnh báo</b>",
    "",
    `<b>${escapeHtml(label)}: ${fmtNum(alert.value)}${escapeHtml(unit)}</b>${limit ? ` (${escapeHtml(limit)})` : ""}${escapeHtml(worst)}`,
    ...(path ? [`📍 ${escapeHtml(path)}`] : []),
    ...(device ? [`📟 ${escapeHtml(device.device_name)}`] : []),
    `🕒 ${fmtTime(alert.triggered_at)}${alert.system_rule ? " · ngưỡng chung của hệ thống" : ""}`,
  ];
  return lines.join("\n") + (footer ? `\n\n${footer}` : "");
}

const ACK_PREFIX = "ack:";
const ackButtons = (alert) => [[{ text: "✅ Đã biết", callback_data: `${ACK_PREFIX}${alert._id}` }]];

// Gửi lại tin cảnh báo Telegram bị lỗi tạm thời: sau 1, 5 rồi 15 phút (tối đa 4 lần gửi), chỉ khi cảnh báo còn mở
const RETRY_DELAYS_MINUTES = [1, 5, 15];
const nextRetryAt = (r, attempts, now = Date.now()) =>
  r.status !== "sent" && r.retryable && attempts <= RETRY_DELAYS_MINUTES.length ? new Date(new Date(now).getTime() + RETRY_DELAYS_MINUTES[attempts - 1] * 60000) : null;

// Gửi cảnh báo kèm nút "Đã biết"; nhớ message_id để sau này sửa tin (alert được lưu bởi nơi gọi)
async function sendAlertTelegram(chatId, alert, { reminder = false } = {}) {
  if (!chatId) return { status: "failed", last_error: "Chủ thiết bị chưa liên kết Telegram", retryable: false };
  const r = await sendMessage(chatId, await alertHtml(alert, { reminder }), { buttons: ackButtons(alert) });
  if (r.status === "sent") alert.telegram_messages = [...(alert.telegram_messages ?? []), { chat_id: String(chatId), message_id: r.message_id }].slice(-TG_KEEP_MESSAGES);
  return { status: r.status, sent_at: r.sent_at ?? null, last_error: r.last_error ?? null, retryable: Boolean(r.retryable) };
}

// Cảnh báo đã xác nhận / đóng: sửa mọi tin Telegram của nó (thêm trạng thái, bỏ nút)
async function refreshTelegram(alert) {
  if (!alert?.telegram_messages?.length) return;
  let footer;
  if (alert.status === "acknowledged") {
    const u = alert.acknowledged_by ? await User.findById(alert.acknowledged_by) : null;
    footer = `✅ Đã xác nhận${u ? ` bởi <b>${escapeHtml(u.full_name)}</b>` : ""} lúc ${fmtTime(alert.acknowledged_at ?? new Date())}`;
  } else if (alert.status === "resolved") {
    footer = `🟢 Đã đóng${alert.resolve_reason ? `: ${escapeHtml(alert.resolve_reason)}` : ""} lúc ${fmtTime(alert.resolved_at ?? new Date())}`;
  } else return;
  const html = await alertHtml(alert, { footer });
  for (const m of alert.telegram_messages) await editMessage(m.chat_id, m.message_id, html);
}
const refreshTelegramLater = (alert) => refreshTelegram(alert).catch((err) => log("không cập nhật được tin Telegram:", err.message));

// Kênh tại chỗ: bật đèn LED (model "led", bật = sáng đỏ) trên một bo đang online của chủ nhà
async function lightLamp(ownerId, ruleId) {
  const lamp = await ComponentModel.findOne({ name: "led" });
  if (!lamp) return { status: "failed", last_error: "Hệ thống chưa có linh kiện 'led'" };
  const models = await DeviceModel.find({ components: lamp._id }, { _id: 1 });
  const devices = await Device.find({ owner_id: ownerId, device_model_id: { $in: models.map((m) => m._id) } });
  const target = devices.find((d) => isOnline(d));
  if (!target) return { status: "failed", last_error: "Không có bo nào có đèn LED đang online" };
  try {
    await issueCommand(target, { componentModelId: lamp._id, mode: "on" }, { source: "automation", ruleId });
    return { status: "sent", sent_at: new Date() };
  } catch (err) {
    return { status: "failed", last_error: err.message };
  }
}

// cooldown: cảnh báo cùng loại vừa đóng gần đây → chỉ hiện trên dashboard, không gửi lại Telegram / đèn
async function deliver(channels, owner, alert, { ruleId = null, cooldown = false } = {}) {
  const out = [];
  for (const channel of channels) {
    let r;
    if (channel === "dashboard") r = { status: "sent", sent_at: new Date() };
    else if (cooldown) r = { status: "skipped", attempts: 0, last_error: "Trong thời gian chờ sau cảnh báo trước" };
    else if (channel === "telegram") {
      const t = await sendAlertTelegram(owner?.telegram_chat_id, alert);
      r = { status: t.status, sent_at: t.sent_at, last_error: t.last_error, next_retry_at: nextRetryAt(t, 1) };
    }
    else r = await lightLamp(owner?._id, ruleId);
    out.push({ channel, attempts: 1, sent_at: null, last_error: null, ...r });
  }
  return out;
}

const inCooldown = async (lastResolvedAt, now) => {
  if (!lastResolvedAt) return false;
  const { alert_cooldown_minutes } = await getSettings();
  return now.getTime() - new Date(lastResolvedAt).getTime() < alert_cooldown_minutes * 60000;
};

async function closeAlert(alertId, reason) {
  const alert = await Alert.findOneAndUpdate(
    { _id: alertId, status: { $ne: "resolved" } },
    { $set: { status: "resolved", resolved_at: new Date(), resolve_reason: reason } },
    { new: true }
  );
  refreshTelegramLater(alert);
  emitAlert(alert);
}

async function runAction(rule, step, why) {
  const aa = rule.auto_action;
  const target = await Device.findById(aa.device_id);
  if (!target) return;
  if (target.mode !== "custom") return log(`quy tắc "${rule.name}": bỏ qua (${why}) vì thiết bị đang ở chế độ ${target.mode}`);
  if (target.auto_paused_until && target.auto_paused_until > new Date()) return log(`quy tắc "${rule.name}": bỏ qua (${why}) vì vừa điều khiển tay`);
  try {
    await issueCommand(target, { componentModelId: aa.component_model_id, mode: step.mode, val: step.val }, { source: "automation", ruleId: rule._id });
    log(`quy tắc "${rule.name}" (${why}) -> ${step.mode} ${step.val ?? ""}`);
  } catch (err) {
    log(`quy tắc "${rule.name}" không gửi được lệnh:`, err.message);
  }
}

// ---- Đánh giá khi có số đo mới (gọi từ mqttService.handleData) ----

export async function evaluateAlertRules(device, sensorModel, value, now = new Date()) {
  const rules = await AlertRule.find({ device_id: device._id, sensor_model_id: sensorModel._id, enabled: true });
  if (!rules.length) return;
  const h = (sensorModel.range.max - sensorModel.range.min) * HYSTERESIS_RATIO;

  for (const rule of rules) {
    const breached = rule.min !== null && value < rule.min ? "min" : rule.max !== null && value > rule.max ? "max" : null;
    let open = rule.state.alert_id ? await Alert.findOne({ _id: rule.state.alert_id, status: { $ne: "resolved" } }) : null;
    if (rule.state.alert_id && !open) rule.state.alert_id = null;

    if (breached) {
      rule.state.breach_count += 1;
      if (open) {
        open.value = value;
        open.worst_value = breached === "max" ? Math.max(open.worst_value ?? value, value) : Math.min(open.worst_value ?? value, value);
        await open.save();
      } else if (rule.state.breach_count >= BREACH_COUNT) {
        const [owner, place] = await Promise.all([
          device.owner_id ? User.findById(device.owner_id) : null,
          device.place_id ? Place.findById(device.place_id) : null,
        ]);
        const limit = breached === "max" ? rule.max : rule.min;
        const label = (sensorModel.label || sensorModel.name).toLowerCase();
        const message = `${place?.name || device.device_name}: ${label} ${value} ${sensorModel.unit} ${breached === "max" ? "vượt ngưỡng trên" : "dưới ngưỡng dưới"} ${limit} ${sensorModel.unit}`;
        open = await Alert.create({
          owner_id: device.owner_id ?? rule.owner_id,
          rule_id: rule._id,
          place_id: device.place_id,
          device_ids: [device._id, ...(rule.auto_action && String(rule.auto_action.device_id) !== String(device._id) ? [rule.auto_action.device_id] : [])],
          device_id: device._id,
          sensor_model_id: sensorModel._id,
          metric: sensorModel.metric,
          value,
          worst_value: value,
          threshold: { min: rule.min, max: rule.max, breached },
          severity: rule.severity,
          message,
          triggered_at: now,
        });
        rule.state.alert_id = open._id;
        log(message);
        open.deliveries = await deliver(rule.channels, owner, open, {
          ruleId: rule._id,
          cooldown: await inCooldown(rule.state.last_resolved_at, now),
        });
        await open.save();
        emitAlert(open, { created: true });
      }
      if (rule.auto_action?.enabled && !rule.state.auto_active) {
        rule.state.auto_active = true;
        await runAction(rule, rule.auto_action.on_breach, "vượt ngưỡng");
      }
    } else {
      rule.state.breach_count = 0;
      const safe = (b) => (b === "max" ? rule.max === null || value <= rule.max - h : rule.min === null || value >= rule.min + h);
      if (open && safe(open.threshold.breached)) {
        await closeAlert(open._id, "Giá trị đã trở lại an toàn");
        rule.state.alert_id = null;
        rule.state.last_resolved_at = now;
      }
      if (rule.state.auto_active && safe("max") && safe("min")) {
        rule.state.auto_active = false;
        if (rule.auto_action?.on_resolve) await runAction(rule, rule.auto_action.on_resolve, "trở lại bình thường");
      }
    }
    await AlertRule.updateOne({ _id: rule._id }, { $set: { state: rule.state } }, { timestamps: false });
  }
}

// ---- Ngưỡng chung trong Cấu hình hệ thống (admin đặt), áp cho mọi thiết bị đã có chủ ----

const systemState = new Map(); // `${deviceId}:${metric}` → { count, last_resolved_at }

export async function evaluateSystemRules(device, sensorModel, value, now = new Date()) {
  if (!device.owner_id) return;
  const { alert_rules } = await getSettings();
  const rule = alert_rules.find((r) => r.metric === sensorModel.metric && (r.min !== null || r.max !== null));
  if (!rule) return;
  const key = `${device._id}:${sensorModel.metric}`;
  const st = systemState.get(key) ?? { count: 0, last_resolved_at: null };
  systemState.set(key, st);
  const open = await Alert.findOne({ system_rule: true, device_id: device._id, metric: sensorModel.metric, status: { $ne: "resolved" } });
  const breached = rule.min !== null && value < rule.min ? "min" : rule.max !== null && value > rule.max ? "max" : null;
  const h = (sensorModel.range.max - sensorModel.range.min) * HYSTERESIS_RATIO;

  if (breached) {
    st.count += 1;
    if (open) {
      open.value = value;
      open.worst_value = breached === "max" ? Math.max(open.worst_value ?? value, value) : Math.min(open.worst_value ?? value, value);
      await open.save();
    } else if (st.count >= BREACH_COUNT) {
      const [owner, place] = await Promise.all([User.findById(device.owner_id), device.place_id ? Place.findById(device.place_id) : null]);
      const limit = breached === "max" ? rule.max : rule.min;
      const label = (sensorModel.label || sensorModel.name).toLowerCase();
      const message = `${place?.name || device.device_name}: ${label} ${value} ${sensorModel.unit} ${breached === "max" ? "vượt ngưỡng trên" : "dưới ngưỡng dưới"} ${limit} ${sensorModel.unit} (ngưỡng chung)`;
      const alert = await Alert.create({
        owner_id: device.owner_id,
        system_rule: true,
        place_id: device.place_id,
        device_ids: [device._id],
        device_id: device._id,
        sensor_model_id: sensorModel._id,
        metric: sensorModel.metric,
        value,
        worst_value: value,
        threshold: { min: rule.min, max: rule.max, breached },
        severity: rule.severity,
        message,
        triggered_at: now,
      });
      log(message);
      alert.deliveries = await deliver(rule.channels, owner, alert, { cooldown: await inCooldown(st.last_resolved_at, now) });
      await alert.save();
      emitAlert(alert, { created: true });
    }
  } else {
    st.count = 0;
    const safe = open && (open.threshold.breached === "max" ? rule.max === null || value <= rule.max - h : rule.min === null || value >= rule.min + h);
    if (safe) {
      await closeAlert(open._id, "Giá trị đã trở lại an toàn");
      st.last_resolved_at = now;
    }
  }
}

// ---- Nhắc lại cảnh báo chưa ai xác nhận (Telegram), chạy mỗi phút ----

export async function remindOpenAlerts(now = new Date()) {
  const { remind_after_minutes } = await getSettings();
  const due = new Date(now.getTime() - remind_after_minutes * 60000);
  const alerts = await Alert.find({
    status: "active",
    "deliveries.channel": "telegram",
    $or: [{ reminded_at: null, triggered_at: { $lte: due } }, { reminded_at: { $lte: due } }],
  }).limit(50);
  for (const a of alerts) {
    const owner = await User.findById(a.owner_id);
    const r = await sendAlertTelegram(owner?.telegram_chat_id, a, { reminder: true });
    a.reminded_at = now;
    const d = a.deliveries.find((x) => x.channel === "telegram");
    if (d) {
      d.attempts += 1;
      if (r.status === "sent") Object.assign(d, { status: "sent", sent_at: now, next_retry_at: null });
      else d.last_error = r.last_error;
    }
    await a.save();
  }
}

// ---- Gửi lại tin Telegram bị lỗi tạm thời (chạy mỗi phút) ----

export async function retryFailedTelegram(now = new Date()) {
  const alerts = await Alert.find({
    status: "active",
    deliveries: { $elemMatch: { channel: "telegram", status: "failed", next_retry_at: { $ne: null, $lte: now } } },
  }).limit(50);
  for (const a of alerts) {
    const d = a.deliveries.find((x) => x.channel === "telegram");
    const owner = await User.findById(a.owner_id);
    const r = await sendAlertTelegram(owner?.telegram_chat_id, a);
    d.attempts += 1;
    if (r.status === "sent") Object.assign(d, { status: "sent", sent_at: r.sent_at, last_error: null, next_retry_at: null });
    else Object.assign(d, { last_error: r.last_error, next_retry_at: nextRetryAt(r, d.attempts, now) });
    await a.save();
    log(`gửi lại Telegram cho cảnh báo ${a._id} (lần ${d.attempts}): ${r.status === "sent" ? "thành công" : r.last_error}`);
  }
}

let reminderTimer = null;
export function startAlertJobs() {
  let busy = false; // lượt trước chưa xong (vd đang chờ Telegram hết giới hạn tốc độ) thì bỏ qua lượt này
  reminderTimer = setInterval(async () => {
    if (busy) return;
    busy = true;
    await remindOpenAlerts().catch((err) => log("lỗi nhắc lại cảnh báo:", err.message));
    await retryFailedTelegram().catch((err) => log("lỗi gửi lại Telegram:", err.message));
    busy = false;
  }, 60 * 1000);
  reminderTimer.unref?.();
}
export function stopAlertJobs() {
  clearInterval(reminderTimer);
  reminderTimer = null;
}

// ---- Cảnh báo ----

const ackName = async (a) => {
  const json = a.toJSON();
  if (!a.acknowledged_by) return { ...json, acknowledged_by_name: null };
  const u = await User.findById(a.acknowledged_by);
  return { ...json, acknowledged_by_name: u?.full_name ?? null };
};

export async function listAlerts(user, { place_id, metric, severity, status, from, to, page = 1, limit = 10 } = {}) {
  const ids = await myDeviceIds(user);
  // aggregate không tự đổi chuỗi sang UUID như find() → đổi tay
  const filter = { device_ids: { $in: ids.map((id) => toUuid(id)) } };
  if (place_id) {
    const places = await Place.find({ $or: [{ _id: toUuid(place_id, "place_id") }, { ancestors: toUuid(place_id, "place_id") }] }, { _id: 1 });
    filter.place_id = { $in: places.map((p) => toUuid(p._id)) };
  }
  if (metric) filter.metric = String(metric);
  if (severity) filter.severity = String(severity);
  if (status) filter.status = String(status);
  if (from || to) {
    filter.triggered_at = {};
    if (from) filter.triggered_at.$gte = new Date(from);
    if (to) filter.triggered_at.$lte = new Date(to);
  }
  page = Math.max(1, Number(page) || 1);
  limit = Math.min(100, Math.max(1, Number(limit) || 10));
  // Đang mở lên trước, rồi mới nhất trước
  const [rows, total] = await Promise.all([
    Alert.aggregate([
      { $match: filter },
      { $addFields: { _open: { $cond: [{ $eq: ["$status", "active"] }, 0, 1] } } },
      { $sort: { _open: 1, triggered_at: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      { $project: { _open: 0 } },
    ]),
    Alert.collection.countDocuments(filter),
  ]);
  return { items: rows.map((r) => Alert.hydrate(r).toJSON()), total, page, limit };
}

export async function alertSummary(user) {
  const ids = await myDeviceIds(user);
  const filter = { device_ids: { $in: ids } };
  const [active, unseen, recent] = await Promise.all([
    Alert.countDocuments({ ...filter, status: "active" }),
    Alert.countDocuments({ ...filter, seen: false }),
    Alert.find(filter).sort({ triggered_at: -1 }).limit(5),
  ]);
  return { active, unseen, recent };
}

async function findAlert(id, user) {
  let a = null;
  try {
    a = await Alert.findById(id);
  } catch {
    /* id sai định dạng */
  }
  const ids = new Set((await myDeviceIds(user)).map(String));
  if (!a || !a.device_ids.some((d) => ids.has(String(d)))) throw new HttpError(404, "Không tìm thấy cảnh báo");
  return a;
}

export async function getAlert(id, user) {
  const a = await findAlert(id, user);
  if (!a.seen) {
    a.seen = true;
    await a.save();
  }
  return ackName(a);
}

export async function acknowledgeAlert(id, user) {
  const a = await findAlert(id, user);
  if (a.status !== "active") {
    throw new HttpError(409, a.status === "acknowledged" ? "Cảnh báo đã được xác nhận trước đó" : "Cảnh báo đã đóng", {
      alert: await ackName(a),
    });
  }
  Object.assign(a, { status: "acknowledged", acknowledged_by: user._id, acknowledged_at: new Date(), seen: true });
  await a.save();
  refreshTelegramLater(a);
  emitAlert(a);
  return ackName(a);
}

// Bấm nút "Đã biết" trên Telegram: xác nhận thay cho tài khoản đã liên kết với chat đó
export async function handleTelegramAction(data, chatId) {
  if (!data.startsWith(ACK_PREFIX)) return null;
  const alertId = data.slice(ACK_PREFIX.length);
  const users = await User.find({ telegram_chat_id: chatId, is_deleted: false, is_active: { $ne: false } });
  if (!users.length) return "Chat này chưa liên kết với tài khoản SmartHome nào";
  for (const user of users) {
    try {
      await acknowledgeAlert(alertId, user);
      await writeAudit({ action: "alert.acknowledged", user, details: "Xác nhận cảnh báo qua Telegram" });
      return "Đã xác nhận cảnh báo";
    } catch (err) {
      if (err.status === 409) {
        refreshTelegramLater(await Alert.findById(alertId));
        return err.message;
      }
      if (err.status !== 404) throw err;
    }
  }
  return "Tài khoản của bạn không còn quyền với cảnh báo này";
}
