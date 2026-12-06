// Admin API (one function, many actions): /api/admin/<action>  (rewritten to /api/admin?action=<action>)
import { requireAdmin } from "./_lib/auth.js";
import { HttpError, clientIp, rateLimit, readJson, readRaw, send, wrap } from "./_lib/http.js";
import { SCHEMA, SECTION_KEYS, normalizeContent } from "./_lib/content.js";
import { cfg, configStatus } from "./_lib/env.js";
import { cancelDraft, getDraft, loadCurrent, previewOf, proposeFromContent, proposeFromInstruction, publishDraft } from "./_lib/flow.js";
import { deployState, lastCommit } from "./_lib/github.js";
import { mediaDel, mediaList, mediaPut } from "./_lib/storage.js";
import { WEB_UPLOAD_LIMIT, mediaPath, validateUpload } from "./_lib/files.js";
import { logActivity, readLogs } from "./_lib/activity.js";
import { getMe, getWebhookInfo, setWebhook } from "./_lib/telegram.js";
import { env } from "./_lib/env.js";

const hdr = (req, k) => decodeURIComponent(String(req.headers[k] || "")).slice(0, 120);
const isUrlUsed = (content, url) => JSON.stringify(content).includes(JSON.stringify(url).slice(1, -1));

async function upload(req) {
  const name = hdr(req, "x-file-name") || "file";
  const buf = await readRaw(req, WEB_UPLOAD_LIMIT + 1024);
  const v = validateUpload(buf, name, { maxBytes: WEB_UPLOAD_LIMIT });
  if (!v.ok) throw new HttpError(400, v.error);
  const pathname = mediaPath({ category: hdr(req, "x-category") || "other", cls: hdr(req, "x-class"), subject: hdr(req, "x-subject"), name, ext: v.ext });
  const saved = await mediaPut(pathname, buf, v.contentType);
  return { url: saved.url, pathname: saved.pathname, name, kind: v.kind, size: buf.length };
}

