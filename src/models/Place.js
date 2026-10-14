import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

const { UUID } = mongoose.Schema.Types;

export const PLACE_TYPES = ["home", "floor", "room", "zone"];

// Loại cha hợp lệ của từng cấp: nhà → tầng → phòng → khu vực
export const PARENT_TYPES = {
  home: [],
  floor: ["home"],
  room: ["home", "floor"],
  zone: ["room"],
};

// Cây vị trí (collection `places`)
const placeSchema = new mongoose.Schema(
  {
    _id: { type: UUID, default: () => randomUUID() },
    // Người quản lý vị trí
    user_id: { type: UUID, default: null, index: true },
    // Place cha trực tiếp; null = gốc (nhà)
    parent_id: { type: UUID, default: null },
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: PLACE_TYPES, required: true },
    // Đường đi từ gốc → cha; lấy cả cây con bằng 1 truy vấn find({ ancestors: id })
    ancestors: { type: [UUID], default: [], index: true },
    url_img: { type: String, default: null },
    order: { type: Number, default: 0 },
  },
  { collection: "places", versionKey: false }
);

placeSchema.index({ parent_id: 1, order: 1 });

export default mongoose.model("Place", placeSchema);
