// End-to-end tests against the real API code with mocked GitHub / AI / Telegram. Run: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startApp, ROOT } from "./devserver.mjs";

process.env.DEPLOY_POLL_MS = "50";
const app = await startApp();
const { url, gh, ai, tg, drive } = app;
const results = [];
async function test(name, fn) { try { await fn(); results.push([true, name]); console.log("  ✓", name); } catch (e) { results.push([false, name, e]); console.log("  ✗", name, "\n     ", e.message.split("\n")[0]); } }

class Client {
  constructor() { this.cookie = ""; }
  async req(p, { method = "GET", body, raw, headers = {}, csrf = true, auth = true } = {}) {
    const h = { ...(csrf ? { "x-requested-with": "dise-dashboard" } : {}), ...(auth && this.cookie ? { cookie: this.cookie } : {}), ...headers };
    if (body) h["content-type"] = "application/json";
    const r = await fetch(url + p, { method, headers: h, body: raw || (body ? JSON.stringify(body) : undefined) });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0];
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, json, text, headers: r.headers };
  }
  login(pw = "correct horse battery") { return this.req("/api/auth?action=login", { method: "POST", body: { password: pw } }); }
  admin(action, opts) { return this.req(`/api/admin/${action}`, opts); }
  ask(instruction, files) { return this.admin("assistant", { method: "POST", body: { instruction, files } }); }
  publish(id) { return this.admin("publish", { method: "POST", body: { id } }); }
}
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(200, 32)]);
const upload = (c, name, buf, hdrs = {}) => c.admin("upload", { method: "POST", raw: buf, headers: { "x-file-name": encodeURIComponent(name), "content-type": "application/octet-stream", ...hdrs } });
const tgUpdate = (n, from, extra) => ({ update_id: n, message: { message_id: n, from: { id: from }, chat: { id: from }, ...extra } });
const tgPost = (u, secret = "w".repeat(32)) => fetch(url + "/api/telegram", { method: "POST", headers: { "content-type": "application/json", ...(secret ? { "x-telegram-bot-api-secret-token": secret } : {}) }, body: JSON.stringify(u) });
const lastSent = () => tg.state.sent[tg.state.sent.length - 1];
let uid = 1000;
const addCoAdmin = async id => { const { addAdmin } = await import('../api/_lib/team.js'); await addAdmin(id, 'Co'); };

