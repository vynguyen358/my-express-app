import { randomBytes } from "node:crypto";
import User from "../models/User.js";
import { env } from "../config/env.js";
import { HttpError } from "../utils/httpError.js";
import { writeAudit } from "./auditService.js";

// Bot Telegram:
// - Gửi tin (HTML, có thể kèm nút bấm) và sửa tin đã gửi.
// - Liên kết tài khoản: web xin một mã → người dùng mở t.me/<bot>?start=<mã> → bot nhận "/start <mã>" và lưu chat ID.
// - Đọc tin nhắn tới bot bằng long-polling getUpdates (không cần URL công khai / webhook).
//   Mỗi bot chỉ được MỘT server đọc cùng lúc; server thứ hai sẽ nhận lỗi 409.

const LINK_TTL_MINUTES = 10;
const POLL_TIMEOUT_SECONDS = 25;

const log = (...args) => console.log("[telegram]", ...args);

export const telegramEnabled = () => Boolean(env.telegramBotToken);

export const escapeHtml = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

// Gọi Bot API; trả nguyên JSON của Telegram ({ ok, result } hoặc { ok: false, error_code, description })
async function call(method, body = {}, { timeoutMs = 8000, signal } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error("hết thời gian chờ")), timeoutMs);
  const stop = () => ctrl.abort(new Error("đã dừng"));
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const res = await fetch(`https://api.telegram.org/bot${env.telegramBotToken}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    return (await res.json().catch(() => null)) ?? { ok: false, error_code: res.status, description: `HTTP ${res.status}` };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

// Lỗi Telegram → câu dễ hiểu cho người dùng / admin
function explain(r) {
  const d = String(r.description ?? "");
  if (r.error_code === 401) return "TELEGRAM_BOT_TOKEN không hợp lệ (bot đã bị xóa hoặc token đã đổi, lấy lại ở @BotFather)";
  if (r.error_code === 404) return "TELEGRAM_BOT_TOKEN sai định dạng hoặc copy thiếu/thừa ký tự (đúng là dạng 123456789:AAH... lấy từ @BotFather)";
  if (r.error_code === 403) return "Người nhận đã chặn bot hoặc chưa bấm Start với bot";
  if (r.error_code === 400 && /chat not found/i.test(d)) return "Chat ID không đúng hoặc người nhận chưa bấm Start với bot";
  if (r.error_code === 429) return `Telegram giới hạn tốc độ gửi, thử lại sau ${r.parameters?.retry_after ?? "vài"} giây`;
  return `Telegram trả lỗi ${r.error_code ?? ""}: ${d}`.trim();
}

let botUsername = null;
export async function getBotUsername() {
  if (!telegramEnabled()) return null;
  if (botUsername) return botUsername;
  try {
    const r = await call("getMe");
    if (r.ok) botUsername = r.result.username;
    else log("getMe lỗi:", explain(r));
  } catch (err) {
    log("getMe lỗi:", err.message);
  }
  return botUsername;
}

// ---- Hàng đợi gửi ----
// Telegram giới hạn khoảng 30 tin/giây cho cả bot và 1 tin/giây cho mỗi chat; vượt thì trả 429 kèm retry_after.
// Mọi lệnh gửi / sửa tin đi qua một hàng đợi: cách nhau tối thiểu GLOBAL_GAP_MS, mỗi chat cách nhau PER_CHAT_GAP_MS.
// Gặp 429: tạm dừng cả hàng đợi đúng số giây Telegram yêu cầu rồi gửi lại (tối đa MAX_429_RETRIES lần).

const GLOBAL_GAP_MS = 40;
const PER_CHAT_GAP_MS = 1100;
const MAX_429_RETRIES = 3;
const MAX_429_WAIT_SECONDS = 60;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let queueTail = Promise.resolve();
let lastSentAt = 0;
let pausedUntil = 0;
const lastSentByChat = new Map();

function enqueue(chatId, task) {
  const run = queueTail.then(async () => {
    for (;;) {
      const ready = Math.max(pausedUntil, lastSentAt + GLOBAL_GAP_MS, (lastSentByChat.get(chatId) ?? 0) + PER_CHAT_GAP_MS);
      if (ready <= Date.now()) break;
      await delay(ready - Date.now());
    }
    lastSentAt = Date.now();
    lastSentByChat.set(chatId, lastSentAt);
    if (lastSentByChat.size > 500) for (const [k, t] of lastSentByChat) if (lastSentAt - t > PER_CHAT_GAP_MS) lastSentByChat.delete(k);
    return task();
  });
  queueTail = run.catch(() => {});
  return run;
}

async function queuedCall(chatId, method, body) {
  for (let attempt = 0; ; attempt++) {
    const r = await enqueue(String(chatId), () => call(method, body));
    const wait = Number(r.parameters?.retry_after) || 1;
    if (r.error_code !== 429 || attempt >= MAX_429_RETRIES || wait > MAX_429_WAIT_SECONDS) return r;
    pausedUntil = Math.max(pausedUntil, Date.now() + wait * 1000);
    log(`Telegram yêu cầu chờ ${wait} giây (gửi quá nhanh), sẽ gửi lại`);
  }
}

// Lỗi tạm thời (mạng, Telegram quá tải, 429 chờ quá lâu): nên gửi lại sau
const isTransient = (r) => !r.error_code || r.error_code === 429 || r.error_code >= 500;

// Chat không còn nhận được tin (người dùng chặn bot, xóa tài khoản, chat ID sai): gỡ liên kết để không gửi mãi
const isGone = (r) => r.error_code === 403 || (r.error_code === 400 && /chat not found|user is deactivated|bot was kicked/i.test(r.description ?? ""));

async function unlinkChat(chatId, reason) {
  const users = await User.find({ telegram_chat_id: String(chatId) });
  if (!users.length) return;
  await User.updateMany({ telegram_chat_id: String(chatId) }, { $set: { telegram_chat_id: null } });
  for (const user of users) {
    log(`gỡ liên kết @${user.username}: ${reason}`);
    await writeAudit({ action: "user.telegram.unlinked", level: "warn", user, details: `Tự gỡ liên kết Telegram: ${reason}` });
  }
}

// buttons: [[{ text, callback_data } | { text, url }]] (mỗi mảng con là một hàng nút)
// Kết quả: { status: "sent", sent_at, message_id } hoặc { status: "failed", last_error, retryable }
export async function sendMessage(chatId, html, { buttons = null } = {}) {
  if (!telegramEnabled()) return { status: "failed", last_error: "Server chưa cấu hình TELEGRAM_BOT_TOKEN", retryable: false };
  if (!chatId) return { status: "failed", last_error: "Người nhận chưa liên kết Telegram", retryable: false };
  let r;
  try {
    r = await queuedCall(chatId, "sendMessage", {
      chat_id: chatId,
      text: html,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}),
    });
  } catch (err) {
    return { status: "failed", last_error: `Không gửi được Telegram: ${err.message}`, retryable: true };
  }
  if (r.ok) return { status: "sent", sent_at: new Date(), message_id: r.result.message_id };
  if (isGone(r)) {
    await unlinkChat(chatId, explain(r));
    return { status: "failed", last_error: `${explain(r)} (đã gỡ liên kết, cần liên kết lại ở trang Thông tin cá nhân)`, retryable: false };
  }
  return { status: "failed", last_error: explain(r), retryable: isTransient(r) };
}

// Sửa nội dung tin đã gửi và bỏ nút bấm (lỗi thì bỏ qua: tin quá cũ, đã bị xóa, nội dung không đổi…)
export async function editMessage(chatId, messageId, html) {
  if (!telegramEnabled()) return;
  try {
    const r = await queuedCall(chatId, "editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text: html,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: [] },
    });
    if (!r.ok && !/not modified/i.test(r.description ?? "")) log("không sửa được tin:", explain(r));
  } catch (err) {
    log("không sửa được tin:", err.message);
  }
}

// ---- Liên kết tài khoản ----

export async function telegramStatus(user) {
  return {
    enabled: telegramEnabled(),
    bot_username: await getBotUsername(),
    linked: Boolean(user.telegram_chat_id),
    telegram_chat_id: user.telegram_chat_id ?? null,
  };
}

export async function createLink(user) {
  if (!telegramEnabled()) throw new HttpError(503, "Máy chủ chưa cấu hình bot Telegram (TELEGRAM_BOT_TOKEN)");
  const username = await getBotUsername();
  if (!username) throw new HttpError(502, "Không kết nối được Telegram, kiểm tra mạng của máy chủ và TELEGRAM_BOT_TOKEN");
  const code = randomBytes(12).toString("base64url"); // 16 ký tự A-Z a-z 0-9 - _ (hợp lệ cho tham số start)
  const expires_at = new Date(Date.now() + LINK_TTL_MINUTES * 60000);
  await User.updateOne({ _id: user._id }, { $set: { telegram_link_code: code, telegram_link_expires: expires_at } });
  return { url: `https://t.me/${username}?start=${code}`, bot_username: username, expires_at };
}

