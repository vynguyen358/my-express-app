import { S3Client } from "@aws-sdk/client-s3";
import { env } from "../config/env.js";
import { HttpError } from "./httpError.js";

let client = null;

// Tạo S3Client khi cần dùng; thiếu cấu hình thì báo 503 thay vì làm sập server
export function getS3() {
  if (client) return client;
  if (!env.s3.bucket || !env.s3.region || !env.s3.hasCredentials) {
    throw new HttpError(
      503,
      "Chưa cấu hình lưu trữ ảnh (S3_BUCKET, S3_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY)"
    );
  }
  client = new S3Client({ region: env.s3.region });
  return client;
}

// Thay client (dùng khi test với S3 giả)
export function setS3Client(c) {
  client = c;
}