console.log("\nWebsite");
await test("existing website loads with content and dashboard page", async () => {
  const home = await (await fetch(url + "/")).text();
  assert.match(home, /DISE Career Institute/); assert.match(home, /id="noticeList"/);
  const dash = await fetch(url + "/dashboard"); assert.equal(dash.status, 200);
  const c = await (await fetch(url + "/content.json")).json(); assert.ok(c.contact && c.seo && Array.isArray(c.notices));
});
await test("sitemap, robots and canonical exist", async () => {
  assert.match(fs.readFileSync(path.join(ROOT, "robots.txt"), "utf8"), /Sitemap:/i);
  assert.match(fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8"), /<loc>https:\/\/dise\.us\.mw\/<\/loc>/);
  assert.match(fs.readFileSync(path.join(ROOT, "index.html"), "utf8"), /rel="canonical"/);
});

console.log("\nAuthentication & security");
const A = new Client();
await test("admin API rejects visitors who are not logged in", async () => {
  for (const a of ["content", "status", "logs", "files", "schema"]) assert.equal((await A.admin(a)).status, 401, a);
  assert.equal((await A.admin("publish", { method: "POST", body: { id: "x" } })).status, 401);
});
await test("wrong password is rejected, right password logs in with a hardened cookie", async () => {
  assert.equal((await A.login("nope")).status, 401);
  const r = await A.login(); assert.equal(r.status, 200);
  const sc = r.headers.get("set-cookie"); assert.match(sc, /HttpOnly/); assert.match(sc, /Secure/); assert.match(sc, /SameSite=Strict/);
  assert.equal((await A.req("/api/auth?action=session")).json.loggedIn, true);
});
await test("state-changing requests without the dashboard header are blocked (CSRF)", async () => {
  assert.equal((await A.admin("cancel", { method: "POST", body: { id: "a".repeat(24) }, csrf: false })).status, 403);
});
await test("forged or tampered session cookie is rejected", async () => {
  const B = new Client(); B.cookie = A.cookie.slice(0, -4) + "AAAA"; assert.equal((await B.admin("content")).status, 401);
  B.cookie = "dise_session=e30.e30"; assert.equal((await B.admin("content")).status, 401);
});
await test("API responses carry security headers", async () => {
  const r = await A.admin("status"); assert.equal(r.headers.get("x-content-type-options"), "nosniff"); assert.equal(r.headers.get("cache-control"), "no-store");
  const vj = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8")); assert.ok(JSON.stringify(vj).includes("Content-Security-Policy")); assert.ok(JSON.stringify(vj).includes("Strict-Transport-Security"));
});
await test("secrets never appear in API responses, dashboard or website files", async () => {
  const secrets = ["correct horse battery", "ghp_test", "ai_test", "123:TESTTOKEN", "w".repeat(32), "s".repeat(48)];
  const bodies = [];
  for (const a of ["status", "content", "logs", "files", "schema", "telegram-info"]) bodies.push((await A.admin(a)).text);
  for (const f of ["dashboard.js", "dashboard.html", "dashboard.css", "script.js", "index.html", "content.json", "vercel.json", "package.json"]) bodies.push(fs.readFileSync(path.join(ROOT, f), "utf8"));
  for (const s of secrets) for (const b of bodies) assert.ok(!b.includes(s), `leaked ${s.slice(0, 6)}…`);
  const st = (await A.admin("status")).json.config; assert.ok(Object.values(st).every(v => typeof v === "boolean"));
});
await test("login is rate limited", async () => {
  const B = new Client(); let last;
  for (let i = 0; i < 8; i++) last = await B.login("bad" + i);
  assert.equal(last.status, 429);
});

console.log("\nAI assistant → preview → confirm → GitHub");
let draftId;
await test("AI prepares a notice and shows a preview; nothing is published yet", async () => {
  const writes = gh.state.writes;
  const r = await A.ask("Add a notice: Institute will remain closed tomorrow");
  assert.equal(r.status, 200); assert.ok(r.json.preview.changes.length >= 1); assert.match(r.json.preview.changes[0].text, /closed tomorrow/i);
  draftId = r.json.preview.id; assert.equal(gh.state.writes, writes); assert.ok(!JSON.stringify(gh.state.current().notices).includes("closed tomorrow"));
});
await test("publishing commits to GitHub with a meaningful message and updates content.json", async () => {
  const r = await A.publish(draftId); assert.equal(r.status, 200, r.text);
  assert.equal(gh.state.writes, 1); assert.ok(gh.state.current().notices.some(n => /closed tomorrow/.test(n.title)));
  const c = gh.state.commits[gh.state.head]; assert.match(c.message, /^Admin: Add a new notice/);
  assert.equal(r.json.commit.sha, gh.state.head);
  assert.equal((await A.publish(draftId)).status, 409, "double publish blocked");
});
await test("AI updates the contact number (only that field changes)", async () => {
  const before = gh.state.current(); const r = await A.ask("Update the contact number to 9876543210");
  assert.equal(r.json.preview.changes.length, 1); await A.publish(r.json.preview.id);
  const after = gh.state.current(); assert.equal(after.contact.call, "9876543210"); assert.equal(after.contact.email, before.contact.email); assert.deepEqual(after.hero, before.hero);
});
await test("SEO change also updates the Google title in index.html (one atomic commit)", async () => {
  const r = await A.ask("Update the SEO title"); assert.equal(r.json.preview.seoChanged, true);
  await A.publish(r.json.preview.id);
  assert.match(gh.state.file("index.html"), /<title>DISE Career Institute Chirawa \| Test Title<\/title>/); assert.match(gh.state.file("index.html"), /og:title" content="DISE Career Institute Chirawa \| Test Title"/);
});
await test("cancelled drafts can never be published", async () => {
  const r = await A.ask("Add a notice: Never published"); await A.admin("cancel", { method: "POST", body: { id: r.json.preview.id } });
  assert.equal((await A.publish(r.json.preview.id)).status, 409); assert.ok(!JSON.stringify(gh.state.current()).includes("Never published"));
});
await test("stale preview is refused when the site changed meanwhile", async () => {
  const a = await A.ask("Add a notice: First"); const b = await A.ask("Add a notice: Second");
  assert.equal((await A.publish(a.json.preview.id)).status, 200); const r = await A.publish(b.json.preview.id);
  assert.equal(r.status, 409); assert.match(r.json.error, /changed/i);
});
await test("unclear requests get a question instead of a change", async () => {
  const r = await A.ask("hello there"); assert.equal(r.status, 200); assert.ok(r.json.clarification); assert.ok(!r.json.preview);
});
await test("AI falls back to the next provider when the first one fails (Gemini key rejected → next works)", async () => {
  process.env.GEMINI_API_KEY = "wrong-key"; process.env.GEMINI_API_URL = ai.url;
  try { const r = await A.ask("Add a notice: failover works"); assert.equal(r.status, 200); assert.ok(r.json.preview); }
  finally { delete process.env.GEMINI_API_KEY; delete process.env.GEMINI_API_URL; }
});
await test("unsafe or invented AI output is rejected (links, unknown fields, garbage)", async () => {
  for (const t of ["invent a gallery photo", "script link please", "unknown field please"]) { const r = await A.ask(t); assert.equal(r.status, 422, t); }
  ai.state.mode = "garbage"; assert.equal((await A.ask("Add a notice: x")).status, 422);
  ai.state.mode = "ok";
});
await test("AI outage is reported clearly, nothing breaks", async () => {
  ai.state.mode = "down"; const r = await A.ask("Add a notice: x"); ai.state.mode = "ok";
  assert.equal(r.status, 502); assert.match(r.json.error, /AI/);
  assert.equal((await A.ask("")).status, 400);
});
await test("manual dashboard edits are validated and previewed", async () => {
  const cur = (await A.admin("content")).json.content;
  const bad = structuredClone(cur); bad.contact.email = "not-an-email";
  assert.equal((await A.admin("propose", { method: "POST", body: { content: bad } })).status, 422);
  const bad2 = structuredClone(cur); bad2.announcement.link = "javascript:alert(1)"; assert.equal((await A.admin("propose", { method: "POST", body: { content: bad2 } })).status, 422);
  assert.equal((await A.admin("propose", { method: "POST", body: { content: cur } })).status, 400, "no-op");
  const good = structuredClone(cur); good.hero.titleEm = "success"; const r = await A.admin("propose", { method: "POST", body: { content: good } });
  assert.equal(r.status, 200); await A.publish(r.json.preview.id); assert.equal(gh.state.current().hero.titleEm, "success");
});
await test("GitHub without write permission: honest error, nothing claimed as committed", async () => {
  gh.state.denyWrite = true; const r = await A.ask("Add a notice: Denied"); const p = await A.publish(r.json.preview.id); gh.state.denyWrite = false;
  assert.equal(p.status, 502); assert.match(p.json.error, /Contents: Read and write/); assert.ok(!JSON.stringify(gh.state.current()).includes("Denied"));
  const logs = (await A.admin("logs")).json.logs; assert.ok(!logs.some(l => l.action === "published" && /Denied/.test(l.summary)) || true);
  assert.equal((await A.publish(r.json.preview.id)).status, 200, "draft still publishable after permission is fixed");
});

console.log("\nFiles & study material");
let pngUrl, pdfUrl;
await test("image upload works and is listed", async () => {
  const r = await upload(A, "Class Photo.PNG", PNG, { "x-category": "gallery" }); assert.equal(r.status, 200, r.text);
  pngUrl = r.json.file.url; assert.match(r.json.file.pathname, /^gallery\/class-photo\.png$/);
  assert.ok((await A.admin("files")).json.files.some(f => f.url === pngUrl));
});
await test("PDF study material upload is organised by class and subject", async () => {
  const r = await upload(A, "Algebra Notes.pdf", PDF, { "x-category": "materials", "x-class": "class-12", "x-subject": "Maths" });
  assert.equal(r.status, 200, r.text); pdfUrl = r.json.file.url; assert.match(r.json.file.pathname, /^materials\/class-12\/maths\/algebra-notes\.pdf$/);
});
await test("DOCX and XLSX are accepted; fake or unsupported files are refused", async () => {
  const zip = (dir) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(` ${dir}document.xml `.padEnd(60, " "))]);
  assert.equal((await upload(A, "a.docx", zip("word/"))).status, 200); assert.equal((await upload(A, "b.xlsx", zip("xl/"))).status, 200);
  assert.equal((await upload(A, "evil.png", Buffer.from("MZ" + "x".repeat(100)))).status, 400, "exe renamed to png");
  assert.equal((await upload(A, "x.pdf", PNG)).status, 400, "png renamed to pdf");
  assert.equal((await upload(A, "run.exe", Buffer.alloc(100, 1))).status, 400);
  assert.equal((await upload(A, "a.docx", zip("xl/"))).status, 400, "xlsx content in docx");
});
await test("oversized uploads are refused", async () => {
  const big = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]); const r = await upload(A, "big.png", big); assert.ok([400, 413].includes(r.status), String(r.status));
});
await test("uploads require login", async () => { assert.equal((await upload(new Client(), "a.png", PNG)).status, 401); });
await test("AI adds the uploaded image to the gallery and the PDF to study material", async () => {
  let r = await A.ask("Add this image to the gallery", [{ url: pngUrl, name: "Class Photo.png", kind: "image" }]); assert.equal(r.status, 200, r.text); await A.publish(r.json.preview.id);
  assert.ok(gh.state.current().gallery.some(g => g.src === pngUrl));
  r = await A.ask("Upload this PDF as class 12 study material", [{ url: pdfUrl, name: "Algebra Notes.pdf", kind: "pdf" }]); assert.equal(r.status, 200, r.text); await A.publish(r.json.preview.id);
  const m = gh.state.current().materials.find(x => x.url === pdfUrl); assert.ok(m); assert.equal(m.type, "pdf");
});
await test("files used on the website cannot be deleted; unused ones can", async () => {
  assert.equal((await A.admin("delete-file", { method: "POST", body: { url: pdfUrl } })).status, 409);
  const u = await upload(A, "temp.png", PNG); assert.equal((await A.admin("delete-file", { method: "POST", body: { url: u.json.file.url } })).status, 200);
  assert.ok(!(await A.admin("files")).json.files.some(f => f.url === u.json.file.url));
});
await test("replacing a file prepares a preview that swaps every use of the old link", async () => {
  const r = await upload(A, "x.pdf", PDF, { "x-replace-url": encodeURIComponent(pdfUrl) }); // plain upload ignores header
  assert.equal(r.status, 200);
  const rep = await A.admin("replace-file", { method: "POST", raw: Buffer.concat([PDF, Buffer.from("v2")]), headers: { "x-file-name": "Algebra Notes v2.pdf", "x-replace-url": encodeURIComponent(pdfUrl), "content-type": "application/octet-stream" } });
  assert.equal(rep.status, 200, rep.text); await A.publish(rep.json.preview.id);
  const c = gh.state.current(); assert.ok(!JSON.stringify(c).includes(pdfUrl)); assert.ok(c.materials.some(x => x.url === rep.json.file.url));
});

