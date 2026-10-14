import Place, { PLACE_TYPES, PARENT_TYPES } from "../models/Place.js";
import Device from "../models/Device.js";
import { HttpError } from "../utils/httpError.js";
import { assertExists } from "../utils/refs.js";
import { isOnline } from "../utils/online.js";

const isAdmin = (u) => u.role === "admin";
const same = (a, b) => String(a ?? "") === String(b ?? "");

async function loadPlace(id, label = "Không tìm thấy vị trí", status = 404) {
  const place = await Place.findById(id);
  if (!place) throw new HttpError(status, label);
  return place;
}

// Admin thao tác mọi vị trí; user chỉ thao tác vị trí của mình
function assertAccess(place, actor) {
  if (!isAdmin(actor) && !same(place.user_id, actor._id)) {
    throw new HttpError(403, "Không đủ quyền truy cập vị trí này");
  }
}

export async function getPlace(id, actor) {
  const place = await loadPlace(id);
  assertAccess(place, actor);
  return place;
}

function scopeFilter(actor, user_id) {
  if (!isAdmin(actor)) return { user_id: actor._id };
  return user_id ? { user_id } : {};
}

export async function listPlaces({ parent_id, type, user_id }, actor) {
  const filter = scopeFilter(actor, user_id);
  if (parent_id !== undefined) filter.parent_id = parent_id === "null" ? null : parent_id;
  if (type) filter.type = String(type);
  return Place.find(filter).sort({ order: 1, name: 1 });
}

// Cây lồng nhau: [{ ...nhà, children: [{ ...tầng, children: [...] }] }]
export async function placeTree({ user_id }, actor) {
  const places = await Place.find(scopeFilter(actor, user_id)).sort({ order: 1, name: 1 });
  const nodes = new Map(places.map((p) => [String(p._id), { ...p.toJSON(), children: [] }]));
  const roots = [];
  for (const node of nodes.values()) {
    const parent = node.parent_id && nodes.get(String(node.parent_id));
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

function assertParentType(type, parent) {
  if (type === "home") {
    if (parent) throw new HttpError(400, "Nhà (home) là gốc, không có parent_id");
    return;
  }
  if (!parent) throw new HttpError(400, `${type} cần parent_id`);
  if (!PARENT_TYPES[type].includes(parent.type)) {
    throw new HttpError(400, `${type} chỉ được nằm trong: ${PARENT_TYPES[type].join(", ")}`);
  }
}

async function nextOrder(parent_id) {
  const last = await Place.findOne({ parent_id }).sort({ order: -1 });
  return last ? last.order + 1 : 0;
}

export async function createPlace(data, actor) {
  const { name, type, parent_id, url_img, order } = data;
  if (!name) throw new HttpError(400, "Thiếu trường 'name'");
  if (!PLACE_TYPES.includes(type)) throw new HttpError(400, `type phải là một trong: ${PLACE_TYPES.join(", ")}`);

  let user_id = actor._id;
  if (isAdmin(actor) && data.user_id) {
    await assertExists("users", data.user_id, "user_id", { is_deleted: false });
    user_id = data.user_id;
  }

  let parent = null;
  if (parent_id) {
    parent = await loadPlace(parent_id, "parent_id không tồn tại", 400);
    assertAccess(parent, actor);
    user_id = parent.user_id; // vị trí con luôn cùng người quản lý với cha
  }
  assertParentType(type, parent);

  return Place.create({
    user_id,
    parent_id: parent?._id ?? null,
    name,
    type,
    ancestors: parent ? [...parent.ancestors, parent._id] : [],
    url_img,
    order: order ?? (await nextOrder(parent?._id ?? null)),
  });
}

export async function updatePlace(id, data, actor) {
  const place = await getPlace(id, actor);
  for (const k of ["name", "url_img", "order"]) {
    if (data[k] !== undefined) place[k] = data[k];
  }

  // Di chuyển sang cha khác: cập nhật ancestors của chính nó và toàn bộ cây con
  if (data.parent_id !== undefined && !same(data.parent_id, place.parent_id)) {
    if (place.type === "home") throw new HttpError(400, "Nhà (home) không thể di chuyển");
    const parent = await loadPlace(data.parent_id, "parent_id không tồn tại", 400);
    assertAccess(parent, actor);
    if (!same(parent.user_id, place.user_id)) throw new HttpError(400, "Không thể chuyển sang vị trí của người khác");
    assertParentType(place.type, parent);
    if (same(parent._id, place._id) || parent.ancestors.some((a) => same(a, place._id))) {
      throw new HttpError(400, "Không thể chuyển vị trí vào chính nó hoặc cây con của nó");
    }

    const newAncestors = [...parent.ancestors, parent._id];
    const descendants = await Place.find({ ancestors: place._id });
    if (descendants.length) {
      await Place.bulkWrite(
        descendants.map((d) => {
          const idx = d.ancestors.findIndex((a) => same(a, place._id));
          return {
            updateOne: {
              filter: { _id: d._id },
              update: { $set: { ancestors: [...newAncestors, place._id, ...d.ancestors.slice(idx + 1)] } },
            },
          };
        })
      );
    }
    place.parent_id = parent._id;
    place.ancestors = newAncestors;
    if (data.order === undefined) place.order = await nextOrder(parent._id);
  }

  await place.save();
  return place;
}

// Thiết bị đặt tại một vị trí; recursive=true thì gồm cả thiết bị ở các vị trí con (qua ancestors, 1 truy vấn)
export async function listPlaceDevices(id, { recursive } = {}, actor) {
  const place = await getPlace(id, actor);
  const ids = [place._id];
  if (recursive === true || recursive === "true") {
    const children = await Place.find({ ancestors: place._id }, "_id");
    ids.push(...children.map((c) => c._id));
  }
  const devices = await Device.find({ place_id: { $in: ids } })
    .select("-registration_code")
    .sort({ order: 1, device_name: 1 });
  // online tính lúc đọc: có tin trong vòng 1 phút
  return devices.map((d) => ({ ...d.toJSON(), online: isOnline(d) }));
}

// Không xóa vị trí còn vị trí con hoặc còn thiết bị
export async function deletePlace(id, actor) {
  const place = await getPlace(id, actor);
  const children = await Place.countDocuments({ parent_id: place._id });
  if (children > 0) throw new HttpError(409, `Vị trí còn ${children} vị trí con`);
  const devices = await Device.countDocuments({ place_id: place._id });
  if (devices > 0) throw new HttpError(409, `Vị trí còn ${devices} thiết bị`);
  await place.deleteOne();
}
