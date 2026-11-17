import { Router } from "express";
import * as ctrl from "../controllers/userController.js";
import { authenticate, authorize } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { USER_ROLES } from "../models/User.js";

const router = Router();

router.use(authenticate);

/**
 * @openapi
 * /users:
 *   get:
 *     tags: [Users]
 *     summary: Danh sách người dùng (admin)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: page, schema: { type: integer, default: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, default: 20, maximum: 100 } }
 *       - { in: query, name: search, schema: { type: string }, description: Tìm theo username / họ tên }
 *       - { in: query, name: role, schema: { type: string, enum: [admin, user, developer] } }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 items: { type: array, items: { $ref: '#/components/schemas/User' } }
 *                 total: { type: integer }
 *                 page: { type: integer }
 *                 limit: { type: integer }
 *       401: { description: Chưa đăng nhập }
 *       403: { description: Không đủ quyền }
 *   post:
 *     tags: [Users]
 *     summary: Tạo người dùng, có thể chọn role (admin)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [username, password, full_name]
 *             properties:
 *               username: { type: string, minLength: 3 }
 *               password: { type: string, minLength: 6 }
 *               full_name: { type: string }
 *               telegram_chat_id: { type: string, nullable: true }
 *               role: { type: string, enum: [admin, user, developer], default: user }
 *     responses:
 *       201:
 *         description: Đã tạo
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/User' }
 *       409: { description: Username đã tồn tại }
 */
router.get("/", authorize("admin"), ctrl.list);
router.post(
  "/",
  authorize("admin"),
  validate({
    username: { required: true, min: 3 },
    password: { required: true, min: 6 },
    full_name: { required: true },
    role: { enum: USER_ROLES },
  }),
  ctrl.create
);

/**
 * @openapi
 * /users/me/password:
 *   patch:
 *     tags: [Users]
 *     summary: Đổi mật khẩu của chính mình
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [current_password, new_password]
 *             properties:
 *               current_password: { type: string }
 *               new_password: { type: string, minLength: 6 }
 *     responses:
 *       200: { description: Đã đổi mật khẩu }
 *       400: { description: Mật khẩu hiện tại không đúng }
 */
router.patch(
  "/me/password",
  validate({ current_password: { required: true }, new_password: { required: true, min: 6 } }),
  ctrl.changeMyPassword
);

/**
 * @openapi
 * /users/me/telegram:
 *   get:
 *     tags: [Users]
 *     summary: Trạng thái liên kết Telegram của chính mình
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: "{ enabled: server có TELEGRAM_BOT_TOKEN, bot_username, linked, telegram_chat_id }"
 *   delete:
 *     tags: [Users]
 *     summary: Hủy liên kết Telegram (xóa telegram_chat_id)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Người dùng sau khi hủy
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/User' }
 * /users/me/telegram/link:
 *   post:
 *     tags: [Users]
 *     summary: Tạo link liên kết bot (t.me/<bot>?start=<mã>, hết hạn sau 10 phút)
 *     description: Người dùng mở link và bấm Start, bot lưu chat ID vào tài khoản. Web gọi GET /users/me/telegram để biết đã liên kết chưa.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: "{ url, bot_username, expires_at }" }
 *       502: { description: Máy chủ không kết nối được Telegram }
 *       503: { description: Máy chủ chưa cấu hình TELEGRAM_BOT_TOKEN }
 * /users/me/telegram/test:
 *   post:
 *     tags: [Users]
 *     summary: Gửi tin thử tới Telegram đã liên kết
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: "{ status: sent, sent_at }" }
 *       400: { description: Chưa liên kết hoặc Telegram từ chối (lý do trong error) }
 */
router.get("/me/telegram", ctrl.telegramStatus);
router.delete("/me/telegram", ctrl.telegramUnlink);
router.post("/me/telegram/link", ctrl.telegramLink);
router.post("/me/telegram/test", ctrl.telegramTest);

/**
 * @openapi
 * /users/{id}:
 *   get:
 *     tags: [Users]
 *     summary: Chi tiết người dùng (admin hoặc chính chủ)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/User' }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy }
 *   patch:
 *     tags: [Users]
 *     summary: Cập nhật người dùng (admin hoặc chính chủ; chỉ admin được đổi role)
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
 *               full_name: { type: string }
 *               telegram_chat_id: { type: string, nullable: true }
 *               email: { type: string, nullable: true }
 *               phone: { type: string, nullable: true }
 *               address: { type: string, nullable: true, description: Địa chỉ nhà }
 *               role: { type: string, enum: [admin, user, developer] }
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/User' }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy }
 *   delete:
 *     tags: [Users]
 *     summary: Xóa mềm người dùng (admin)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       204: { description: Đã xóa }
 *       403: { description: Không đủ quyền }
 *       404: { description: Không tìm thấy }
 */
router.get("/:id", ctrl.get);
router.patch("/:id", validate({ role: { enum: USER_ROLES } }), ctrl.update);
router.delete("/:id", authorize("admin"), ctrl.remove);

/**
 * @openapi
 * /users/{id}/password:
 *   patch:
 *     tags: [Users]
 *     summary: Admin đặt lại mật khẩu cho người dùng
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [new_password]
 *             properties:
 *               new_password: { type: string, minLength: 6 }
 *     responses:
 *       200: { description: Đã đặt lại mật khẩu }
 *       404: { description: Không tìm thấy }
 */
router.patch(
  "/:id/password",
  authorize("admin"),
  validate({ new_password: { required: true, min: 6 } }),
  ctrl.resetPassword
);

export default router;