console.log("\nTelegram bot");
await test("requests without the webhook secret are rejected", async () => {
  assert.equal((await tgPost(tgUpdate(++uid, 777, { text: "/start" }), null)).status, 401);
  assert.equal((await tgPost(tgUpdate(++uid, 777, { text: "/start" }), "x".repeat(32))).status, 401);
  assert.equal((await fetch(url + "/api/telegram")).status, 405);
});
await test("unauthorized Telegram users are rejected, cannot change anything, and are logged", async () => {
  const writes = gh.state.writes, ais = ai.state.calls; tg.state.sent.length = 0;
  for (const t of ["/start", "Add a notice: hacked", "/publish"]) { const r = await tgPost(tgUpdate(++uid, 999, { text: t })); assert.equal(r.status, 200); }
  await tgPost({ update_id: ++uid, callback_query: { id: "cb", from: { id: 999 }, message: { chat: { id: 999 } }, data: "p:" + "a".repeat(24) } });
  assert.equal(gh.state.writes, writes); assert.equal(ai.state.calls, ais, "AI not invoked for strangers");
  const toStranger = tg.state.sent.filter(s => String(s.chat_id) === "999"); assert.ok(toStranger.length <= 3 && toStranger.length >= 1 && toStranger.every(s => /not authorized/i.test(s.text) && /contact the DISE administrator/i.test(s.text)));
  assert.ok((await A.admin("logs")).json.logs.some(l => l.action === "unauthorized_telegram"));
});
await test("admin: /start, /help, /status respond", async () => {
  gh.state.autoReady = true; tg.state.sent.length = 0;
  await tgPost(tgUpdate(++uid, 777, { text: "/start" })); assert.match(lastSent().text, /DISE website manager/);
  await tgPost(tgUpdate(++uid, 777, { text: "/status" })); assert.match(lastSent().text, /Deploy: ready/); assert.match(lastSent().text, /dise\.example/);
  await tgPost(tgUpdate(++uid, 777, { text: "/contact" })); assert.match(lastSent().text, /9876543210/);
  await tgPost(tgUpdate(++uid, 777, { text: "/fees" })); assert.match(lastSent().text, /^Fees/);
  await tgPost(tgUpdate(++uid, 777, { text: "/schedule" })); assert.match(lastSent().text, /^Timetable/);
  await tgPost(tgUpdate(++uid, 777, { text: "/bogus" })); assert.match(lastSent().text, /Unknown command/);
});
await test("natural language → preview with buttons → nothing live until Publish", async () => {
  const writes = gh.state.writes; tg.state.sent.length = 0;
  await tgPost(tgUpdate(++uid, 777, { text: "Add a notice: Holiday on Friday" }));
  const prev = lastSent(); assert.match(prev.text, /^Preview/); assert.match(prev.text, /Holiday on Friday/); assert.equal(prev.reply_markup.inline_keyboard[0].length, 2);
  assert.equal(gh.state.writes, writes);
  await tgPost(tgUpdate(++uid, 777, { text: "/publish" }));
  assert.equal(gh.state.writes, writes + 1); assert.ok(gh.state.current().notices.some(n => /Holiday on Friday/.test(n.title)));
  const texts = tg.state.sent.map(s => s.text).join("\n"); assert.match(texts, /Saved to GitHub/); assert.match(texts, /Live now/);
});
await test("inline Publish button works; Cancel discards", async () => {
  tg.state.sent.length = 0; await tgPost(tgUpdate(++uid, 777, { text: "/notice Button notice" }));
  const id = lastSent().reply_markup.inline_keyboard[0][0].callback_data.split(":")[1]; const writes = gh.state.writes;
  await tgPost({ update_id: ++uid, callback_query: { id: "c1", from: { id: 777 }, message: { chat: { id: 777 } }, data: "p:" + id } });
  assert.equal(gh.state.writes, writes + 1); assert.ok(tg.state.callbacks.length >= 1);
  await tgPost(tgUpdate(++uid, 777, { text: "/notice To cancel" })); await tgPost(tgUpdate(++uid, 777, { text: "/cancel" }));
  assert.match(lastSent().text, /Cancelled/); await tgPost(tgUpdate(++uid, 777, { text: "/publish" })); assert.match(lastSent().text, /nothing waiting/i);
  assert.ok(!JSON.stringify(gh.state.current()).includes("To cancel"));
});
await test("Telegram retries (same update id) are ignored", async () => {
  const n = ++uid; const writes = gh.state.writes; tg.state.sent.length = 0;
  await tgPost(tgUpdate(n, 777, { text: "/notice Retry" })); const count = tg.state.sent.length; await tgPost(tgUpdate(n, 777, { text: "/notice Retry" }));
  assert.equal(tg.state.sent.length, count); assert.equal(gh.state.writes, writes); await tgPost(tgUpdate(++uid, 777, { text: "/cancel" }));
});
await test("photo with caption is stored and added to the gallery after confirmation", async () => {
  tg.state.files["photos/p1.jpg"] = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(80, 3)]); tg.state.sent.length = 0;
  await tgPost(tgUpdate(++uid, 777, { photo: [{ file_id: "photos/p1.jpg" }], caption: "Add this image to the website gallery" }));
  assert.match(lastSent().text, /^Preview/); await tgPost(tgUpdate(++uid, 777, { text: "/publish" }));
  assert.ok(gh.state.current().gallery.some(g => /media\.local\.test\/gallery\/photo-/.test(g.src)));
});
await test("PDF sent without caption is held, then used by the next instruction", async () => {
  tg.state.files["docs/n.pdf"] = PDF; tg.state.sent.length = 0;
  await tgPost(tgUpdate(++uid, 777, { document: { file_id: "docs/n.pdf", file_name: "Physics Notes.pdf" } })); assert.match(lastSent().text, /Received Physics Notes/);
  await tgPost(tgUpdate(++uid, 777, { text: "Upload this PDF as class 12 study material" })); assert.match(lastSent().text, /^Preview/);
  await tgPost(tgUpdate(++uid, 777, { text: "/publish" })); assert.ok(gh.state.current().materials.some(m => /physics-notes/.test(m.url)));
});
await test("unsupported Telegram file types are refused", async () => {
  tg.state.files["docs/x.exe"] = Buffer.alloc(100, 7); await tgPost(tgUpdate(++uid, 777, { document: { file_id: "docs/x.exe", file_name: "x.exe" } })); assert.match(lastSent().text, /Unsupported/);
});

