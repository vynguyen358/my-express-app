import { Router } from "express";
import { authenticate, authorize } from "../middlewares/auth.js";
import { overview } from "../services/adminService.js";
import { listLogs, writeAudit } from "../services/auditService.js";
import { listAllCommands, listCustomers, listCustomerPlaces } from "../services/staffService.js";
import { readSettings, updateSettings, getSettings } from "../services/settingsService.js";
import { sendTelegram } from "../services/alertService.js";
import { HttpError } from "../utils/httpError.js";

// Gắn tại /admin. Tổng quan và nhật ký: admin + developer; cấu hình: chỉ admin.
const router = Router();
router.use(authenticate, authorize("admin", "developer"));

/**
 * @openapi
 * /admin/overview:
 *   get:
 *     tags: [Admin]
 *     summary: Số liệu tổng quan (admin – toàn hệ thống; kỹ thuật viên – chỉ thiết bị mình đã lắp, không có thông tin server)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *       403: { description: Không phải admin / developer }
 */
router.get("/overview", async (req, res) => res.json(await overview(req.user)));

/**
 * @openapi
 * /admin/logs:
 *   get:
 *     tags: [Admin]
 *     summary: Nhật ký hệ thống (đăng nhập, thay đổi tài khoản / cấu hình / thiết bị) gộp với lệnh phần cứng
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: user_id, schema: { type: string } }
 *       - { in: query, name: device_id, schema: { type: string } }
 *       - { in: query, name: level, schema: { type: string, enum: [info, warn, error] } }
 *       - { in: query, name: from, schema: { type: string, format: date-time } }
 *       - { in: query, name: to, schema: { type: string, format: date-time } }
 *       - { in: query, name: search, schema: { type: string } }
 *       - { in: query, name: page, schema: { type: integer, default: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, default: 20 } }
 *     responses:
 *       200: { description: "{ items, total, page, limit, filters: { users, devices } }" }
 */
router.get("/logs", authorize("admin"), async (req, res) => res.json(await listLogs(req.query)));

/**
 * @openapi
 * /admin/commands:
 *   get:
 *     tags: [Admin]
 *     summary: Lịch sử lệnh của mọi thiết bị đã tạo (admin, developer)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: device_id, schema: { type: string } }
 *       - { in: query, name: source, schema: { type: string, enum: [dashboard, automation, schedule, voice, button] } }
 *       - { in: query, name: from, schema: { type: string, format: date-time } }
 *       - { in: query, name: to, schema: { type: string, format: date-time } }
 *       - { in: query, name: search, schema: { type: string }, description: Tên thiết bị hoặc người phát lệnh }
 *       - { in: query, name: page, schema: { type: integer, default: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, default: 20, maximum: 100 } }
 *     responses:
 *       200: { description: "{ items, total, page, limit, filters: { devices } }" }
 */
router.get("/commands", async (req, res) => res.json(await listAllCommands(req.query, req.user)));

/**
 * @openapi
 * /admin/customers:
 *   get:
 *     tags: [Admin]
 *     summary: Khách hàng (role user) kèm liên hệ và số thiết bị (admin, kỹ thuật viên)
 *     description: Kỹ thuật viên không nhập từ khóa thì chỉ thấy khách mình đã lắp thiết bị; có từ khóa thì tìm mọi khách.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: search, schema: { type: string } }
 *     responses:
 *       200: { description: "{ items: [{ _id, username, full_name, email, phone, address, device_count, installed_by_me }] }" }
 * /admin/customers/{id}/places:
 *   get:
 *     tags: [Admin]
 *     summary: Vị trí của một khách hàng, kèm đường dẫn (admin, kỹ thuật viên)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: "[{ _id, name, type, path }]" }
 */
router.get("/customers", async (req, res) => res.json(await listCustomers(req.query, req.user)));
router.get("/customers/:id/places", async (req, res) => res.json(await listCustomerPlaces(req.params.id)));

/**
 * @openapi
 * /admin/settings:
 *   get:
 *     tags: [Admin]
 *     summary: Cấu hình hệ thống (offline, cooldown, nhắc lại, thời hạn nhật ký, ngưỡng chung theo loại cảm biến)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *   patch:
 *     tags: [Admin]
 *     summary: Lưu cấu hình hệ thống (chỉ admin)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       content:
 *         application/json:
 *           example:
 *             offline_after_seconds: 60
 *             alert_cooldown_minutes: 10
 *             remind_after_minutes: 15
 *             audit_retention_days: 180
 *             alert_rules: [{ metric: temperature, min: null, max: 35, severity: danger, channels: [dashboard, telegram] }]
 *     responses:
 *       200: { description: OK }
 *       400: { description: "Không hợp lệ; details.fields chỉ ra ô lỗi" }
 */
router.get("/settings", authorize("admin"), async (req, res) => res.json(await readSettings()));
router.patch("/settings", authorize("admin"), async (req, res) => {
  const { settings, summary } = await updateSettings(req.body ?? {});
  await writeAudit({ action: "system.settings.updated", user: req.user, details: `Cập nhật cấu hình hệ thống: ${summary}`, ip: req.ip });
  res.json(settings);
});

/**
 * @openapi
 * /admin/settings/test-alert:
 *   post:
 *     tags: [Admin]
 *     summary: Gửi thử một kênh cảnh báo (Telegram gửi tới chat ID của chính admin)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       content:
 *         application/json:
 *           example: { metric: temperature, channel: telegram }
 *     responses:
 *       200: { description: "{ channel, status: sent | failed | skipped, message, tested_at }" }
 */
router.post("/settings/test-alert", authorize("admin"), async (req, res) => {
  const { metric, channel } = req.body ?? {};
  const { alert_rules } = await getSettings();
  const rule = alert_rules.find((r) => r.metric === metric);
  if (!rule || !rule.channels.includes(channel)) throw new HttpError(400, "Kênh này chưa được bật (và lưu) cho loại cảm biến đã chọn");
  let result;
  if (channel === "dashboard") result = { status: "sent", message: "Dashboard luôn nhận cảnh báo" };
  else if (channel === "telegram") {
    const r = await sendTelegram(req.user.telegram_chat_id, `✅ Thử kênh cảnh báo Telegram (${metric}) từ SmartHome`);
    result = { status: r.status, message: r.status === "sent" ? "Đã gửi tin thử tới Telegram của bạn" : r.last_error };
  } else result = { status: "skipped", message: "Kênh tại chỗ bật đèn trên bo của chủ nhà, chỉ chạy khi có cảnh báo thật" };
  await writeAudit({
    action: "system.alert_channel.tested",
    level: result.status === "failed" ? "warn" : "info",
    user: req.user,
    details: `Kiểm tra kênh ${channel} cho ${metric}: ${result.message}`,
    ip: req.ip,
  });
  res.json({ channel, ...result, tested_at: new Date() });
});

export default router;
