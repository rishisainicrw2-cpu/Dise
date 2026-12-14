// Online test series: tests (with answers) live only in the private data store; students never receive answers before submitting.
import crypto from "node:crypto";
import { dataDel, dataGet, dataList, dataPut } from "./storage.js";
import { HttpError } from "./http.js";
import { RBSE10_TESTS } from "./seed-rbse10.js";

export const CLASSES = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
export const BOARDS = ["CBSE", "RBSE", "Both"];
const GRACE_MS = 120e3;
const hex = n => crypto.randomBytes(n).toString("hex");
const sha = s => crypto.createHash("sha256").update(String(s)).digest("hex");
const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
const num = (v, min, max, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : d; };
const read = async p => { try { return JSON.parse((await dataGet(p)) || "null"); } catch { return null; } };

// ---------- tests ----------
export function validateTest(input, existing) {
  if (!input || typeof input !== "object") throw new HttpError(400, "Missing test.");
  const t = {
    id: existing?.id || `t-${hex(4)}`,
    title: clean(input.title, 120), description: clean(input.description, 400),
    class: String(input.class), board: String(input.board), subject: clean(input.subject, 60),
    durationMin: Math.round(num(input.durationMin, 1, 300, 30)), negative: num(input.negative, 0, 10, 0), passPercent: num(input.passPercent, 0, 100, 33),
    slug: /^[a-z0-9]+(-[a-z0-9]+){0,8}$/.test(String(input.slug || "")) ? String(input.slug).slice(0, 60) : "",
    published: !!input.published, questions: [],
    createdAt: existing?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString()
  };
  if (t.title.length < 3) throw new HttpError(400, "Test title must be at least 3 characters.");
  if (!CLASSES.includes(t.class)) throw new HttpError(400, "Choose a class from 1 to 12.");
  if (!BOARDS.includes(t.board)) throw new HttpError(400, "Choose CBSE, RBSE or Both.");
  if (t.subject.length < 2) throw new HttpError(400, "Enter a subject.");
  if (!Array.isArray(input.questions) || input.questions.length > 200) throw new HttpError(400, "A test can have up to 200 questions.");
  const seen = new Set();
  input.questions.forEach((q, i) => {
    const n = i + 1, opts = Array.isArray(q?.options) ? q.options.map(o => clean(o, 300)) : [];
    if (!clean(q?.text, 1000)) throw new HttpError(400, `Question ${n}: write the question.`);
    if (opts.length < 2 || opts.length > 8 || opts.some(o => !o)) throw new HttpError(400, `Question ${n}: give 2 to 8 answer options, none empty.`);
    if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct >= opts.length) throw new HttpError(400, `Question ${n}: choose the correct answer.`);
    let id = /^q[a-f0-9]{6}$/.test(q.id || "") && !seen.has(q.id) ? q.id : `q${hex(3)}`; seen.add(id);
    t.questions.push({ id, text: clean(q.text, 1000), options: opts, correct: q.correct, marks: num(q.marks, 0.25, 20, 1), explanation: clean(q.explanation, 800), sourceType: q.sourceType === "Verified PYQ" ? "Verified PYQ" : "Practice", year: clean(q.year, 10), ref: clean(q.ref, 30) });
  });
  if (t.published && !t.questions.length) throw new HttpError(400, "Add at least one question before publishing.");
  return t;
}
export const totalMarks = t => Math.round(t.questions.reduce((n, q) => n + q.marks, 0) * 100) / 100;
export const summary = t => ({ id: t.id, title: t.title, description: t.description, class: t.class, board: t.board, subject: t.subject, durationMin: t.durationMin, negative: t.negative, passPercent: t.passPercent ?? 33, slug: t.slug || "", questions: t.questions.length, totalMarks: totalMarks(t), published: t.published, updatedAt: t.updatedAt });

export const getTest = async id => /^t-[a-f0-9]{8}$/.test(String(id)) ? read(`tests/${id}.json`) : null;
export async function allTests() {
  const out = []; for (const f of await dataList("tests/")) { const t = await read(f.pathname); if (t && t.id) out.push(t); }
  return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}
export const saveTest = t => dataPut(`tests/${t.id}.json`, JSON.stringify(t));
export const deleteTest = id => dataDel(`tests/${id}.json`);

