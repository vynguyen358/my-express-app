import { Router } from "express";
import * as ctrl from "../controllers/deviceTypeController.js";
import { authenticate, authorize } from "../middlewares/auth.js";

const router = Router();

router.use(authenticate);

// Xem: mọi user đã đăng nhập. Thêm/sửa/xóa: admin và developer.
const canManage = authorize("admin", "developer");

/**
 * @openapi
 * /types:
 *   get:
 *     tags: [Types]
 *     summary: Danh sách loại thiết bị
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: search, schema: { type: string }, description: Tìm theo tên }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { type: array, items: { $ref: '#/components/schemas/DeviceType' } }
 *       401: { description: Chưa đăng nhập }
 *   post:
 *     tags: [Types]
 *     summary: Tạo loại thiết bị (admin, developer)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/DeviceTypeInput' }
 *     responses:
 *       201:
 *         description: Đã tạo
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/DeviceType' }
 *       400: { description: Dữ liệu không hợp lệ }
 *       403: { description: Không đủ quyền }
 *       409: { description: Tên đã tồn tại }
 */
router.get("/", ctrl.list);
router.post("/", canManage, ctrl.create);

/**
 * @openapi
 * /types/{id}:
 *   get:
 *     tags: [Types]
 *     summary: Chi tiết loại thiết bị
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/DeviceType' }
 *       404: { description: Không tìm thấy }
 *   patch:
 *     tags: [Types]
 *     summary: Cập nhật loại thiết bị (admin, developer)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/DeviceTypeInput' }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/DeviceType' }
 *       400: { description: Dữ liệu không hợp lệ }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy }
 *       409: { description: Tên đã tồn tại }
 *   delete:
 *     tags: [Types]
 *     summary: Xóa loại thiết bị (admin, developer; không xóa được nếu đang có thiết bị dùng)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       204: { description: Đã xóa }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy }
 *       409: { description: Đang được thiết bị sử dụng }
 */
router.get("/:id", ctrl.get);
router.patch("/:id", canManage, ctrl.update);
router.delete("/:id", canManage, ctrl.remove);

export default router;
