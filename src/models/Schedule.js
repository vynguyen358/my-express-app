import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { actionSchema } from "./ThresholdRule.js";

const { UUID } = mongoose.Schema.Types;

// Lịch hẹn giờ (collection `schedules`): đến giờ `time` vào các ngày `days` thì gửi `action` xuống bo.
// Giờ tính theo múi giờ của server (SCHEDULE_TZ, mặc định Asia/Ho_Chi_Minh).
const scheduleSchema = new mongoose.Schema(
  {
    _id: { type: UUID, default: () => randomUUID() },
    device_id: { type: UUID, required: true, index: true },
    name: { type: String, required: true, trim: true },
    enabled: { type: Boolean, default: true },
    time: { type: String, required: true, match: [/^([01]\d|2[0-3]):[0-5]\d$/, "time phải có dạng HH:mm"] },
    // 0 = Chủ nhật … 6 = Thứ bảy; mảng rỗng = mọi ngày
    days: { type: [Number], default: [], validate: [(a) => a.every((d) => Number.isInteger(d) && d >= 0 && d <= 6), "days chỉ gồm số 0…6"] },
    action: { type: actionSchema, required: true },
    last_run_at: { type: Date, default: null },
    created_by: { type: UUID, default: null },
  },
  {
    collection: "schedules",
    versionKey: false,
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

scheduleSchema.index({ enabled: 1, time: 1 });

export default mongoose.model("Schedule", scheduleSchema);