let pubCache = { at: 0, list: [] };
export const clearPublicCache = () => { pubCache = { at: 0, list: [] }; };
// The two RBSE Class 10 practice tests are installed once. Deleting them later is respected (a marker records the install).
export async function installRbse10(force = false) {
  const made = [];
  for (const seed of RBSE10_TESTS) {
    if (await getTest(seed.id)) continue;
    const now = new Date().toISOString();
    await saveTest({ ...validateTest({ ...seed, published: true }, { id: seed.id, createdAt: now }), id: seed.id });
    made.push(seed.id);
  }
  await dataPut("meta/rbse10-installed.json", JSON.stringify({ at: new Date().toISOString(), made }));
  clearPublicCache(); return made;
}
let seedChecked = false;
async function autoInstall() {
  if (seedChecked || process.env.DISE_NO_SEED) return; seedChecked = true;
  try { if (!(await read("meta/rbse10-installed.json"))) await installRbse10(); } catch { seedChecked = false; }
}
export async function publishedTests() {
  await autoInstall();
  if (Date.now() - pubCache.at < 20e3) return pubCache.list;
  pubCache = { at: Date.now(), list: (await allTests()).filter(t => t.published && t.questions.length).map(summary) };
  return pubCache.list;
}

// ---------- attempts ----------
const cleanPhone = p => String(p || "").replace(/[\s\-+()]/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
export function validateStudent(b) {
  const name = clean(b?.name, 60), phone = cleanPhone(b?.phone);
  if (name.length < 2) throw new HttpError(400, "Please enter your name.");
  if (!/^[6-9]\d{9}$/.test(phone)) throw new HttpError(400, "Enter a valid 10-digit mobile number.");
  return { name, phone };
}
export const maskPhone = p => "xxxxxx" + String(p).slice(-4);
const publicQuestions = t => t.questions.map(q => ({ id: q.id, text: q.text, options: q.options, marks: q.marks }));

export async function startAttempt(testId, student) {
  const t = await getTest(testId);
  if (!t || !t.published || !t.questions.length) throw new HttpError(404, "This test is not available.");
  const id = hex(8), token = hex(16), now = Date.now();
  const a = { id, testId: t.id, name: student.name, phone: student.phone, tokenHash: sha(token), startedAt: now, deadline: now + t.durationMin * 60e3, status: "started" };
  await dataPut(`attempts/${t.id}/${id}.json`, JSON.stringify(a));
  return { attemptId: id, token, endsAt: a.deadline, serverNow: now, test: { ...summary(t), questionList: publicQuestions(t) } };
}
// attempts are stored per test; the client always sends testId too, so we can load directly.
export async function getAttempt(testId, attemptId, token) {
  if (!/^t-[a-f0-9]{8}$/.test(String(testId)) || !/^[a-f0-9]{16}$/.test(String(attemptId)) || !/^[a-f0-9]{32}$/.test(String(token))) throw new HttpError(400, "Invalid attempt.");
  const a = await read(`attempts/${testId}/${attemptId}.json`);
  if (!a || !crypto.timingSafeEqual(Buffer.from(sha(token)), Buffer.from(a.tokenHash))) throw new HttpError(404, "Attempt not found.");
  return a;
}
export async function resumeAttempt(testId, attemptId, token) {
  const a = await getAttempt(testId, attemptId, token), t = await getTest(a.testId);
  if (a.status !== "started" || Date.now() > a.deadline + GRACE_MS) throw new HttpError(410, "This attempt is already finished.");
  return { attemptId: a.id, endsAt: a.deadline, serverNow: Date.now(), test: { ...summary(t), questionList: publicQuestions(t) } };
}

export const passInfo = (t, sc, total) => { const pp = t.passPercent ?? 33, passMarks = Math.round(total * pp) / 100; return { passPercent: pp, passMarks, passed: sc >= passMarks && total > 0 }; };
export function score(t, answers) {
  let sc = 0, correct = 0, wrong = 0, skipped = 0;
  const review = t.questions.map(q => {
    const chosen = Number.isInteger(answers?.[q.id]) && answers[q.id] >= 0 && answers[q.id] < q.options.length ? answers[q.id] : null;
    let status = "skipped";
    if (chosen === null) skipped++; else if (chosen === q.correct) { status = "correct"; correct++; sc += q.marks; } else { status = "wrong"; wrong++; sc -= t.negative; }
    return { id: q.id, ref: q.ref || "", text: q.text, options: q.options, chosen, correct: q.correct, marks: q.marks, explanation: q.explanation, sourceType: q.sourceType || "Practice", year: q.year || "", status };
  });
  const total = totalMarks(t); sc = Math.round(sc * 100) / 100;
  return { ...passInfo(t, sc, total), score: sc, total, percentage: total ? Math.max(0, Math.round((sc / total) * 10000) / 100) : 0, correct, wrong, skipped, review };
}

const submitting = new Set();
export async function submitAttempt(testId, attemptId, token, answers) {
  const lock = String(attemptId);
  if (submitting.has(lock)) throw new HttpError(409, "This test is already being submitted.");
  submitting.add(lock);
  try { return await submitOnce(testId, attemptId, token, answers); } finally { submitting.delete(lock); }
}
async function submitOnce(testId, attemptId, token, answers) {
  const a = await getAttempt(testId, attemptId, token);
  if (a.status === "submitted") throw new HttpError(409, "This test was already submitted.");
  const t = await getTest(a.testId); if (!t) throw new HttpError(404, "This test no longer exists.");
  if (Date.now() > a.deadline + GRACE_MS) { a.status = "expired"; await dataPut(`attempts/${a.testId}/${a.id}.json`, JSON.stringify(a)); throw new HttpError(410, "Time is over for this attempt."); }
  const clean = {}; if (answers && typeof answers === "object") for (const q of t.questions) if (Number.isInteger(answers[q.id])) clean[q.id] = answers[q.id];
  const r = score(t, clean), now = Date.now();
  Object.assign(a, { status: "submitted", submittedAt: now, answers: clean, score: r.score, total: r.total, percentage: r.percentage, passed: r.passed, correct: r.correct, wrong: r.wrong, skipped: r.skipped, timeTakenSec: Math.round((Math.min(now, a.deadline) - a.startedAt) / 1000), late: now > a.deadline });
  await dataPut(`attempts/${a.testId}/${a.id}.json`, JSON.stringify(a));
  return resultOf(a, t, r);
}
export function resultOf(a, t, r) {
  r = r || score(t, a.answers || {});
  const pi = passInfo(t, r.score, r.total); r = { ...r, ...pi };
  return { attemptId: a.id, testId: a.testId, title: t.title, class: t.class, board: t.board, subject: t.subject, name: a.name, phone: maskPhone(a.phone), submittedAt: a.submittedAt, timeTakenSec: a.timeTakenSec, ...r };
}
export async function resultFor(testId, attemptId, token) {
  const a = await getAttempt(testId, attemptId, token);
  if (a.status !== "submitted") throw new HttpError(409, "This test has not been submitted yet.");
  return resultOf(a, await getTest(a.testId));
}
export async function historyFor(items) {
  const out = [];
  for (const it of (Array.isArray(items) ? items : []).slice(0, 30)) {
    try {
      const a = await getAttempt(it?.testId, it?.id, it?.token), t = await getTest(a.testId);
      if (a.status === "submitted" && t) out.push({ attemptId: a.id, testId: a.testId, title: t.title, class: t.class, board: t.board, subject: t.subject, score: a.score, total: a.total, percentage: a.percentage, submittedAt: a.submittedAt });
    } catch { /* ignore stale entries */ }
  }
  return out.sort((x, y) => y.submittedAt - x.submittedAt);
}

// ---------- admin views ----------
export async function attemptsOf(testId, limit = 500) {
  const files = (await dataList(`attempts/${testId}/`)).slice(-limit), out = [];
  for (const f of files) { const a = await read(f.pathname); if (a) out.push(a); }
  return out;
}
export async function analytics(testId) {
  const t = await getTest(testId); if (!t) throw new HttpError(404, "Test not found.");
  const all = await attemptsOf(testId), done = all.filter(a => a.status === "submitted");
  const pcts = done.map(a => a.percentage), pp = t.passPercent ?? 33;
  const perQ = t.questions.map((q, i) => ({ n: i + 1, text: q.text.slice(0, 90), correctPct: done.length ? Math.round(done.filter(a => a.answers?.[q.id] === q.correct).length / done.length * 100) : 0, skippedPct: done.length ? Math.round(done.filter(a => !Number.isInteger(a.answers?.[q.id])).length / done.length * 100) : 0 }));
  const ranking = [...done].sort((a, b) => b.score - a.score || a.timeTakenSec - b.timeTakenSec).slice(0, 20).map((a, i) => ({ rank: i + 1, name: a.name, phone: a.phone, score: a.score, total: a.total, percentage: a.percentage, timeTakenSec: a.timeTakenSec }));
  return {
    test: summary(t), started: all.length, submitted: done.length,
    average: pcts.length ? Math.round(pcts.reduce((x, y) => x + y, 0) / pcts.length * 100) / 100 : 0, highest: pcts.length ? Math.max(...pcts) : 0, lowest: pcts.length ? Math.min(...pcts) : 0,
    passRate: pcts.length ? Math.round(pcts.filter(p => p >= pp).length / pcts.length * 100) : 0, perQuestion: perQ, ranking
  };
}

// ---------- admissions (enquiries from the website form) ----------
export async function saveEnquiry(b) {
  const e = { id: `${new Date().toISOString().replace(/[:.]/g, "-")}-${hex(3)}`, ...validateStudent({ name: b?.name, phone: b?.phone }), class: clean(b?.class, 40), subject: clean(b?.subject, 60), message: clean(b?.message, 400), status: "new", note: "", at: new Date().toISOString() };
  await dataPut(`admissions/${e.id}.json`, JSON.stringify(e)); return e.id;
}
export async function listEnquiries(limit = 300) {
  const files = (await dataList("admissions/")).sort((a, b) => b.pathname.localeCompare(a.pathname)).slice(0, limit), out = [];
  for (const f of files) { const e = await read(f.pathname); if (e) out.push(e); }
  return out;
}
export async function updateEnquiry(id, patch) {
  if (!/^[\w-]{10,60}$/.test(String(id))) throw new HttpError(400, "Bad id.");
  const e = await read(`admissions/${id}.json`); if (!e) throw new HttpError(404, "Enquiry not found.");
  if (["new", "contacted", "admitted", "closed"].includes(patch.status)) e.status = patch.status;
  if (typeof patch.note === "string") e.note = clean(patch.note, 400);
  await dataPut(`admissions/${id}.json`, JSON.stringify(e)); return e;
}
export const deleteEnquiry = id => { if (!/^[\w-]{10,60}$/.test(String(id))) throw new HttpError(400, "Bad id."); return dataDel(`admissions/${id}.json`); };

// ---------- CSV (safe against spreadsheet formula injection) ----------
export const csvCell = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (head, rows) => [head, ...rows].map(r => r.map(csvCell).join(",")).join("\n");

// ---------- tiny PDF (one page, built-in Helvetica) ----------
const esc = s => String(s).replace(/[^\x20-\x7e]/g, "?").replace(/([()\\])/g, "\\$1");
export function marksheetPdf(r, institute = "DISE Career Institute, Chirawa") {
  const L = [], put = (x, y, size, text, bold) => L.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${y} Td (${esc(text)}) Tj ET`);
  L.push("0.96 0.58 0.12 rg 0 790 595 52 re f", "1 1 1 rg"); put(40, 808, 20, institute, true); L.push("0.1 0.13 0.25 rg");
  put(40, 745, 18, "Online Test - Marksheet", true);
  const date = r.submittedAt ? new Date(r.submittedAt).toISOString().slice(0, 10) : "";
  const rows = [["Student", r.name], ["Mobile", r.phone], ["Test", r.title], ["Class / Board", `Class ${r.class} / ${r.board}`], ["Subject", r.subject], ["Date", date], ["Time taken", `${Math.floor(r.timeTakenSec / 60)} min ${r.timeTakenSec % 60} sec`]];
  let y = 705; for (const [k, v] of rows) { put(40, y, 12, k, true); put(190, y, 12, v); y -= 24; }
  y -= 10; put(40, y, 16, `Marks: ${r.score} / ${r.total}`, true); put(300, y, 16, `Percentage: ${r.percentage}%`, true); y -= 30;
  put(40, y, 12, `Correct: ${r.correct}     Wrong: ${r.wrong}     Not attempted: ${r.skipped}`); y -= 40;
  L.push("0.45 0.45 0.45 rg"); put(40, y, 9, "This marksheet was generated automatically by the DISE online test series and is for practice use."); put(40, y - 14, 9, "Marks are calculated on the server. Verify at https://dise.us.mw");
  const stream = L.join("\n");
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"];
  let pdf = "%PDF-1.4\n"; const off = [];
  objs.forEach((o, i) => { off.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map(o => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}
