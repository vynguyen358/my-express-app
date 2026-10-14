import { pipeline } from "node:stream/promises";
import * as images from "../services/imageService.js";

export const upload = async (req, res) =>
  res.status(201).json(await images.uploadImage(req.file, req.body?.folder, req.user));

export const get = async (req, res) => {
  const img = await images.getImage(req.params.folder, req.params.file);
  res.set({
    "Content-Type": img.ContentType || "application/octet-stream",
    "Cache-Control": "public, max-age=86400",
    "X-Content-Type-Options": "nosniff",
    ...(img.ContentLength && { "Content-Length": String(img.ContentLength) }),
  });
  await pipeline(img.Body, res);
};
