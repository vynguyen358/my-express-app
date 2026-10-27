import { Router } from "express";
import * as ctrl from "../controllers/automationController.js";
import { authenticate } from "../middlewares/auth.js";

// Gắn tại /devices (trước deviceRoutes). Ai điều khiển được thiết bị thì tạo được tự động hóa cho nó:
// chủ thiết bị, người được chia sẻ, admin và developer. Thiết bị ở chế độ on/off (không phải custom) thì tự động hóa bị bỏ qua.
const router = Router();

/**
 * @openapi
 * /devices/{id}/rules:
 *   get:
 *     tags: [Automation]
 *     summary: Danh sách quy tắc tự động theo ngưỡng của thiết bị
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { type: array, items: { $ref: '#/components/schemas/ThresholdRule' } }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy thiết bị }
 *   post:
 *     tags: [Automation]
 *     summary: Tạo quy tắc "nếu cảm biến vượt ngưỡng thì điều khiển actuator"
 *     description: |
 *       Mỗi lần bo gửi số đo `data.<cảm biến>`, backend so với `operator threshold`.
 *       Quy tắc chỉ **kích hoạt khi điều kiện chuyển từ sai sang đúng** (không gửi lặp khi số đo vẫn vượt ngưỡng),
 *       và cách lần kích hoạt trước ít nhất `cooldown_seconds`. Lệnh gửi đi có `source = automation`, `rule_id` = id quy tắc.
 *
 *       Muốn bật rồi tự tắt thì tạo hai quy tắc, ví dụ: nhiệt độ `>= 30` → bật quạt 70; nhiệt độ `< 28` → tắt quạt.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ThresholdRuleInput' }
 *     responses:
 *       201:
 *         description: Đã tạo
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ThresholdRule' }
 *       400: { description: Dữ liệu không hợp lệ (không phải cảm biến của thiết bị, operator sai, action không hợp lệ) }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy thiết bị }
 */
router.get("/:id/rules", authenticate, ctrl.listRules);
router.post("/:id/rules", authenticate, ctrl.createRule);

/**
 * @openapi
 * /devices/{id}/rules/{ruleId}:
 *   patch:
 *     tags: [Automation]
 *     summary: Sửa quy tắc (gửi các trường cần đổi; `enabled` để bật/tắt quy tắc)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: path, name: ruleId, required: true, schema: { type: string } }
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ThresholdRuleInput' }
 *     responses:
 *       200:
 *         description: Đã sửa
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ThresholdRule' }
 *       400: { description: Dữ liệu không hợp lệ }
 *       404: { description: Không tìm thấy thiết bị / quy tắc }
 *   delete:
 *     tags: [Automation]
 *     summary: Xóa quy tắc
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: path, name: ruleId, required: true, schema: { type: string } }
 *     responses:
 *       204: { description: Đã xóa }
 *       404: { description: Không tìm thấy thiết bị / quy tắc }
 */
router.patch("/:id/rules/:ruleId", authenticate, ctrl.updateRule);
router.delete("/:id/rules/:ruleId", authenticate, ctrl.deleteRule);

/**
 * @openapi
 * /devices/{id}/schedules:
 *   get:
 *     tags: [Automation]
 *     summary: Danh sách lịch hẹn giờ của thiết bị
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200:
 *         description: OK (sắp theo giờ)
 *         content:
 *           application/json:
 *             schema: { type: array, items: { $ref: '#/components/schemas/Schedule' } }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy thiết bị }
 *   post:
 *     tags: [Automation]
 *     summary: Tạo lịch hẹn giờ
 *     description: |
 *       Đến `time` (HH:mm, giờ địa phương theo `SCHEDULE_TZ`, mặc định Asia/Ho_Chi_Minh) vào các ngày `days`
 *       (0 = Chủ nhật … 6 = Thứ bảy; bỏ trống = mọi ngày) thì gửi `action`. Lệnh gửi đi có `source = schedule`.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ScheduleInput' }
 *     responses:
 *       201:
 *         description: Đã tạo
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Schedule' }
 *       400: { description: Dữ liệu không hợp lệ (time sai dạng, days sai, action không hợp lệ) }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy thiết bị }
 */
router.get("/:id/schedules", authenticate, ctrl.listSchedules);
router.post("/:id/schedules", authenticate, ctrl.createSchedule);

/**
 * @openapi
 * /devices/{id}/schedules/{scheduleId}:
 *   patch:
 *     tags: [Automation]
 *     summary: Sửa lịch hẹn giờ (gửi các trường cần đổi)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: path, name: scheduleId, required: true, schema: { type: string } }
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ScheduleInput' }
 *     responses:
 *       200:
 *         description: Đã sửa
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Schedule' }
 *       400: { description: Dữ liệu không hợp lệ }
 *       404: { description: Không tìm thấy thiết bị / lịch hẹn }
 *   delete:
 *     tags: [Automation]
 *     summary: Xóa lịch hẹn giờ
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: path, name: scheduleId, required: true, schema: { type: string } }
 *     responses:
 *       204: { description: Đã xóa }
 *       404: { description: Không tìm thấy thiết bị / lịch hẹn }
 */
router.patch("/:id/schedules/:scheduleId", authenticate, ctrl.updateSchedule);
router.delete("/:id/schedules/:scheduleId", authenticate, ctrl.deleteSchedule);

export default router;
