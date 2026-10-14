import mongoose from "mongoose";
import { HttpError } from "./httpError.js";

// Chuỗi UUID -> Binary UUID (kiểu lưu trong DB) để query bằng driver gốc
export function toUuid(id, label = "id") {
  try {
    return new mongoose.mongo.UUID(String(id));
  } catch {
    throw new HttpError(400, `${label} không hợp lệ`);
  }
}

// Kiểm tra document tham chiếu có tồn tại, vd assertExists("places", id, "place_id")
export async function assertExists(collection, id, label, extraFilter = {}) {
  const found = await mongoose.connection.db
    .collection(collection)
    .countDocuments({ _id: toUuid(id, label), ...extraFilter }, { limit: 1 });
  if (!found) throw new HttpError(400, `${label} không tồn tại`);
}
