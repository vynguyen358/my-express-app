import bcrypt from "bcrypt";
import User from "../models/User.js";
import { hashPassword } from "./authService.js";
import { HttpError } from "../utils/httpError.js";

export async function getUser(id) {
  const user = await User.findOne({ _id: id, is_deleted: false });
  if (!user) throw new HttpError(404, "Không tìm thấy người dùng");
  return user;
}

export async function listUsers({ page = 1, limit = 20, search, role }) {
  page = Math.max(1, Number(page) || 1);
  limit = Math.min(100, Math.max(1, Number(limit) || 20));
  const filter = { is_deleted: false };
  if (role) filter.role = String(role);
  if (search) {
    const re = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ username: re }, { full_name: re }];
  }
  const [items, total] = await Promise.all([
    User.find(filter)
      .sort({ created_at: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    User.countDocuments(filter),
  ]);
  return { items, total, page, limit };
}

export async function createUser({ username, password, full_name, telegram_chat_id, role }) {
  if (await User.exists({ username })) throw new HttpError(409, "Username đã tồn tại");
  return User.create({
    username,
    full_name,
    telegram_chat_id,
    role,
    password: await hashPassword(password),
  });
}

export async function updateUser(id, data, { allowRole }) {
  const user = await getUser(id);
  for (const k of ["full_name", "telegram_chat_id"]) {
    if (data[k] !== undefined) user[k] = data[k];
  }
  if (allowRole && data.role !== undefined) user.role = data.role;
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
