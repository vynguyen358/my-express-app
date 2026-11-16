import { randomInt } from "node:crypto";
import Device from "../models/Device.js";
import DeviceModel from "../models/DeviceModel.js";
import ComponentModel from "../models/ComponentModel.js";
import { HttpError } from "../utils/httpError.js";
import Place from "../models/Place.js";
import { assertExists } from "../utils/refs.js";
import { isOnline, ONLINE_TIMEOUT_MS } from "../utils/online.js";
import User from "../models/User.js";
import DeviceType from "../models/DeviceType.js";
import { clearAutomation } from "./automationService.js";
import { technicianCanSee, technicianFilter } from "../utils/deviceAccess.js";

// status / last_seen / offline_alert_id do hệ thống cập nhật, không sửa qua API
const FIELDS = [
  "device_name",
  "type_id",
  "place_id",
  "owner_id",
  "shared_with",
  "url_img",
  "mode",
  "order",
  "buttons",
];
const pick = (data) =>
  Object.fromEntries(FIELDS.filter((k) => data[k] !== undefined).map((k) => [k, data[k]]));

const MAX_QUANTITY = 50;
// Bỏ các ký tự dễ nhầm (0/O, 1/I)
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;

const generateCode = () =>
  Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

// Người dùng có thể gõ "abcd-2345" -> "ABCD2345"
const normalizeCode = (code) => String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

async function validateRefs(data) {
  if (data.type_id) await assertExists("types", data.type_id, "type_id");
  if (data.place_id) await assertExists("places", data.place_id, "place_id");
  if (data.owner_id) await assertExists("users", data.owner_id, "owner_id", { is_deleted: false });
  if (data.shared_with !== undefined) {
    if (!Array.isArray(data.shared_with)) throw new HttpError(400, "shared_with phải là mảng");
    for (const uid of data.shared_with) {
      await assertExists("users", uid, "shared_with", { is_deleted: false });
    }
  }
  if (data.buttons) {
    if (!(await ComponentModel.exists({ name: data.buttons, kind: "actuator" }))) {
      throw new HttpError(400, "buttons phải là tên một model actuator");
    }
  }
}

export async function getDevice(id) {
  const device = await Device.findById(id);
  if (!device) throw new HttpError(404, "Không tìm thấy thiết bị");
  return device;
}

// Chi tiết thiết bị kèm các loại linh kiện (lấy từ mẫu mà thiết bị được nhân bản)
export async function getDeviceDetail(id) {
  const device = await getDevice(id);
  const template = device.device_model_id ? await DeviceModel.findById(device.device_model_id) : null;
  const components = template
    ? await ComponentModel.find({ _id: { $in: template.components } }).sort({ kind: 1, name: 1 })
    : [];
  return { ...device.toJSON(), components };
}

// Kỹ thuật viên chỉ thấy vị trí của các thiết bị mình lắp (và các vị trí cha của chúng) trong bộ lọc
async function visiblePlaces(places, actor) {
  if (actor?.role !== "developer") return places;
  const ids = await Device.distinct("place_id", { installed_by: actor._id, place_id: { $ne: null } });
  const keep = new Set(ids.map(String));
  for (const p of places) if (keep.has(String(p._id))) p.ancestors.forEach((a) => keep.add(String(a)));
  return places.filter((p) => keep.has(String(p._id)));
}

