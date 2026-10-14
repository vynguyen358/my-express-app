import { Router } from "express";
import * as ctrl from "../controllers/placeController.js";
import { authenticate } from "../middlewares/auth.js";

const router = Router();

// Mọi user đã đăng nhập: thao tác vị trí của mình. Admin: thao tác tất cả.
router.use(authenticate);

/**
 * @openapi
 * /places:
 *   get:
 *     tags: [Places]
 *     summary: Danh sách vị trí (phẳng)
 *     description: User chỉ thấy vị trí của mình; admin thấy tất cả (lọc thêm bằng `user_id`).
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: parent_id, schema: { type: string }, description: "Id cha; truyền `null` để lấy các nhà (gốc)" }
 *       - { in: query, name: type, schema: { type: string, enum: [home, floor, room, zone] } }
 *       - { in: query, name: user_id, schema: { type: string }, description: Chỉ admin dùng }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { type: array, items: { $ref: '#/components/schemas/Place' } }
 *       401: { description: Chưa đăng nhập }
 *   post:
 *     tags: [Places]
 *     summary: Tạo vị trí
 *     description: |
 *       Cấp bậc: nhà (home, không có cha) → tầng (floor, trong nhà) → phòng (room, trong nhà hoặc tầng) → khu vực (zone, trong phòng).
 *       `ancestors` do hệ thống tự tính. Vị trí con luôn cùng người quản lý với cha.
 *       Bỏ trống `order` thì xếp cuối danh sách cùng cha.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/PlaceInput' }
 *     responses:
 *       201:
 *         description: Đã tạo
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Place' }
 *       400: { description: Dữ liệu không hợp lệ hoặc sai cấp bậc }
 *       403: { description: Cha thuộc người khác }
 */
router.get("/", ctrl.list);
router.post("/", ctrl.create);

/**
 * @openapi
 * /places/tree:
 *   get:
 *     tags: [Places]
 *     summary: Cây vị trí lồng nhau (nhà → tầng → phòng → khu vực)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: user_id, schema: { type: string }, description: Chỉ admin dùng }
 *     responses:
 *       200:
 *         description: Danh sách nhà, mỗi node có `children`
 *         content:
 *           application/json:
 *             schema: { type: array, items: { $ref: '#/components/schemas/PlaceNode' } }
 */
router.get("/tree", ctrl.tree);

/**
 * @openapi
 * /places/{id}:
 *   get:
 *     tags: [Places]
 *     summary: Chi tiết vị trí (chủ vị trí hoặc admin)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Place' }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy }
 *   patch:
 *     tags: [Places]
 *     summary: Sửa vị trí / di chuyển sang cha khác (chủ vị trí hoặc admin)
 *     description: |
 *       Sửa `name`, `url_img`, `order`. Truyền `parent_id` để chuyển vị trí (kèm cả cây con) sang cha khác
 *       cùng người quản lý; không chuyển vào chính nó hoặc cây con của nó. Không đổi `type`; nhà không di chuyển được.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               url_img: { type: string, nullable: true }
 *               order: { type: number }
 *               parent_id: { type: string, description: Chuyển sang cha mới }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Place' }
 *       400: { description: Dữ liệu không hợp lệ hoặc sai cấp bậc }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy }
 *   delete:
 *     tags: [Places]
 *     summary: Xóa vị trí (chủ vị trí hoặc admin)
 *     description: Trả 409 nếu còn vị trí con hoặc còn thiết bị.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       204: { description: Đã xóa }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy }
 *       409: { description: Còn vị trí con hoặc thiết bị }
 */
/**
 * @openapi
 * /places/{id}/devices:
 *   get:
 *     tags: [Places]
 *     summary: Thiết bị đặt tại một vị trí (chủ vị trí hoặc admin)
 *     description: |
 *       Mặc định chỉ thiết bị đặt trực tiếp tại vị trí này. `recursive=true` gồm cả thiết bị ở các vị trí con
 *       (vd xem cả nhà gồm mọi tầng, phòng). Mỗi thiết bị có thêm `online` (có tin trong vòng 1 phút).
 *       Để đăng ký thêm thiết bị vào vị trí này dùng `POST /devices/register` với `place_id` của vị trí.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: query, name: recursive, schema: { type: boolean, default: false }, description: Gồm cả vị trí con }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { type: array, items: { $ref: '#/components/schemas/Device' } }
 *       400: { description: id không hợp lệ }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy vị trí }
 */
router.get("/:id/devices", ctrl.devices);
router.get("/:id", ctrl.get);
router.patch("/:id", ctrl.update);
router.delete("/:id", ctrl.remove);

export default router;
