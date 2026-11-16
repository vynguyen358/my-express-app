import * as auth from "../services/authService.js";
import { writeAudit } from "../services/auditService.js";

export const register = async (req, res) => {
  res.status(201).json(await auth.register(req.body));
};

export const login = async (req, res) => {
  const username = String(req.body?.username ?? "").trim();
  try {
    const result = await auth.login(req.body);
    await writeAudit({ action: "auth.login.success", user: result.user, details: "Đăng nhập thành công", ip: req.ip });
    res.json(result);
  } catch (err) {
    const blocked = err.status === 403;
    await writeAudit({
      action: blocked ? "auth.login.blocked" : "auth.login.failed",
      level: blocked ? "warn" : "error",
      username: username || null,
      details: err.message,
      ip: req.ip,
    });
    throw err;
  }
};

export const me = (req, res) => {
  res.json(req.user);
};
