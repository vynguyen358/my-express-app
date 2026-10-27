import { randomInt } from "node:crypto";
import Device from "../models/Device.js";
import DeviceModel from "../models/DeviceModel.js";
import ComponentModel from "../models/ComponentModel.js";
import { HttpError } from "../utils/httpError.js";
import Place from "../models/Place.js";
import { assertExists } from "../utils/refs.js";
import { isOnline } from "../utils/online.js";
import { clearAutomation } from "./automationService.js";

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
}) {
  page = Math.max(1, Number(page) || 1);
  limit = Math.min(100, Math.max(1, Number(limit) || 20));
  const filter = {};
  if (device_model_id) filter.device_model_id = device_model_id;
  if (type_id) filter.type_id = type_id;
  if (place_id) filter.place_id = place_id;
  if (owner_id) filter.owner_id = owner_id;
  if (registered !== undefined) filter.owner_id = registered === "true" ? { $ne: null } : null;
  if (status !== undefined) filter.status = Number(status);
  if (mode) filter.mode = String(mode);
  if (search) {
    filter.device_name = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  }
  const [items, total] = await Promise.all([
    Device.find(filter)
      .sort({ created_at: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Device.countDocuments(filter),
  ]);
  return { items, total, page, limit };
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
  const privileged = actor.role === "admin" || actor.role === "developer";
  if (!privileged && String(device.owner_id) !== String(actor._id)) {
    throw new HttpError(403, "Chỉ chủ sở hữu mới được gỡ đăng ký");
  }
  if (!device.registration_code) throw new HttpError(400, "Thiết bị cũ không có mã đăng ký nên không gỡ được");
  if (!device.owner_id) throw new HttpError(400, "Thiết bị chưa được đăng ký");
  device.set({ owner_id: null, place_id: null, shared_with: [], registered_at: null, mode: "custom" });
  await device.save();
  // Chủ mới không thừa hưởng quy tắc / lịch hẹn của chủ cũ
  await clearAutomation(device._id);
  return device.toJSON({ transform: (_d, ret) => { delete ret.registration_code; return ret; } });
}
