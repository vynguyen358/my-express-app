import multer from "multer";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// Nhận 1 file trong trường `file`, giữ trong bộ nhớ rồi đẩy lên S3
export const uploadImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
}).single("file");
