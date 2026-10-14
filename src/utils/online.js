// Thiết bị coi là offline nếu quá chừng này không có tin nào gửi lên
export const ONLINE_TIMEOUT_MS = 60 * 1000;

export function isOnline(device, now = Date.now()) {
  if (!device.last_seen) return false;
  return now - new Date(device.last_seen).getTime() <= ONLINE_TIMEOUT_MS;
}
