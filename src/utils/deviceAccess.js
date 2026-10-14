import Device from "../models/Device.js";
import { HttpError } from "./httpError.js";

// Admin / developer xem mọi thiết bị; user chỉ xem thiết bị mình sở hữu hoặc được chia sẻ
export async function getViewableDevice(id, user) {
  const device = await Device.findById(id);
  if (!device) throw new HttpError(404, "Không tìm thấy thiết bị");
  const privileged = user.role === "admin" || user.role === "developer";
  const mine =
    String(device.owner_id) === String(user._id) ||
    device.shared_with.some((u) => String(u) === String(user._id));
  if (!privileged && !mine) throw new HttpError(403, "Không đủ quyền xem thiết bị này");
  return device;
}
