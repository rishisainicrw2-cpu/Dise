"use strict";
// DISE admin dashboard. No secrets live here: everything goes through /api/* with an HttpOnly session cookie.
(() => {
const $ = id => document.getElementById(id);
const SECTIONS = [
  { id: "overview", title: "Overview", ic: "▦" },
  { id: "assistant", title: "AI Assistant", ic: "✦" },
  { id: "content", title: "Website Content", ic: "✎", keys: ["announcement", "hero", "about"], help: "Homepage banner, heading and the About section." },
  { id: "notices", title: "Notices & Announcements", ic: "🔔", keys: ["notices"], help: "Notices appear in the “Latest notices” section of the website. Pinned notices stay on top." },
  { id: "students", title: "Student Information", ic: "🎓", keys: ["toppers", "resultsPoster", "dts"], help: "Topper cards, the results poster and the DTS exam schedule." },
  { id: "classes", title: "Classes & Subjects", ic: "📚", keys: ["classes", "subjects", "teachers"], help: "Class cards, subjects (Mathematics, Science) and teachers." },
  { id: "timetable", title: "Timetable", ic: "🗓", keys: ["timetable"], help: "One row per class, subject and day." },
  { id: "fees", title: "Fees & Courses", ic: "₹", keys: ["fees", "courses"], help: "Fee structure and the courses on offer." },
  { id: "gallery", title: "Gallery & Media", ic: "🖼", keys: ["gallery"], upload: "gallery", help: "Photos shown in the website gallery. Use “Upload” to add a picture (JPG, PNG or WEBP, up to 4 MB)." },
  { id: "files", title: "File Manager", ic: "🗂", keys: ["materials", "driveFolders", "driveFolder"], upload: "materials", help: "Upload files and manage study material (PDF, DOCX, XLSX)." },
  { id: "seo", title: "SEO Manager", ic: "🔍", keys: ["seo"], help: "How the website appears on Google. Title ≈ 60 characters, description ≈ 155." },
  { id: "telegram", title: "Telegram Bot Settings", ic: "✈" },
  { id: "settings", title: "Website Settings", ic: "⚙", keys: ["contact", "site"], help: "Phone, WhatsApp (digits with country code, e.g. 919694082583), email, address and the footer tagline." },
  { id: "logs", title: "Activity Logs", ic: "📜" },
  { id: "security", title: "Security & Admin Settings", ic: "🔒" }
];
const LABELS = { titleLine1: "Heading line 1", titleEm: "Highlighted word", titleLine2: "Heading line 2", dts: "DTS exam", resultsPoster: "Results poster link", seo: "SEO", cls: "Class", src: "Image link", url: "File link", call: "Phone (call)", whatsapp: "WhatsApp number", dts_: "" };
const SECTION_LABELS = { announcement: "Announcement bar", hero: "Homepage", about: "About", notices: "Notices", toppers: "Toppers", resultsPoster: "Results poster", dts: "DTS exam", classes: "Classes", subjects: "Subjects", teachers: "Teachers", timetable: "Timetable", fees: "Fees", courses: "Courses", gallery: "Gallery", materials: "Study material", driveFolder: "Google Drive main folder", driveFolders: "Class folders with pictures", seo: "SEO", contact: "Contact", site: "Website" };
const pretty = k => LABELS[k] || k.replace(/([A-Z])/g, " $1").replace(/^./, c => c.toUpperCase());

const state = { schema: null, content: null, baseJson: "", sha: "", section: "overview", chat: [], attach: [], ctx: null };

// ---------- helpers ----------
function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v; else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (k === "value") n.value = v; else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 3800); }
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

async function api(action, { method = "GET", body, headers = {}, raw } = {}) {
  const res = await fetch(`/api/admin/${action}`, {
    method, credentials: "same-origin",
    headers: { "X-Requested-With": "dise-dashboard", ...(body && !raw ? { "Content-Type": "application/json" } : {}), ...headers },
    body: raw || (body ? JSON.stringify(body) : undefined)
  });
  let data = null; try { data = await res.json(); } catch { /* not json */ }
  if (res.status === 401) { showLogin(); throw new Error("Please log in again."); }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}
