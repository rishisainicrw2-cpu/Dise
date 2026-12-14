// RBSE Class 10 question bank: 100 questions, answer key, scoring, pass/fail, admin, URLs, PDF. node tests/rbse10.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { startApp, ROOT } from "./devserver.mjs";
const app = await startApp(); delete process.env.DISE_NO_SEED;
let n = 0; const ok = m => { n++; console.log("  ✓", m); };
// the PDF's own "Quick answer key" page, typed in here as an independent reference
const KEY = {
  Maths: "1B 2C 3A 4B 5B 6A 7C 8C 9B 10B 11C 12A 13B 14B 15B 16A 17B 18B 19C 20C 21B 22A 23B 24B 25C 26B 27B 28C 29B 30B 31D 32B 33A 34D 35C 36C 37B 38B 39B 40C 41B 42B 43A 44B 45B 46C 47B 48D 49C 50B",
  Science: "1B 2C 3A 4C 5A 6B 7C 8B 9A 10B 11B 12B 13B 14B 15B 16C 17B 18B 19B 20C 21B 22B 23C 24B 25B 26C 27B 28B 29B 30B 31B 32B 33B 34A 35A 36B 37B 38C 39B 40B 41B 42B 43B 44C 45B 46C 47B 48C 49C 50B" };
const hdr = { "content-type": "application/json", "x-requested-with": "dise-dashboard" };
const login = await fetch(app.url + "/api/auth?action=login", { method: "POST", headers: hdr, body: JSON.stringify({ password: "correct horse battery" }) });
const cookie = login.headers.get("set-cookie").split(";")[0];
const adm = (a, body) => fetch(`${app.url}/api/admin/${a}`, body === undefined ? { headers: { ...hdr, cookie } } : { method: "POST", headers: { ...hdr, cookie }, body: JSON.stringify(body) }).then(r => r.json());

const pub = (await (await fetch(app.url + "/api/exam?action=tests")).json()).tests;
assert.equal(pub.length, 2); ok("two tests are installed and visible to students on first load");
const maths = pub.find(t => t.slug === "rbse-class-10-maths"), sci = pub.find(t => t.slug === "rbse-class-10-science");
for (const [t, title] of [[maths, "RBSE Class 10 Mathematics"], [sci, "RBSE Class 10 Science"]]) {
  assert.equal(t.title, title); assert.equal(t.questions, 50); assert.equal(t.totalMarks, 50); assert.equal(t.durationMin, 60); assert.equal(t.negative, 0); assert.equal(t.class, "10"); assert.equal(t.board, "RBSE"); assert.equal(t.passPercent, 33);
}
ok("each test: 50 questions, 50 marks, 60 minutes, no negative marking, default pass 33%");
const pubStr = JSON.stringify(pub); assert.ok(!/correct|explanation/i.test(pubStr.replace(/"questions"/g, ""))); ok("public list leaks no answers");

const full = {}; for (const [k, t] of [["Maths", maths], ["Science", sci]]) full[k] = (await adm(`test?id=${t.id}`)).test;
for (const k of ["Maths", "Science"]) {
  const t = full[k], key = KEY[k].split(" "); assert.equal(key.length, 50);
  t.questions.forEach((q, i) => {
    assert.equal(q.options.length, 4, `${k} Q${i + 1} options`); assert.ok(q.options.every(o => o.trim()), `${k} Q${i + 1} empty option`); assert.equal(new Set(q.options).size, 4, `${k} Q${i + 1} duplicate options`);
    assert.equal(q.marks, 1); assert.ok(q.text.length > 10); assert.ok(q.explanation.length > 5);
    assert.equal(q.sourceType, "Practice"); assert.equal(q.year, ""); assert.equal(q.ref, (k === "Maths" ? "M" : "S") + String(i + 1).padStart(2, "0"));
    assert.equal("ABCD"[q.correct], key[i].slice(-1), `${k} Q${i + 1} answer differs from the PDF key`);
    assert.equal(key[i], `${i + 1}${"ABCD"[q.correct]}`);
  });
  assert.equal(new Set(t.questions.map(q => q.text)).size, 50, `${k} duplicate questions`);
}
ok("all 100 questions: 4 options, correct answer equals the PDF answer key, no duplicates, labelled Practice (none claimed as PYQ)");
assert.equal(full.Maths.questions[0].options[2], "1"); assert.equal(full.Maths.questions[0].options[full.Maths.questions[0].correct], "13"); ok("Maths Q1 garbled option fixed (HCF 13 still option B)");

