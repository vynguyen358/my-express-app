import { Router } from "express";
import * as ctrl from "../controllers/authController.js";
import { authenticate } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";

const router = Router();

/**
 * @openapi
 * /auth/register:
 *   post:
 *     tags: [Auth]
 *     summary: Đăng ký tài khoản (role luôn là user)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [username, password, full_name]
 *             properties:
 *               username: { type: string, minLength: 3, example: hoa }
 *               password: { type: string, minLength: 6, example: "123456" }
 *               full_name: { type: string, example: Lê Thị Hoa }
 *               telegram_chat_id: { type: string, nullable: true }
 *     responses:
 *       201:
 *         description: Đăng ký thành công
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/AuthResponse' }
 *       400: { description: Dữ liệu không hợp lệ }
 *       409: { description: Username đã tồn tại }
 */
router.post(
  "/register",
  validate({
    username: { required: true, min: 3 },
    password: { required: true, min: 6 },
    full_name: { required: true },
  }),
  ctrl.register
);

/**
 * @openapi
 * /auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: Đăng nhập, nhận access token
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [username, password]
 *             properties:
 *               username: { type: string }
 *               password: { type: string }
 *     responses:
 *       200:
 *         description: Đăng nhập thành công
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/AuthResponse' }
 *       401: { description: Sai username hoặc mật khẩu }
 */
router.post(
  "/login",
  validate({ username: { required: true }, password: { required: true } }),
  ctrl.login
);

/**
 * @openapi
 * /auth/me:
 *   get:
 *     tags: [Auth]
 *     summary: Thông tin người dùng hiện tại
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/User' }
 *       401: { description: Chưa đăng nhập }
 */
router.get("/me", authenticate, ctrl.me);

export default router;
