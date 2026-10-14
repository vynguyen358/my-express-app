import DeviceModel from "../models/DeviceModel.js";
import Device from "../models/Device.js";
import ComponentModel from "../models/ComponentModel.js";
import { HttpError } from "../utils/httpError.js";
import { assertExists } from "../utils/refs.js";

const FIELDS = ["name", "description", "type_id", "url_img", "buttons", "components"];
const pick = (data) =>
  Object.fromEntries(FIELDS.filter((k) => data[k] !== undefined).map((k) => [k, data[k]]));

// Kiểm tra mẫu: type tồn tại, mỗi id linh kiện tồn tại và không trùng
async function validateTemplate({ type_id, components }) {
  if (type_id) await assertExists("types", type_id, "type_id");
  if (components === undefined) return;
  if (!Array.isArray(components)) throw new HttpError(400, "components phải là mảng id model linh kiện");
  const seen = new Set();
  for (const id of components) {
    if (seen.has(String(id))) throw new HttpError(400, "Mẫu không được có 2 component cùng model");
    seen.add(String(id));
    await assertExists("component_models", id, "components");
  }
}

// buttons phải là tên model actuator có trong danh sách component của mẫu
async function validateButtons(buttons, components) {
  if (!buttons) return;
  const ok = await ComponentModel.exists({ _id: { $in: components }, name: buttons, kind: "actuator" });
  if (!ok) throw new HttpError(400, "buttons phải là tên một model actuator có trong components của mẫu");
}

export async function getDeviceModel(id) {
  const dm = await DeviceModel.findById(id);
  if (!dm) throw new HttpError(404, "Không tìm thấy mẫu thiết bị");
  return dm;
}

// Chi tiết mẫu kèm thông tin các loại linh kiện: gom id lại, lấy bằng đúng 1 truy vấn $in (tránh N+1)
export async function getDeviceModelDetail(id) {
  const dm = await getDeviceModel(id);
  const models = await ComponentModel.find({ _id: { $in: dm.components } });
  const byId = new Map(models.map((m) => [String(m._id), m]));
  // Giữ đúng thứ tự khai báo trong mẫu
  const components = dm.components.map((cid) => byId.get(String(cid))).filter(Boolean);
  return { ...dm.toJSON(), components };
}

// JSON cấu hình để nạp mẫu thiết bị lên bo Yolo:Bit, dán vào DEVICES của firmware.
// Khóa ngoài cùng, `id` và `buttons` là chữ gợi ý để developer tự đặt tên / điền id thiết bị / chọn model nút bấm điều khiển;
// `pin` để trống (null) cho developer điền theo cách đấu dây.
const EXPORT_NAME_HINT = "Hãy đặt tên";
const EXPORT_ID_HINT = "Nhập Id thiết bị của bạn";
const EXPORT_BUTTONS_HINT = "Nhập Model bạn cần điều khiển trên mạch";

export async function exportDeviceModel(id) {
  const dm = await getDeviceModel(id);
  // Một truy vấn $in cho tất cả linh kiện
  const models = await ComponentModel.find({ _id: { $in: dm.components } });
  const byId = new Map(models.map((m) => [String(m._id), m]));
  return {
    [EXPORT_NAME_HINT]: {
      id: EXPORT_ID_HINT,
      buttons: EXPORT_BUTTONS_HINT,
      components: dm.components
        .map((cid) => byId.get(String(cid)))
        .filter(Boolean)
        .map((m) => ({ model: m.name, modelId: String(m._id), driver: m.driver, pin: null })),
    },
  };
}

export async function listDeviceModels({ type_id, search }) {
  const filter = {};
  if (type_id) filter.type_id = type_id;
  if (search) {
    filter.name = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  }
  return DeviceModel.find(filter).sort({ name: 1 });
}

export async function createDeviceModel(data) {
  const input = pick(data);
  for (const k of ["name", "type_id"]) {
    if (!input[k]) throw new HttpError(400, `Thiếu trường '${k}'`);
  }
  if (!Array.isArray(input.components) || !input.components.length) {
    throw new HttpError(400, "Mẫu cần ít nhất một component");
  }
  await validateTemplate(input);
  await validateButtons(input.buttons, input.components);
  return DeviceModel.create(input);
}

// Sửa mẫu không ảnh hưởng thiết bị đã nhân bản (đã sao chép component riêng)
export async function updateDeviceModel(id, data) {
  const dm = await getDeviceModel(id);
  const input = pick(data);
  await validateTemplate(input);
  const components = input.components ?? dm.components;
  const buttons = input.buttons !== undefined ? input.buttons : dm.buttons;
  if (input.components !== undefined && !input.components.length) {
    throw new HttpError(400, "Mẫu cần ít nhất một component");
  }
  await validateButtons(buttons, components);
  dm.set(input);
  await dm.save();
  return dm;
}

export async function deleteDeviceModel(id) {
  const dm = await getDeviceModel(id);
  const used = await Device.countDocuments({ device_model_id: dm._id });
  if (used > 0) throw new HttpError(409, `Mẫu đang được dùng bởi ${used} thiết bị`);
  await dm.deleteOne();
}