async function busy(btn, fn) {
  const old = btn && btn.textContent; if (btn) { btn.disabled = true; btn.replaceChildren(h("span", { class: "spin" }), "Working…"); }
  try { return await fn(); } finally { if (btn) { btn.disabled = false; btn.textContent = old; } }
}

// ---------- modal ----------
function modal(title, body, actions) {
  $("modalTitle").textContent = title; $("modalBody").replaceChildren(...[].concat(body));
  $("modalActions").replaceChildren(...actions); $("modal").hidden = false;
  const f = $("modalActions").querySelector(".primary") || $("modalActions").querySelector("button"); if (f) f.focus();
}
const closeModal = () => { $("modal").hidden = true; };
document.addEventListener("keydown", e => { if (e.key === "Escape") { closeModal(); $("side").classList.remove("open"); $("scrim").hidden = true; } });

// ---------- auth ----------
function showLogin() { $("app").hidden = true; $("login").hidden = false; $("pw").focus(); }
$("loginForm").addEventListener("submit", async e => {
  e.preventDefault(); $("loginErr").textContent = "";
  try {
    const r = await fetch("/api/auth?action=login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Requested-With": "dise-dashboard" }, body: JSON.stringify({ password: $("pw").value }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Could not sign in.");
    $("pw").value = ""; await start();
  } catch (err) { $("loginErr").textContent = err.message; }
});
$("logoutBtn").addEventListener("click", async () => {
  await fetch("/api/auth?action=logout", { method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "dise-dashboard" } }).catch(() => {});
  state.content = null; showLogin();
});

// ---------- theme / nav ----------
function setTheme(t) { document.documentElement.dataset.theme = t; store.set("dise-theme", t); }
$("themeBtn").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
setTheme(store.get("dise-theme") || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));
const toggleMenu = open => { $("side").classList.toggle("open", open); $("scrim").hidden = !open; };
$("menuBtn").addEventListener("click", () => toggleMenu(true)); $("scrim").addEventListener("click", () => toggleMenu(false));
$("nav").replaceChildren(...SECTIONS.map(s => h("button", { type: "button", "data-id": s.id, onclick: () => go(s.id) }, h("span", { class: "ic", "aria-hidden": "true" }, s.ic), s.title)));

const isDirty = () => state.content && JSON.stringify(state.content) !== state.baseJson;
function updateDirty() { $("dirty").hidden = !isDirty(); }
function go(id) {
  state.section = id; toggleMenu(false);
  const s = SECTIONS.find(x => x.id === id);
  $("pageTitle").textContent = s.title;
  document.querySelectorAll("#nav button").forEach(b => { if (b.dataset.id === id) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  render(); $("view").focus({ preventScroll: true }); window.scrollTo({ top: 0 });
}
async function render() {
  const s = SECTIONS.find(x => x.id === state.section), v = $("view"); v.replaceChildren(h("p", { class: "muted" }, "Loading…"));
  try {
    const fn = { overview: pgOverview, assistant: pgAssistant, telegram: pgTelegram, logs: pgLogs, security: pgSecurity }[s.id];
    v.replaceChildren(...[].concat(fn ? await fn() : await pgForm(s)).filter(x => x != null && x !== false));
  } catch (e) { v.replaceChildren(h("div", { class: "card" }, h("h3", {}, "Could not load this page"), h("p", { class: "error" }, e.message))); }
  updateDirty();
}

// ---------- publish flow (always preview → confirm) ----------
function changesList(p) { return h("ul", { class: "changes" }, ...p.changes.map(c => h("li", {}, c.text))); }
async function showPreview(preview, { onDone } = {}) {
  const warn = preview.seoChanged ? h("p", { class: "help" }, "This also updates the Google title/description in the page source.") : null;
  modal(`Preview: ${preview.summary}`, [h("p", { class: "muted" }, `${preview.changes.length} change${preview.changes.length === 1 ? "" : "s"} will be published to the live website:`), changesList(preview), warn], [
    h("button", { class: "btn", onclick: async () => { closeModal(); await api("cancel", { method: "POST", body: { id: preview.id } }).catch(() => {}); toast("Cancelled. Nothing was changed."); } }, "Cancel"),
    h("button", { class: "btn primary", onclick: async ev => { await busy(ev.target, () => doPublish(preview.id, onDone)); } }, "Publish to website")
  ]);
}
async function doPublish(id, onDone) {
  try {
    const r = await api("publish", { method: "POST", body: { id } });
    await reloadContent();
    const status = h("span", { class: "pill warn" }, "Deploying…");
    modal("Published ✓", [h("p", {}, `Saved to GitHub: ${r.summary}.`), h("p", { class: "row" }, "Website deployment: ", status), h("p", { class: "muted" }, h("a", { href: r.commit.url, target: "_blank", rel: "noopener" }, "View the commit on GitHub"))], [h("button", { class: "btn primary", onclick: closeModal }, "Close")]);
    pollDeploy(r.commit.sha, status);
    if (onDone) onDone(); else render();
  } catch (e) { closeModal(); toast(e.message); throw e; }
}
async function pollDeploy(sha, pill) {
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 5000));
    try {
      const { state: s } = await api(`deploy?sha=${sha}`);
      if (s === "ready") { pill.className = "pill ok"; pill.textContent = "Live ✓"; return; }
      if (s === "failed") { pill.className = "pill bad"; pill.textContent = "Failed — check Vercel"; return; }
    } catch { /* keep trying */ }
  }
  pill.textContent = "Still building… check Overview";
}
async function reloadContent() { const r = await api("content"); state.content = r.content; state.sha = r.sha; state.baseJson = JSON.stringify(r.content); updateDirty(); }
async function reviewEdits(label, btn) {
  if (!isDirty()) return toast("No changes to publish.");
  await busy(btn, async () => {
    try { const r = await api("propose", { method: "POST", body: { content: state.content, summary: `Dashboard edit: ${label}` } }); await showPreview(r.preview); }
    catch (e) { toast(e.message); }
  });
}

