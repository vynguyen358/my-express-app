import * as users from "../services/userService.js";
import * as telegram from "../services/telegramService.js";
import { HttpError } from "../utils/httpError.js";

const isAdmin = (u) => u.role === "admin";

// Admin thao tác được tất cả; user khác chỉ thao tác trên chính mình
function assertSelfOrAdmin(req) {
  if (!isAdmin(req.user) && req.user._id !== req.params.id)
    throw new HttpError(403, "Không đủ quyền truy cập");
}

export const list = async (req, res) => res.json(await users.listUsers(req.query));

export const create = async (req, res) => res.status(201).json(await users.createUser(req.body));

export const get = async (req, res) => {
  assertSelfOrAdmin(req);
  res.json(await users.getUser(req.params.id));
};

export const update = async (req, res) => {
  assertSelfOrAdmin(req);
  res.json(await users.updateUser(req.params.id, req.body, { allowRole: isAdmin(req.user), selfId: req.user._id }));
};

export const changeMyPassword = async (req, res) => {
  await users.changePassword(req.user._id, req.body);
  res.json({ message: "Đã đổi mật khẩu" });
};

// Liên kết bot Telegram của chính mình
export const telegramStatus = async (req, res) => res.json(await telegram.telegramStatus(req.user));
export const telegramLink = async (req, res) => res.json(await telegram.createLink(req.user));
export const telegramUnlink = async (req, res) => res.json(await telegram.unlink(req.user));
export const telegramTest = async (req, res) => res.json(await telegram.sendTest(req.user));

export const resetPassword = async (req, res) => {
  await users.resetPassword(req.params.id, req.body.new_password);
  res.json({ message: "Đã đặt lại mật khẩu" });
};

export const remove = async (req, res) => {
  if (req.user._id === req.params.id) throw new HttpError(400, "Không thể tự xóa chính mình");
  await users.deleteUser(req.params.id);
  res.status(204).end();
};
