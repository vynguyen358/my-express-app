import { Router } from "express";
import * as ctrl from "../controllers/telemetryController.js";
import { authenticate } from "../middlewares/auth.js";

// Gắn tại /devices (trước deviceRoutes). Chủ thiết bị, người được chia sẻ, admin và developer đều xem được.
// authenticate gắn riêng từng route để không chạy lại cho các request đi tiếp sang deviceRoutes.
const router = Router();

/**
 * @openapi
 * /devices/{id}/data:
 *   get:
 *     tags: [Telemetry]
 *     summary: Lịch sử dữ liệu đo của thiết bị
 *     description: |
 *       Số đo cảm biến và giá trị hiện tại của thiết bị chấp hành (collection `data_upstream`).
 *       Lọc theo loại linh kiện và khoảng thời gian. Mặc định mới nhất trước, tối đa 100 bản ghi (trần 1000).
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string }, description: Id thiết bị }
 *       - { in: query, name: componentModelId, schema: { type: string }, description: Chỉ lấy một loại linh kiện }
 *       - { in: query, name: from, schema: { type: string, format: date-time }, description: Từ thời điểm (gồm) }
 *       - { in: query, name: to, schema: { type: string, format: date-time }, description: Đến thời điểm (gồm) }
 *       - { in: query, name: limit, schema: { type: integer, default: 100, maximum: 1000 } }
 *       - { in: query, name: order, schema: { type: string, enum: [desc, asc], default: desc } }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/DataHistory' }
 *       400: { description: Tham số không hợp lệ }
 *       403: { description: Không phải chủ / người được chia sẻ }
 *       404: { description: Không tìm thấy thiết bị }
 */
router.get("/:id/data", authenticate, ctrl.data);

/**
 * @openapi
 * /devices/{id}/control:
 *   get:
 *     tags: [Telemetry]
 *     summary: Lịch sử trạng thái điều khiển của thiết bị
 *     description: |
 *       Trạng thái thật của thiết bị chấp hành bo báo lên (collection `control_upstream`):
 *       `mode`, `val` và `source` (`command` = chạy lệnh từ xa, `button` = bấm nút tại bo).
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string }, description: Id thiết bị }
 *       - { in: query, name: componentModelId, schema: { type: string }, description: Chỉ lấy một loại linh kiện }
 *       - { in: query, name: from, schema: { type: string, format: date-time } }
 *       - { in: query, name: to, schema: { type: string, format: date-time } }
 *       - { in: query, name: limit, schema: { type: integer, default: 100, maximum: 1000 } }
 *       - { in: query, name: order, schema: { type: string, enum: [desc, asc], default: desc } }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ControlHistory' }
 *       400: { description: Tham số không hợp lệ }
 *       403: { description: Không phải chủ / người được chia sẻ }
 *       404: { description: Không tìm thấy thiết bị }
 */
router.get("/:id/control", authenticate, ctrl.control);

/**
 * @openapi
 * /devices/{id}/latest:
 *   get:
 *     tags: [Telemetry]
 *     summary: Giá trị mới nhất và thời điểm cập nhật của từng linh kiện
 *     description: |
 *       Mỗi linh kiện trong mẫu của thiết bị trả về: thông tin loại linh kiện, `data` (số đo mới nhất),
 *       `control` (trạng thái điều khiển mới nhất, chỉ actuator) và `lastUpdate` (thời điểm mới nhất của hai loại).
 *       Linh kiện chưa có dữ liệu thì `data`, `control`, `lastUpdate` là `null`.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string }, description: Id thiết bị }
 *       - { in: query, name: componentModelId, schema: { type: string }, description: Chỉ lấy một loại linh kiện }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/LatestValues' }
 *       403: { description: Không phải chủ / người được chia sẻ }
 *       404: { description: Không tìm thấy thiết bị }
 */
router.get("/:id/latest", authenticate, ctrl.latest);

/**
 * @openapi
 * /devices/{id}/status:
 *   get:
 *     tags: [Telemetry]
 *     summary: Thiết bị đang online hay offline
 *     description: |
 *       Tính từ gói tin MQTT cuối cùng của thiết bị (`last_seen`) tới thời điểm hiện tại: không quá 1 phút là online;
 *       quá 1 phút chưa có tin mới (hoặc chưa từng có tin) là offline.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string }, description: Id thiết bị }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/DeviceOnlineStatus' }
 *       403: { description: Không phải chủ / người được chia sẻ }
 *       404: { description: Không tìm thấy thiết bị }
 */
router.get("/:id/status", authenticate, ctrl.status);

export default router;
