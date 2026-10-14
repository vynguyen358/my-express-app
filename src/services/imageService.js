import { randomUUID } from "node:crypto";
import { PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { env } from "../config/env.js";
import { HttpError } from "../utils/httpError.js";
import { getS3 } from "../utils/s3.js";

// Thư mục ảnh và ai được tải lên: any = mọi user đã đăng nhập, staff = admin / developer
const FOLDERS = { places: "any", devices: "any", misc: "any", "device-models": "staff", types: "staff" };

const FILE_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|gif|webp)$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Nhận dạng ảnh theo nội dung (không tin Content-Type do client gửi)
export function detectImageType(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIGNATURE)) return { ext: "png", mime: "image/png" };
  if (buf.length >= 6 && ["GIF87a", "GIF89a"].includes(buf.subarray(0, 6).toString("latin1"))) {
    return { ext: "gif", mime: "image/gif" };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("latin1") === "RIFF" &&
    buf.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return { ext: "webp", mime: "image/webp" };
  }
  return null;
}

const urlOf = (folder, file) => `/api/uploads/images/${folder}/${file}`;

export async function uploadImage(file, folder = "misc", user) {
  if (!FOLDERS[folder]) throw new HttpError(400, `folder phải là một trong: ${Object.keys(FOLDERS).join(", ")}`);
  if (FOLDERS[folder] === "staff" && user.role !== "admin" && user.role !== "developer") {
    throw new HttpError(403, `Chỉ admin / developer được tải ảnh lên thư mục '${folder}'`);
  }
  if (!file) throw new HttpError(400, "Thiếu file ảnh (trường 'file')");
  const type = detectImageType(file.buffer);
  if (!type) throw new HttpError(400, "File không phải ảnh hợp lệ (chỉ nhận jpg, png, gif, webp)");

  const name = `${randomUUID()}.${type.ext}`;
  await getS3().send(
    new PutObjectCommand({
      Bucket: env.s3.bucket,
      Key: `${env.s3.prefix}${folder}/${name}`,
      Body: file.buffer,
      ContentType: type.mime,
      CacheControl: "public, max-age=86400",
    })
  );
  // `url` đặt thẳng vào trường url_img của place / device / device-model / type
  return { key: `${folder}/${name}`, url: urlOf(folder, name), contentType: type.mime, size: file.size };
}

// Lấy ảnh từ S3 (bucket giữ riêng tư, server phát lại ảnh)
export async function getImage(folder, file) {
  if (!FOLDERS[folder] || !FILE_PATTERN.test(file)) throw new HttpError(404, "Không tìm thấy ảnh");
  try {
    return await getS3().send(
      new GetObjectCommand({ Bucket: env.s3.bucket, Key: `${env.s3.prefix}${folder}/${file}` })
    );
  } catch (err) {
    if (err.name === "NoSuchKey" || err.$metadata?.httpStatusCode === 404) {
      throw new HttpError(404, "Không tìm thấy ảnh");
    }
    throw err;
  }
}
