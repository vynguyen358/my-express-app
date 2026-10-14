import { Router } from "express";
import healthRoutes from "./health.routes.js";

const router = Router();

router.use("/health", healthRoutes);
// Thêm các nhóm route khác ở đây, ví dụ:
// router.use("/users", userRoutes);
// router.use("/devices", deviceRoutes);

export default router;
