import AuditLog from "../models/AuditLog.js";
import Command from "../models/Command.js";
import User from "../models/User.js";
import Device from "../models/Device.js";
import { getSettings } from "./settingsService.js";

// Nhật ký hệ thống: ghi tự động mọi thao tác thay đổi dữ liệu qua API (middleware) + đăng nhập,
// đọc qua GET /admin/logs (gộp thêm lệnh phần cứng từ collection commands).

const log = (...args) => console.log("[audit]", ...args);

export async function writeAudit({ action, level = "info", user = null, username = null, deviceId = null, details = "", ip = null }) {
  try {
    await AuditLog.create({
      action,
      level,
      user_id: user?._id ?? null,
      username: user?.username ?? username ?? null,
      device_id: deviceId ?? null,
      details,
      ip,
    });
  } catch (err) {
    log("không ghi được nhật ký:", err.message);
  }
}

// ---- Suy ra hành động từ request ----

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VERB = { POST: "created", PATCH: "updated", PUT: "updated", DELETE: "deleted" };
const VERB_VI = { created: "Tạo", updated: "Cập nhật", deleted: "Xóa" };

// [regex trên đường dẫn (bỏ /api), (match, method) => { action, text, deviceId? } | null]
const RULES = [
  [/^\/auth\/login$/, () => null], // ghi riêng trong authController (biết được thành công / thất bại)
  [/^\/auth\/register$/, () => ({ action: "auth.register", text: "Đăng ký tài khoản người dùng" })],
  [/^\/users\/me\/password$/, () => ({ action: "user.password_changed", text: "Đổi mật khẩu cá nhân" })],
  [/^\/users\/me\/telegram\/link$/, () => null], // chỉ tạo mã; ghi nhật ký khi bot liên kết xong
  [/^\/users\/me\/telegram\/test$/, () => null],
  [/^\/users\/me\/telegram$/, () => ({ action: "user.telegram.unlinked", text: "Hủy liên kết Telegram" })],
  [/^\/users\/([^/]+)\/password$/, () => ({ action: "user.password_reset", text: "Đặt lại mật khẩu" })],
  [/^\/users(?:\/([^/]+))?$/, (m, method, req) =>
    method === "PATCH" && req.user && m[1] === String(req.user._id)
      ? { action: "user.profile.updated", text: "Cập nhật hồ sơ" }
      : { action: `user.${VERB[method]}`, text: `${VERB_VI[VERB[method]]} tài khoản` }],
  [/^\/devices\/install$/, () => ({ action: "device.installed", text: "Lắp thiết bị cho khách" })],
  [/^\/devices\/([^/]+)\/commands$/, () => null], // lệnh phần cứng đã có trong collection commands
  [/^\/devices\/([^/]+)\/unregister$/, (m) => ({ action: "device.unregistered", text: "Gỡ thiết bị khỏi tài khoản", deviceId: m[1] })],
  [/^\/devices\/([^/]+)\/rules(?:\/[^/]+)?$/, (m, method) => ({ action: `config.rule.${VERB[method]}`, text: `${VERB_VI[VERB[method]]} quy tắc tự động`, deviceId: m[1] })],
  [/^\/devices\/([^/]+)\/schedules(?:\/[^/]+)?$/, (m, method) => ({ action: `config.schedule.${VERB[method]}`, text: `${VERB_VI[VERB[method]]} lịch hẹn giờ`, deviceId: m[1] })],
  [/^\/devices$/, () => ({ action: "device.provisioned", text: "Cấp thiết bị và mã đăng ký" })],
  [/^\/devices\/([^/]+)$/, (m, method) => ({ action: `device.${VERB[method]}`, text: `${VERB_VI[VERB[method]]} thiết bị`, deviceId: m[1] })],
  [/^\/alert-rules(?:\/[^/]+)?$/, (m, method) => ({ action: `config.alert_rule.${VERB[method]}`, text: `${VERB_VI[VERB[method]]} ngưỡng cảnh báo` })],
  [/^\/alerts\/([^/]+)\/ack$/, () => ({ action: "alert.acknowledged", text: "Xác nhận cảnh báo" })],
  [/^\/admin\/settings\/test-alert$/, () => null], // ghi riêng (kèm kết quả gửi)
  [/^\/admin\/settings$/, () => null], // ghi riêng (kèm tóm tắt thay đổi)
  [/^\/places(?:\/[^/]+)?$/, (m, method) => ({ action: `place.${VERB[method]}`, text: `${VERB_VI[VERB[method]]} vị trí` })],
  [/^\/types(?:\/[^/]+)?$/, (m, method) => ({ action: `catalog.type.${VERB[method]}`, text: `${VERB_VI[VERB[method]]} loại thiết bị` })],
  [/^\/component-models(?:\/[^/]+)?$/, (m, method) => ({ action: `catalog.component_model.${VERB[method]}`, text: `${VERB_VI[VERB[method]]} loại linh kiện` })],
  [/^\/device-models(?:\/[^/]+)?$/, (m, method) => ({ action: `catalog.device_model.${VERB[method]}`, text: `${VERB_VI[VERB[method]]} mẫu thiết bị` })],
  [/^\/uploads\/images$/, () => null],
];

function describe(req) {
  const path = req.originalUrl.split("?")[0].replace(/^\/api/, "").replace(/\/$/, "");
  for (const [re, fn] of RULES) {
    const m = path.match(re);
    if (m) return fn(m, req.method, req);
  }
  return { action: `api.${req.method.toLowerCase()}`, text: `${req.method} ${path}` };
}

