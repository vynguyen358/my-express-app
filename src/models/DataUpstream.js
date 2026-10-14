import mongoose from "mongoose";

const { UUID } = mongoose.Schema.Types;

const DAY = 24 * 60 * 60;

// Dữ liệu đo bo gửi lên (collection time-series `data_upstream`):
// số đo của cảm biến và giá trị hiện tại của thiết bị chấp hành.
// Mỗi bản ghi: { ts, deviceId, componentModelId, value }; hai id nằm trong `meta` để gom bucket.
const dataUpstreamSchema = new mongoose.Schema(
  {
    ts: { type: Date, required: true },
    meta: {
      deviceId: { type: UUID, required: true },
      componentModelId: { type: UUID, required: true },
    },
    value: { type: Number, required: true },
  },
  {
    collection: "data_upstream",
    versionKey: false,
    timeseries: { timeField: "ts", metaField: "meta", granularity: "seconds" },
    expireAfterSeconds: 180 * DAY, // tự xóa sau 180 ngày
  }
);

dataUpstreamSchema.index({ "meta.deviceId": 1, "meta.componentModelId": 1, ts: -1 });

export default mongoose.model("DataUpstream", dataUpstreamSchema);
