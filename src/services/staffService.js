import Device from "../models/Device.js";
import User from "../models/User.js";
import Place from "../models/Place.js";
import Command from "../models/Command.js";
import Schedule from "../models/Schedule.js";
import AlertRule from "../models/AlertRule.js";
import ComponentModel from "../models/ComponentModel.js";
import { HttpError } from "../utils/httpError.js";

// Dữ liệu cho nhân viên (admin, developer): thông tin chủ thiết bị + quy tắc tự động, lịch sử lệnh toàn hệ thống.

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const str = (x) => (x == null ? null : String(x));

async function placePath(placeId) {
  if (!placeId) return null;
  const place = await Place.findById(placeId);
  if (!place) return null;
  const ancestors = place.ancestors?.length ? await Place.find({ _id: { $in: place.ancestors } }) : [];
  const byId = new Map(ancestors.map((p) => [String(p._id), p.name]));
  return [...(place.ancestors ?? []).map((id) => byId.get(String(id))).filter(Boolean), place.name].join(" › ");
}

// GET /devices/:id/owner-info: chủ sở hữu (tên, email, số điện thoại, địa chỉ) và quy tắc tự động liên quan tới thiết bị
export async function getDeviceOwnerInfo(id) {
  const device = await Device.findById(id);
  if (!device) throw new HttpError(404, "Không tìm thấy thiết bị");

  const owner = device.owner_id ? await User.findOne({ _id: device.owner_id }) : null;
  const [rules, schedules, place_path] = await Promise.all([
    AlertRule.find({ $or: [{ device_id: device._id }, { "auto_action.device_id": device._id }] }).sort({ name: 1 }),
    Schedule.find({ device_id: device._id }).sort({ time: 1 }),
    placePath(device.place_id),
  ]);

  // Tên linh kiện và tên thiết bị (quy tắc có thể điều khiển thiết bị khác của cùng chủ)
  const modelIds = new Set();
  const deviceIds = new Set();
  for (const r of rules) {
    modelIds.add(String(r.sensor_model_id));
    deviceIds.add(String(r.device_id));
    if (r.auto_action) {
      modelIds.add(String(r.auto_action.component_model_id));
      deviceIds.add(String(r.auto_action.device_id));
    }
  }
  for (const s of schedules) modelIds.add(String(s.action?.component_model_id));
  const [models, devices] = await Promise.all([
    ComponentModel.find({ _id: { $in: [...modelIds].filter((x) => x !== "undefined") } }),
    Device.find({ _id: { $in: [...deviceIds] } }, { device_name: 1 }),
  ]);
  const modelBy = new Map(models.map((m) => [String(m._id), m]));
  const deviceBy = new Map(devices.map((d) => [String(d._id), d.device_name]));
  const label = (mid) => {
    const m = modelBy.get(String(mid));
    return m ? m.label || m.name : "Linh kiện đã xóa";
  };

  return {
    device_id: String(device._id),
    place_path,
    owner: owner
      ? {
          _id: String(owner._id),
          username: owner.username,
          full_name: owner.full_name,
          email: owner.email ?? null,
          phone: owner.phone ?? null,
          address: owner.address ?? null,
          is_active: owner.is_active !== false,
          deleted: Boolean(owner.is_deleted),
        }
      : null,
    rules: rules.map((r) => ({
      _id: String(r._id),
      name: r.name,
      enabled: r.enabled,
      sensor: label(r.sensor_model_id),
      unit: modelBy.get(String(r.sensor_model_id))?.unit ?? "",
      sensor_device: deviceBy.get(String(r.device_id)) ?? null,
      min: r.min,
      max: r.max,
      severity: r.severity,
      channels: r.channels,
      auto_action: r.auto_action
        ? {
            enabled: r.auto_action.enabled,
            device: deviceBy.get(String(r.auto_action.device_id)) ?? null,
            component: label(r.auto_action.component_model_id),
            on_breach: r.auto_action.on_breach ?? null,
            on_resolve: r.auto_action.on_resolve ?? null,
          }
        : null,
    })),
    schedules: schedules.map((s) => ({
      _id: String(s._id),
      name: s.name,
      enabled: s.enabled,
      time: s.time,
      days: s.days,
      component: label(s.action?.component_model_id),
      action: { mode: s.action?.mode, val: s.action?.val ?? null },
      last_run_at: s.last_run_at,
    })),
  };
}

// GET /admin/commands: lịch sử lệnh của mọi thiết bị đã tạo (mới nhất trước), lọc theo thiết bị / nguồn / thời gian / từ khóa
export async function listAllCommands({ device_id, source, from, to, search = "", page = 1, limit = 20 } = {}) {
  page = Math.max(1, Number(page) || 1);
  limit = Math.min(100, Math.max(1, Number(limit) || 20));
  const filter = {};
  if (device_id) filter.device_id = device_id;
  if (source) filter.source = String(source);
  if (from || to) {
    filter.sent_at = {};
    if (from) filter.sent_at.$gte = new Date(from);
    if (to) filter.sent_at.$lte = new Date(to);
  }
  const needle = String(search).trim();
  if (needle) {
    const re = new RegExp(escapeRe(needle), "i");
    const [devs, users] = await Promise.all([
      Device.find({ device_name: re }, { _id: 1 }),
      User.find({ $or: [{ username: re }, { full_name: re }] }, { _id: 1 }),
    ]);
    filter.$or = [{ device_id: { $in: devs.map((d) => d._id) } }, { issued_by: { $in: users.map((u) => u._id) } }];
  }

  const [rows, total, devices, models] = await Promise.all([
    Command.find(filter).sort({ sent_at: -1 }).skip((page - 1) * limit).limit(limit),
    Command.countDocuments(filter),
    Device.find({}, { device_name: 1, owner_id: 1 }).sort({ device_name: 1 }),
    ComponentModel.find({ kind: "actuator" }, { name: 1, label: 1, unit: 1 }),
  ]);
  const ownerIds = [...new Set([...devices.map((d) => str(d.owner_id)), ...rows.map((c) => str(c.issued_by))].filter(Boolean))];
  const users = await User.find({ _id: { $in: ownerIds } }, { username: 1, full_name: 1 });
  const userBy = new Map(users.map((u) => [String(u._id), u]));
  const deviceBy = new Map(devices.map((d) => [String(d._id), d]));
  const modelBy = new Map(models.map((m) => [String(m._id), m]));

  return {
    items: rows.map((c) => {
      const d = deviceBy.get(String(c.device_id));
      const owner = d?.owner_id ? userBy.get(String(d.owner_id)) : null;
      const by = c.issued_by ? userBy.get(String(c.issued_by)) : null;
      const m = modelBy.get(String(c.component_model_id));
      return {
        _id: String(c._id),
        sent_at: c.sent_at,
        device_id: String(c.device_id),
        device_name: d?.device_name ?? "Thiết bị đã xóa",
        owner_name: owner ? owner.full_name : null,
        component: m ? m.label || m.name : "Linh kiện",
        unit: m?.unit ?? "",
        source: c.source,
        payload: c.payload,
        issued_by: by ? { username: by.username, full_name: by.full_name } : null,
      };
    }),
    total,
    page,
    limit,
    filters: { devices: devices.map((d) => ({ id: String(d._id), name: d.device_name })) },
  };
}
