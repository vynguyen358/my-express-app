import { Router } from "express";
import * as ctrl from "../controllers/componentModelController.js";
import { authenticate, authorize } from "../middlewares/auth.js";

const router = Router();

router.use(authenticate);

// Xem: mọi user đã đăng nhập. Thêm/sửa/xóa: admin và developer.
const canManage = authorize("admin", "developer");

/**
 * @openapi
 * /component-models:
 *   get:
 *     tags: [ComponentModels]
 *     summary: Danh sách loại linh kiện
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: kind, schema: { type: string, enum: [sensor, actuator] } }
 *       - { in: query, name: metric, schema: { type: string }, description: "vd temperature, fan_speed" }
 *       - { in: query, name: search, schema: { type: string }, description: Tìm theo name / label }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { type: array, items: { $ref: '#/components/schemas/ComponentModel' } }
 *       401: { description: Chưa đăng nhập }
 *   post:
 *     tags: [ComponentModels]
 *     summary: Tạo loại linh kiện (admin, developer)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ComponentModelInput' }
 *     responses:
 *       201:
 *         description: Đã tạo
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ComponentModel' }
 *       400: { description: Dữ liệu không hợp lệ }
 *       403: { description: Không đủ quyền }
 *       409: { description: name đã tồn tại }
 */
router.get("/", ctrl.list);
router.post("/", canManage, ctrl.create);

/**
 * @openapi
 * /component-models/{id}:
 *   get:
 *     tags: [ComponentModels]
 *     summary: Chi tiết loại linh kiện
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ComponentModel' }
 *       404: { description: Không tìm thấy }
 *   patch:
 *     tags: [ComponentModels]
 *     summary: Cập nhật loại linh kiện (admin, developer)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ComponentModelInput' }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ComponentModel' }
 *       400: { description: Dữ liệu không hợp lệ }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy }
 *       409: { description: name đã tồn tại }
 *   delete:
 *     tags: [ComponentModels]
 *     summary: Xóa loại linh kiện (admin, developer; không xóa được nếu đang có mẫu thiết bị dùng)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       204: { description: Đã xóa }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy }
 *       409: { description: Đang được mẫu thiết bị sử dụng }
 */
router.get("/:id", ctrl.get);
router.patch("/:id", canManage, ctrl.update);
router.delete("/:id", canManage, ctrl.remove);

export default router;
