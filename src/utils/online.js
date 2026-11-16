// Thiết bị coi là offline nếu quá chừng này không có tin nào gửi lên.
// Giá trị đổi được trong Cấu hình hệ thống (offline_after_seconds); export let để nơi import thấy giá trị mới.
export let ONLINE_TIMEOUT_MS = 60 * 1000;

export function setOnlineTimeoutSeconds(seconds) {
  if (Number.isFinite(seconds) && seconds > 0) ONLINE_TIMEOUT_MS = seconds * 1000;
}

export function isOnline(device, now = Date.now()) {
  if (!device.last_seen) return false;
  return now - new Date(device.last_seen).getTime() <= ONLINE_TIMEOUT_MS;
}
