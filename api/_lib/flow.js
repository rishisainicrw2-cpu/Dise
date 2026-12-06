// Draft -> preview -> confirm -> publish. Nothing reaches the website without an explicit publish.
import crypto from "node:crypto";
import { HttpError } from "./http.js";
import { applyOps, applySeoToHtml, describeChange, diffContent, normalizeContent, opsFromDiff, validateContent } from "./content.js";
import { commitFiles, getFile } from "./github.js";
import { dataGet, dataPut } from "./storage.js";
import { logActivity } from "./activity.js";
import { proposeChanges } from "./ai.js";

const DRAFT_TTL_MS = 24 * 3600e3;
const draftPath = id => `drafts/${id}.json`;

export async function loadCurrent() {
  const f = await getFile("content.json");
  let raw; try { raw = JSON.parse(f.text); } catch { throw new HttpError(500, "content.json on GitHub is not valid JSON."); }
  return { content: normalizeContent(raw), sha: f.sha };
}

export function previewOf(d) {
  const changes = diffContent(d.baseContent, d.newContent).map(c => ({ ...c, text: describeChange(c) }));
  return { id: d.id, summary: d.summary, source: d.source, changes, seoChanged: JSON.stringify(d.baseContent.seo) !== JSON.stringify(d.newContent.seo), createdAt: d.createdAt };
}

async function saveDraft({ source, instruction, summary, ops, base, newContent }) {
  const errs = validateContent(newContent);
  if (errs.length) throw new HttpError(422, "These changes are not valid: " + errs.slice(0, 5).join("; "));
  if (!diffContent(base.content, newContent).length) throw new HttpError(400, "That would not change anything on the website.");
  const d = {
    id: crypto.randomBytes(12).toString("hex"), status: "pending", source, instruction: String(instruction || "").slice(0, 500), summary: String(summary || "Website update").slice(0, 200),
    ops, baseSha: base.sha, baseContent: base.content, newContent, createdAt: new Date().toISOString()
  };
  await dataPut(draftPath(d.id), JSON.stringify(d));
  await logActivity({ actor: source, action: "draft_created", summary: d.summary, meta: { draft: d.id } });
  return d;
}

export async function proposeFromContent(newContent, { source = "dashboard", summary = "Edited from the dashboard" } = {}) {
  const base = await loadCurrent();
  const norm = normalizeContent(newContent);
  const ops = opsFromDiff(diffContent(base.content, norm));
  return saveDraft({ source, instruction: "Manual edit", summary, ops, base, newContent: applyOps(base.content, ops) });
}

export async function proposeFromInstruction(instruction, files, { source = "dashboard" } = {}) {
  const base = await loadCurrent();
  const out = await proposeChanges({ instruction, content: base.content, files });
  if (!out.ops.length) return { clarification: out.clarification, summary: out.summary };
  const d = await saveDraft({ source, instruction, summary: out.summary, ops: out.ops, base, newContent: out.newContent });
  return { draft: d };
}

export async function getDraft(id) {
  if (!/^[a-f0-9]{24}$/.test(String(id))) throw new HttpError(400, "Bad draft id.");
  const t = await dataGet(draftPath(id));
  if (!t) throw new HttpError(404, "Draft not found.");
  return JSON.parse(t);
}

export async function cancelDraft(id, actor = "admin") {
  const d = await getDraft(id);
  if (d.status !== "pending") return d;
  d.status = "cancelled"; d.closedAt = new Date().toISOString();
  await dataPut(draftPath(id), JSON.stringify(d));
  await logActivity({ actor, action: "draft_cancelled", summary: d.summary, meta: { draft: id } });
  return d;
}

export async function publishDraft(id, actor = "admin") {
  const d = await getDraft(id);
  if (d.status === "published") throw new HttpError(409, "This change was already published.");
  if (d.status !== "pending") throw new HttpError(409, `This change was ${d.status}.`);
  if (Date.now() - Date.parse(d.createdAt) > DRAFT_TTL_MS) throw new HttpError(410, "This preview expired (24 hours). Please create the change again.");
  const cur = await loadCurrent();
  if (cur.sha !== d.baseSha) throw new HttpError(409, "The website content changed after this preview was made. Please create the change again.");
  const errs = validateContent(d.newContent);
  if (errs.length) throw new HttpError(422, "These changes are not valid: " + errs.slice(0, 5).join("; "));

  const files = [{ path: "content.json", content: JSON.stringify(d.newContent, null, 2) + "\n" }];
  if (JSON.stringify(cur.content.seo) !== JSON.stringify(d.newContent.seo)) {
    const idx = await getFile("index.html");
    const patched = applySeoToHtml(idx.text, d.newContent.seo);
    if (patched.missing.length) throw new HttpError(422, `Could not update the SEO tags in index.html (${patched.missing.join(", ")} not found).`);
    if (patched.changed) files.push({ path: "index.html", content: patched.html });
  }
  const message = `Admin: ${d.summary}`.slice(0, 100) + `\n\nSource: ${d.source}\nRequest: ${d.instruction || "-"}\nDraft: ${d.id}`;
  const commit = await commitFiles(files, message);
  d.status = "published"; d.closedAt = new Date().toISOString(); d.commit = commit;
  await dataPut(draftPath(id), JSON.stringify(d));
  await logActivity({ actor, action: "published", summary: d.summary, meta: { draft: id, commit: commit.sha } });
  return { commit, summary: d.summary, changes: diffContent(d.baseContent, d.newContent).length };
}