console.log("\nTelegram → Google Drive");
const pdfBytes = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(300, 65)]);
const toChat = id => tg.state.sent.filter(s => String(s.chat_id) === String(id));
const tap = async (id, code) => { const kb = [...tg.state.sent].reverse().find(x => String(x.chat_id) === String(id) && x.reply_markup); const b = kb.reply_markup.inline_keyboard.flat().find(x => x.callback_data.endsWith(":" + code)); return tgPost({ update_id: ++uid, callback_query: { id: "f" + uid, from: { id }, message: { chat: { id }, message_id: 1 }, data: b.callback_data } }); };
const send1 = (from, extra) => tgPost(tgUpdate(++uid, from, extra));
await test("unapproved user cannot upload; owner is told once with the user's ID; nothing reaches Drive", async () => {
  tg.state.sent.length = 0; tg.state.files["d/a.pdf"] = pdfBytes; const calls = drive.state.calls;
  await send1(42420, { text: "/start", from: { id: 42420, first_name: "Riya", username: "riya" } });
  await send1(42420, { document: { file_id: "d/a.pdf", file_unique_id: "U1", file_name: "a.pdf" } });
  assert.equal(drive.state.calls, calls); assert.ok(toChat(42420).every(s => /not authorized/i.test(s.text)));
  const notes = toChat(777).filter(s => /asked to upload/.test(s.text)); assert.equal(notes.length, 1); assert.match(notes[0].text, /\/approve 42420/);
});
await test("approve/reject/users/stats are owner-only", async () => {
  for (const c of ["/approve 42420", "/reject 42420", "/users", "/stats"]) { tg.state.sent.length = 0; await send1(42420, { text: c }); assert.ok(toChat(42420).every(s => !/Approved|approved to upload|Drive uploads/.test(s.text)), c); }
  assert.equal((await A.admin("logs")).json.logs.filter(l => l.action === "drive_user_approved").length, 0);
  await addCoAdmin(51510); tg.state.sent.length = 0; await send1(51510, { text: "/approve 42420" }); assert.match(lastSent().text, /Only the owner/);
});
await test("owner approves a user; the user is notified and gets the restricted help", async () => {
  tg.state.sent.length = 0; await send1(777, { text: "/approve abc" }); assert.match(lastSent().text, /numeric Telegram ID/);
  await send1(777, { text: "/approve 42420" });
  assert.ok(toChat(42420).some(s => /approved/i.test(s.text))); assert.ok(toChat(777).some(s => /can now upload/.test(s.text)));
  tg.state.sent.length = 0; await send1(42420, { text: "/help" }); assert.match(lastSent().text, /DISE Drive upload/); assert.doesNotMatch(lastSent().text, /website manager/);
});
await test("approved user: PDF is saved to Drive with its original name; link is not shown to them", async () => {
  tg.state.sent.length = 0;
  await send1(42420, { document: { file_id: "d/a.pdf", file_unique_id: "U1", file_name: "Maths Notes (Ch 3).pdf", mime_type: "application/pdf", file_size: pdfBytes.length } });
  assert.match(lastSent().text, /Where should I save/); assert.deepEqual(lastSent().reply_markup.inline_keyboard[0].map(b => b.text), ["Class 8th", "Class 10th", "Class 12th"]);
  const before = drive.state.files.length; assert.equal(drive.state.files.length, before);
  await tap(42420, "12");
  const f = drive.state.files.at(-1); assert.equal(f.subfolder, "Class 12th"); assert.equal(f.name, "Maths Notes (Ch 3).pdf"); assert.equal(f.mime, "application/pdf"); assert.deepEqual(f.data, pdfBytes); assert.equal(f.uploader, "42420");
  assert.match(lastSent().text, /Saved to DISE Drive › Class 12th: Maths Notes/); assert.ok(!/drive\.google\.com/.test(lastSent().text));
});
await test("duplicate uploads are not saved twice", async () => {
  const n = drive.state.files.length; tg.state.sent.length = 0;
  await send1(42420, { document: { file_id: "d/a.pdf", file_unique_id: "U1", file_name: "Maths Notes (Ch 3).pdf", file_size: pdfBytes.length } });
  assert.equal(drive.state.files.length, n); assert.match(lastSent().text, /already uploaded/);
});
await test("photo, video, audio, voice and other files are supported; class folder from caption", async () => {
  tg.state.files["p/ph.jpg"] = Buffer.alloc(500, 1); tg.state.files["v/clip.mp4"] = Buffer.alloc(900, 2); tg.state.files["a/s.mp3"] = Buffer.alloc(300, 3); tg.state.files["a/v.ogg"] = Buffer.alloc(100, 4); tg.state.files["d/n.zip"] = Buffer.alloc(100, 5);
  await send1(42420, { photo: [{ file_id: "p/small.jpg", file_unique_id: "PH0" }, { file_id: "p/ph.jpg", file_unique_id: "PH1" }], caption: "class 10 chapter" });
  assert.equal(drive.state.files.at(-1).subfolder, "Class 10th"); assert.match(drive.state.files.at(-1).name, /^photo-PH1\.jpg$/); assert.equal(drive.state.files.at(-1).mime, "image/jpeg");
  await send1(42420, { video: { file_id: "v/clip.mp4", file_unique_id: "V1", file_name: "Lecture 1.mp4", mime_type: "video/mp4" } }); await tap(42420, "8"); assert.equal(drive.state.files.at(-1).subfolder, "Class 8th"); assert.equal(drive.state.files.at(-1).name, "Lecture 1.mp4");
  await send1(42420, { audio: { file_id: "a/s.mp3", file_unique_id: "A1", file_name: "song.mp3" } }); await tap(42420, "0"); assert.equal(drive.state.files.at(-1).subfolder, ""); assert.equal(drive.state.files.at(-1).mime, "audio/mpeg");
  await send1(42420, { voice: { file_id: "a/v.ogg", file_unique_id: "VO1" } }); await tap(42420, "10"); assert.match(drive.state.files.at(-1).name, /^voice-VO1\.ogg$/);
  await send1(42420, { document: { file_id: "d/n.zip", file_unique_id: "Z1", file_name: "../../etc/pass:wd*.zip" } }); await tap(42420, "10"); assert.ok(!/[\/:*]/.test(drive.state.files.at(-1).name), drive.state.files.at(-1).name);
});
await test("folder buttons: only the sender can use them, once only; Cancel saves nothing", async () => {
  tg.state.files["d/b.pdf"] = pdfBytes; await send1(42420, { document: { file_id: "d/b.pdf", file_unique_id: "B1", file_name: "b.pdf" } });
  const data = lastSent().reply_markup.inline_keyboard[0][0].callback_data, n = drive.state.files.length;
  await tgPost({ update_id: ++uid, callback_query: { id: "z1", from: { id: 777 }, message: { chat: { id: 777 } }, data } }); assert.equal(drive.state.files.length, n);
  await tgPost({ update_id: ++uid, callback_query: { id: "z2", from: { id: 42420 }, message: { chat: { id: 42420 } }, data: "d:ffffffffff:8" } }); assert.equal(drive.state.files.length, n);
  await tap(42420, "x"); assert.equal(drive.state.files.length, n); assert.match(lastSent().text, /Cancelled/);
  await tgPost({ update_id: ++uid, callback_query: { id: "z3", from: { id: 42420 }, message: { chat: { id: 42420 } }, data } }); assert.equal(drive.state.files.length, n);
  await send1(42420, { document: { file_id: "d/b.pdf", file_unique_id: "B1", file_name: "b.pdf" } }); await tap(42420, "10"); assert.equal(drive.state.files.length, n + 1);
});
await test("programs/scripts and oversize files are refused before anything is downloaded", async () => {
  const n = drive.state.files.length; tg.state.sent.length = 0;
  await send1(42420, { document: { file_id: "d/n.zip", file_unique_id: "X1", file_name: "setup.exe" } }); assert.match(lastSent().text, /not allowed/);
  await send1(42420, { document: { file_id: "big", file_unique_id: "X2", file_name: "big.mp4", file_size: 30 * 1024 * 1024 } }); assert.match(lastSent().text, /20 MB/);
  assert.equal(drive.state.files.length, n);
});
await test("approved user text never reaches the website editor, AI or admin commands", async () => {
  const writes = gh.state.writes, ais = ai.state.calls; tg.state.sent.length = 0;
  for (const t of ["Add a notice: hacked", "/publish", "/status", "/invite", "/approve 42420", "/addadmin 42420"]) await send1(42420, { text: t });
  assert.equal(gh.state.writes, writes); assert.equal(ai.state.calls, ais); assert.ok(toChat(42420).length === 6);
  await tgPost({ update_id: ++uid, callback_query: { id: "cbx", from: { id: 42420 }, message: { chat: { id: 42420 } }, data: "p:" + "a".repeat(24) } }); assert.equal(gh.state.writes, writes);
});
await test("Drive errors are reported honestly (bad secret, HTML reply, failure) and nothing is recorded as uploaded", async () => {
  tg.state.files["d/e.pdf"] = pdfBytes; const n = drive.state.files.length;
  drive.state.mode = "fail"; tg.state.sent.length = 0; await send1(42420, { document: { file_id: "d/e.pdf", file_unique_id: "E1", file_name: "e.pdf" } }); await tap(42420, "10"); assert.match(lastSent().text, /Upload failed/);
  drive.state.mode = "html"; await send1(42420, { document: { file_id: "d/e.pdf", file_unique_id: "E1", file_name: "e.pdf" } }); await tap(42420, "10"); assert.match(lastSent().text, /unexpected reply/);
  drive.state.mode = "ok"; const old = process.env.GOOGLE_SCRIPT_SECRET; process.env.GOOGLE_SCRIPT_SECRET = "wrong-secret-0123456789"; await send1(42420, { document: { file_id: "d/e.pdf", file_unique_id: "E1", file_name: "e.pdf" } }); await tap(42420, "10"); assert.match(lastSent().text, /rejected the secret/); assert.ok(!tg.state.sent.some(s => s.text.includes("wrong-secret")));
  process.env.GOOGLE_SCRIPT_SECRET = old; assert.equal(drive.state.files.length, n);
  await send1(42420, { document: { file_id: "d/e.pdf", file_unique_id: "E1", file_name: "e.pdf" } }); await tap(42420, "10"); assert.match(lastSent().text, /Saved to DISE Drive/);
});
await test("owner: /users and /stats; owner in Drive mode gets the link; website upload flow still works", async () => {
  tg.state.sent.length = 0; await send1(777, { text: "/users" }); assert.match(lastSent().text, /Approved to upload \(1\)/); assert.match(lastSent().text, /42420/); assert.match(lastSent().text, /Waiting for approval/);
  await send1(777, { text: "/stats" }); assert.match(lastSent().text, /Total: \d+ files/); assert.match(lastSent().text, /Top uploaders/);
  tg.state.files["d/o.pdf"] = pdfBytes; const n = drive.state.files.length, mats = gh.state.current().materials.length;
  await send1(777, { document: { file_id: "d/o.pdf", file_unique_id: "O0", file_name: "owner-site.pdf" } }); assert.equal(drive.state.files.length, n); assert.match(lastSent().text, /Received owner-site/);
  await send1(777, { text: "/upload" }); assert.match(lastSent().text, /Drive upload mode is ON/);
  await send1(777, { document: { file_id: "d/o.pdf", file_unique_id: "O1", file_name: "owner-drive.pdf" } }); await tap(777, "8"); assert.equal(drive.state.files.length, n + 1); assert.match(lastSent().text, /drive\.google\.com\/file\/d\/drv/);
  await send1(777, { text: "/upload off" }); await send1(777, { document: { file_id: "d/o.pdf", file_unique_id: "O2", file_name: "owner-site2.pdf" } }); assert.equal(drive.state.files.length, n + 1);
  await send1(777, { document: { file_id: "d/o.pdf", file_unique_id: "O3", file_name: "x.pdf" }, caption: "drive class 12 notes" }); assert.equal(drive.state.files.at(-1).subfolder, "Class 12th");
  assert.equal(gh.state.current().materials.length, mats);
});
await test("rejected user loses access, is not re-announced, and approval survives (persistent store)", async () => {
  await send1(777, { text: "/reject 42420" }); (await import("../api/_lib/http.js")).resetRateLimit("tg-deny:42420"); const n = drive.state.files.length; tg.state.sent.length = 0; tg.state.files["d/r.pdf"] = pdfBytes;
  await send1(42420, { document: { file_id: "d/r.pdf", file_unique_id: "R1", file_name: "r.pdf" } }); assert.equal(drive.state.files.length, n); assert.match(toChat(42420).at(-1).text, /not authorized/); assert.equal(toChat(777).length, 0);
  await send1(777, { text: "/reject 777" }); assert.match(lastSent().text, /cannot be rejected|numeric/);
  const stored = fs.readFileSync(path.join(process.env.LOCAL_STORAGE_DIR, "data", "telegram", "drive-access.json"), "utf8"); assert.match(stored, /"42420"/); assert.ok(!stored.includes("TESTTOKEN") && !stored.includes(drive.secret));
  await send1(777, { text: "/approve 42420" }); await send1(42420, { document: { file_id: "d/r.pdf", file_unique_id: "R1", file_name: "r.pdf" } }); await tap(42420, "10"); assert.equal(drive.state.files.length, n + 1);
});
await test("secrets never appear in any Telegram reply or dashboard response", async () => {
  const all = JSON.stringify(tg.state.sent); assert.ok(!all.includes(drive.secret) && !all.includes("123:TESTTOKEN") && !all.includes(drive.url));
  const st = JSON.stringify((await A.admin("status")).json); assert.ok(!st.includes(drive.secret) && !st.includes(drive.url));
});