// ---------- generic form engine (driven by the server schema) ----------
const blank = sc => sc.t === "bool" ? false : sc.t === "arr" ? [] : sc.t === "obj" ? Object.fromEntries(Object.entries(sc.props).map(([k, s]) => [k, blank(s)])) : sc.enum ? sc.enum[0] : sc.kind === "date" ? new Date().toISOString().slice(0, 10) : "";
const itemTitle = (it, sc, i) => { const k = Object.keys(sc.props).find(p => sc.props[p].t === "str" && !sc.props[p].enum && it[p]); return `${i + 1}. ${k ? String(it[k]).slice(0, 50) : "New item"}`; };
const isImg = u => /\.(jpe?g|png|webp)(\?|$)/i.test(u || "");

function field(sc, parent, key, ctx, siblings) {
  const label = pretty(key), id = "f" + Math.random().toString(36).slice(2, 8);
  const set = v => { parent[key] = v; updateDirty(); };
  if (sc.t === "bool") return h("label", { class: "row", style: "color:var(--text);margin:0" }, h("input", { type: "checkbox", checked: parent[key] || null, onchange: e => set(e.target.checked) }), label);
  if (sc.t === "obj") return fieldset(sc, parent[key], ctx, label);
  if (sc.t === "arr") return list(sc, parent[key], ctx, label);
  const val = parent[key] ?? "";
  if (sc.enum) return h("div", {}, h("label", { for: id }, label), h("select", { id, onchange: e => set(e.target.value) }, ...sc.enum.map(o => h("option", { value: o, selected: o === val || null }, o))));
  const long = sc.max > 150 || key === "text" || key === "description";
  const input = long ? h("textarea", { id, maxlength: sc.max, oninput: e => set(e.target.value) }) : h("input", { id, type: sc.kind === "date" ? "date" : sc.kind === "email" ? "email" : sc.kind === "phone" ? "tel" : "text", maxlength: sc.max, oninput: e => { set(e.target.value); if (prev) { prev.src = e.target.value; prev.hidden = !isImg(e.target.value); } } });
  input.value = val;
  let prev = null, wrapper = input;
  if (sc.kind === "url") {
    prev = h("img", { class: "thumb", alt: "", hidden: !isImg(val) || null, src: isImg(val) ? val : null });
    const parts = [prev, input];
    if (ctx.upload) parts.push(h("button", { type: "button", class: "btn small", onclick: async ev => {
      const f = await pickFile(); if (!f) return;
      await busy(ev.target, async () => { try { const up = await uploadFile(f, { category: ctx.upload, cls: siblings && siblings.class, subject: siblings && siblings.subject }); input.value = up.url; set(up.url); if (siblings && "type" in siblings) siblings.type = up.kind === "image" ? "image" : up.kind; if (prev) { prev.src = up.url; prev.hidden = !isImg(up.url); } toast("Uploaded ✓"); } catch (e) { toast(e.message); } });
    } }, "Upload"));
    wrapper = h("div", { class: "field-url" }, ...parts);
  }
  return h("div", { class: long || sc.kind === "url" ? "wide" : "" }, h("label", { for: id }, label), wrapper);
}
function fieldset(sc, obj, ctx, title) {
  const kids = Object.entries(sc.props).map(([k, s]) => { const f = field(s, obj, k, ctx, obj); return s.t === "arr" || s.t === "obj" ? h("div", { class: "wide" }, f) : f; });
  return h("div", { class: "fields" }, title && h("h4", { class: "wide", style: "margin:0;color:var(--saffron2)" }, title), ...kids);
}
function list(sc, arr, ctx, title) {
  const redo = () => { updateDirty(); render(); };
  const box = h("div", {}, h("div", { class: "row", style: "margin-bottom:8px" }, h("h4", { style: "margin:0;color:var(--saffron2)" }, title), h("span", { class: "muted" }, `(${arr.length})`)));
  arr.forEach((it, i) => box.append(h("div", { class: "item" },
    h("div", { class: "row" }, h("h4", {}, itemTitle(it, sc.items, i)), h("span", { class: "sp" }),
      h("button", { type: "button", class: "btn small ghost", "aria-label": "Move up", disabled: i === 0 || null, onclick: () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; redo(); } }, "↑"),
      h("button", { type: "button", class: "btn small ghost", "aria-label": "Move down", disabled: i === arr.length - 1 || null, onclick: () => { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; redo(); } }, "↓"),
      h("button", { type: "button", class: "btn small danger", onclick: () => { if (confirm("Remove this item?")) { arr.splice(i, 1); redo(); } } }, "Remove")),
    fieldset(sc.items, it, ctx))));
  box.append(h("button", { type: "button", class: "btn small", disabled: arr.length >= sc.max || null, onclick: () => { arr.unshift(blank(sc.items)); redo(); } }, "+ Add new"));
  return box;
}
async function ensureContent() {
  if (!state.schema) state.schema = (await api("schema")).schema;
  if (!state.content) await reloadContent();
}
async function pgForm(s) {
  await ensureContent();
  const ctx = { upload: s.upload };
  const cards = s.keys.map(k => {
    const sc = state.schema.props[k], title = SECTION_LABELS[k] || pretty(k);
    let body;
    if (sc.t === "obj") body = fieldset(sc, state.content[k], ctx);
    else if (sc.t === "arr") body = list(sc, state.content[k], ctx, "");
    else body = h("div", { class: "fields" }, field(sc, state.content, k, ctx));
    return h("div", { class: "card" }, h("h3", {}, title), body);
  });
  const extra = s.id === "files" ? await fileManager() : [];
  const save = h("button", { class: "btn primary", onclick: e => reviewEdits(s.title, e.target) }, "Review & publish");
  const discard = h("button", { class: "btn", onclick: async () => { if (!isDirty() || confirm("Discard your unpublished edits?")) { await reloadContent(); render(); } } }, "Discard edits");
  return [s.help && h("p", { class: "help" }, s.help), ...extra, ...cards, h("div", { class: "sticky-bar" }, discard, save)];
}

