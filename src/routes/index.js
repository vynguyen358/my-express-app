import { Router } from "express";
import healthRoutes from "./healthRoutes.js";
import authRoutes from "./authRoutes.js";
import userRoutes from "./userRoutes.js";
import componentModelRoutes from "./componentModelRoutes.js";
import placeRoutes from "./placeRoutes.js";
import deviceTypeRoutes from "./deviceTypeRoutes.js";
import deviceModelRoutes from "./deviceModelRoutes.js";
import telemetryRoutes from "./telemetryRoutes.js";
import imageRoutes from "./imageRoutes.js";
import commandRoutes from "./commandRoutes.js";
import deviceRoutes from "./deviceRoutes.js";

const router = Router();

router.use("/health", healthRoutes);
router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/component-models", componentModelRoutes);
router.use("/places", placeRoutes);
router.use("/types", deviceTypeRoutes);
router.use("/device-models", deviceModelRoutes);
router.use("/uploads/images", imageRoutes);
router.use("/devices", telemetryRoutes);
router.use("/devices", commandRoutes);
router.use("/devices", deviceRoutes);
// Thêm các nhóm route khác ở đây, ví dụ:
// router.use("/threshold-rules", thresholdRuleRoutes);

export default router;
