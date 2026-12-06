import crypto from "node:crypto";
import { cfg, env } from "./env.js";
import { HttpError } from "./http.js";

export async function tg(method, body = {}) {
  const token = env("TELEGRAM_BOT_TOKEN");
  if (!token) throw new HttpError(503, "TELEGRAM_BOT_TOKEN is not configured.");
  const res = await fetch(`${cfg().telegramApi}/bot${token}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!data || !data.ok) throw new HttpError(502, `Telegram: ${(data && data.description) || res.statusText}`);
  return data.result;
}

export const sendMessage = (chat_id, text, extra = {}) =>
  tg("sendMessage", { chat_id, text: String(text).slice(0, 3900), disable_web_page_preview: true, ...extra });
export const answerCallback = (id, text) => tg("answerCallbackQuery", { callback_query_id: id, ...(text ? { text } : {}) });
export const getWebhookInfo = () => tg("getWebhookInfo");
export const getMe = () => tg("getMe");
export const setWebhook = (url, secret) => tg("setWebhook", { url, secret_token: secret, allowed_updates: ["message", "callback_query"] });

export async function downloadFile(file_id, maxBytes = 20 * 1024 * 1024) {
  const token = env("TELEGRAM_BOT_TOKEN");
  const info = await tg("getFile", { file_id });
  if (info.file_size && info.file_size > maxBytes) throw new HttpError(413, "That file is too large (Telegram allows up to 20 MB).");
  const res = await fetch(`${cfg().telegramApi}/file/bot${token}/${info.file_path}`);
  if (!res.ok) throw new HttpError(502, "Could not download the file from Telegram.");
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > maxBytes) throw new HttpError(413, "That file is too large.");
  return { buffer, filePath: info.file_path };
}

// Constant-time check of Telegram's secret header.
export function verifyWebhookSecret(req) {
  const want = env("TELEGRAM_WEBHOOK_SECRET");
  const got = String(req.headers["x-telegram-bot-api-secret-token"] || "");
  if (want.length < 16 || !got) return false;
  const a = crypto.createHash("sha256").update(got).digest(), b = crypto.createHash("sha256").update(want).digest();
  return crypto.timingSafeEqual(a, b);
}
export const isAdminId = id => !!env("TELEGRAM_ADMIN_ID") && String(id) === String(env("TELEGRAM_ADMIN_ID"));