// ---------- uploads ----------
let pickResolve;
$("filePick").addEventListener("change", e => { const f = e.target.files[0]; e.target.value = ""; if (pickResolve) pickResolve(f || null); pickResolve = null; });
const pickFile = () => new Promise(r => { pickResolve = r; $("filePick").click(); });
async function uploadFile(file, { category = "other", cls = "", subject = "" } = {}, extra = {}) {
  if (file.size > 4.4 * 1024 * 1024) throw new Error("This file is over 4 MB. Send big PDFs through the Telegram bot (up to 15 MB) or compress it.");
  const r = await api(extra.replaceUrl ? "replace-file" : "upload", { method: "POST", raw: file, headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(file.name), "X-Category": category, "X-Class": encodeURIComponent(cls || ""), "X-Subject": encodeURIComponent(subject || ""), ...(extra.replaceUrl ? { "X-Replace-Url": encodeURIComponent(extra.replaceUrl) } : {}) } });
  return extra.replaceUrl ? r : r.file;
}

// ---------- file manager ----------
async function fileManager() {
  const { files } = await api("files");
  const cat = h("select", {}, ...["materials", "gallery", "teachers", "toppers", "other"].map(c => h("option", { value: c }, c === "materials" ? "Study material" : pretty(c))));
  const cls = h("input", { placeholder: "Class e.g. 12" }), subj = h("select", {}, h("option", { value: "" }, "Subject (optional)"), h("option", {}, "Maths"), h("option", {}, "Science"));
  const up = h("div", { class: "card" }, h("h3", {}, "Upload a file"), h("div", { class: "fields" }, h("div", {}, h("label", {}, "Type"), cat), h("div", {}, h("label", {}, "Class"), cls), h("div", {}, h("label", {}, "Subject"), subj)),
    h("p", { class: "muted" }, "Allowed: JPG, PNG, WEBP, PDF, DOCX, XLSX. Files are checked by their real content. Website uploads up to 4 MB; larger PDFs (up to 15 MB) can be sent through the Telegram bot."),
    h("button", { class: "btn primary", onclick: async ev => { const f = await pickFile(); if (!f) return; await busy(ev.target, async () => { try { await uploadFile(f, { category: cat.value, cls: cls.value, subject: subj.value }); toast("Uploaded ✓"); render(); } catch (e) { toast(e.message); } }); } }, "Choose file & upload"));
  const cards = files.map(f => {
    const img = isImg(f.url) || /\.(jpe?g|png|webp)$/i.test(f.pathname);
    const add = (key, item) => { state.content[key].unshift(item); updateDirty(); go(key === "gallery" ? "gallery" : "files"); toast("Added to your edits. Review & publish to put it live."); };
    return h("div", { class: "file" }, h("div", { class: "pv" }, img ? h("img", { src: f.url, alt: "", loading: "lazy" }) : h("span", {}, /pdf$/i.test(f.pathname) ? "PDF" : /docx$/i.test(f.pathname) ? "DOC" : "XLS")),
      h("div", { class: "meta" }, h("strong", {}, f.pathname.split("/").pop()), h("span", { class: "muted" }, `${f.pathname.split("/").slice(0, -1).join(" / ")} · ${(f.size / 1024).toFixed(0)} KB`),
        h("div", { class: "row" },
          h("a", { class: "btn small", href: f.url, target: "_blank", rel: "noopener" }, "Open"),
          img ? h("button", { class: "btn small", onclick: () => add("gallery", { src: f.url, caption: "" }) }, "→ Gallery") : h("button", { class: "btn small", onclick: () => add("materials", { title: f.pathname.split("/").pop().replace(/\.[^.]+$/, "").replace(/-/g, " "), class: "", subject: "", url: f.url, type: /pdf$/i.test(f.pathname) ? "pdf" : /docx$/i.test(f.pathname) ? "docx" : "xlsx" }) }, "→ Study material"),
          h("button", { class: "btn small", onclick: async () => { const nf = await pickFile(); if (!nf) return; try { const r = await uploadFile(nf, { category: "other" }, { replaceUrl: f.url }); await showPreview(r.preview); } catch (e) { toast(e.message); } } }, "Replace"),
          h("button", { class: "btn small danger", onclick: async () => { if (!confirm("Delete this file permanently?")) return; try { await api("delete-file", { method: "POST", body: { url: f.url } }); toast("Deleted"); render(); } catch (e) { toast(e.message); } } }, "Delete"))));
  });
  return [up, h("div", { class: "card" }, h("h3", {}, `Stored files (${files.length})`), files.length ? h("div", { class: "files" }, ...cards) : h("p", { class: "muted" }, "No files uploaded yet."))];
}