export async function listDevices({
  page = 1,
  limit = 20,
  device_model_id,
  type_id,
  place_id,
  owner_id,
  registered,
  status,
  mode,
  search,
}, actor = null) {
  page = Math.max(1, Number(page) || 1);
  limit = Math.min(100, Math.max(1, Number(limit) || 20));
  const and = [];
  if (actor?.role === "developer") and.push(technicianFilter(actor));
  if (device_model_id) and.push({ device_model_id });
  if (type_id) and.push({ type_id });
  if (place_id) {
    // gồm cả vị trí con
    const places = await Place.find({ $or: [{ _id: place_id }, { ancestors: place_id }] }, { _id: 1 });
    and.push({ place_id: { $in: places.map((p) => p._id) } });
  }
  if (owner_id) and.push({ owner_id });
  if (registered === "true" || registered === "false") and.push({ owner_id: registered === "true" ? { $ne: null } : null });
  // status: số (0/1/2, như cũ) hoặc online / offline / unregistered (tính theo last_seen như /devices/mine)
  if (status !== undefined && status !== "") {
    const cutoff = new Date(Date.now() - ONLINE_TIMEOUT_MS);
    if (status === "online") and.push({ owner_id: { $ne: null }, last_seen: { $gte: cutoff } });
    else if (status === "offline") and.push({ owner_id: { $ne: null }, $or: [{ last_seen: null }, { last_seen: { $lt: cutoff } }] });
    else if (status === "unregistered") and.push({ owner_id: null });
    else if (Number.isInteger(Number(status))) and.push({ status: Number(status) });
    else throw new HttpError(400, "status phải là online, offline, unregistered hoặc 0/1/2");
  }
  if (mode) and.push({ mode: String(mode) });
  if (search) {
    // tìm theo tên thiết bị, mã đăng ký hoặc tên / username của chủ sở hữu
    const re = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const owners = await User.find({ $or: [{ full_name: re }, { username: re }] }, { _id: 1 });
    and.push({ $or: [{ device_name: re }, { registration_code: re }, { owner_id: { $in: owners.map((u) => u._id) } }] });
  }
  const filter = and.length ? { $and: and } : {};
  const [rows, total, types, places] = await Promise.all([
    Device.find(filter)
      .sort({ created_at: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Device.countDocuments(filter),
    DeviceType.find({}, { name: 1 }).sort({ name: 1 }),
    Place.find({}, { name: 1, ancestors: 1 }),
  ]);

  // Thông tin hiển thị kèm theo: chủ sở hữu, đường dẫn vị trí, tên mẫu / loại, online
  const [owners, models] = await Promise.all([
    User.find({ _id: { $in: rows.flatMap((d) => [d.owner_id, d.installed_by]).filter(Boolean) } }, { full_name: 1, username: 1 }),
    DeviceModel.find({ _id: { $in: rows.map((d) => d.device_model_id).filter(Boolean) } }, { name: 1 }),
  ]);
  const ownerBy = new Map(owners.map((u) => [String(u._id), u]));
  const modelBy = new Map(models.map((m) => [String(m._id), m.name]));
  const typeBy = new Map(types.map((t) => [String(t._id), t.name]));
  const placeBy = new Map(places.map((p) => [String(p._id), p]));
  const pathOf = (id) => {
    const p = placeBy.get(String(id));
    if (!p) return null;
    return [...p.ancestors.map((a) => placeBy.get(String(a))?.name).filter(Boolean), p.name].join(" › ");
  };
  const now = Date.now();
  const items = rows.map((d) => {
    const owner = ownerBy.get(String(d.owner_id));
    return {
      ...d.toJSON(),
      online: isOnline(d, now),
      owner_name: owner?.full_name ?? null,
      owner_username: owner?.username ?? null,
      installed_by_name: d.installed_by ? ownerBy.get(String(d.installed_by))?.full_name ?? "Kỹ thuật viên" : null,
      place_path: d.place_id ? pathOf(d.place_id) : null,
      model_name: modelBy.get(String(d.device_model_id)) ?? null,
      type_name: typeBy.get(String(d.type_id)) ?? null,
    };
  });
  return {
    items,
    total,
    page,
    limit,
    filters: {
      types: types.map((t) => ({ id: String(t._id), name: t.name })),
      places: (await visiblePlaces(places, actor)).map((p) => ({ id: String(p._id), name: pathOf(p._id) })),
    },
  };
}

// Nhân bản `quantity` thiết bị từ một mẫu; mỗi bản có mã đăng ký riêng, linh kiện lấy theo mẫu
export async function createDevices({ device_model_id, quantity = 1, owner_id, place_id }) {
  if (!device_model_id) throw new HttpError(400, "Thiếu trường 'device_model_id'");
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QUANTITY) {
    throw new HttpError(400, `quantity phải là số nguyên từ 1 đến ${MAX_QUANTITY}`);
  }
  const template = await DeviceModel.findById(device_model_id);
  if (!template) throw new HttpError(400, "device_model_id không tồn tại");
  await validateRefs({ owner_id, place_id });

  const created = [];
  for (let i = 0; i < qty; i++) {
    const device = await createOneDevice(template, { owner_id, place_id });
    created.push(device);
  }
  return created;
}

async function createOneDevice(template, { owner_id, place_id }) {
  // Mã ngẫu nhiên hiếm khi trùng; trùng thì thử lại
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await Device.create({
        device_model_id: template._id,
        type_id: template.type_id,
        device_name: template.name, // luôn lấy tên của mẫu
        url_img: template.url_img,
        buttons: template.buttons,
        owner_id: owner_id ?? null,
        place_id: place_id ?? null,
        registered_at: owner_id ? new Date() : null,
        registration_code: generateCode(),
      });
    } catch (err) {
      if (err.code !== 11000 || !err.keyPattern?.registration_code) throw err;
    }
  }
  throw new HttpError(500, "Không tạo được mã đăng ký, thử lại sau");
}

