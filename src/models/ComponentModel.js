import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

export const MODEL_KINDS = ["sensor", "actuator"];
export const CONTROL_TYPES = ["slider", "switch"];

// Loại linh kiện (collection `component_models`): dải đo, đơn vị, tên feed MQTT
const componentModelSchema = new mongoose.Schema(
  {
    _id: { type: mongoose.Schema.Types.UUID, default: () => randomUUID() },
    // Mã ngắn duy nhất, dùng làm tên feed upstream (dht20-temp, fan-dc…)
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      match: [/^[a-z0-9-]+$/, "name chỉ gồm chữ thường, số và dấu '-'"],
    },
    label: { type: String, trim: true },
    description: { type: String, default: "", trim: true },
    // Tên driver trên firmware Yolo:Bit điều khiển linh kiện này (dht20_temp, pwm_percent…)
    driver: {
      type: String,
      required: true,
      trim: true,
      match: [/^[a-z0-9_]+$/, "driver chỉ gồm chữ thường, số và dấu '_'"],
    },
    kind: { type: String, enum: MODEL_KINDS, required: true },
    metric: { type: String, required: true, trim: true, index: true },
    unit: { type: String, required: true, trim: true },
    range: {
      min: { type: Number, required: true },
      max: { type: Number, required: true },
    },
    // Mức tối thiểu để thiết bị chạy (vd quạt 30%)
    min_start: { type: Number, default: null },
    // Kiểu điều khiển trên giao diện (chỉ actuator)
    type: { type: String, enum: [...CONTROL_TYPES, null], default: null },
  },
  { collection: "component_models", versionKey: false }
);

componentModelSchema.pre("validate", function () {
  if (this.range?.min != null && this.range?.max != null && this.range.min >= this.range.max) {
    this.invalidate("range", "range.min phải nhỏ hơn range.max");
  }
  if (this.kind === "sensor" && this.type) {
    this.invalidate("type", "sensor không có kiểu điều khiển (type)");
  }
});

export default mongoose.model("ComponentModel", componentModelSchema);