// ---------- overview ----------
const CFG_NAMES = { adminPassword: "ADMIN_PASSWORD", sessionSecret: "SESSION_SECRET", githubToken: "GITHUB_TOKEN", aiGatewayKey: "GEMINI_API_KEY or GROQ_API_KEY (free AI key)", mediaStorage: "BLOB_READ_WRITE_TOKEN (media store)", dataStorage: "DATA_BLOB_READ_WRITE_TOKEN (data store)", telegramBotToken: "TELEGRAM_BOT_TOKEN", telegramAdminId: "TELEGRAM_ADMIN_ID", driveScriptUrl: "GOOGLE_SCRIPT_URL (Telegram → Drive upload)", driveScriptSecret: "GOOGLE_SCRIPT_SECRET (min 16 characters)", telegramWebhookSecret: "TELEGRAM_WEBHOOK_SECRET" };
async function pgOverview() {
  const s = await api("status");
  $("viewSite").href = s.site;
  const missing = Object.entries(s.config).filter(([, ok]) => !ok).map(([k]) => CFG_NAMES[k]);
  const stat = (n, l) => h("div", { class: "stat" }, h("b", {}, String(n)), h("span", {}, l));
  const dep = { ready: ["ok", "Live"], building: ["warn", "Deploying"], failed: ["bad", "Failed"], unknown: ["", "Unknown"] }[s.deploy || "unknown"];
  return [
    s.githubError && h("div", { class: "card" }, h("h3", {}, "GitHub is not connected"), h("p", { class: "error" }, s.githubError)),
    missing.length ? h("div", { class: "help" }, "Still to set up in Vercel → Settings → Environment Variables: ", ...missing.flatMap(m => [h("code", {}, m), " "]), " See “Security & Admin Settings”.") : h("div", { class: "help" }, "Everything is configured ✓"),
    h("div", { class: "grid" }, ...(s.counts ? [stat(s.counts.notices, "Notices"), stat(s.counts.courses, "Courses"), stat(s.counts.teachers, "Teachers"), stat(s.counts.gallery, "Gallery photos"), stat(s.counts.materials, "Study materials"), stat(s.counts.toppers, "Toppers")] : [])),
    h("div", { class: "card", style: "margin-top:16px" }, h("h3", {}, "Website"), h("p", {}, h("a", { href: s.site, target: "_blank", rel: "noopener" }, s.site), " ", h("span", { class: `pill ${dep[0]}` }, dep[1])),
      s.lastCommit && h("p", { class: "muted" }, "Last update: ", h("a", { href: s.lastCommit.url, target: "_blank", rel: "noopener" }, s.lastCommit.message), s.lastCommit.date ? ` · ${new Date(s.lastCommit.date).toLocaleString("en-IN")}` : "")),
    h("div", { class: "card" }, h("h3", {}, "Quick actions"), h("div", { class: "row" },
      h("button", { class: "btn primary", onclick: () => go("assistant") }, "✦ Ask the AI"), h("button", { class: "btn", onclick: () => go("notices") }, "Add a notice"), h("button", { class: "btn", onclick: () => go("files") }, "Upload a PDF"), h("button", { class: "btn", onclick: () => go("gallery") }, "Add a photo")))
  ];
}

