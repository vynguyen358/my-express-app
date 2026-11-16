import { Router } from "express";
import * as ctrl from "../controllers/alertController.js";
import { authenticate } from "../middlewares/auth.js";

// Gắn tại /alerts. Chỉ thấy cảnh báo của thiết bị mình sở hữu hoặc được chia sẻ.
const router = Router();
router.use(authenticate);

/**
 * @openapi
 * /alerts:
 *   get:
 *     tags: [Alerts]
 *     summary: Danh sách cảnh báo (đang mở lên trước, mới nhất trước)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: place_id, schema: { type: string }, description: "Gồm cả vị trí con" }
 *       - { in: query, name: metric, schema: { type: string } }
 *       - { in: query, name: severity, schema: { type: string, enum: [warning, danger] } }
 *       - { in: query, name: status, schema: { type: string, enum: [active, acknowledged, resolved] } }
 *       - { in: query, name: from, schema: { type: string, format: date-time } }
 *       - { in: query, name: to, schema: { type: string, format: date-time } }
 *       - { in: query, name: page, schema: { type: integer, default: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, default: 10 } }
 *     responses:
 *       200: { description: "{ items, total, page, limit }" }
 */
router.get("/", ctrl.list);

/**
 * @openapi
 * /alerts/summary:
 *   get:
 *     tags: [Alerts]
 *     summary: Số cảnh báo đang mở, chưa xem và 5 cảnh báo mới nhất
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: "{ active, unseen, recent }" }
 */
router.get("/summary", ctrl.summary);

/**
 * @openapi
 * /alerts/{id}:
 *   get:
 *     tags: [Alerts]
 *     summary: Chi tiết cảnh báo (đánh dấu đã xem)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: OK }
 *       404: { description: Không tìm thấy }
 */
router.get("/:id", ctrl.get);

/**
 * @openapi
 * /alerts/{id}/ack:
 *   post:
 *     tags: [Alerts]
 *     summary: Xác nhận "Đã biết" cảnh báo đang mở
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: OK }
 *       409: { description: Cảnh báo đã được xác nhận hoặc đã đóng }
 */
router.post("/:id/ack", ctrl.acknowledge);

export default router;
