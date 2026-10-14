import mongoose from "mongoose";

const { UUID } = mongoose.Schema.Types;

const DAY = 24 * 60 * 60;

export const CONTROL_MODES = ["on", "off"];
// command: bo vừa chạy lệnh từ xa (phản hồi) · button: người dùng bấm nút A/B tại bo
export const CONTROL_SOURCES = ["command", "button"];

// Trạng thái thật của thiết bị chấp hành bo báo lên (collection time-series `control_upstream`).
// Mỗi bản ghi: { ts, deviceId, componentModelId, mode, val, source }
const controlUpstreamSchema = new mongoose.Schema(
  {
    ts: { type: Date, required: true },
    meta: {
      deviceId: { type: UUID, required: true },
      componentModelId: { type: UUID, required: true },
    },
    mode: { type: String, enum: CONTROL_MODES, required: true },
    // mode = off thì val = 0; mode = on kèm mức (quạt, đèn 0–100 %, servo 0–180°)
    val: { type: Number, required: true },
    source: { type: String, enum: CONTROL_SOURCES, required: true },
  },
  {
    collection: "control_upstream",
    versionKey: false,
    timeseries: { timeField: "ts", metaField: "meta", granularity: "seconds" },
    expireAfterSeconds: 90 * DAY, // tự xóa sau 90 ngày (như nhật ký lệnh)
  }
);

controlUpstreamSchema.index({ "meta.deviceId": 1, "meta.componentModelId": 1, ts: -1 });

export default mongoose.model("ControlUpstream", controlUpstreamSchema);
