import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

const { UUID } = mongoose.Schema.Types;

export const ALERT_SEVERITIES = ["warning", "danger"];
export const ALERT_CHANNELS = ["dashboard", "telegram", "lcd"];

// Lệnh gửi tới actuator khi vượt ngưỡng / khi trở lại bình thường
const stepSchema = new mongoose.Schema(
  {
    mode: { type: String, enum: ["on", "off"], required: true },
    val: { type: Number, default: null },
  },
  { _id: false }
);

// Ngưỡng cảnh báo (collection `alert_rules`): số đo của cảm biến `sensor_model_id` trên thiết bị `device_id`
// nằm ngoài [min, max] liên tiếp BREACH_COUNT lần thì sinh cảnh báo và gửi qua `channels`.
// Có thể kèm `auto_action`: điều khiển một actuator (có thể ở thiết bị khác của cùng chủ) khi vượt ngưỡng
// và hoàn tác khi trở lại bình thường.
// Khác với `threshold_rules` (quy tắc NẾU…THÌ theo từng thiết bị, không sinh cảnh báo).
const alertRuleSchema = new mongoose.Schema(
  {
    _id: { type: UUID, default: () => randomUUID() },
    owner_id: { type: UUID, required: true, index: true },
    name: { type: String, required: true, trim: true },
    enabled: { type: Boolean, default: true },
    device_id: { type: UUID, required: true, index: true },
    sensor_model_id: { type: UUID, required: true },
    min: { type: Number, default: null },
    max: { type: Number, default: null },
    severity: { type: String, enum: ALERT_SEVERITIES, default: "warning" },
    channels: { type: [{ type: String, enum: ALERT_CHANNELS }], default: ["dashboard"] },
    auto_action: {
      type: new mongoose.Schema(
        {
          enabled: { type: Boolean, default: true },
          device_id: { type: UUID, required: true },
          component_model_id: { type: UUID, required: true },
          on_breach: { type: stepSchema, required: true },
          on_resolve: { type: stepSchema, default: null },
        },
        { _id: false }
      ),
      default: null,
    },
    // Trạng thái do hệ thống cập nhật
    state: {
      breach_count: { type: Number, default: 0 },
      alert_id: { type: UUID, default: null },
      auto_active: { type: Boolean, default: false },
      last_resolved_at: { type: Date, default: null },
    },
  },
  {
    collection: "alert_rules",
    versionKey: false,
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

alertRuleSchema.index({ device_id: 1, sensor_model_id: 1, enabled: 1 });

export default mongoose.model("AlertRule", alertRuleSchema);
