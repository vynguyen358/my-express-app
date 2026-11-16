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
  const installer = device.installed_by ? await User.findOne({ _id: device.installed_by }, { full_name: 1, username: 1 }) : null;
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
    installed: device.installed_by
      ? { by: installer ? `${installer.full_name} (@${installer.username})` : "Kỹ thuật viên đã xóa", at: device.installed_at }
      : null,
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
export async function listAllCommands({ device_id, source, from, to, search = "", page = 1, limit = 20 } = {}, actor = null) {
  page = Math.max(1, Number(page) || 1);
  limit = Math.min(100, Math.max(1, Number(limit) || 20));
  const filter = {};
  const and = [];
  // Kỹ thuật viên: chỉ thiết bị do mình lắp đặt
  const scope = actor?.role === "developer" ? { installed_by: actor._id } : {};
  if (actor?.role === "developer") and.push({ device_id: { $in: await Device.distinct("_id", scope) } });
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
  if (and.length) filter.$and = and;

  const [rows, total, devices, models] = await Promise.all([
    Command.find(filter).sort({ sent_at: -1 }).skip((page - 1) * limit).limit(limit),
    Command.countDocuments(filter),
    Device.find(scope, { device_name: 1, owner_id: 1 }).sort({ device_name: 1 }),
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

// ---------------------------------------------------------------- Lắp đặt (kỹ thuật viên, admin)

const normalizeCode = (code) => String(code ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");

// GET /admin/customers: tài khoản khách hàng (role user).
// Kỹ thuật viên không tìm kiếm thì chỉ thấy khách mình đã lắp thiết bị; có từ khóa thì tìm mọi khách (để lắp cho khách mới).
export async function listCustomers({ search = "" } = {}, actor) {
  const technician = actor.role === "developer";
  const needle = String(search).trim();
  const filter = { role: "user", is_deleted: false };
  if (needle) {
    const re = new RegExp(escapeRe(needle), "i");
    filter.$or = [{ username: re }, { full_name: re }, { email: re }, { phone: re }, { address: re }];
  } else if (technician) {
    const ids = await Device.distinct("owner_id", { installed_by: actor._id, owner_id: { $ne: null } });
    filter._id = { $in: ids };
  }
  const users = await User.find(filter).sort({ full_name: 1 }).limit(50);
  const ids = users.map((u) => u._id);
  const devices = await Device.find({ owner_id: { $in: ids } }, { owner_id: 1, installed_by: 1 });
  const total = new Map();
  const mine = new Map();
  for (const d of devices) {
    const k = String(d.owner_id);
    total.set(k, (total.get(k) ?? 0) + 1);
    if (String(d.installed_by) === String(actor._id)) mine.set(k, (mine.get(k) ?? 0) + 1);
  }
  return {
    items: users.map((u) => ({
      _id: String(u._id),
      username: u.username,
      full_name: u.full_name,
      email: u.email ?? null,
      phone: u.phone ?? null,
      address: u.address ?? null,
      is_active: u.is_active !== false,
      device_count: total.get(String(u._id)) ?? 0,
      installed_by_me: mine.get(String(u._id)) ?? 0,
    })),
  };
}

async function getCustomer(id) {
  const customer = await User.findOne({ _id: id, is_deleted: false });
  if (!customer || customer.role !== "user") throw new HttpError(404, "Không tìm thấy khách hàng");
  return customer;
}

// GET /admin/customers/:id/places: các vị trí (nhà, tầng, phòng, khu vực) của khách, kèm đường dẫn đầy đủ
export async function listCustomerPlaces(customerId) {
  const customer = await getCustomer(customerId);
  const places = await Place.find({ user_id: customer._id }).sort({ order: 1, name: 1 });
  const byId = new Map(places.map((p) => [String(p._id), p]));
  const pathOf = (p) => [...p.ancestors.map((a) => byId.get(String(a))?.name).filter(Boolean), p.name].join(" › ");
  return places
    .map((p) => ({ _id: String(p._id), name: p.name, type: p.type, path: pathOf(p) }))
    .sort((a, b) => a.path.localeCompare(b.path, "vi"));
}

// POST /devices/install: lắp thiết bị (mã in trên bo) cho khách tại một vị trí có sẵn, hoặc tạo phòng mới trong nhà của khách
export async function installDevice(actor, { registration_code, customer_id, place_id, new_room_name, device_name }) {
  const code = normalizeCode(registration_code);
  const fields = {};
  if (!code) fields.registration_code = "Nhập mã in trên bo";
  if (!customer_id) fields.customer_id = "Chọn khách hàng";
  if (!place_id && !String(new_room_name ?? "").trim()) fields.place_id = "Chọn vị trí hoặc nhập tên phòng mới";
  if (Object.keys(fields).length) throw new HttpError(400, "Thông tin lắp đặt chưa đủ", { fields });

  const customer = await getCustomer(customer_id);
  if (customer.is_active === false) throw new HttpError(400, "Tài khoản khách đang bị khóa", { fields: { customer_id: "Tài khoản bị khóa" } });

  const device = await Device.findOne({ registration_code: code });
  if (!device) throw new HttpError(404, "Mã đăng ký không đúng", { fields: { registration_code: "Không tìm thấy mã này" } });
  if (device.owner_id) throw new HttpError(409, "Thiết bị đã được lắp cho khách khác", { fields: { registration_code: "Đã được sử dụng" } });

  let place;
  if (place_id) {
    place = await Place.findById(place_id);
    if (!place || String(place.user_id) !== String(customer._id))
      throw new HttpError(400, "Vị trí không thuộc khách hàng này", { fields: { place_id: "Không hợp lệ" } });
  } else {
    // Phòng mới nằm trong nhà đầu tiên của khách; khách chưa có nhà thì tạo "Nhà của <tên>"
    let home = await Place.findOne({ user_id: customer._id, type: "home" }).sort({ order: 1 });
    if (!home) home = await Place.create({ user_id: customer._id, name: `Nhà của ${customer.full_name}`, type: "home", ancestors: [] });
    const count = await Place.countDocuments({ parent_id: home._id });
    place = await Place.create({
      user_id: customer._id,
      parent_id: home._id,
      name: String(new_room_name).trim(),
      type: "room",
      ancestors: [home._id],
      order: count,
    });
  }

  const now = new Date();
  const $set = { owner_id: customer._id, place_id: place._id, registered_at: now, installed_by: actor._id, installed_at: now };
  if (String(device_name ?? "").trim()) $set.device_name = String(device_name).trim();
  // Cập nhật nguyên tử: chỉ thành công nếu thiết bị vẫn chưa có chủ
  const updated = await Device.findOneAndUpdate({ _id: device._id, owner_id: null }, { $set }, { returnDocument: "after", runValidators: true });
  if (!updated) throw new HttpError(409, "Thiết bị vừa được lắp cho khách khác", { fields: { registration_code: "Đã được sử dụng" } });
  return { ...updated.toJSON(), owner_name: customer.full_name, place_path: await placePath(place._id) };
}
