import Command from "../models/Command.js";
import ComponentModel from "../models/ComponentModel.js";
import DeviceModel from "../models/DeviceModel.js";
import { HttpError } from "../utils/httpError.js";
import { getViewableDevice } from "../utils/deviceAccess.js";
import { isOnline } from "../utils/online.js";
import { emitToDevice } from "./realtimeService.js";
import { publishCommand } from "./downstreamService.js";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

// Tìm loại linh kiện theo id hoặc theo tên (vd "fan-dc")
async function findComponentModel({ componentModelId, model }) {
  if (!componentModelId && !model) throw new HttpError(400, "Thiếu componentModelId hoặc model");
  const found = componentModelId
    ? await ComponentModel.findById(componentModelId)
    : await ComponentModel.findOne({ name: String(model) });
  if (!found) throw new HttpError(400, "Không tìm thấy loại linh kiện");
  return found;
}

// Chuẩn hóa nội dung lệnh theo quy ước của bo: mode=off thì val=0; on kèm mức trong dải của linh kiện
function buildPayload(model, { mode, val }) {
  if (!["on", "off"].includes(mode)) throw new HttpError(400, "mode phải là 'on' hoặc 'off'");
  if (mode === "off") return { model: model.name, mode, val: 0 };

  // Công tắc (switch) bật mà không nêu mức thì dùng mức tối đa
  let level = val;
  if ((level === undefined || level === null || level === "") && model.type === "switch") level = model.range.max;
  if (level === undefined || level === null || level === "" || typeof level === "boolean") {
    throw new HttpError(400, "Thiếu 'val' (mức cần bật)");
  }
  level = Number(level);
  if (!Number.isFinite(level)) throw new HttpError(400, "'val' phải là số");
  if (level < model.range.min || level > model.range.max) {
    throw new HttpError(400, `'val' phải trong khoảng ${model.range.min}…${model.range.max}`);
  }
  if (model.min_start != null && level < model.min_start) {
    throw new HttpError(400, `Thiết bị chỉ chạy từ mức ${model.min_start} trở lên (dùng mode 'off' để tắt)`);
  }
  return { model: model.name, mode, val: level };
}

// Kiểm tra lệnh cho một thiết bị (không gửi): linh kiện phải là actuator có trong mẫu, mức hợp lệ
export async function checkCommand(device, body) {
  const model = await findComponentModel(body);
  if (model.kind !== "actuator") throw new HttpError(400, "Chỉ điều khiển được thiết bị chấp hành (actuator)");

  const template = device.device_model_id ? await DeviceModel.findById(device.device_model_id) : null;
  if (!template?.components.some((c) => String(c) === String(model._id))) {
    throw new HttpError(400, "Thiết bị không có linh kiện này");
  }
  return { model, payload: buildPayload(model, body) };
}

// Gửi lệnh xuống bo và ghi nhật ký; dùng chung cho điều khiển tay, quy tắc tự động và hẹn giờ
export async function issueCommand(device, body, { source = "dashboard", issuedBy = null, ruleId = null } = {}) {
  const { model, payload } = await checkCommand(device, body);
  const topic = await publishCommand(device._id, payload);

  const command = await Command.create({
    device_id: device._id,
    component_model_id: model._id,
    source,
    payload: { mode: payload.mode, val: payload.val },
    topic,
    issued_by: issuedBy,
    rule_id: ruleId,
  });
  emitToDevice(device, "command", { command: command.toJSON() });
  return { ...command.toJSON(), online: isOnline(device) };
}

// Gửi lệnh điều khiển xuống bo: chủ thiết bị, người được chia sẻ, admin và developer
export async function sendCommand(deviceId, body, user) {
  const device = await getViewableDevice(deviceId, user);
  return issueCommand(device, body, { source: "dashboard", issuedBy: user._id });
}

// Nhật ký lệnh đã gửi tới thiết bị (mới nhất trước)
export async function listCommands(deviceId, { componentModelId, limit } = {}, user) {
  const device = await getViewableDevice(deviceId, user);
  let max = DEFAULT_LIMIT;
  if (limit !== undefined) {
    max = Number(limit);
    if (!Number.isInteger(max) || max < 1) throw new HttpError(400, "limit phải là số nguyên dương");
    max = Math.min(max, MAX_LIMIT);
  }
  const filter = { device_id: device._id };
  if (componentModelId) filter.component_model_id = componentModelId;
  const rows = await Command.find(filter).sort({ sent_at: -1 }).limit(max);
  return { deviceId: String(device._id), count: rows.length, items: rows };
}
