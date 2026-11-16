import bcrypt from "bcrypt";
import User from "../models/User.js";
import { hashPassword } from "./authService.js";
import { HttpError } from "../utils/httpError.js";
import Device from "../models/Device.js";
import { toUuid } from "../utils/refs.js";

const idStr = (x) => (typeof x?.toUUID === "function" ? x.toUUID().toHexString() : String(x));

export async function getUser(id) {
  const user = await User.findOne({ _id: id, is_deleted: false });
  if (!user) throw new HttpError(404, "Không tìm thấy người dùng");
  return user;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function checkEmail(email, selfId = null) {
  if (email === undefined || email === null || email === "") return null;
  const e = String(email).trim().toLowerCase();
  if (!EMAIL_RE.test(e)) throw new HttpError(400, "Email không hợp lệ", { fields: { email: "Email không hợp lệ" } });
  if (await User.exists({ email: e, is_deleted: false, ...(selfId ? { _id: { $ne: selfId } } : {}) }))
    throw new HttpError(409, "Email đã được dùng", { fields: { email: "Email đã được dùng" } });
  return e;
}

// Số điện thoại: 8–15 chữ số, cho phép +, khoảng trắng, dấu chấm, gạch ngang
const PHONE_RE = /^\+?[0-9 .-]{8,20}$/;
function checkPhone(phone) {
  if (phone === undefined) return undefined;
  if (phone === null || String(phone).trim() === "") return null;
  const p = String(phone).trim();
  const digits = p.replace(/\D/g, "");
  if (!PHONE_RE.test(p) || digits.length < 8 || digits.length > 15)
    throw new HttpError(400, "Số điện thoại không hợp lệ", { fields: { phone: "Số điện thoại không hợp lệ" } });
  return p;
}
const cleanText = (v) => (v === undefined ? undefined : v === null || String(v).trim() === "" ? null : String(v).trim());

// status: active / locked; kèm số thiết bị mỗi người sở hữu
export async function listUsers({ page = 1, limit = 20, search, role, status }) {
  page = Math.max(1, Number(page) || 1);
  limit = Math.min(100, Math.max(1, Number(limit) || 20));
  const filter = { is_deleted: false };
  if (role) filter.role = String(role);
  if (status === "active") filter.is_active = { $ne: false };
  if (status === "locked") filter.is_active = false;
  if (search) {
    const re = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ username: re }, { full_name: re }, { email: re }, { phone: re }];
  }
  const [rows, total] = await Promise.all([
    User.find(filter)
      .sort({ created_at: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    User.countDocuments(filter),
  ]);
  const counts = await Device.aggregate([
    { $match: { owner_id: { $in: rows.map((u) => toUuid(u._id)) } } },
    { $group: { _id: "$owner_id", n: { $sum: 1 } } },
  ]);
  const countBy = new Map(counts.map((c) => [idStr(c._id), c.n]));
  const items = rows.map((u) => ({ ...u.toJSON(), device_count: countBy.get(String(u._id)) ?? 0 }));
  return { items, total, page, limit };
}

export async function createUser({ username, password, full_name, telegram_chat_id, role, email, phone, address }) {
  if (await User.exists({ username })) throw new HttpError(409, "Username đã tồn tại");
  return User.create({
    username,
    full_name,
    telegram_chat_id,
    role,
    email: await checkEmail(email),
    phone: checkPhone(phone) ?? null,
    address: cleanText(address) ?? null,
    password: await hashPassword(password),
  });
}

// allowRole = admin: được đổi role, khóa / mở khóa
export async function updateUser(id, data, { allowRole, selfId = null }) {
  const user = await getUser(id);
  for (const k of ["full_name", "telegram_chat_id"]) {
    if (data[k] !== undefined) user[k] = data[k];
  }
  if (data.email !== undefined) user.email = await checkEmail(data.email, user._id);
  if (data.phone !== undefined) user.phone = checkPhone(data.phone);
  if (data.address !== undefined) user.address = cleanText(data.address);
  if (allowRole && data.role !== undefined) user.role = data.role;
  if (allowRole && data.is_active !== undefined) {
    if (selfId && String(selfId) === String(user._id) && data.is_active === false) throw new HttpError(400, "Không thể tự khóa chính mình");
    user.is_active = Boolean(data.is_active);
  }
  await user.save();
  return user;
}

export async function changePassword(id, { current_password, new_password }) {
  const user = await User.findOne({ _id: id, is_deleted: false }).select("+password");
  if (!user) throw new HttpError(404, "Không tìm thấy người dùng");
  if (!(await bcrypt.compare(current_password, user.password))) {
    throw new HttpError(400, "Mật khẩu hiện tại không đúng");
  }
  user.password = await hashPassword(new_password);
  await user.save();
}

export async function resetPassword(id, new_password) {
  const user = await getUser(id);
  user.password = await hashPassword(new_password);
  await user.save();
}

export async function deleteUser(id) {
  const user = await getUser(id);
  user.is_deleted = true;
  await user.save();
}
