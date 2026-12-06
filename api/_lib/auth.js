import crypto from "node:crypto";
import { env } from "./env.js";
import { HttpError, clientIp, rateLimit, resetRateLimit, send } from "./http.js";

const SESSION_HOURS = 12;
const b64u = b => Buffer.from(b).toString("base64url");
const sha = s => crypto.createHash("sha256").update(String(s)).digest();
const safeEq = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

function secret() {
  const s = env("SESSION_SECRET");
  if (s.length < 32) throw new HttpError(500, "Server is not configured: SESSION_SECRET (32+ characters) is missing.");
  return s;
}
const hmac = data => crypto.createHmac("sha256", secret()).update(data).digest("base64url");

export function makeSession() {
  const payload = b64u(JSON.stringify({ exp: Date.now() + SESSION_HOURS * 3600e3, sid: crypto.randomBytes(8).toString("hex") }));
  return `${payload}.${hmac(payload)}`;
}
export function readSession(req) {
  const m = /(?:^|;\s*)dise_session=([^;]+)/.exec(req.headers.cookie || "");
  if (!m) return null;
  const [payload, sig] = m[1].split(".");
  if (!payload || !sig) return null;
  let good; try { good = crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(hmac(payload))); } catch { return null; }
  if (!good) return null;
  try { const s = JSON.parse(Buffer.from(payload, "base64url").toString()); return s.exp > Date.now() ? s : null; } catch { return null; }
}
export const cookie = (value, maxAge) =>
  `dise_session=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

// Every admin API call: valid session cookie + a custom header (blocks cross-site form posts).
export function requireAdmin(req) {
  const s = readSession(req);
  if (!s) throw new HttpError(401, "Please log in.");
  if (req.method !== "GET" && req.headers["x-requested-with"] !== "dise-dashboard") throw new HttpError(403, "Blocked request.");
  return s;
}

export async function login(req, res, password, logFn) {
  const ip = clientIp(req);
  const key = `login:${ip}`;
  if (!rateLimit(key, 6, 10 * 60e3)) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");
  const expected = env("ADMIN_PASSWORD");
  if (!expected) throw new HttpError(500, "Server is not configured: ADMIN_PASSWORD is missing.");
  const ok = typeof password === "string" && password.length > 0 && safeEq(password, expected);
  if (!ok) {
    await new Promise(r => setTimeout(r, 600));
    if (logFn) await logFn({ actor: ip, action: "login_failed", summary: "Wrong password" });
    throw new HttpError(401, "Wrong password.");
  }
  resetRateLimit(key);
  if (logFn) await logFn({ actor: ip, action: "login", summary: "Admin logged in" });
  send(res, 200, { ok: true }, { "Set-Cookie": cookie(makeSession(), SESSION_HOURS * 3600) });
}
