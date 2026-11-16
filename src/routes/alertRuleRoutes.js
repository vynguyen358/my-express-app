import { Router } from "express";
import * as ctrl from "../controllers/alertController.js";
import { authenticate } from "../middlewares/auth.js";

// Gắn tại /alert-rules. Chỉ thấy quy tắc của thiết bị mình sở hữu hoặc được chia sẻ.
const router = Router();
router.use(authenticate);

/**
 * @openapi
 * /alert-rules:
 *   get:
 *     tags: [Alerts]
 *     summary: Ngưỡng cảnh báo của các thiết bị tôi sở hữu / được chia sẻ
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: "Mảng quy tắc, mỗi quy tắc kèm metric, unit của cảm biến và state (breach_count, alert_id, auto_active)" }
 *   post:
 *     tags: [Alerts]
 *     summary: Tạo ngưỡng cảnh báo (kèm hành động tự động nếu cần)
 *     description: |
 *       Số đo của cảm biến nằm ngoài [min, max] **3 lần liên tiếp** thì mở cảnh báo và gửi qua `channels`
 *       (dashboard luôn có; telegram cần TELEGRAM_BOT_TOKEN và telegram_chat_id của chủ thiết bị; lcd = bật đèn LED đỏ trên bo).
 *       Trở lại trong ngưỡng thì cảnh báo tự đóng.
 *       `auto_action`: vượt ngưỡng thì gửi `on_breach` tới actuator `component_model_id` của `device_id`,
 *       trở lại bình thường thì gửi `on_resolve` (nếu có). Chỉ chạy khi thiết bị đích ở chế độ custom.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           example:
 *             name: Nóng phòng khách
 *             device_id: "<uuid thiết bị có cảm biến>"
 *             sensor_model_id: "<uuid dht20-temp>"
 *             min: 18
 *             max: 32
 *             severity: warning
 *             channels: [dashboard, telegram]
 *             enabled: true
 *             auto_action:
 *               enabled: true
 *               device_id: "<uuid thiết bị quạt>"
 *               component_model_id: "<uuid fan-dc>"
 *               on_breach: { mode: "on", val: 70 }
 *               on_resolve: { mode: "off" }
 *     responses:
 *       201: { description: Đã tạo }
 *       400: { description: "Dữ liệu không hợp lệ; details.fields chỉ ra ô bị lỗi" }
 *       409: { description: Actuator đã do quy tắc khác điều khiển }
 */
router.get("/", ctrl.listRules);
router.post("/", ctrl.createRule);

/**
 * @openapi
 * /alert-rules/{id}:
 *   patch:
 *     tags: [Alerts]
 *     summary: Sửa ngưỡng cảnh báo (gửi các trường cần đổi)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: OK }
 *       404: { description: Không tìm thấy }
 *   delete:
 *     tags: [Alerts]
 *     summary: Xóa ngưỡng cảnh báo (cảnh báo đang mở của nó được đóng)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       204: { description: Đã xóa }
 */
router.patch("/:id", ctrl.updateRule);
router.delete("/:id", ctrl.deleteRule);

export default router;