export async function unlink(user) {
  await User.updateOne({ _id: user._id }, { $set: { telegram_chat_id: null, telegram_link_code: null, telegram_link_expires: null } });
  return User.findById(user._id);
}

export async function sendTest(user) {
  const r = await sendMessage(user.telegram_chat_id, `✅ Tin thử từ SmartHome gửi tới <b>${escapeHtml(user.full_name)}</b>. Cảnh báo sẽ được gửi về đây.`);
  if (r.status !== "sent") throw new HttpError(400, r.last_error);
  return { status: "sent", sent_at: r.sent_at };
}

// ---- Đọc tin nhắn tới bot ----

const reply = (chatId, html) => sendMessage(chatId, html).then((r) => r.status !== "sent" && log("không trả lời được:", r.last_error));

const HELP =
  "Để nhận cảnh báo SmartHome: đăng nhập web, vào <b>Thông tin cá nhân</b> và bấm <b>Liên kết Telegram</b>.\n" +
  "Gửi /huy để ngừng nhận cảnh báo ở chat này.";

async function handleMessage(msg) {
  const chatId = String(msg.chat.id);
  const text = String(msg.text ?? "").trim();
  const isPrivate = msg.chat.type === "private";

  const start = text.match(/^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{1,64}))?$/);
  if (start) {
    const code = start[1];
    if (!code) return reply(chatId, `Xin chào! Chat ID của bạn là <code>${chatId}</code>.\n\n${HELP}`);
    const user = await User.findOneAndUpdate(
      { telegram_link_code: code, telegram_link_expires: { $gt: new Date() }, is_deleted: false },
      { $set: { telegram_chat_id: chatId, telegram_link_code: null, telegram_link_expires: null } },
      { new: true }
    );
    if (!user) return reply(chatId, "❌ Mã liên kết không đúng hoặc đã hết hạn (10 phút). Vào trang Thông tin cá nhân trên web và bấm Liên kết Telegram lại.");
    log(`đã liên kết @${user.username} với chat ${chatId}`);
    await writeAudit({ action: "user.telegram.linked", user, details: "Liên kết Telegram qua bot" });
    return reply(chatId, `✅ Đã liên kết với tài khoản <b>${escapeHtml(user.full_name)}</b> (@${escapeHtml(user.username)}).\nCảnh báo của SmartHome sẽ được gửi về đây.\n\nGửi /huy nếu muốn ngừng nhận.`);
  }

  if (/^\/(huy|stop)(?:@\w+)?$/i.test(text)) {
    const r = await User.updateMany({ telegram_chat_id: chatId }, { $set: { telegram_chat_id: null } });
    return reply(chatId, r.modifiedCount ? `Đã hủy liên kết ${r.modifiedCount} tài khoản. Bạn sẽ không nhận cảnh báo ở đây nữa.` : "Chat này chưa liên kết với tài khoản nào.");
  }

  if (isPrivate && text) return reply(chatId, HELP);
}

