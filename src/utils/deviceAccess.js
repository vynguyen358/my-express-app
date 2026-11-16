import Device from "../models/Device.js";
import { HttpError } from "./httpError.js";

// Kỹ thuật viên (role developer) chỉ quản lý thiết bị còn trong kho (chưa có chủ) và thiết bị do mình lắp đặt
export function technicianCanSee(device, user) {
  return !device.owner_id || String(device.installed_by) === String(user._id);
}

// Điều kiện lọc Mongo tương ứng, dùng cho danh sách
export const technicianFilter = (user) => ({ $or: [{ owner_id: null }, { installed_by: user._id }] });

// Admin xem mọi thiết bị; kỹ thuật viên theo technicianCanSee; user chỉ xem thiết bị mình sở hữu hoặc được chia sẻ
export async function getViewableDevice(id, user) {
  const device = await Device.findById(id);
  if (!device) throw new HttpError(404, "Không tìm thấy thiết bị");
  if (user.role === "admin") return device;
  if (user.role === "developer") {
    if (!technicianCanSee(device, user)) throw new HttpError(403, "Thiết bị này không do bạn lắp đặt");
    return device;
  }
  const mine =
    String(device.owner_id) === String(user._id) ||
    device.shared_with.some((u) => String(u) === String(user._id));
  if (!mine) throw new HttpError(403, "Không đủ quyền xem thiết bị này");
  return device;
}

// Middleware cho các route /devices/:id dành cho nhân viên
export async function staffDeviceScope(req, res, next) {
  await getViewableDevice(req.params.id, req.user);
  next();
}
