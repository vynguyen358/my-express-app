import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

const { UUID } = mongoose.Schema.Types;

// Mẫu thiết bị (collection `device_models`): thiết kế một lần, nhân bản thành nhiều thiết bị
const deviceModelSchema = new mongoose.Schema(
  {
    _id: { type: UUID, default: () => randomUUID() },
    name: { type: String, required: true, unique: true, trim: true },
    description: { type: String, default: "", trim: true },
    type_id: { type: UUID, required: true, index: true },
    url_img: { type: String, default: null },
    // Tên model actuator mà nút A/B trên bo điều khiển; null = tắt nút
    buttons: { type: String, default: null },
    // Id các loại linh kiện (collection `models`); nhân bản thiết bị thì mỗi id sinh một component
    components: { type: [UUID], default: [] },
  },
  {
    collection: "device_models",
    versionKey: false,
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

export default mongoose.model("DeviceModel", deviceModelSchema);
