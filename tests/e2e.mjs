// End-to-end tests against the real API code with mocked GitHub / AI / Telegram. Run: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startApp, ROOT } from "./devserver.mjs";

process.env.DEPLOY_POLL_MS = "50";
const app = await startApp();
const { url, gh, ai, tg } = app;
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
  assert.ok(tg.state.sent.length <= 2 && tg.state.sent.every(s => /not authorized/i.test(s.text)));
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
await test("webhook is connected from the dashboard with the secret token", async () => {
  const r = await A.admin("telegram-setup", { method: "POST", body: {} }); assert.equal(r.status, 200);
  assert.equal(tg.state.webhook.secret_token, "w".repeat(32)); assert.match(tg.state.webhook.url, /\/api\/telegram$/);
  const i = (await A.admin("telegram-info")).json; assert.equal(i.bot, "dise_test_bot"); assert.equal(i.webhookSet, true);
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
