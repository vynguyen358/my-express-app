import DeviceModel from "../models/DeviceModel.js";
import ComponentModel from "../models/ComponentModel.js";
import DataUpstream from "../models/DataUpstream.js";
import ControlUpstream from "../models/ControlUpstream.js";
import { HttpError } from "../utils/httpError.js";
import { toUuid } from "../utils/refs.js";
import { getViewableDevice } from "../utils/deviceAccess.js";
import { isOnline, ONLINE_TIMEOUT_MS } from "../utils/online.js";

// Đọc dữ liệu của một thiết bị: lịch sử (data, control), giá trị mới nhất và online/offline.
// Chủ thiết bị, người được chia sẻ, admin và developer xem được (kiểm tra trong getViewableDevice).

// ---- Lịch sử ----

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1000;

function parseDate(value, name) {
  if (value === undefined) return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `${name} không phải thời gian hợp lệ (ISO 8601)`);
  return d;
}

function parseLimit(value) {
  if (value === undefined) return DEFAULT_LIMIT;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, "limit phải là số nguyên dương");
  return Math.min(n, MAX_LIMIT);
}

// Lịch sử của một thiết bị, có thể lọc theo loại linh kiện và khoảng thời gian
async function history(Model, device, { componentModelId, from, to, limit, order }, toItem) {
  const filter = { "meta.deviceId": device._id };
  if (componentModelId) filter["meta.componentModelId"] = componentModelId;
  const f = parseDate(from, "from");
  const t = parseDate(to, "to");
  if (f || t) filter.ts = { ...(f && { $gte: f }), ...(t && { $lte: t }) };
  if (order !== undefined && !["asc", "desc"].includes(order)) {
    throw new HttpError(400, "order phải là asc hoặc desc");
  }

  const rows = await Model.find(filter)
    .sort({ ts: order === "asc" ? 1 : -1 })
    .limit(parseLimit(limit))
    .lean();
  const items = rows.map(toItem);
  return { deviceId: String(device._id), count: items.length, items };
}

// Lịch sử số đo (collection data_upstream)
export async function dataHistory(id, query, user) {
  const device = await getViewableDevice(id, user);
  return history(DataUpstream, device, query, (r) => ({
    ts: r.ts,
    componentModelId: String(r.meta.componentModelId),
    value: r.value,
  }));
}

// Lịch sử trạng thái điều khiển (collection control_upstream)
export async function controlHistory(id, query, user) {
  const device = await getViewableDevice(id, user);
  return history(ControlUpstream, device, query, (r) => ({
    ts: r.ts,
    componentModelId: String(r.meta.componentModelId),
    mode: r.mode,
    val: r.val,
    source: r.source,
  }));
}

// ---- Giá trị mới nhất ----

// Mỗi collection một aggregate (sort + group $first), linh kiện lấy bằng một truy vấn $in – không N+1
export async function latest(id, { componentModelId } = {}, user) {
  const device = await getViewableDevice(id, user);
  const match = { "meta.deviceId": toUuid(device._id) };
  if (componentModelId) match["meta.componentModelId"] = toUuid(componentModelId, "componentModelId");
  const lastBy = (fields) => [
    { $match: match },
    { $sort: { ts: -1 } },
    { $group: { _id: "$meta.componentModelId", ts: { $first: "$ts" }, ...fields } },
  ];

  const [dataRows, controlRows, template] = await Promise.all([
    DataUpstream.aggregate(lastBy({ value: { $first: "$value" } })),
    ControlUpstream.aggregate(
      lastBy({ mode: { $first: "$mode" }, val: { $first: "$val" }, source: { $first: "$source" } })
    ),
    device.device_model_id ? DeviceModel.findById(device.device_model_id) : null,
  ]);
  const dataBy = new Map(dataRows.map((r) => [String(r._id), r]));
  const controlBy = new Map(controlRows.map((r) => [String(r._id), r]));

  // Linh kiện theo thứ tự trong mẫu, kèm các linh kiện đã từng gửi dữ liệu mà không có trong mẫu
  const ids = [
    ...new Set([...(template?.components ?? []).map(String), ...dataBy.keys(), ...controlBy.keys()]),
  ].filter((cid) => !componentModelId || cid === String(componentModelId));
  const models = await ComponentModel.find({ _id: { $in: ids } });
  const modelBy = new Map(models.map((m) => [String(m._id), m]));

  const components = ids
    .filter((cid) => modelBy.has(cid))
    .map((cid) => {
      const d = dataBy.get(cid);
      const c = controlBy.get(cid);
      const times = [d?.ts, c?.ts].filter(Boolean);
      return {
        componentModel: modelBy.get(cid).toJSON(),
        data: d ? { value: d.value, ts: d.ts } : null,
        control: c ? { mode: c.mode, val: c.val, source: c.source, ts: c.ts } : null,
        lastUpdate: times.length ? new Date(Math.max(...times)) : null,
      };
    });
  return { deviceId: String(device._id), components };
}

// ---- Online / offline ----

// Online nếu từ gói tin MQTT cuối cùng (devices.last_seen, do bộ nhận MQTT cập nhật) tới hiện tại
// chưa quá 1 phút; quá 1 phút chưa có tin mới (hoặc chưa từng có tin) là offline.
export async function status(id, user) {
  const device = await getViewableDevice(id, user);
  const now = Date.now();
  const lastSeen = device.last_seen ?? null;
  return {
    deviceId: String(device._id),
    online: isOnline(device, now),
    last_seen: lastSeen,
    seconds_since_last_seen: lastSeen ? Math.round((now - new Date(lastSeen).getTime()) / 1000) : null,
    offline_after_seconds: ONLINE_TIMEOUT_MS / 1000,
  };
}
