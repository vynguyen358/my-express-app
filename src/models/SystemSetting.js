import mongoose from "mongoose";
import { ALERT_CHANNELS, ALERT_SEVERITIES } from "./AlertRule.js";

// Cấu hình toàn hệ thống (collection `system_settings`, một document _id = "system"), chỉ admin sửa
const systemRuleSchema = new mongoose.Schema(
  {
    metric: { type: String, required: true },
    min: { type: Number, default: null },
    max: { type: Number, default: null },
    severity: { type: String, enum: ALERT_SEVERITIES, default: "warning" },
    channels: { type: [{ type: String, enum: ALERT_CHANNELS }], default: ["dashboard"] },
  },
  { _id: false }
);

const systemSettingSchema = new mongoose.Schema(
  {
    _id: { type: String, default: "system" },
    // Quá chừng này giây không có tin thì thiết bị là offline
    offline_after_seconds: { type: Number, default: 60 },
    // Cảnh báo vừa đóng mà mở lại trong khoảng này thì không gửi lại Telegram / đèn
    alert_cooldown_minutes: { type: Number, default: 10 },
    // Cảnh báo đang mở chưa ai xác nhận thì nhắc lại qua Telegram sau chừng này phút
    remind_after_minutes: { type: Number, default: 15 },
    // Nhật ký hệ thống giữ trong chừng này ngày
    audit_retention_days: { type: Number, default: 180 },
    // Ngưỡng cảnh báo chung theo loại cảm biến, áp cho mọi thiết bị (ngoài ngưỡng riêng của từng người dùng)
    alert_rules: { type: [systemRuleSchema], default: [] },
  },
  { collection: "system_settings", versionKey: false, timestamps: { createdAt: false, updatedAt: "updated_at" } }
);

export default mongoose.model("SystemSetting", systemSettingSchema);
