// /api/auth?action=login|logout|session
import { login, readSession, cookie } from "./_lib/auth.js";
import { HttpError, readJson, send, wrap } from "./_lib/http.js";
import { logActivity } from "./_lib/activity.js";
import { sendMessage } from "./_lib/telegram.js";
import { env } from "./_lib/env.js";

// Log the event and (best effort) warn the administrator on Telegram.
async function logAndAlert(e) {
  await logActivity(e);
  const id = env("TELEGRAM_ADMIN_ID");
  if (!id || !env("TELEGRAM_BOT_TOKEN")) return;
  const text = e.action === "login_failed"
    ? "⚠️ Failed dashboard login attempt (wrong password). If this was not you, change ADMIN_PASSWORD in Vercel."
    : "🔐 Dashboard login successful. If this was not you, change ADMIN_PASSWORD in Vercel now.";
  try { await sendMessage(id, text); } catch { /* alert is best effort */ }
}

export default wrap(async (req, res) => {
  const action = new URL(req.url, "http://x").searchParams.get("action") || "session";
  if (action === "session" && req.method === "GET") {
    return send(res, 200, { loggedIn: !!readSession(req) });
  }
  if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
  if (req.headers["x-requested-with"] !== "dise-dashboard") throw new HttpError(403, "Blocked request.");
  if (action === "login") {
    const body = await readJson(req, 4096);
    return login(req, res, body.password, logAndAlert);
  }
  if (action === "logout") return send(res, 200, { ok: true }, { "Set-Cookie": cookie("", 0) });
  throw new HttpError(404, "Unknown action.");
});
