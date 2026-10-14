import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

const { UUID } = mongoose.Schema.Types;

export const COMMAND_SOURCES = ["dashboard", "automation", "schedule", "voice", "button"];

// Nhật ký lệnh gửi xuống thiết bị (collection `commands`), tự xóa sau 90 ngày
const commandSchema = new mongoose.Schema(
  {
    _id: { type: UUID, default: () => randomUUID() },
    device_id: { type: UUID, required: true },
    // Loại linh kiện (actuator) nhận lệnh
    component_model_id: { type: UUID, required: true },
    // Nguồn phát lệnh (button: nút bấm vật lý trên Yolo:Bit)
    source: { type: String, enum: COMMAND_SOURCES, default: "dashboard" },
    payload: {
      mode: { type: String, enum: ["on", "off"], required: true },
      val: { type: Number, required: true },
    },
    // Feed downstream đã publish: <DOWN_USER>/feeds/<deviceId>
    topic: { type: String, required: true },
    // User phát lệnh; null nếu hệ thống tự gửi
    issued_by: { type: UUID, default: null },
    // Quy tắc gây ra lệnh khi source = automation
    rule_id: { type: UUID, default: null },
    sent_at: { type: Date, default: () => new Date(), expires: 90 * 24 * 60 * 60 },
  },
  { collection: "commands", versionKey: false }
);

commandSchema.index({ device_id: 1, component_model_id: 1, sent_at: -1 });
commandSchema.index({ component_model_id: 1, source: 1, sent_at: -1 });

export default mongoose.model("Command", commandSchema);
