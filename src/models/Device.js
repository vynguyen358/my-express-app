import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

const { UUID } = mongoose.Schema.Types;

export const DEVICE_STATUS = { OFFLINE: 0, ONLINE: 1, NO_RESPONSE: 2 };
export const DEVICE_MODES = ["custom", "on", "off"];

// Thiết bị = 1 bo Yolo:Bit (collection `devices`).
// Developer nhân bản từ DeviceModel (chưa có chủ), user đăng ký bằng registration_code.
const deviceSchema = new mongoose.Schema(
  {
    _id: { type: UUID, default: () => randomUUID() },
    // Mẫu được nhân bản; null với thiết bị tạo trước khi có mẫu
    device_model_id: { type: UUID, default: null, index: true },
    type_id: { type: UUID, required: true, index: true },
    // null cho tới khi user đăng ký
    place_id: { type: UUID, default: null, index: true },
    owner_id: { type: UUID, default: null, index: true },
    shared_with: { type: [UUID], default: [], index: true },
    device_name: { type: String, required: true, trim: true },
    url_img: { type: String, default: null },
    // 0 offline · 1 online · 2 mất phản hồi (hệ thống cập nhật, không sửa qua API)
    status: { type: Number, enum: Object.values(DEVICE_STATUS), default: DEVICE_STATUS.OFFLINE, index: true },
    // custom: chạy theo tự động hóa + điều khiển tay · on/off: ép bật/tắt, bỏ qua tự động
    mode: { type: String, enum: DEVICE_MODES, default: "custom" },
    last_seen: { type: Date, default: null },
    offline_alert_id: { type: UUID, default: null },
    // Mã phiên chạy firmware gần nhất; đổi mã = bo vừa khởi động lại (mọi linh kiện về 0)
    boot_id: { type: String, default: null },
    // Điều khiển tay (web hoặc nút trên bo) tạm ngắt tự động tới thời điểm này
    auto_paused_until: { type: Date, default: null },
    order: { type: Number, default: 0 },
    // Tên model actuator mà nút A/B trên bo điều khiển; null = tắt nút
    buttons: { type: String, default: null },
    // Mã in trên bo để user đăng ký; thiết bị cũ không có
    registration_code: { type: String, unique: true, sparse: true },
    registered_at: { type: Date, default: null },
    // Kỹ thuật viên (role developer) lắp đặt thiết bị tại nhà khách; null = khách tự đăng ký / thiết bị cũ
    installed_by: { type: UUID, default: null, index: true },
    installed_at: { type: Date, default: null },
  },
  {
    collection: "devices",
    versionKey: false,
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

export default mongoose.model("Device", deviceSchema);
