import ComponentModel from "../models/ComponentModel.js";
import DeviceModel from "../models/DeviceModel.js";
import { HttpError } from "../utils/httpError.js";

const FIELDS = ["name", "label", "description", "driver", "kind", "metric", "unit", "range", "min_start", "type"];
const pick = (data) => Object.fromEntries(FIELDS.filter((k) => data[k] !== undefined).map((k) => [k, data[k]]));

export async function getModel(id) {
  const model = await ComponentModel.findById(id);
  if (!model) throw new HttpError(404, "Không tìm thấy model");
  return model;
}

export async function listModels({ kind, metric, search }) {
  const filter = {};
  if (kind) filter.kind = String(kind);
  if (metric) filter.metric = String(metric);
  if (search) {
    const re = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: re }, { label: re }];
  }
  return ComponentModel.find(filter).sort({ kind: 1, name: 1 });
}

export const createModel = (data) => ComponentModel.create(pick(data));

export async function updateModel(id, data) {
  const model = await getModel(id);
  model.set(pick(data));
  await model.save();
  return model;
}

export async function deleteModel(id) {
  const model = await getModel(id);
  // Không xóa khi đã có mẫu thiết bị dùng loại linh kiện này
  const used = await DeviceModel.countDocuments({ components: model._id });
  if (used > 0) throw new HttpError(409, `Model đang được dùng bởi ${used} mẫu thiết bị`);
  await model.deleteOne();
}
