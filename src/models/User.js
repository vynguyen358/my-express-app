import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

export const USER_ROLES = ['admin', 'user', 'developer'];

const userSchema = new mongoose.Schema(
  {
    // DB lưu _id dạng Binary UUID; Mongoose trả về/nhận chuỗi UUID
    _id: { type: mongoose.Schema.Types.UUID, default: () => randomUUID() },
    username: { type: String, required: true, unique: true, trim: true },
    password: { type: String, required: true, select: false },
    full_name: { type: String, required: true, trim: true },
    telegram_chat_id: { type: String, default: null },
    email: { type: String, default: null, trim: true, lowercase: true },
    // Liên hệ của khách hàng: kỹ thuật viên dùng khi lắp đặt / bảo trì thiết bị
    phone: { type: String, default: null, trim: true },
    address: { type: String, default: null, trim: true },
    // false = admin khóa tài khoản (không đăng nhập được)
    is_active: { type: Boolean, default: true },
    role: { type: String, enum: USER_ROLES, default: 'user' },
    is_deleted: { type: Boolean, default: false },
  },
  {
    collection: 'users',
    versionKey: false,
    timestamps: { createdAt: 'created_at', updatedAt: false },
  }
);

userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.password;
    return ret;
  },
});

export default mongoose.model('User', userSchema);
