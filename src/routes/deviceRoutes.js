import { Router } from "express";
import * as ctrl from "../controllers/deviceController.js";
import { authenticate, authorize } from "../middlewares/auth.js";
import { staffDeviceScope } from "../utils/deviceAccess.js";

const router = Router();

router.use(authenticate);

// ---- Phía người dùng (mọi user đã đăng nhập) ----

/**
 * @openapi
 * /devices/register:
 *   post:
 *     tags: [Devices]
 *     summary: Đăng ký thiết bị bằng mã in trên bo
 *     description: |
 *       User nhập `registration_code` (không phân biệt hoa/thường, bỏ dấu gạch) và chọn phòng.
 *       Phòng phải thuộc về người gọi (tạo bằng `POST /places`). Thiết bị phải chưa có chủ; thành công thì người gọi trở thành chủ sở hữu.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [registration_code, place_id]
 *             properties:
 *               registration_code: { type: string, example: "ABCD2345" }
 *               place_id: { type: string, example: "00000000-0000-4000-8000-000000000303" }
 *               device_name: { type: string, description: Đặt lại tên thiết bị (tùy chọn) }
 *     responses:
 *       201:
 *         description: Đăng ký thành công
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Device' }
 *       400: { description: Thiếu mã / place_id hoặc phòng không tồn tại }
 *       403: { description: Phòng không thuộc về bạn }
 *       404: { description: Mã đăng ký không đúng }
 *       409: { description: Thiết bị đã được đăng ký }
 */
router.post("/register", ctrl.register);

/**
 * @openapi
 * /devices/mine:
 *   get:
 *     tags: [Devices]
 *     summary: Thiết bị của tôi (sở hữu hoặc được chia sẻ)
 *     description: Mỗi thiết bị có thêm `online` (có tin gửi lên trong vòng 1 phút).
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { type: array, items: { $ref: '#/components/schemas/Device' } }
 */
router.get("/mine", ctrl.mine);

/**
 * @openapi
 * /devices/{id}/unregister:
 *   post:
 *     tags: [Devices]
 *     summary: Gỡ đăng ký thiết bị (chủ sở hữu, admin hoặc developer)
 *     description: Thiết bị về trạng thái chưa có chủ (xóa chủ, phòng, danh sách chia sẻ); mã đăng ký cũ dùng lại được.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200:
 *         description: Đã gỡ
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Device' }
 *       400: { description: Thiết bị chưa đăng ký hoặc là thiết bị cũ không có mã }
 *       403: { description: Không phải chủ sở hữu }
 *       404: { description: Không tìm thấy }
 */
router.post("/:id/unregister", ctrl.unregister);

// ---- Quản lý thiết bị: chỉ admin và developer ----
router.use(authorize("admin", "developer"));

/**
 * @openapi
 * /devices:
 *   get:
 *     tags: [Devices]
 *     summary: Danh sách tất cả thiết bị (admin, developer)
 *     description: Kèm `registration_code` để developer cấp mã cho người dùng.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: page, schema: { type: integer, default: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, default: 20, maximum: 100 } }
 *       - { in: query, name: device_model_id, schema: { type: string } }
 *       - { in: query, name: type_id, schema: { type: string } }
 *       - { in: query, name: place_id, schema: { type: string } }
 *       - { in: query, name: owner_id, schema: { type: string } }
 *       - { in: query, name: registered, schema: { type: boolean }, description: "true: đã có chủ, false: chưa đăng ký" }
 *       - { in: query, name: status, schema: { type: integer, enum: [0, 1, 2] }, description: "0 offline, 1 online, 2 mất phản hồi" }
 *       - { in: query, name: mode, schema: { type: string, enum: [custom, "on", "off"] } }
 *       - { in: query, name: search, schema: { type: string }, description: Tìm theo tên thiết bị }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 items: { type: array, items: { $ref: '#/components/schemas/Device' } }
 *                 total: { type: integer }
 *                 page: { type: integer }
 *                 limit: { type: integer }
 *       401: { description: Chưa đăng nhập }
 *       403: { description: Không đủ quyền }
 *   post:
 *     tags: [Devices]
 *     summary: Nhân bản thiết bị từ mẫu (admin, developer)
 *     description: |
 *       Tạo `quantity` thiết bị (mặc định 1, tối đa 50) từ `device_model_id`; tên thiết bị luôn là tên của mẫu. Mỗi thiết bị tham chiếu tới mẫu qua `device_model_id`,
 *       có `registration_code` riêng và chưa có chủ để user đăng ký.
 *       Truyền `owner_id` / `place_id` nếu muốn gán sẵn (thiết bị coi như đã đăng ký).
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/DeviceCreateInput' }
 *     responses:
 *       201:
 *         description: Danh sách thiết bị vừa tạo
 *         content:
 *           application/json:
 *             schema: { type: array, items: { $ref: '#/components/schemas/Device' } }
 *       400: { description: Dữ liệu không hợp lệ hoặc mẫu / owner / place không tồn tại }
 *       403: { description: Không đủ quyền }
 */
router.get("/", ctrl.list);
router.post("/", ctrl.create);

/**
 * @openapi
 * /devices/install:
 *   post:
 *     tags: [Devices]
 *     summary: Lắp thiết bị cho khách tại nhà (kỹ thuật viên, admin)
 *     description: Nhập mã in trên bo, chọn khách và vị trí có sẵn hoặc đặt tên phòng mới (tạo trong nhà của khách). Ghi lại người lắp đặt.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [registration_code, customer_id]
 *             properties:
 *               registration_code: { type: string }
 *               customer_id: { type: string }
 *               place_id: { type: string, nullable: true }
 *               new_room_name: { type: string, nullable: true }
 *               device_name: { type: string, nullable: true }
 *     responses:
 *       201: { description: Đã lắp đặt }
 *       400: { description: Thiếu thông tin / vị trí không thuộc khách }
 *       404: { description: Sai mã }
 *       409: { description: Thiết bị đã có chủ }
 */
router.post("/install", ctrl.install);

/**
 * @openapi
 * /devices/{id}:
 *   get:
 *     tags: [Devices]
 *     summary: Chi tiết thiết bị kèm các loại linh kiện của mẫu (admin, developer)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/Device'
 *                 - type: object
 *                   properties:
 *                     components: { type: array, items: { $ref: '#/components/schemas/ComponentModel' } }
 *       404: { description: Không tìm thấy }
 *   patch:
 *     tags: [Devices]
 *     summary: Cập nhật thiết bị (admin, developer)
 *     description: Không sửa được `status`, `last_seen`, `registration_code`.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/DeviceInput' }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Device' }
 *       400: { description: Dữ liệu không hợp lệ }
 *       404: { description: Không tìm thấy }
 *   delete:
 *     tags: [Devices]
 *     summary: Xóa thiết bị (chỉ admin; kỹ thuật viên dùng thu hồi)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       204: { description: Đã xóa }
 *       404: { description: Không tìm thấy }
 */
/**
 * @openapi
 * /devices/{id}/owner-info:
 *   get:
 *     tags: [Devices]
 *     summary: Chủ sở hữu (tên, email, số điện thoại, địa chỉ) và quy tắc tự động, lịch hẹn của thiết bị (admin, developer)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: "{ owner, place_path, rules, schedules }" }
 *       404: { description: Không tìm thấy }
 */
router.get("/:id/owner-info", staffDeviceScope, ctrl.ownerInfo);
router.get("/:id", staffDeviceScope, ctrl.get);
router.patch("/:id", staffDeviceScope, ctrl.update);
router.delete("/:id", authorize("admin"), ctrl.remove);

export default router;
