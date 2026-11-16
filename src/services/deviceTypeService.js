import mongoose from "mongoose";
import DeviceType from "../models/DeviceType.js";
import DeviceModel from "../models/DeviceModel.js";
import { HttpError } from "../utils/httpError.js";

const FIELDS = ["name", "url_img"];
const pick = (data) =>
  Object.fromEntries(FIELDS.filter((k) => data[k] !== undefined).map((k) => [k, data[k]]));

export async function getType(id) {
  const type = await DeviceType.findById(id);
  if (!type) throw new HttpError(404, "Không tìm thấy loại thiết bị");
  return type;
}

export async function listTypes({ search }) {
  const filter = {};
  if (search) {
    filter.name = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  }
  return DeviceType.find(filter).sort({ name: 1 });
}

export const createType = (data) => DeviceType.create(pick(data));

export async function updateType(id, data) {
  const type = await getType(id);
  type.set(pick(data));
  await type.save();
  return type;
}

export async function deleteType(id) {
  const type = await getType(id);
  // Không xóa khi đã có thiết bị thuộc loại này
  const used = await mongoose.connection.db
    .collection("devices")
    .countDocuments({ type_id: new mongoose.mongo.UUID(String(type._id)) });
  if (used > 0) throw new HttpError(409, `Loại thiết bị đang được dùng bởi ${used} thiết bị`);
  // Không xóa khi còn mẫu thiết bị thuộc loại này (tránh mẫu mồ côi)
  const models = await DeviceModel.countDocuments({ type_id: type._id });
  if (models > 0) throw new HttpError(409, `Loại thiết bị đang được dùng bởi ${models} mẫu thiết bị`);
  await type.deleteOne();
}