// ---------- AI assistant ----------
const EXAMPLES = ["Add a notice that the institute will remain closed tomorrow", "Change the homepage announcement to: Admissions open for 2027", "Update the institute contact number to 9876543210", "Add a new course: Class 9 Foundation, 1 year, ₹12,000", "Change the class 10 Maths timetable to 8 AM", "Update the SEO title and description"];
async function pgAssistant() {
  const chat = h("div", { class: "chat", "aria-live": "polite" });
  const paint = () => { chat.replaceChildren(...(state.chat.length ? state.chat : [{ who: "ai", text: "Hello! Tell me what to change on the website. I will show you a preview first and publish only after you confirm." }]).map(m => m.node || h("div", { class: `msg ${m.who}${m.err ? " err" : ""}` }, m.text))); chat.scrollTop = chat.scrollHeight; };
  const ta = h("textarea", { placeholder: "e.g. Add a notice that classes are closed tomorrow", maxlength: 2000, rows: 2 });
  const attach = h("div", { class: "attach" });
  const paintAttach = () => attach.replaceChildren(...state.attach.map((a, i) => h("span", { class: "pill" }, `📎 ${a.name} `, h("button", { class: "btn small ghost", "aria-label": "Remove attachment", onclick: () => { state.attach.splice(i, 1); paintAttach(); } }, "✕"))));
  const send = h("button", { class: "btn primary" }, "Send");
  async function submit() {
    const text = ta.value.trim(); if (!text) return;
    state.chat.push({ who: "me", text }); ta.value = ""; paint();
    const files = state.attach.slice(); 
    await busy(send, async () => {
      try {
        const r = await api("assistant", { method: "POST", body: { instruction: text, files } });
        state.attach = []; paintAttach();
        if (r.preview) {
          const p = r.preview;
          const node = h("div", { class: "msg ai" }, h("strong", {}, p.summary), h("ul", { class: "changes" }, ...p.changes.map(c => h("li", {}, c.text))), h("div", { class: "row" },
            h("button", { class: "btn primary small", onclick: async ev => { await busy(ev.target, async () => { try { await doPublish(p.id, () => {}); node.querySelector(".row").replaceChildren(h("span", { class: "pill ok" }, "Published ✓")); } catch { /* shown */ } }); } }, "Publish"),
            h("button", { class: "btn small", onclick: async ev => { await api("cancel", { method: "POST", body: { id: p.id } }).catch(() => {}); ev.target.parentElement.replaceChildren(h("span", { class: "pill" }, "Cancelled")); } }, "Cancel")));
          state.chat.push({ node });
        } else state.chat.push({ who: "ai", text: r.clarification || "I did not find a change to make." });
      } catch (e) { state.chat.push({ who: "ai", err: true, text: "⚠ " + e.message }); }
      paint();
    });
  }
  send.addEventListener("click", submit);
  ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
  const clip = h("button", { class: "btn", "aria-label": "Attach a file", title: "Attach image or PDF", onclick: async ev => {
    const f = await pickFile(); if (!f) return;
    await busy(ev.target, async () => { try { const up = await uploadFile(f, { category: "other" }); state.attach.push({ url: up.url, name: up.name, kind: up.kind }); paintAttach(); toast("Attached. Now say what to do with it, e.g. “add to gallery”."); } catch (e) { toast(e.message); } });
  } }, "📎");
  paint(); paintAttach();
  return [h("p", { class: "help" }, "Write in English or Hindi. The AI prepares the change, you review the preview, then press Publish."),
    h("div", { class: "card" }, chat, h("div", { class: "chips" }, ...EXAMPLES.map(t => h("button", { class: "chip", onclick: () => { ta.value = t; ta.focus(); } }, t))), attach, h("div", { class: "composer" }, clip, ta, send))];
}

