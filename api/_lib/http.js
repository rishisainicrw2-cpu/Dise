import { Buffer } from "node:buffer";

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Cache-Control": "no-store"
};

export function send(res, status, body, extra = {}) {
  for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...extra })) res.setHeader(k, v);
  res.statusCode = status;
  if (typeof body === "string") { res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end(body); return; }
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

export async function readRaw(req, limit = 4.4 * 1024 * 1024) {
  let b = req.body;
  if (Buffer.isBuffer(b)) { if (b.length > limit) throw new HttpError(413, "File too large"); return b; }
  if (typeof b === "string") return Buffer.from(b);
  if (b && typeof b === "object") return Buffer.from(JSON.stringify(b));
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new HttpError(413, "Request too large"); chunks.push(c); }
  return Buffer.concat(chunks);
}

export async function readJson(req, limit = 512 * 1024) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  const raw = await readRaw(req, limit);
  if (!raw.length) return {};
  try { return JSON.parse(raw.toString("utf8")); } catch { throw new HttpError(400, "Invalid JSON"); }
}

export const clientIp = req => String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();

// Best-effort in-memory rate limiter (per server instance; serverless instances do not share memory).
const buckets = new Map();
export function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter(t => now - t < windowMs);
  if (hits.length >= limit) { buckets.set(key, hits); return false; }
  hits.push(now); buckets.set(key, hits);
  if (buckets.size > 5000) for (const [k, v] of buckets) if (!v.length || now - v[v.length - 1] > windowMs) buckets.delete(k);
  return true;
}
export const resetRateLimit = key => buckets.delete(key);

export function wrap(handler) {
  return async (req, res) => {
    try { await handler(req, res); }
    catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message, ...(e.extra || {}) }, e.status === 413 ? { Connection: "close" } : {});
      console.error("Unhandled error:", e && e.message ? e.message : e);
      return send(res, 500, { error: "Something went wrong on the server." });
    }
  };
}
