import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { env } from "../config/env.js";
import { HttpError } from "../utils/httpError.js";

const SALT_ROUNDS = 10;

export const hashPassword = (plain) => bcrypt.hash(plain, SALT_ROUNDS);

export function signAccessToken(user) {
  return jwt.sign({ sub: user._id, role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
}

export async function register({ username, password, full_name, telegram_chat_id, phone, address }) {
  if (await User.exists({ username })) throw new HttpError(409, "Username đã tồn tại");
  const user = await User.create({
    username,
    full_name,
    telegram_chat_id,
    role: "user", // đăng ký công khai luôn là role user
    phone: phone ? String(phone).trim() : null,
    address: address ? String(address).trim() : null,
    password: await hashPassword(password),
  });
  return { accessToken: signAccessToken(user), user };
}

export async function login({ username, password }) {
  const user = await User.findOne({ username, is_deleted: false }).select("+password");
  const ok = user && (await bcrypt.compare(password, user.password));
  if (!ok) throw new HttpError(401, "Sai username hoặc mật khẩu");
  if (user.is_active === false) throw new HttpError(403, "Tài khoản đang bị khóa, liên hệ quản trị viên");
  return { accessToken: signAccessToken(user), user };
}