// Ghi nhật ký sau khi trả lời các request POST / PATCH / PUT / DELETE dưới /api
export function auditMiddleware(req, res, next) {
  if (!VERB[req.method]) return next();
  const json = res.json.bind(res);
  res.json = (body) => {
    res.locals.errorMessage = body?.error ?? null;
    return json(body);
  };
  res.on("finish", () => {
    const d = describe(req);
    if (!d) return;
    const status = res.statusCode;
    const level = status >= 500 ? "error" : status >= 400 ? "warn" : "info";
    const deviceId = d.deviceId && UUID_RE.test(d.deviceId) ? d.deviceId : null;
    const details = status >= 400 ? `${d.text} thất bại (${status}): ${res.locals.errorMessage ?? ""}`.trim() : d.text;
    writeAudit({ action: d.action, level, user: req.user ?? null, deviceId, details, ip: req.ip });
  });
  next();
}

// ---- Đọc nhật ký ----

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function listLogs({ user_id, device_id, level, from, to, search = "", page = 1, limit = 20 } = {}) {
  page = Math.max(1, Number(page) || 1);
  limit = Math.min(100, Math.max(1, Number(limit) || 20));
  const { audit_retention_days } = await getSettings();
  const start = new Date(Math.max(from ? new Date(from).getTime() : 0, Date.now() - audit_retention_days * 86400e3));
  const end = to ? new Date(to) : new Date();

  // Nhật ký thao tác
  const auditFilter = { created_at: { $gte: start, $lte: end } };
  if (user_id) auditFilter.user_id = user_id;
  if (device_id) auditFilter.device_id = device_id;
  if (level) auditFilter.level = String(level);
  const needle = String(search).trim();
  if (needle) {
    const re = new RegExp(escapeRe(needle), "i");
    auditFilter.$or = [{ action: re }, { username: re }, { details: re }];
  }

  // Lệnh phần cứng: luôn mức info (backend chưa theo dõi lệnh lỗi), bỏ qua khi lọc mức khác
  const cmdFilter = { sent_at: { $gte: start, $lte: end } };
  if (user_id) cmdFilter.issued_by = user_id;
  if (device_id) cmdFilter.device_id = device_id;
  let includeCommands = !level || level === "info";
  if (needle) {
    const re = new RegExp(escapeRe(needle), "i");
    const [users, devices] = await Promise.all([
      User.find({ $or: [{ username: re }, { full_name: re }] }, { _id: 1 }),
      Device.find({ device_name: re }, { _id: 1 }),
    ]);
    const bySource = ["dashboard", "automation", "schedule", "voice", "button"].filter((s) => re.test(s));
    if (!users.length && !devices.length && !bySource.length && !re.test("hardware.command") && !re.test("lệnh phần cứng")) includeCommands = false;
    else if (!re.test("hardware.command") && !re.test("lệnh phần cứng")) {
      cmdFilter.$or = [{ issued_by: { $in: users.map((u) => u._id) } }, { device_id: { $in: devices.map((d) => d._id) } }, { source: { $in: bySource } }];
    }
  }

  // Lấy đủ để ghép trang thứ `page` từ hai nguồn (mỗi nguồn tối đa page*limit bản ghi mới nhất)
  const take = page * limit;
  const [audits, auditTotal, commands, commandTotal] = await Promise.all([
    AuditLog.find(auditFilter).sort({ created_at: -1 }).limit(take),
    AuditLog.countDocuments(auditFilter),
    includeCommands ? Command.find(cmdFilter).sort({ sent_at: -1 }).limit(take) : [],
    includeCommands ? Command.countDocuments(cmdFilter) : 0,
  ]);

  const [users, devices] = await Promise.all([
    User.find({ is_deleted: false }, { full_name: 1, username: 1 }).sort({ username: 1 }),
    Device.find({}, { device_name: 1 }).sort({ device_name: 1 }),
  ]);
  const userBy = new Map(users.map((u) => [String(u._id), u]));
  const deviceBy = new Map(devices.map((d) => [String(d._id), d.device_name]));

  const rows = [
    ...audits.map((a) => ({
      ...a.toJSON(),
      category: a.action.startsWith("auth.") ? "auth" : a.action.startsWith("system.") || a.action.startsWith("config.") ? "config" : "user",
      device_name: a.device_id ? deviceBy.get(String(a.device_id)) ?? "Thiết bị đã xóa" : null,
    })),
    ...commands.map((c) => ({
      _id: `command:${c._id}`,
      category: "command",
      action: "hardware.command",
      level: "info",
      user_id: c.issued_by ?? null,
      username: c.issued_by ? userBy.get(String(c.issued_by))?.username ?? "Người dùng" : "Tự động",
      device_id: c.device_id,
      device_name: deviceBy.get(String(c.device_id)) ?? "Thiết bị đã xóa",
      details: `${c.source} · ${c.payload?.mode ?? "—"}${c.payload?.mode === "on" ? ` ${c.payload.val}` : ""}`,
      status: "sent",
      created_at: c.sent_at,
    })),
  ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  return {
    items: rows.slice((page - 1) * limit, page * limit),
    total: auditTotal + commandTotal,
    page,
    limit,
    filters: {
      users: users.map((u) => ({ id: String(u._id), name: u.full_name, username: u.username })),
      devices: devices.map((d) => ({ id: String(d._id), name: d.device_name })),
    },
  };
}

// Xóa nhật ký quá hạn lưu (chạy mỗi giờ)
export async function purgeOldLogs() {
  const { audit_retention_days } = await getSettings();
  const r = await AuditLog.deleteMany({ created_at: { $lt: new Date(Date.now() - audit_retention_days * 86400e3) } });
  if (r.deletedCount) log(`đã xóa ${r.deletedCount} nhật ký quá ${audit_retention_days} ngày`);
}
