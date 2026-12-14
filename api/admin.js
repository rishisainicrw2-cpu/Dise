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
import { allTests, analytics, attemptsOf, clearPublicCache, deleteEnquiry, deleteTest, getTest, installRbse10, listEnquiries, passInfo, saveTest, summary, toCsv, updateEnquiry, validateTest } from "./_lib/exam.js";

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

  // ----- Online test series -----
  async tests() { return { tests: (await allTests()).map(summary) }; },
  async test(req, q) { const t = await getTest(q.get("id")); if (!t) throw new HttpError(404, "Test not found."); return { test: t }; },
  async "test-save"(req) {
    const b = await readJson(req, 1024 * 1024);
    const old = b.test?.id ? await getTest(b.test.id) : null;
    if (b.test?.id && !old) throw new HttpError(404, "Test not found.");
    const t = validateTest(b.test, old); await saveTest(t); clearPublicCache();
    await logActivity({ action: old ? "test_updated" : "test_created", summary: `${t.title} (${t.questions.length} questions${t.published ? ", published" : ""})` });
    return { test: t };
  },
  async "test-publish"(req) {
    const b = await readJson(req, 4096), t = await getTest(b.id); if (!t) throw new HttpError(404, "Test not found.");
    t.published = !!b.published; if (t.published && !t.questions.length) throw new HttpError(400, "Add at least one question before publishing.");
    t.updatedAt = new Date().toISOString(); await saveTest(t); clearPublicCache();
    await logActivity({ action: t.published ? "test_published" : "test_unpublished", summary: t.title }); return { ok: true, published: t.published };
  },
  async "test-delete"(req) {
    const b = await readJson(req, 4096), t = await getTest(b.id); if (!t) throw new HttpError(404, "Test not found.");
    await deleteTest(t.id); clearPublicCache(); await logActivity({ action: "test_deleted", summary: t.title }); return { ok: true };
  },
  async "install-rbse10"() { const made = await installRbse10(); await logActivity({ action: "rbse10_installed", summary: made.length ? `${made.length} test(s) added` : "already present" }); return { added: made.length }; },
  async "test-analytics"(req, q) { return await analytics(String(q.get("id"))); },
  async submissions(req, q) {
    const t = await getTest(q.get("id")); if (!t) throw new HttpError(404, "Test not found.");
    const rows = (await attemptsOf(t.id)).filter(a => a.status === "submitted").sort((a, b) => b.submittedAt - a.submittedAt);
    return { test: summary(t), submissions: rows.map(a => ({ id: a.id, name: a.name, phone: a.phone, score: a.score, total: a.total, percentage: a.percentage, correct: a.correct, wrong: a.wrong, skipped: a.skipped, timeTakenSec: a.timeTakenSec, submittedAt: a.submittedAt, late: !!a.late, passed: passInfo(t, a.score, a.total).passed })) };
  },
  async "export-results"(req, q) {
    const t = await getTest(q.get("id")); if (!t) throw new HttpError(404, "Test not found.");
    const rows = (await attemptsOf(t.id)).filter(a => a.status === "submitted").sort((a, b) => b.score - a.score || a.timeTakenSec - b.timeTakenSec);
    await logActivity({ action: "results_exported", summary: t.title });
    return { filename: `results-${t.id}.csv`, csv: toCsv(["Rank", "Name", "Mobile", "Score", "Total", "Percentage", "Result", "Correct", "Wrong", "Not attempted", "Time (sec)", "Submitted at"], rows.map((a, i) => [i + 1, a.name, a.phone, a.score, a.total, a.percentage, passInfo(t, a.score, a.total).passed ? "Pass" : "Fail", a.correct, a.wrong, a.skipped, a.timeTakenSec, new Date(a.submittedAt).toISOString()])) };
  },
  // ----- Admissions (website enquiries) -----
  async admissions() { return { enquiries: await listEnquiries() }; },
  async "admission-update"(req) { const b = await readJson(req, 4096); return { enquiry: await updateEnquiry(b.id, b) }; },
  async "admission-delete"(req) { const b = await readJson(req, 4096); await deleteEnquiry(b.id); await logActivity({ action: "enquiry_deleted", summary: String(b.id) }); return { ok: true }; },
  async "export-admissions"() {
    const rows = await listEnquiries(2000); await logActivity({ action: "admissions_exported", summary: `${rows.length} enquiries` });
    return { filename: "admissions.csv", csv: toCsv(["Date", "Name", "Mobile", "Class", "Subject", "Status", "Note"], rows.map(e => [e.at, e.name, e.phone, e.class, e.subject, e.status, e.note])) };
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
  const readOnly = ["schema", "content", "status", "logs", "files", "draft", "deploy", "telegram-info", "tests", "test", "test-analytics", "submissions", "export-results", "admissions", "export-admissions"].includes(action);
  if (readOnly ? req.method !== "GET" : req.method !== "POST") throw new HttpError(405, "Method not allowed.");
  send(res, 200, await h(req, url.searchParams));
});