// ---------- telegram ----------
async function pgTelegram() {
  const i = await api("telegram-info");
  const setup = h("button", { class: "btn primary", onclick: async e => { await busy(e.target, async () => { try { await api("telegram-setup", { method: "POST", body: {} }); toast("Webhook connected ✓"); render(); } catch (err) { toast(err.message); } }); } }, i.webhookSet ? "Reconnect webhook" : "Connect the bot");
  const step = (n, ...t) => h("div", { class: "step" }, h("i", {}, n), h("div", {}, ...t));
  return [
    h("div", { class: "card" }, h("h3", {}, "Bot status"),
      !i.configured ? h("p", {}, h("span", { class: "pill bad" }, "TELEGRAM_BOT_TOKEN missing"), " Add it in Vercel first (steps below).")
        : i.error ? h("p", { class: "error" }, i.error)
        : h("div", {}, h("p", {}, "Bot: ", h("strong", {}, "@" + i.bot), " ", h("span", { class: `pill ${i.webhookSet ? "ok" : "warn"}` }, i.webhookSet ? "Webhook connected" : "Webhook not connected")),
          i.webhookUrl && h("p", { class: "muted" }, "Webhook: ", h("code", {}, i.webhookUrl)), i.lastError && h("p", { class: "error" }, "Telegram reported: " + i.lastError), setup)),
    h("div", { class: "card" }, h("h3", {}, "Set up in 5 steps"),
      step(1, "In Telegram open ", h("strong", {}, "@BotFather"), ", send ", h("code", {}, "/newbot"), " and copy the bot token."),
      step(2, "Open ", h("strong", {}, "@userinfobot"), " in Telegram and copy your numeric ID. Only this ID can control the bot."),
      step(3, "In Vercel → project → Settings → Environment Variables add ", h("code", {}, "TELEGRAM_BOT_TOKEN"), " and ", h("code", {}, "TELEGRAM_ADMIN_ID"), ". Then redeploy."),
      step(4, "Come back here and press ", h("strong", {}, "Connect the bot"), "."),
      step(5, "Send ", h("code", {}, "/start"), " to your bot. Try: “Add a notice that the institute is closed tomorrow”.")),
    h("div", { class: "card" }, h("h3", {}, "Commands"), h("table", {}, ...[["/start /help", "Show help"], ["/status", "Website, last update and deploy status"], ["/notice <text>", "Prepare a new notice"], ["/fees [text]", "Show or change fees"], ["/contact [text]", "Show or change contact details"], ["/schedule [text]", "Show or change the timetable"], ["/upload", "How to upload photos / PDFs"], ["/publish", "Publish the change waiting for approval"], ["/cancel", "Discard it"]].map(([a, b]) => h("tr", {}, h("td", {}, h("code", {}, a)), h("td", {}, b)))))
  ];
}

