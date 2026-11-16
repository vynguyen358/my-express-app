import User from "../models/User.js";
import Device from "../models/Device.js";
import Place from "../models/Place.js";
import ComponentModel from "../models/ComponentModel.js";
import Command from "../models/Command.js";
import DataUpstream from "../models/DataUpstream.js";
import Alert from "../models/Alert.js";
import { isOnline, ONLINE_TIMEOUT_MS } from "../utils/online.js";
import { toUuid } from "../utils/refs.js";

// _id trong kết quả aggregate là Binary UUID → chuỗi UUID
const idStr = (x) => (typeof x?.toUUID === "function" ? x.toUUID().toHexString() : String(x));

// Số liệu tổng quan cho trang Admin (toàn hệ thống) / Kỹ thuật viên (chỉ thiết bị mình đã lắp) – GET /admin/overview

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const VN_OFFSET = 7 * HOUR; // giờ Việt Nam để chia mốc giờ / ngày

const hourLabel = (t) => `${String(new Date(t + VN_OFFSET).getUTCHours()).padStart(2, "0")}:00`;

// Đầu ngày (theo giờ VN) cách hôm nay `daysAgo` ngày
function vnDayStart(now, daysAgo = 0) {
  const d = new Date(now + VN_OFFSET);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.getTime() - VN_OFFSET;
}

