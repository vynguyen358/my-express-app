import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

// Loại thiết bị (collection `types`): Quạt, Đèn, Rèm…
const deviceTypeSchema = new mongoose.Schema(
  {
    _id: { type: mongoose.Schema.Types.UUID, default: () => randomUUID() },
    name: { type: String, required: true, unique: true, trim: true },
    url_img: { type: String, default: null },
  },
  { collection: "types", versionKey: false }
);

export default mongoose.model("DeviceType", deviceTypeSchema);