// ---------- logs & security ----------
async function pgLogs() {
  const { logs } = await api("logs");
  return h("div", { class: "card" }, h("h3", {}, "Recent activity"), logs.length ? h("div", { class: "twrap" }, h("table", {}, h("thead", {}, h("tr", {}, ...["When", "Who", "Action", "Details"].map(t => h("th", {}, t)))), h("tbody", {}, ...logs.map(l => h("tr", {}, h("td", {}, new Date(l.ts).toLocaleString("en-IN")), h("td", {}, l.actor), h("td", {}, h("span", { class: "pill" }, l.action)), h("td", {}, l.summary)))))) : h("p", { class: "muted" }, "No activity yet."));
}
async function pgSecurity() {
  const s = await api("status");
  return [
    h("div", { class: "card" }, h("h3", {}, "Configuration checklist"), h("p", { class: "muted" }, "Secrets are stored only in Vercel Environment Variables. This page shows whether each one exists, never its value."),
      h("table", {}, ...Object.entries(s.config).map(([k, ok]) => h("tr", {}, h("td", {}, h("code", {}, CFG_NAMES[k])), h("td", {}, h("span", { class: `pill ${ok ? "ok" : "bad"}` }, ok ? "Set" : "Missing")))))),
    h("div", { class: "card" }, h("h3", {}, "How the site is protected"), h("ul", {}, ...["Admin password login with a signed, HttpOnly, SameSite=Strict session cookie (12 hours).", "Every admin action is checked on the server; a custom header blocks cross-site requests.", "Login attempts are rate limited.", "Telegram: webhook secret header plus your Telegram ID are both required; everyone else is rejected and logged.", "Uploads are checked by real file content, type and size.", "AI output is validated against a strict schema, can only change website content (never code), and nothing is published without your confirmation.", "Every change is a GitHub commit, so any version can be restored from Git history."].map(t => h("li", {}, t)))),
    h("div", { class: "card" }, h("h3", {}, "Connected services"), h("p", {}, "Repository: ", h("code", {}, `${s.repo} (${s.branch})`)), h("p", {}, "AI model: ", h("code", {}, s.model)),
      h("p", { class: "muted" }, "To change the admin password, edit ADMIN_PASSWORD in Vercel and redeploy. To sign out everywhere, change SESSION_SECRET.")),
    h("button", { class: "btn danger", onclick: () => $("logoutBtn").click() }, "Log out")
  ];
}

// ---------- boot ----------
window.addEventListener("beforeunload", e => { if (isDirty()) { e.preventDefault(); e.returnValue = ""; } });
async function start() {
  $("login").hidden = true; $("app").hidden = false; state.content = null;
  const hash = location.hash.slice(1); go(SECTIONS.some(s => s.id === hash) ? hash : "overview");
}
(async () => {
  try { const r = await fetch("/api/auth?action=session", { credentials: "same-origin" }); const d = await r.json(); d.loggedIn ? start() : showLogin(); } catch { showLogin(); }
})();
})();
