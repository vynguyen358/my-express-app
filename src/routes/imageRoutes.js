import { Router } from "express";
import * as ctrl from "../controllers/imageController.js";
import { authenticate } from "../middlewares/auth.js";
import { uploadImage } from "../middlewares/upload.js";

const router = Router();

/**
 * @openapi
 * /uploads/images:
 *   post:
 *     tags: [Images]
 *     summary: Tải ảnh lên (lưu trên S3)
 *     description: |
 *       Nhận jpg, png, gif, webp tối đa 5MB (kiểm tra theo nội dung file). Trả về `url` để đặt vào trường `url_img`
 *       của place / device / device-model / type bằng các API PATCH tương ứng.
 *       Thư mục `places`, `devices`, `misc`: mọi user đã đăng nhập; `device-models`, `types`: chỉ admin / developer.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [file]
 *             properties:
 *               file: { type: string, format: binary, description: File ảnh }
 *               folder: { type: string, enum: [places, devices, device-models, types, misc], default: misc }
 *     responses:
 *       201:
 *         description: Đã tải lên
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/UploadedImage' }
 *       400: { description: Thiếu file, file không phải ảnh hoặc folder không hợp lệ }
 *       401: { description: Chưa đăng nhập }
 *       403: { description: Không đủ quyền với thư mục này }
 *       413: { description: Ảnh lớn hơn 5MB }
 *       503: { description: Chưa cấu hình S3 }
 */
router.post("/", authenticate, uploadImage, ctrl.upload);

/**
 * @openapi
 * /uploads/images/{folder}/{file}:
 *   get:
 *     tags: [Images]
 *     summary: Lấy ảnh
 *     description: Công khai (không cần đăng nhập) để dùng trực tiếp trong thẻ img qua `url_img`. Cache 1 ngày.
 *     parameters:
 *       - { in: path, name: folder, required: true, schema: { type: string, enum: [places, devices, device-models, types, misc] } }
 *       - { in: path, name: file, required: true, schema: { type: string }, description: "Tên file dạng <uuid>.<jpg|png|gif|webp>" }
 *     responses:
 *       200:
 *         description: Nội dung ảnh
 *         content:
 *           image/*:
 *             schema: { type: string, format: binary }
 *       404: { description: Không tìm thấy ảnh }
 *       503: { description: Chưa cấu hình S3 }
 */
router.get("/:folder/:file", ctrl.get);

export default router;
