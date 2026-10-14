import { Router } from "express";
import * as ctrl from "../controllers/deviceModelController.js";
import { authenticate, authorize } from "../middlewares/auth.js";

const router = Router();

// Mẫu thiết bị: chỉ admin và developer
router.use(authenticate, authorize("admin", "developer"));

/**
 * @openapi
 * /device-models:
 *   get:
 *     tags: [DeviceModels]
 *     summary: Danh sách mẫu thiết bị (admin, developer)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: type_id, schema: { type: string } }
 *       - { in: query, name: search, schema: { type: string }, description: Tìm theo tên }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { type: array, items: { $ref: '#/components/schemas/DeviceModel' } }
 *       403: { description: Không đủ quyền }
 *   post:
 *     tags: [DeviceModels]
 *     summary: Tạo mẫu thiết bị (admin, developer)
 *     description: |
 *       Mẫu mô tả một kiểu thiết bị: loại, ảnh, danh sách id model linh kiện (`components`) và nút bấm.
 *       Sau đó dùng `POST /devices` để nhân bản mẫu thành nhiều thiết bị mà không phải khai báo lại.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/DeviceModelInput' }
 *     responses:
 *       201:
 *         description: Đã tạo
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/DeviceModel' }
 *       400: { description: Dữ liệu không hợp lệ }
 *       403: { description: Không đủ quyền }
 *       409: { description: Tên mẫu đã tồn tại }
 */
router.get("/", ctrl.list);
router.post("/", ctrl.create);

/**
 * @openapi
 * /device-models/{id}:
 *   get:
 *     tags: [DeviceModels]
 *     summary: Chi tiết mẫu thiết bị kèm thông tin các loại linh kiện
 *     description: "`components` trả về đầy đủ thông tin từng loại linh kiện (theo thứ tự trong mẫu), lấy bằng một truy vấn."
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/DeviceModelDetail' }
 *       404: { description: Không tìm thấy }
 *   patch:
 *     tags: [DeviceModels]
 *     summary: Cập nhật mẫu thiết bị (admin, developer)
 *     description: Chỉ ảnh hưởng thiết bị nhân bản về sau; thiết bị đã tạo vẫn tham chiếu mẫu (danh sách linh kiện xem theo mẫu hiện tại).
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/DeviceModelInput' }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/DeviceModel' }
 *       400: { description: Dữ liệu không hợp lệ }
 *       404: { description: Không tìm thấy }
 *       409: { description: Tên mẫu đã tồn tại }
 *   delete:
 *     tags: [DeviceModels]
 *     summary: Xóa mẫu thiết bị (admin, developer)
 *     description: Trả 409 nếu đã có thiết bị nhân bản từ mẫu này.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       204: { description: Đã xóa }
 *       404: { description: Không tìm thấy }
 *       409: { description: Mẫu đang được dùng }
 */
/**
 * @openapi
 * /device-models/{id}/export:
 *   get:
 *     tags: [DeviceModels]
 *     summary: Xuất JSON cấu hình để cài đặt mẫu thiết bị lên bo (admin, developer)
 *     description: |
 *       Trả về khối cấu hình để dán vào `DEVICES` trong firmware Yolo:Bit.
 *       Khóa ngoài cùng `"Hãy đặt tên"`, `id` (`"Nhập Id thiết bị của bạn"`) và `buttons` (`"Nhập Model bạn cần điều khiển trên mạch"`) là chữ gợi ý để developer tự đổi.
 *       Mỗi component gồm `model` (tên linh kiện), `modelId`, `driver`, `pin`; `pin` để trống (`null`) cho developer tự điền theo cách đấu dây.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/DeviceModelExport' }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy mẫu }
 */
router.get("/:id/export", ctrl.exportConfig);
router.get("/:id", ctrl.get);
router.patch("/:id", ctrl.update);
router.delete("/:id", ctrl.remove);

export default router;