export async function updateDevice(id, data) {
  const device = await getDevice(id);
  const input = pick(data);
  await validateRefs(input);
  device.set(input);
  await device.save();
  return device;
}

export async function deleteDevice(id) {
  const device = await getDevice(id);
  await device.deleteOne();
  await clearAutomation(device._id);
}

// ---- Phía người dùng ----

// User nhập mã in trên bo + chọn phòng để nhận thiết bị
export async function registerDevice(user, { registration_code, place_id, device_name }) {
  const code = normalizeCode(registration_code);
  if (!code) throw new HttpError(400, "Thiếu mã đăng ký");
  if (!place_id) throw new HttpError(400, "Thiếu place_id");
  const place = await Place.findById(place_id);
  if (!place) throw new HttpError(400, "place_id không tồn tại");
  if (user.role !== "admin" && String(place.user_id) !== String(user._id)) {
    throw new HttpError(403, "Phòng không thuộc về bạn");
  }

  const $set = { owner_id: user._id, place_id, registered_at: new Date() };
  if (device_name) $set.device_name = device_name;
  // Cập nhật nguyên tử: chỉ thành công nếu thiết bị chưa có chủ
  const device = await Device.findOneAndUpdate(
    { registration_code: code, owner_id: null },
    { $set },
    { returnDocument: "after", runValidators: true }
  ).select("-registration_code");
  if (!device) {
    const exists = await Device.exists({ registration_code: code });
    throw exists ? new HttpError(409, "Thiết bị đã được đăng ký") : new HttpError(404, "Mã đăng ký không đúng");
  }
  return device;
}

// Thiết bị user sở hữu hoặc được chia sẻ
export async function listMyDevices(user) {
  const devices = await Device.find({ $or: [{ owner_id: user._id }, { shared_with: user._id }] })
    .select("-registration_code")
    .sort({ place_id: 1, order: 1 });
  // online tính lúc đọc: có tin trong vòng 1 phút
  return devices.map((d) => ({ ...d.toJSON(), online: isOnline(d) }));
}

// Gỡ đăng ký: thiết bị về trạng thái chưa có chủ, mã cũ dùng lại được
export async function unregisterDevice(id, actor) {
  const device = await getDevice(id);
  const privileged = actor.role === "admin" || (actor.role === "developer" && technicianCanSee(device, actor));
  if (!privileged && String(device.owner_id) !== String(actor._id)) {
    throw new HttpError(403, actor.role === "developer" ? "Chỉ thu hồi được thiết bị do bạn lắp đặt" : "Chỉ chủ sở hữu mới được gỡ đăng ký");
  }
  if (!device.registration_code) throw new HttpError(400, "Thiết bị cũ không có mã đăng ký nên không gỡ được");
  if (!device.owner_id) throw new HttpError(400, "Thiết bị chưa được đăng ký");
  device.set({ owner_id: null, place_id: null, shared_with: [], registered_at: null, installed_by: null, installed_at: null, mode: "custom" });
  await device.save();
  // Chủ mới không thừa hưởng quy tắc / lịch hẹn của chủ cũ
  await clearAutomation(device._id);
  return device.toJSON({ transform: (_d, ret) => { delete ret.registration_code; return ret; } });
}
