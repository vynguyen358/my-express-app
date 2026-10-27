import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

const { UUID } = mongoose.Schema.Types;

export const RULE_OPERATORS = [">", ">=", "<", "<="];

// Hành động gửi xuống bo khi quy tắc / lịch hẹn kích hoạt (giống body của POST /devices/{id}/commands)
export const actionSchema = new mongoose.Schema(
  {
    component_model_id: { type: UUID, required: true },
    mode: { type: String, enum: ["on", "off"], required: true },
    val: { type: Number, default: null },
  },
  { _id: false }
);

// Quy tắc tự động theo ngưỡng (collection `threshold_rules`):
// khi số đo của cảm biến `sensor_model_id` thỏa `operator threshold` thì gửi `action` tới actuator cùng thiết bị.
// Chỉ kích hoạt lúc điều kiện chuyển từ sai sang đúng (không gửi lặp mỗi lần bo gửi số đo).
const thresholdRuleSchema = new mongoose.Schema(
  {
    _id: { type: UUID, default: () => randomUUID() },
    device_id: { type: UUID, required: true, index: true },
    name: { type: String, required: true, trim: true },
    enabled: { type: Boolean, default: true },
    sensor_model_id: { type: UUID, required: true },
    operator: { type: String, enum: RULE_OPERATORS, required: true },
    threshold: { type: Number, required: true },
    action: { type: actionSchema, required: true },
    // Thời gian tối thiểu giữa hai lần kích hoạt, chống bật/tắt liên tục khi số đo dao động quanh ngưỡng
    cooldown_seconds: { type: Number, default: 60, min: 0 },
    // Điều kiện có đúng ở lần đo trước không (hệ thống tự cập nhật)
    last_state: { type: Boolean, default: false },
    last_triggered_at: { type: Date, default: null },
    created_by: { type: UUID, default: null },
  },
  {
    collection: "threshold_rules",
    versionKey: false,
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

thresholdRuleSchema.index({ device_id: 1, sensor_model_id: 1, enabled: 1 });

export default mongoose.model("ThresholdRule", thresholdRuleSchema);
