import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

const { UUID } = mongoose.Schema.Types;

export const AUDIT_LEVELS = ["info", "warn", "error"];

// Nhật ký hệ thống (collection `audit_logs`): đăng nhập, thay đổi tài khoản / cấu hình / thiết bị.
// Lệnh gửi xuống bo lấy từ collection `commands`, không ghi lại ở đây.
const auditLogSchema = new mongoose.Schema(
  {
    _id: { type: UUID, default: () => randomUUID() },
    action: { type: String, required: true, index: true },
    level: { type: String, enum: AUDIT_LEVELS, default: "info" },
    user_id: { type: UUID, default: null, index: true },
    username: { type: String, default: null },
    device_id: { type: UUID, default: null, index: true },
    details: { type: String, default: "" },
    ip: { type: String, default: null },
    created_at: { type: Date, default: () => new Date(), index: true },
  },
  { collection: "audit_logs", versionKey: false }
);

export default mongoose.model("AuditLog", auditLogSchema);
