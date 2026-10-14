import { Router } from "express";
import * as ctrl from "../controllers/commandController.js";
import { authenticate } from "../middlewares/auth.js";

// Gắn tại /devices (trước deviceRoutes). Chủ thiết bị, người được chia sẻ, admin và developer đều dùng được.
const router = Router();

/**
 * @openapi
 * /devices/{id}/commands:
 *   post:
 *     tags: [Commands]
 *     summary: Gửi lệnh điều khiển xuống thiết bị (downstream)
 *     description: |
 *       Backend publish lệnh lên feed downstream của thiết bị (`<DOWN_USER>/feeds/<deviceId>`) với nội dung
 *       `{"model":"fan-dc","mode":"on","val":60}`; bo nhận và chạy rồi báo lại trạng thái thật qua `control.*`
 *       (xem `GET /devices/{id}/control`). Lệnh được ghi vào nhật ký lệnh.
 *
 *       - Chọn linh kiện bằng `componentModelId` hoặc `model` (tên, vd `fan-dc`); phải là **actuator** có trong mẫu của thiết bị.
 *       - `mode = off`: tắt, `val` luôn là 0.
 *       - `mode = on`: `val` nằm trong dải của linh kiện và không thấp hơn `min_start` (quạt: 30). Công tắc (switch) bỏ trống `val` thì dùng mức tối đa.
 *       - Giới hạn 25 lệnh/phút (Adafruit IO gói Free), quá thì trả 429.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string }, description: Id thiết bị }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CommandInput' }
 *     responses:
 *       201:
 *         description: Đã gửi lệnh
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Command' }
 *       400: { description: Lệnh không hợp lệ (thiếu/sai mode, val ngoài dải, không phải actuator, thiết bị không có linh kiện) }
 *       403: { description: Không phải chủ / người được chia sẻ }
 *       404: { description: Không tìm thấy thiết bị }
 *       429: { description: Gửi quá nhanh }
 *       503: { description: Chưa cấu hình ADAFRUIT_DOWN_USER / ADAFRUIT_DOWN_KEY hoặc không nối được Adafruit IO }
 *   get:
 *     tags: [Commands]
 *     summary: Nhật ký lệnh đã gửi tới thiết bị
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: query, name: componentModelId, schema: { type: string }, description: Chỉ một loại linh kiện }
 *       - { in: query, name: limit, schema: { type: integer, default: 50, maximum: 200 } }
 *     responses:
 *       200:
 *         description: OK (mới nhất trước)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/CommandHistory' }
 *       400: { description: Tham số không hợp lệ }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy thiết bị }
 */
router.post("/:id/commands", authenticate, ctrl.send);
router.get("/:id/commands", authenticate, ctrl.list);

export default router;
