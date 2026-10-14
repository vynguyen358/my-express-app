import { Router } from "express";
import mongoose from "mongoose";

const router = Router();

// GET /api/health – kiểm tra server và kết nối database
router.get("/", (req, res) => {
  const states = ["disconnected", "connected", "connecting", "disconnecting"];
  res.json({
    status: "ok",
    uptime: Math.round(process.uptime()),
    database: states[mongoose.connection.readyState] ?? "unknown",
    time: new Date().toISOString(),
  });
});

export default router;
