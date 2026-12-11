// Local stand-ins for GitHub, the AI gateway and Telegram so the whole system can be tested offline.
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const sha1 = s => crypto.createHash("sha1").update(s).digest("hex");
const json = (res, code, obj) => { res.statusCode = code; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(obj)); };
const body = async req => { const c = []; for await (const x of req) c.push(x); const b = Buffer.concat(c); return b.length ? JSON.parse(b.toString()) : {}; };
const listen = srv => new Promise(r => srv.listen(0, "127.0.0.1", () => r(srv.address().port)));

export async function startGitHub(root, token = "ghp_test") {
  const files = { "content.json": fs.readFileSync(path.join(root, "content.json"), "utf8"), "index.html": fs.readFileSync(path.join(root, "index.html"), "utf8") };
  const commits = {}; const trees = {};
  const mk = (tree, message, parent) => { const sha = sha1(message + Date.now() + Math.random()); commits[sha] = { tree, message, parent, date: new Date().toISOString() }; return sha; };
  const t0 = "tree0"; trees[t0] = { ...files };
  const state = { head: mk(t0, "initial"), commits, files, statuses: {}, writes: 0, denyWrite: false, calls: [] };
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x"); const p = u.pathname; state.calls.push(`${req.method} ${p}`);
    if (req.headers.authorization !== `Bearer ${token}`) return json(res, 401, { message: "Bad credentials" });
    let m;
    if ((m = p.match(/^\/repos\/[^/]+\/[^/]+\/contents\/(.+)$/))) {
      const f = decodeURIComponent(m[1]); const t = trees[commits[state.head].tree];
      if (!(f in t)) return json(res, 404, { message: "Not Found" });
      return json(res, 200, { sha: sha1(t[f]), content: Buffer.from(t[f]).toString("base64"), encoding: "base64" });
    }
    if (p.match(/\/git\/ref\/heads\/main$/)) return json(res, 200, { object: { sha: state.head } });
    if ((m = p.match(/\/git\/commits\/([a-f0-9]+)$/)) && req.method === "GET") return json(res, 200, { tree: { sha: commits[m[1]].tree } });
    if (p.endsWith("/git/trees") && req.method === "POST") {
      if (state.denyWrite) return json(res, 403, { message: "Resource not accessible by personal access token" });
      const b = await body(req); const t = { ...trees[b.base_tree] }; for (const e of b.tree) t[e.path] = e.content;
      const id = "tree" + sha1(JSON.stringify(t)).slice(0, 8); trees[id] = t; return json(res, 201, { sha: id });
    }
    if (p.endsWith("/git/commits") && req.method === "POST") { const b = await body(req); return json(res, 201, { sha: mk(b.tree, b.message, b.parents[0]) }); }
    if (p.match(/\/git\/refs\/heads\/main$/) && req.method === "PATCH") { const b = await body(req); state.head = b.sha; state.writes++; return json(res, 200, {}); }
    if ((m = p.match(/\/commits\/([^/]+)\/status$/))) return json(res, 200, { statuses: state.statuses[m[1]] || (state.autoReady ? [{ context: "Vercel", state: "success" }] : []) });
    if ((m = p.match(/\/commits\/main$/))) { const c = commits[state.head]; return json(res, 200, { sha: state.head, html_url: `https://github.example/c/${state.head}`, commit: { message: c.message, committer: { date: c.date } } }); }
    json(res, 404, { message: "Not Found" });
  });
  const port = await listen(srv);
  state.current = () => JSON.parse(trees[commits[state.head].tree]["content.json"]);
  state.file = n => trees[commits[state.head].tree][n];
  state.markReady = sha => { state.statuses[sha] = [{ context: "Vercel", state: "success" }]; };
  return { url: `http://127.0.0.1:${port}`, state, close: () => srv.close() };
}

