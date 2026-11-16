import { Router } from "express";
import { authenticate, authorize } from "../middlewares/auth.js";
import { overview } from "../services/adminService.js";

// Gắn tại /admin. Chỉ admin và developer.
const router = Router();
router.use(authenticate, authorize("admin", "developer"));

/**
 * @openapi
 * /admin/overview:
 *   get:
 *     tags: [Admin]
 *     summary: Số liệu tổng quan toàn hệ thống (user, thiết bị online/offline, cảm biến, cảnh báo, lưu lượng 12 giờ)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 *       403: { description: Không phải admin / developer }
 */
router.get("/overview", async (req, res) => res.json(await overview()));

export default router;