// Đếm số bản ghi theo từng giờ trong 12 giờ qua
async function perHour(Model, timeField, since, extraMatch = {}) {
  const rows = await Model.aggregate([
    { $match: { ...extraMatch, [timeField]: { $gte: new Date(since) } } },
    { $group: { _id: { $floor: { $divide: [{ $subtract: [`$${timeField}`, new Date(since)] }, HOUR] } }, n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [r._id, r.n]));
}

export async function overview(actor = null, now = Date.now()) {
  const since12h = now - 12 * HOUR;
  const todayStart = vnDayStart(now);
  const weekStart = vnDayStart(now, 6);

  // Kỹ thuật viên: mọi số liệu chỉ tính trên thiết bị do mình lắp đặt
  const technician = actor?.role === "developer";
  const devices = await Device.find(technician ? { installed_by: actor._id } : {});
  const ids = devices.map((d) => d._id);
  const uuids = ids.map((id) => toUuid(id));
  const alertScope = technician ? { $or: [{ device_id: { $in: ids } }, { device_ids: { $in: ids } }] } : {};
  const commandScope = technician ? { device_id: { $in: ids } } : {};

  const [users, places, alertsToday, activeAlerts, commands24h, outByHour, inByHour, weekAlerts, sensorModels] = await Promise.all([
    User.find(technician ? { _id: { $in: devices.map((d) => d.owner_id).filter(Boolean) } } : { is_deleted: false }, { full_name: 1 }),
    Place.find({}, { name: 1 }),
    Alert.countDocuments({ ...alertScope, triggered_at: { $gte: new Date(todayStart) } }),
    Alert.find({ ...alertScope, status: "active" }).sort({ triggered_at: -1 }).limit(20),
    Command.countDocuments({ ...commandScope, sent_at: { $gte: new Date(now - DAY) } }),
    perHour(Command, "sent_at", since12h, technician ? { device_id: { $in: uuids } } : {}),
    perHour(DataUpstream, "ts", since12h, technician ? { "meta.deviceId": { $in: uuids } } : {}),
    Alert.find({ ...alertScope, triggered_at: { $gte: new Date(weekStart) } }, { triggered_at: 1, status: 1 }),
    ComponentModel.find({ kind: "sensor" }),
  ]);

  const userName = new Map(users.map((u) => [String(u._id), u.full_name]));
  const placeName = new Map(places.map((p) => [String(p._id), p.name]));
  const deviceById = new Map(devices.map((d) => [String(d._id), d]));
  const registered = devices.filter((d) => d.owner_id);
  const online = registered.filter((d) => isOnline(d, now));

  // Trung bình số đo mới nhất (trong 1 phút) của cảm biến trên các bo đang online
  const sensorIds = sensorModels.map((m) => toUuid(m._id));
  const latest = await DataUpstream.aggregate([
    { $match: { ts: { $gte: new Date(now - ONLINE_TIMEOUT_MS) }, "meta.componentModelId": { $in: sensorIds }, ...(technician ? { "meta.deviceId": { $in: uuids } } : {}) } },
    { $sort: { ts: -1 } },
    { $group: { _id: { d: "$meta.deviceId", m: "$meta.componentModelId" }, value: { $first: "$value" } } },
  ]);
  const modelBy = new Map(sensorModels.map((m) => [String(m._id), m]));
  const groups = new Map();
  for (const r of latest) {
    const m = modelBy.get(idStr(r._id.m));
    if (!m) continue;
    const g = groups.get(m.metric) ?? { metric: m.metric, label: m.label || m.name, unit: m.unit, total: 0, count: 0 };
    g.total += r.value;
    g.count += 1;
    groups.set(m.metric, g);
  }

  const incidents = [];
  for (const d of registered.filter((x) => !isOnline(x, now))) {
    incidents.push({
      id: String(d._id),
      deviceName: d.device_name,
      ownerName: userName.get(String(d.owner_id)) ?? "Không rõ",
      placeName: placeName.get(String(d.place_id)) || "Chưa có vị trí",
      status: "offline",
      message: d.last_seen ? `Mất kết nối từ ${Math.max(1, Math.floor((now - d.last_seen.getTime()) / 60000))} phút trước` : "Chưa ghi nhận lần kết nối",
      updatedAt: d.last_seen,
    });
  }
  for (const a of activeAlerts) {
    const d = deviceById.get(String(a.device_id));
    incidents.push({
      id: String(a._id),
      deviceName: d?.device_name ?? "—",
      ownerName: userName.get(String(a.owner_id)) ?? "Không rõ",
      placeName: placeName.get(String(a.place_id)) || "Chưa có vị trí",
      status: a.severity === "danger" ? "critical" : "warning",
      message: a.message,
      updatedAt: a.triggered_at,
    });
  }
  incidents.sort((a, b) => new Date(b.updatedAt ?? 0) - new Date(a.updatedAt ?? 0));

  const hours = Array.from({ length: 12 }, (_, i) => i);
  return {
    scope: technician ? "technician" : "system",
    // Kỹ thuật viên: users = số khách hàng có thiết bị do mình lắp
    users: { total: users.length, active: users.length },
    commands24h,
    devices: {
      total: devices.length,
      online: online.length,
      offline: registered.length - online.length,
      unregistered: devices.length - registered.length,
    },
    sensors: [...groups.values()].map(({ total, count, ...g }) => ({ ...g, average: Math.round((total / count) * 10) / 10, count })),
    alertsToday,
    // Sức khỏe máy chủ là thông tin hệ thống: chỉ admin
    server: technician ? null : {
      healthy: true,
      // Backend chưa đo độ trễ / lỗi từng lệnh (bo không xác nhận riêng từng lệnh)
      avgLatencyMs: null,
      deviceAvailabilityPercent: registered.length ? Math.round((online.length / registered.length) * 1000) / 10 : null,
      commandFailurePercent: null,
      commandCount24h: commands24h,
      failedCommandCount24h: 0,
    },
    incidents: incidents.slice(0, 8),
    traffic: hours.map((i) => ({
      label: hourLabel(since12h + i * HOUR),
      mqttOut: outByHour.get(i) ?? 0,
      mqttIn: inByHour.get(i) ?? 0,
      httpRequests: 0,
    })),
    latencyHistory: hours.map((i) => ({ label: hourLabel(since12h + i * HOUR), latencyMs: null, commands: outByHour.get(i) ?? 0 })),
    incidentHistory: Array.from({ length: 7 }, (_, i) => {
      const start = vnDayStart(now, 6 - i);
      const end = start + DAY;
      const list = weekAlerts.filter((a) => a.triggered_at.getTime() >= start && a.triggered_at.getTime() < end);
      const d = new Date(start + VN_OFFSET);
      return {
        label: `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
        total: list.length,
        active: list.filter((a) => a.status === "active").length,
      };
    }),
  };
}