// A tiny rule-based "AI" that answers in the same JSON format the real model must use.
export async function startAI(key = "ai_test") {
  const state = { calls: 0, lastUser: "", mode: "ok" };
  const srv = http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${key}`) return json(res, 401, { error: "bad key" });
    const b = await body(req); state.calls++;
    const user = b.messages.find(x => x.role === "user").content; state.lastUser = user;
    if (state.mode === "down") return json(res, 500, { error: "boom" });
    const instr = user.includes("Admin instruction:\n") ? (state.lastInstr = user.split("Admin instruction:\n")[1].trim()) : state.lastInstr;
    const reply = o => json(res, 200, { choices: [{ message: { content: typeof o === "string" ? o : JSON.stringify(o) } }] });
    if (state.mode === "garbage") return reply("I am not JSON, sorry");
    let m;
    if (/invent/i.test(instr)) return reply({ summary: "x", operations: [{ op: "add", path: "/gallery/-", value: { src: "https://evil.example/x.jpg", caption: "bad" } }] });
    if (/script/i.test(instr)) return reply({ summary: "x", operations: [{ op: "replace", path: "/announcement/link", value: "javascript:alert(1)" }] });
    if (/unknown field/i.test(instr)) return reply({ summary: "x", operations: [{ op: "add", path: "/hacker/-", value: {} }] });
    if ((m = /notice[^:]*:?\s*(.+)/i.exec(instr)) && !/gallery|study/i.test(instr))
      return reply({ summary: "Add a new notice", clarification: null, operations: [{ op: "add", path: "/notices/-", value: { title: m[1].slice(0, 100), text: "", date: "2026-12-06", pinned: false, link: "" } }] });
    if ((m = /contact number to (\d{10})/i.exec(instr))) return reply({ summary: "Update phone number", operations: [{ op: "replace", path: "/contact/call", value: m[1] }] });
    if (/seo/i.test(instr)) return reply({ summary: "Update SEO title", operations: [{ op: "replace", path: "/seo/title", value: "DISE Career Institute Chirawa | Test Title" }] });
    if (/gallery/i.test(instr)) { const url = (/"url":"([^"]+)"/.exec(user.split("Uploaded files available for use:")[1] || "") || [])[1]; return reply({ summary: "Add gallery image", operations: [{ op: "add", path: "/gallery/-", value: { src: url, caption: "New" } }] }); }
    if (/study|pdf/i.test(instr)) { const url = (/"url":"([^"]+)"/.exec(user.split("Uploaded files available for use:")[1] || "") || [])[1]; return reply({ summary: "Add study material", operations: [{ op: "add", path: "/materials/-", value: { title: "Class 12 Maths notes", class: "12", subject: "Maths", url, type: "pdf" } }] }); }
    return reply({ summary: "", clarification: "Which part of the website should I change?", operations: [] });
  });
  const port = await listen(srv);
  return { url: `http://127.0.0.1:${port}`, state, close: () => srv.close() };
}

export async function startTelegram(token = "123:TESTTOKEN") {
  const state = { sent: [], callbacks: [], webhook: null, files: {} };
  const srv = http.createServer(async (req, res) => {
    const u = req.url; let m;
    if ((m = u.match(/^\/file\/bot([^/]+)\/(.+)$/))) { if (m[1] !== token) return json(res, 401, {}); const f = state.files[m[2]]; if (!f) return json(res, 404, {}); res.end(f); return; }
    if (!(m = u.match(/^\/bot([^/]+)\/(\w+)$/)) || m[1] !== token) return json(res, 401, { ok: false, description: "Unauthorized" });
    const b = await body(req); const meth = m[2];
    if (meth === "sendMessage") { state.sent.push(b); return json(res, 200, { ok: true, result: {} }); }
    if (meth === "answerCallbackQuery") { state.callbacks.push(b); return json(res, 200, { ok: true, result: true }); }
    if (meth === "setWebhook") { state.webhook = b; return json(res, 200, { ok: true, result: true }); }
    if (meth === "getMe") return json(res, 200, { ok: true, result: { username: "dise_test_bot" } });
    if (meth === "getWebhookInfo") return json(res, 200, { ok: true, result: { url: state.webhook?.url || "", pending_update_count: 0 } });
    if (meth === "getFile") { const f = state.files[b.file_id]; if (!f) return json(res, 400, { ok: false, description: "no file" }); return json(res, 200, { ok: true, result: { file_path: b.file_id, file_size: f.length } }); }
    json(res, 404, { ok: false, description: "unknown method" });
  });
  const port = await listen(srv);
  return { url: `http://127.0.0.1:${port}`, state, close: () => srv.close() };
}

// Stand-in for the Google Apps Script Web App (same JSON contract, and the same POST → 302 → result redirect).
export async function startDrive(secret = "drive-secret-0123456789") {
  const state = { files: [], mode: "ok", calls: 0, results: {}, cache: {} };
  let n = 0;
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    if (req.method === "GET" && u.pathname.startsWith("/r/")) { const r = state.results[u.pathname.slice(3)]; res.setHeader("content-type", r.html ? "text/html" : "application/json"); return res.end(r.html || JSON.stringify(r.body)); }
    if (req.method !== "POST") return res.end("DISE upload endpoint");
    state.calls++;
    const raw = []; for await (const c of req) raw.push(c); let b; try { b = JSON.parse(Buffer.concat(raw).toString()); } catch { b = {}; }
    const answer = body => { const id = String(++n); state.results[id] = { body }; res.statusCode = 302; res.setHeader("location", `/r/${id}`); res.end(); };
    if (state.mode === "html") { const id = String(++n); state.results[id] = { html: "<html>Sign in</html>" }; res.statusCode = 302; res.setHeader("location", `/r/${id}`); return res.end(); }
    if (b.secret !== secret) return answer({ ok: false, error: "unauthorized" });
    if (state.mode === "fail") return answer({ ok: false, error: "upload failed" });
    if (state.cache[b.requestId]) return answer({ ...state.cache[b.requestId], duplicate: true });
    const data = Buffer.from(b.data, "base64"), id = "drv" + n;
    const f = { id, name: b.name, mime: b.mimeType, size: data.length, subfolder: b.subfolder, uploader: b.uploader, data };
    state.files.push(f); state.cache[b.requestId] = { ok: true, id, name: b.name, size: data.length };
    answer({ ok: true, id, name: b.name, size: data.length });
  });
  const port = await listen(srv);
  return { url: `http://127.0.0.1:${port}/exec`, state, secret, close: () => srv.close() };
}
