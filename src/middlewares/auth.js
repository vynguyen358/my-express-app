import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { env } from "../config/env.js";
import { HttpError } from "../utils/httpError.js";

// Yêu cầu header: Authorization: Bearer <accessToken>
export async function authenticate(req, res, next) {
  const [scheme, token] = (req.headers.authorization || "").split(" ");
  if (scheme !== "Bearer" || !token) throw new HttpError(401, "Thiếu access token");
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    throw new HttpError(401, "Access token không hợp lệ hoặc đã hết hạn");
  }
  const user = await User.findOne({ _id: payload.sub, is_deleted: false });
  if (!user) throw new HttpError(401, "Tài khoản không tồn tại");
  if (user.is_active === false) throw new HttpError(401, "Tài khoản đang bị khóa");
  req.user = user;
  next();
}

export const authorize =
  (...roles) =>
  (req, res, next) => {
    if (!roles.includes(req.user.role)) throw new HttpError(403, "Không đủ quyền truy cập");
    next();
  };