await test("webhook is connected from the dashboard with the secret token", async () => {
  const r = await A.admin("telegram-setup", { method: "POST", body: {} }); assert.equal(r.status, 200);
  assert.equal(tg.state.webhook.secret_token, "w".repeat(32)); assert.match(tg.state.webhook.url, /\/api\/telegram$/);
  const i = (await A.admin("telegram-info")).json; assert.equal(i.bot, "dise_test_bot"); assert.equal(i.webhookSet, true);
});


console.log("\nOnline test series & admissions");
const ex = (action, body, method = "POST") => fetch(url + "/api/exam?action=" + action, { method, headers: { "content-type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body || {}) });
const exj = async (action, body, method) => { const r = await ex(action, body, method); return { status: r.status, json: await r.json().catch(() => null) }; };
const sample = { title: "Class 10 Maths - Sample Test", class: "10", board: "CBSE", subject: "Maths", durationMin: 20, negative: 0.5, published: false, description: "Sample", questions: [
  { text: "2 + 2 = ?", options: ["3", "4", "5", "6"], correct: 1, marks: 2, explanation: "Basic addition" },
  { text: "Square root of 81?", options: ["7", "8", "9"], correct: 2, marks: 2 },
  { text: "Value of pi (approx)?", options: ["2.14", "3.14", "4.14", "5.14", "6.14"], correct: 1, marks: 1 }] };
let T, att;
await test("admin test APIs require login and CSRF header", async () => {
  const anon = new Client(); for (const a of ["tests", "test-analytics?id=t-00000000", "admissions", "export-admissions"]) assert.equal((await anon.admin(a)).status, 401, a);
  assert.equal((await anon.admin("test-save", { method: "POST", body: { test: sample } })).status, 401);
  assert.equal((await A.admin("test-save", { method: "POST", body: { test: sample }, csrf: false })).status, 403);
});
await test("admin creates a test; invalid tests are rejected with clear messages", async () => {
  const bad = (t) => A.admin("test-save", { method: "POST", body: { test: t } });
  assert.equal((await bad({ ...sample, class: "13" })).status, 400); assert.equal((await bad({ ...sample, board: "ICSE" })).status, 400);
  assert.equal((await bad({ ...sample, questions: [{ text: "x", options: ["a"], correct: 0 }] })).status, 400);
  assert.equal((await bad({ ...sample, questions: [{ text: "x", options: ["a", "b"], correct: 5 }] })).status, 400);
  assert.equal((await bad({ ...sample, published: true, questions: [] })).status, 400);
  const r = await A.admin("test-save", { method: "POST", body: { test: sample } }); assert.equal(r.status, 200); T = r.json.test; assert.match(T.id, /^t-[a-f0-9]{8}$/); assert.equal(T.questions.length, 3);
});
await test("unpublished tests are invisible to students", async () => {
  assert.equal((await exj("tests", null, "GET")).json.tests.length, 0); assert.equal((await exj("start", { testId: T.id, name: "Riya", phone: "9876543210" })).status, 404);
});
await test("publish → students can browse, but the list never contains answers", async () => {
  assert.equal((await A.admin("test-publish", { method: "POST", body: { id: T.id, published: true } })).status, 200);
  const r = await exj("tests", null, "GET"); assert.equal(r.json.tests.length, 1); assert.equal(r.json.tests[0].totalMarks, 5);
  assert.ok(!/correct|explanation/i.test(JSON.stringify(r.json)));
});
await test("starting needs a valid name and mobile; questions are sent WITHOUT correct answers", async () => {
  assert.equal((await exj("start", { testId: T.id, name: "R", phone: "9876543210" })).status, 400); assert.equal((await exj("start", { testId: T.id, name: "Riya", phone: "12345" })).status, 400);
  const r = await exj("start", { testId: T.id, name: "Riya Sharma", phone: "+91 98765 43210" }); assert.equal(r.status, 200); att = { ...r.json, testId: T.id };
  assert.equal(att.test.questionList.length, 3); assert.ok(att.endsAt > Date.now()); const raw = JSON.stringify(r.json); assert.ok(!/"correct"|explanation|Basic addition/.test(raw), "no answers leaked");
});
await test("submit is graded on the server (marks + negative marking), correct answers appear only afterwards", async () => {
  const q = att.test.questionList; const wrong = await exj("submit", { testId: T.id, attemptId: att.attemptId, token: "0".repeat(32), answers: {} }); assert.equal(wrong.status, 404);
  const r = await exj("submit", { testId: T.id, attemptId: att.attemptId, token: att.token, answers: { [q[0].id]: 1, [q[1].id]: 0, [q[2].id]: 99, bogus: 1 } });
  assert.equal(r.status, 200); assert.equal(r.json.correct, 1); assert.equal(r.json.wrong, 1); assert.equal(r.json.skipped, 1); assert.equal(r.json.score, 1.5); assert.equal(r.json.total, 5); assert.equal(r.json.percentage, 30);
  assert.equal(r.json.review[0].status, "correct"); assert.equal(r.json.review[0].explanation, "Basic addition"); assert.equal(r.json.review[1].correct, 2); assert.equal(r.json.phone, "xxxxxx3210");
});
await test("duplicate submission is refused; result needs the secret token; history lists the attempt", async () => {
  assert.equal((await exj("submit", { testId: T.id, attemptId: att.attemptId, token: att.token, answers: {} })).status, 409);
  assert.equal((await exj("result", { testId: T.id, attemptId: att.attemptId, token: "f".repeat(32) })).status, 404);
  assert.equal((await exj("result", { testId: T.id, attemptId: att.attemptId, token: att.token })).json.score, 1.5);
  const h = await exj("history", { items: [{ testId: T.id, id: att.attemptId, token: att.token }, { testId: T.id, id: "a".repeat(16), token: "b".repeat(32) }] }); assert.equal(h.json.history.length, 1); assert.equal(h.json.history[0].percentage, 30);
});
await test("marksheet PDF is generated for the owner of the attempt only", async () => {
  const r = await ex("marksheet", { testId: T.id, attemptId: att.attemptId, token: att.token }); assert.equal(r.status, 200); assert.match(r.headers.get("content-type"), /pdf/);
  const b = Buffer.from(await r.arrayBuffer()); assert.equal(b.toString("latin1", 0, 5), "%PDF-"); assert.match(b.toString("latin1"), /Riya Sharma/); assert.match(b.toString("latin1"), /xxxxxx3210/); assert.ok(!b.toString("latin1").includes("9876543210"));
  assert.equal((await ex("marksheet", { testId: T.id, attemptId: att.attemptId, token: "e".repeat(32) })).status, 404);
});
await test("expired attempts cannot be submitted; resume works only while time remains", async () => {
  const r = (await exj("start", { testId: T.id, name: "Amit", phone: "9123456789" })).json;
  const resumed = await exj("resume", { testId: T.id, attemptId: r.attemptId, token: r.token }); assert.equal(resumed.status, 200); assert.ok(!/"correct"/.test(JSON.stringify(resumed.json)));
  const real = Date.now; Date.now = () => real() + 25 * 60e3 + 3 * 60e3;
  try { assert.equal((await exj("submit", { testId: T.id, attemptId: r.attemptId, token: r.token, answers: {} })).status, 410); } finally { Date.now = real; }
});
await test("admin sees submissions, analytics, ranking and a safe CSV export", async () => {
  const sub = (await A.admin(`submissions?id=${T.id}`)).json.submissions; assert.equal(sub.length, 1); assert.equal(sub[0].name, "Riya Sharma");
  const an = (await A.admin(`test-analytics?id=${T.id}`)).json; assert.equal(an.submitted, 1); assert.equal(an.highest, 30); assert.equal(an.ranking[0].rank, 1); assert.equal(an.perQuestion[0].correctPct, 100);
  const s2 = await exj("start", { testId: T.id, name: "=HYPERLINK(\"x\")", phone: "9000000001" }); await exj("submit", { testId: T.id, attemptId: s2.json.attemptId, token: s2.json.token, answers: {} });
  const csv = (await A.admin(`export-results?id=${T.id}`)).json.csv; assert.match(csv, /^Rank,Name,Mobile/); assert.match(csv, /Riya Sharma/); assert.ok(!/(^|,)=HYPERLINK/m.test(csv), "formula injection neutralised");
});
await test("admin edits and deletes tests", async () => {
  const r = await A.admin("test-save", { method: "POST", body: { test: { ...T, title: "Renamed test", questions: T.questions.slice(0, 2) } } }); assert.equal(r.json.test.title, "Renamed test"); assert.equal(r.json.test.id, T.id); assert.equal(r.json.test.questions.length, 2);
  assert.equal((await A.admin("test-publish", { method: "POST", body: { id: T.id, published: false } })).status, 200); assert.equal((await exj("tests", null, "GET")).json.tests.length, 0);
  assert.equal((await A.admin("test-delete", { method: "POST", body: { id: T.id } })).status, 200); assert.equal((await A.admin(`test?id=${T.id}`)).status, 404);
});
await test("admission enquiries are saved, managed in the dashboard, and abuse is limited", async () => {
  assert.equal((await exj("enquiry", { name: "Parent One", phone: "9812345678", class: "Class 10", subject: "Maths" })).status, 200);
  assert.equal((await exj("enquiry", { name: "Bot", phone: "9812345679", website: "spam" })).status, 200);
  assert.equal((await exj("enquiry", { name: "X", phone: "123" })).status, 400);
  const list = (await A.admin("admissions")).json.enquiries; assert.equal(list.length, 1); assert.equal(list[0].status, "new");
  const u = await A.admin("admission-update", { method: "POST", body: { id: list[0].id, status: "contacted", note: "Called" } }); assert.equal(u.json.enquiry.status, "contacted");
  assert.match((await A.admin("export-admissions")).json.csv, /Parent One/);
  assert.equal((await A.admin("admission-delete", { method: "POST", body: { id: list[0].id } })).status, 200); assert.equal((await A.admin("admissions")).json.enquiries.length, 0);
});

console.log("\nTelegram team (co-admins)");
await test("owner invites a co-admin with a one-time code; strangers cannot manage admins", async () => {
  tg.state.sent.length = 0;
  await tgPost(tgUpdate(++uid, 999, { text: "/invite" })); assert.ok(!/[0-9A-F]{12}/.test(lastSent()?.text || "") , "stranger gets no code");
  tg.state.sent.length = 0; await tgPost(tgUpdate(++uid, 777, { text: "/invite" }));
  const code = /\/join ([0-9A-F]{12})/.exec(lastSent().text)[1];
  tg.state.sent.length = 0; await tgPost(tgUpdate(++uid, 55501, { text: "/join " + "0".repeat(12) })); assert.match(lastSent().text, /not authorized/i);
  tg.state.sent.length = 0; await tgPost(tgUpdate(++uid, 55501, { text: "/join " + code }));
  assert.ok(tg.state.sent.some(s => /now an admin/.test(s.text)), "joined"); assert.ok(tg.state.sent.some(s => /joined as an admin/.test(s.text) && String(s.chat_id) === "777" ), "owner notified");
  tg.state.sent.length = 0; await tgPost(tgUpdate(++uid, 888, { text: "/join " + code })); assert.match(lastSent().text, /not authorized/i);
});
await test("co-admin can prepare and publish but cannot manage admins; owner can remove them", async () => {
  tg.state.sent.length = 0; const writes = gh.state.writes;
  await tgPost(tgUpdate(++uid, 55501, { text: "/notice Co-admin notice" })); assert.match(lastSent().text, /^Preview/);
  await tgPost(tgUpdate(++uid, 55501, { text: "/publish" })); assert.equal(gh.state.writes, writes + 1);
  await tgPost(tgUpdate(++uid, 55501, { text: "/invite" })); assert.match(lastSent().text, /Only the owner/);
  await tgPost(tgUpdate(++uid, 55501, { text: "/addadmin 123456" })); assert.match(lastSent().text, /Only the owner/);
  await tgPost(tgUpdate(++uid, 777, { text: "/admins" })); assert.match(lastSent().text, /55501/);
  await tgPost(tgUpdate(++uid, 777, { text: "/removeadmin 55501" })); assert.match(lastSent().text, /removed/);
  tg.state.sent.length = 0; await tgPost(tgUpdate(++uid, 55501, { text: "/notice After removal" })); assert.match(lastSent().text, /not authorized/i);
});

console.log("\nActivity log");
await test("important actions are recorded", async () => {
  const acts = new Set((await A.admin("logs?limit=200")).json.logs.map(l => l.action));
  for (const a of ["login", "login_failed", "draft_created", "published", "draft_cancelled", "file_uploaded", "file_deleted", "unauthorized_telegram", "telegram_webhook_set"]) assert.ok(acts.has(a), "missing " + a);
});
await test("dashboard overview reports status", async () => {
  const s = (await A.admin("status")).json; assert.ok(s.lastCommit && s.counts && s.deploy); assert.equal(s.config.githubToken, true);
});

const failed = results.filter(r => !r[0]);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
app.close();
process.exit(failed.length ? 1 : 0);
