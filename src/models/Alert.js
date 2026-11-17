import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { ALERT_CHANNELS, ALERT_SEVERITIES } from "./AlertRule.js";

const { UUID } = mongoose.Schema.Types;

export const ALERT_STATUSES = ["active", "acknowledged", "resolved"];
export const DELIVERY_STATUSES = ["sent", "failed", "skipped"];

// Kết quả gửi thông báo qua từng kênh
const deliverySchema = new mongoose.Schema(
  {
    channel: { type: String, enum: ALERT_CHANNELS, required: true },
    status: { type: String, enum: DELIVERY_STATUSES, required: true },
    attempts: { type: Number, default: 1 },
    sent_at: { type: Date, default: null },
    last_error: { type: String, default: null },
    // Lỗi tạm thời (mạng, Telegram quá tải): thời điểm gửi lại; null = không gửi lại nữa
    next_retry_at: { type: Date, default: null },
  },
  { _id: false }
);

// Cảnh báo (collection `alerts`), tự xóa sau 180 ngày
const alertSchema = new mongoose.Schema(
  {
    _id: { type: UUID, default: () => randomUUID() },
    type: { type: String, enum: ["threshold"], default: "threshold" },
    owner_id: { type: UUID, required: true, index: true },
    rule_id: { type: UUID, default: null },
    // true: sinh từ ngưỡng chung trong Cấu hình hệ thống (không thuộc quy tắc của người dùng)
    system_rule: { type: Boolean, default: false },
    place_id: { type: UUID, default: null },
    device_ids: { type: [UUID], default: [] },
    device_id: { type: UUID, default: null },
    sensor_model_id: { type: UUID, default: null },
    metric: { type: String, default: null },
    value: { type: Number, default: null },
    worst_value: { type: Number, default: null },
    threshold: {
      min: { type: Number, default: null },
      max: { type: Number, default: null },
      breached: { type: String, enum: ["min", "max", null], default: null },
    },
    severity: { type: String, enum: ALERT_SEVERITIES, default: "warning" },
    status: { type: String, enum: ALERT_STATUSES, default: "active", index: true },
    message: { type: String, default: "" },
    deliveries: { type: [deliverySchema], default: [] },
    // Các tin Telegram đã gửi cho cảnh báo này: khi xác nhận / đóng thì sửa tin, bỏ nút "Đã biết"
    telegram_messages: {
      type: [new mongoose.Schema({ chat_id: { type: String, required: true }, message_id: { type: Number, required: true } }, { _id: false })],
      default: [],
    },
    triggered_at: { type: Date, default: () => new Date(), expires: 180 * 24 * 60 * 60 },
    resolved_at: { type: Date, default: null },
    resolve_reason: { type: String, default: null },
    acknowledged_by: { type: UUID, default: null },
    acknowledged_at: { type: Date, default: null },
    reminded_at: { type: Date, default: null },
    seen: { type: Boolean, default: false },
  },
  { collection: "alerts", versionKey: false }
);

alertSchema.index({ owner_id: 1, triggered_at: -1 });

export default mongoose.model("Alert", alertSchema);
