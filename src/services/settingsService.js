import SystemSetting from "../models/SystemSetting.js";
import ComponentModel from "../models/ComponentModel.js";
import { ALERT_CHANNELS } from "../models/AlertRule.js";
import { HttpError } from "../utils/httpError.js";
import { setOnlineTimeoutSeconds } from "../utils/online.js";

// Cấu hình hệ thống: đọc một lần rồi giữ trong bộ nhớ, sửa qua PATCH /admin/settings

const RANGES = {
  offline_after_seconds: [30, 3600],
  alert_cooldown_minutes: [1, 1440],
  remind_after_minutes: [1, 1440],
  audit_retention_days: [30, 3650],
};

let cached = null;

const plain = (doc) => {
  const o = doc.toObject();
  return { ...o, alert_rules: (o.alert_rules ?? []).map((r) => ({ ...r, channels: [...r.channels] })) };
};

export async function getSettings() {
  if (cached) return cached;
  const doc = (await SystemSetting.findById("system")) ?? (await SystemSetting.create({ _id: "system" }));
  cached = plain(doc);
  setOnlineTimeoutSeconds(cached.offline_after_seconds);
  return cached;
}

// Loại cảm biến có trong hệ thống (mỗi metric một dòng) để web dựng bảng ngưỡng chung
async function sensorMetrics() {
  const models = await ComponentModel.find({ kind: "sensor" }).sort({ name: 1 });
  const by = new Map();
  for (const m of models) if (!by.has(m.metric)) by.set(m.metric, { metric: m.metric, label: m.label || m.name, unit: m.unit, range: m.range });
  return [...by.values()];
}

export async function readSettings() {
  return { ...(await getSettings()), metrics: await sensorMetrics() };
}

const numOrNull = (v) => (v === undefined || v === null || v === "" ? null : Number(v));

export async function updateSettings(input) {
  const current = await getSettings();
  const fields = {};
  const values = {};
  for (const [key, [lo, hi]] of Object.entries(RANGES)) {
    const v = input[key] === undefined ? current[key] : Number(input[key]);
    if (!Number.isInteger(v) || v < lo || v > hi) fields[key] = `Nhập số nguyên từ ${lo} đến ${hi}`;
    values[key] = v;
  }

  const metrics = new Map((await sensorMetrics()).map((m) => [m.metric, m]));
  const rules = [];
  const seen = new Set();
  for (const r of Array.isArray(input.alert_rules) ? input.alert_rules : current.alert_rules) {
    const m = metrics.get(r.metric);
    if (!m || seen.has(r.metric)) {
      fields.alert_rules = "Loại cảm biến không hợp lệ hoặc bị lặp";
      continue;
    }
    seen.add(r.metric);
    const min = numOrNull(r.min);
    const max = numOrNull(r.max);
    const channels = [...new Set(Array.isArray(r.channels) ? r.channels : [])];
    // Không nhập ngưỡng nào = không cảnh báo chung cho loại cảm biến này
    if (min === null && max === null) {
      rules.push({ metric: r.metric, min: null, max: null, severity: r.severity === "danger" ? "danger" : "warning", channels: channels.length ? channels : ["dashboard"] });
      continue;
    }
    if ((min !== null && !Number.isFinite(min)) || (max !== null && !Number.isFinite(max))) fields.alert_rules = `${m.label}: ngưỡng phải là số`;
    else if ((min !== null && (min < m.range.min || min > m.range.max)) || (max !== null && (max < m.range.min || max > m.range.max)))
      fields.alert_rules = `${m.label}: ngưỡng phải trong khoảng ${m.range.min} đến ${m.range.max}`;
    else if (min !== null && max !== null && min >= max) fields.alert_rules = `${m.label}: ngưỡng dưới phải nhỏ hơn ngưỡng trên`;
    if (!channels.length || channels.some((c) => !ALERT_CHANNELS.includes(c))) fields.alert_rules = `${m.label}: chọn ít nhất một kênh hợp lệ`;
    rules.push({ metric: r.metric, min, max, severity: r.severity === "danger" ? "danger" : "warning", channels });
  }
  if (Object.keys(fields).length) throw new HttpError(400, "Cấu hình chưa hợp lệ", { fields });

  const doc = await SystemSetting.findByIdAndUpdate(
    "system",
    { $set: { ...values, alert_rules: rules } },
    { upsert: true, returnDocument: "after", runValidators: true }
  );
  const before = current;
  cached = plain(doc);
  setOnlineTimeoutSeconds(cached.offline_after_seconds);
  return {
    settings: { ...cached, metrics: [...metrics.values()] },
    summary: `offline ${before.offline_after_seconds}→${cached.offline_after_seconds}s, cooldown ${before.alert_cooldown_minutes}→${cached.alert_cooldown_minutes} phút, nhắc lại ${before.remind_after_minutes}→${cached.remind_after_minutes} phút, lưu nhật ký ${before.audit_retention_days}→${cached.audit_retention_days} ngày, ${cached.alert_rules.filter((r) => r.min !== null || r.max !== null).length} ngưỡng chung`,
  };
}