const handlers = {
  async schema() { return { schema: SCHEMA, sections: SECTION_KEYS }; },

  async content() { const c = await loadCurrent(); return { content: c.content, sha: c.sha }; },

  async status() {
    const out = { config: configStatus(), site: cfg().siteUrl, repo: cfg().repo, branch: cfg().branch, model: cfg().aiModel };
    try {
      const [c, last] = await Promise.all([loadCurrent(), lastCommit()]);
      out.counts = { notices: c.content.notices.length, courses: c.content.courses.length, teachers: c.content.teachers.length, gallery: c.content.gallery.length, materials: c.content.materials.length, toppers: c.content.toppers.length };
      out.lastCommit = last; out.deploy = await deployState(last.sha);
    } catch (e) { out.githubError = e.message; }
    return out;
  },

  async logs(req, p) { return { logs: await readLogs(Math.min(200, Math.max(1, Number(p?.get("limit")) || 60))) }; },
  async files() { return { files: (await mediaList()).sort((a, b) => String(b.uploadedAt).localeCompare(String(a.uploadedAt))) }; },

  async draft(req, q) { const d = await getDraft(q.get("id")); return { preview: previewOf(d), status: d.status }; },

  async propose(req) {
    const b = await readJson(req);
    if (!b.content || typeof b.content !== "object") throw new HttpError(400, "Missing content.");
    const d = await proposeFromContent(b.content, { source: "dashboard", summary: String(b.summary || "Edited from the dashboard") });
    return { preview: previewOf(d) };
  },

  async assistant(req) {
    const b = await readJson(req);
    const files = Array.isArray(b.files) ? b.files.slice(0, 5).filter(f => f && typeof f.url === "string").map(f => ({ url: f.url, name: String(f.name || "").slice(0, 100), kind: String(f.kind || "").slice(0, 10) })) : [];
    const r = await proposeFromInstruction(b.instruction, files, { source: "dashboard-ai" });
    if (r.draft) return { preview: previewOf(r.draft) };
    return { clarification: r.clarification, summary: r.summary };
  },

  async publish(req) {
    const b = await readJson(req, 4096);
    const r = await publishDraft(String(b.id));
    return { ok: true, ...r, deploy: "building" };
  },
  async cancel(req) { const b = await readJson(req, 4096); await cancelDraft(String(b.id)); return { ok: true }; },
  async deploy(req, q) { const sha = String(q.get("sha") || ""); if (!/^[a-f0-9]{40}$/.test(sha)) throw new HttpError(400, "Bad sha."); return { state: await deployState(sha) }; },

  async upload(req) {
    const f = await upload(req);
    await logActivity({ action: "file_uploaded", summary: `${f.name} (${f.kind}, ${Math.round(f.size / 1024)} KB)`, meta: { url: f.url } });
    return { file: f };
  },

  // Upload a new version of a file and prepare a draft that points every use of the old link to the new one.
  async "replace-file"(req) {
    const oldUrl = decodeURIComponent(String(req.headers["x-replace-url"] || ""));
    const cur = await loadCurrent();
    if (!oldUrl || !isUrlUsed(cur.content, oldUrl)) throw new HttpError(400, "That file is not used on the website, so there is nothing to replace. Upload a new file instead.");
    const f = await upload(req);
    const next = JSON.parse(JSON.stringify(cur.content).split(JSON.stringify(oldUrl).slice(1, -1)).join(JSON.stringify(f.url).slice(1, -1)));
    const d = await proposeFromContent(next, { source: "dashboard", summary: `Replace file ${f.name}` });
    await logActivity({ action: "file_uploaded", summary: `Replacement ${f.name}`, meta: { url: f.url } });
    return { file: f, preview: previewOf(d) };
  },

  async "delete-file"(req) {
    const b = await readJson(req, 4096);
    const url = String(b.url || "");
    if (!/^https:\/\/[^\s]+$/.test(url) && !/^https:\/\/media\.local\.test\//.test(url)) throw new HttpError(400, "Bad file link.");
    const cur = await loadCurrent();
    if (isUrlUsed(cur.content, url)) throw new HttpError(409, "This file is still used on the website. Remove it from the website first (publish), then delete it.");
    await mediaDel(url);
    await logActivity({ action: "file_deleted", summary: url.split("/").pop(), meta: { url } });
    return { ok: true };
  },

  async "telegram-info"() {
    if (!env("TELEGRAM_BOT_TOKEN")) return { configured: false };
    try {
      const [me, wh] = await Promise.all([getMe(), getWebhookInfo()]);
      return { configured: true, bot: me.username, webhookSet: !!wh.url, webhookUrl: wh.url || "", pending: wh.pending_update_count, lastError: wh.last_error_message || "" };
    } catch (e) { return { configured: true, error: e.message }; }
  },
  async "telegram-setup"(req) {
    if (!env("TELEGRAM_WEBHOOK_SECRET") || env("TELEGRAM_WEBHOOK_SECRET").length < 16) throw new HttpError(400, "TELEGRAM_WEBHOOK_SECRET (16+ characters) is missing in the Vercel environment variables.");
    if (!env("TELEGRAM_ADMIN_ID")) throw new HttpError(400, "TELEGRAM_ADMIN_ID is missing in the Vercel environment variables.");
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
    const base = host && !/localhost|127\.0\.0\.1/.test(host) ? `https://${host}` : cfg().siteUrl;
    await setWebhook(`${base}/api/telegram`, env("TELEGRAM_WEBHOOK_SECRET"));
    await logActivity({ action: "telegram_webhook_set", summary: `${base}/api/telegram` });
    return { ok: true, url: `${base}/api/telegram` };
  }
};

export default wrap(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const action = url.searchParams.get("action") || "";
  const h = handlers[action];
  if (!h || !Object.hasOwn(handlers, action)) throw new HttpError(404, "Unknown action.");
  const session = requireAdmin(req);
  if (!rateLimit(`admin:${session.sid}:${clientIp(req)}`, 120, 60e3)) throw new HttpError(429, "Too many requests. Slow down a little.");
  const readOnly = ["schema", "content", "status", "logs", "files", "draft", "deploy", "telegram-info"].includes(action);
  if (readOnly ? req.method !== "GET" : req.method !== "POST") throw new HttpError(405, "Method not allowed.");
  send(res, 200, await h(req, url.searchParams));
});