// onAction(data, chatId) → câu trả lời ngắn hiện trên Telegram khi bấm nút (vd "Đã xác nhận cảnh báo")
async function handleCallback(cq, onAction) {
  const chatId = String(cq.message?.chat?.id ?? cq.from.id);
  let text = "Nút này không còn dùng được";
  try {
    text = (await onAction?.(String(cq.data ?? ""), chatId)) || text;
  } catch (err) {
    log("lỗi xử lý nút:", err.message);
    text = "Có lỗi, thử lại trên web";
  }
  await call("answerCallbackQuery", { callback_query_id: cq.id, text }).catch(() => {});
}

let running = false;
let poller = null;
let abort = null;

// Chờ ms mili giây, hoặc dừng ngay khi stopTelegram()
const wait = (ms) =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    abort.signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

async function poll(onAction) {
  let offset = 0;
  while (running) {
    try {
      const r = await call(
        "getUpdates",
        { offset, timeout: POLL_TIMEOUT_SECONDS, allowed_updates: ["message", "callback_query"] },
        { timeoutMs: (POLL_TIMEOUT_SECONDS + 10) * 1000, signal: abort.signal }
      );
      if (!r.ok) {
        if (r.error_code === 401 || r.error_code === 404) {
          log(`${explain(r)}. Ngừng đọc tin nhắn tới bot, sửa .env rồi khởi động lại backend.`);
          return;
        }
        if (r.error_code === 409) log("bot đang được nơi khác đọc (server khác chạy cùng token, hoặc bot đặt webhook); thử lại sau 30 giây");
        else log("getUpdates lỗi:", explain(r));
        await wait(r.error_code === 409 ? 30000 : 5000);
        continue;
      }
      for (const u of r.result) {
        offset = u.update_id + 1;
        try {
          if (u.message) await handleMessage(u.message);
          else if (u.callback_query) await handleCallback(u.callback_query, onAction);
        } catch (err) {
          log("lỗi xử lý tin nhắn:", err.message);
        }
      }
    } catch (err) {
      if (!running) return;
      log("mất kết nối tới Telegram:", err.message, "- thử lại sau 5 giây");
      await wait(5000);
    }
  }
}

export function startTelegram({ onAction } = {}) {
  if (!telegramEnabled()) return log("chưa có TELEGRAM_BOT_TOKEN, bỏ qua bot Telegram");
  if (running) return;
  running = true;
  abort = new AbortController();
  getBotUsername().then((u) => u && log(`bot @${u} đang chạy`));
  poller = poll(onAction);
}

export async function stopTelegram() {
  if (!running) return;
  running = false;
  abort?.abort();
  await poller?.catch(() => {});
  poller = null;
}