// ---- attempt + scoring + pass/fail ----
async function attempt(test, pick) {
  const s = await (await fetch(app.url + "/api/exam?action=start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ testId: test.id, name: "Rbse Student", phone: "9876501234" }) })).json();
  assert.ok(s.attemptId && s.token, JSON.stringify(s)); assert.equal(s.test.questionList.length, 50);
  const ans = {}; s.test.questionList.forEach((q, i) => { const v = pick(i); if (v !== null) ans[q.id] = v; });
  const r = await fetch(app.url + "/api/exam?action=submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ testId: test.id, attemptId: s.attemptId, token: s.token, answers: ans }) });
  return { s, res: await r.json(), status: r.status, ans };
}
// the public question list is in the same order as the stored questions
const ord = async t => (await (await fetch(app.url + "/api/exam?action=start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ testId: t.id, name: "Order Check", phone: "9876500000" }) })).json()).test.questionList.map(q => q.text);
assert.deepEqual(await ord(maths), full.Maths.questions.map(q => q.text)); ok("question order is stable");
const correctOf = k => i => full[k].questions[i].correct, wrongOf = k => i => (full[k].questions[i].correct + 1) % 4;
let r = await attempt(maths, correctOf("Maths")); assert.equal(r.res.score, 50); assert.equal(r.res.percentage, 100); assert.equal(r.res.passed, true); assert.equal(r.res.correct, 50); assert.equal(r.res.wrong, 0); assert.equal(r.res.skipped, 0); assert.equal(r.res.passMarks, 16.5); ok("all correct → 50/50, 100%, PASS");
r = await attempt(maths, wrongOf("Maths")); assert.equal(r.res.score, 0); assert.equal(r.res.wrong, 50); assert.equal(r.res.passed, false); ok("all wrong → 0 marks (no negative marking), FAIL");
r = await attempt(sci, () => null); assert.equal(r.res.skipped, 50); assert.equal(r.res.score, 0); assert.equal(r.res.passed, false); ok("blank submission → 50 unattempted, FAIL");
r = await attempt(sci, i => i < 17 ? correctOf("Science")(i) : i < 30 ? wrongOf("Science")(i) : null); assert.deepEqual([r.res.score, r.res.correct, r.res.wrong, r.res.skipped, r.res.percentage, r.res.passed], [17, 17, 13, 20, 34, true]); ok("17 right / 13 wrong / 20 skipped → 17 marks, 34%, PASS (boundary above 33%)");
r = await attempt(sci, i => i < 16 ? correctOf("Science")(i) : null); assert.deepEqual([r.res.score, r.res.percentage, r.res.passed], [16, 32, false]); ok("16 marks = 32% → FAIL");
assert.equal(r.res.review.length, 50); assert.ok(r.res.review.every(x => x.sourceType === "Practice")); assert.ok(r.res.timeTakenSec >= 0 && /^xxxxxx1234$/.test(r.res.phone)); ok("result has answer review, source type, time taken and masked mobile");
const dup = await fetch(app.url + "/api/exam?action=submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ testId: sci.id, attemptId: r.s.attemptId, token: r.s.token, answers: {} }) }); assert.equal(dup.status, 409); ok("second submission of the same attempt is refused");

// ---- admin: passing percentage, duration, enable/disable, analytics, CSV ----
const t = full.Maths; t.passPercent = 40; t.durationMin = 90;
assert.equal((await adm("test-save", { test: t })).test.passPercent, 40);
r = await attempt(maths, i => i < 19 ? correctOf("Maths")(i) : null); assert.equal(r.res.passed, false); assert.equal(r.res.passMarks, 20); assert.equal(r.res.passPercent, 40);
r = await attempt(maths, i => i < 20 ? correctOf("Maths")(i) : null); assert.equal(r.res.passed, true); ok("admin passing percentage (40%) changes pass/fail: 19 fails, 20 passes");
const pub2 = (await (await fetch(app.url + "/api/exam?action=tests")).json()).tests.find(x => x.id === maths.id); assert.equal(pub2.durationMin, 90); assert.equal(pub2.slug, "rbse-class-10-maths"); assert.equal(pub2.questions, 50); ok("admin edits (duration, pass %) keep the slug and all 50 questions");
const an = await adm(`test-analytics?id=${maths.id}`); assert.equal(an.test.passPercent, 40); assert.equal(an.submitted, 4); assert.equal(an.passRate, 50); assert.equal(an.perQuestion.length, 50); ok("analytics: attempts, pass rate uses the configured pass %");
const sub = await adm(`submissions?id=${maths.id}`); assert.ok(sub.submissions.every(x => typeof x.passed === "boolean")); ok("submissions list has pass/fail");
const csv = (await adm(`export-results?id=${maths.id}`)).csv; assert.match(csv.split("\n")[0], /Result/); assert.match(csv, /Pass/); assert.match(csv, /Fail/); ok("CSV export has a Result column");
await adm("test-publish", { id: maths.id, published: false }); assert.equal((await (await fetch(app.url + "/api/exam?action=tests")).json()).tests.length, 1); ok("admin can disable a test (hidden from students)");
await adm("test-publish", { id: maths.id, published: true });
const bad = await adm("test-save", { test: { ...t, passPercent: 150 } }); assert.equal(bad.test.passPercent, 100); ok("passing percentage is clamped to 0–100");
assert.equal((await adm("install-rbse10", {})).added, 0); ok("re-installing never overwrites existing tests");
await adm("test-delete", { id: sci.id }); assert.equal((await adm("install-rbse10", {})).added, 1); ok("admin 'Install RBSE Class 10 tests' restores a deleted test");

// ---- pages, sitemap, PDF ----
const page = p => fs.readFileSync(`${ROOT}${p}index.html`, "utf8");
for (const [p, title, h1] of [["/online-tests/", /Rajasthan Board Class 10 Test Series/, "Rajasthan Board Class 10 Test Series"], ["/online-tests/rbse-class-10-maths/", /RBSE Class 10 Maths Online Test/, "RBSE Class 10 Maths Online Test"], ["/online-tests/rbse-class-10-science/", /RBSE Class 10 Science Online Test/, "RBSE Class 10 Science Online Test"]]) {
  const h = page(p); assert.match(h, title); assert.match(h, new RegExp(`<h1>${h1}</h1>`)); assert.match(h, /Download Question Bank/); assert.match(h, /RBSE_Class_10_Maths_Science_100_MCQ_Practice_Set\.pdf/); assert.match(h, /id="examApp"/); assert.match(h, new RegExp(`<link rel="canonical" href="https://dise\\.us\\.mw${p}">|<link rel="canonical" href="https://dise\\.example${p}">`)); assert.match(h, /name="description"/);
}
assert.match(page("/online-tests/rbse-class-10-maths/"), /data-slug="rbse-class-10-maths"/); ok("hub + two test pages: SEO titles, h1, canonical, PDF buttons, app mount");
const sm = fs.readFileSync(`${ROOT}/sitemap.xml`, "utf8"); for (const p of ["/online-tests/", "/online-tests/rbse-class-10-maths/", "/online-tests/rbse-class-10-science/"]) assert.match(sm, new RegExp(`<loc>[^<]*${p}</loc>`)); assert.ok(!/online-test-series/.test(sm)); ok("sitemap lists the new URLs; old page canonicalises to the hub");
assert.match(page("/online-test-series/"), /rel="canonical" href="[^"]*\/online-tests\/"/); ok("/online-test-series/ canonical → /online-tests/");
const vj = JSON.parse(fs.readFileSync(`${ROOT}/vercel.json`, "utf8")); for (const s of ["/online-tests", "/online-tests/rbse-class-10-maths", "/online-tests/rbse-class-10-science"]) assert.ok(vj.rewrites.some(r => r.source === s)); ok("vercel.json serves URLs without the trailing slash");
const pdf = fs.readFileSync(`${ROOT}/assets/RBSE_Class_10_Maths_Science_100_MCQ_Practice_Set.pdf`); assert.equal(pdf.slice(0, 5).toString(), "%PDF-"); ok(`PDF is in assets (${pdf.length} bytes, sha ${crypto.createHash("sha256").update(pdf).digest("hex").slice(0, 12)})`);
console.log(`\n${n} checks passed`); process.exit(0);
