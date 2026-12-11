// Telegram webhook. Only the owner (TELEGRAM_ADMIN_ID) and co-admins invited by the owner may control it; every request must carry the webhook secret.
import { HttpError, rateLimit, readJson, send, wrap } from "./_lib/http.js";
import { cfg, env, ownerId } from "./_lib/env.js";
import { answerCallback, downloadFile, sendMessage, tg, verifyWebhookSecret } from "./_lib/telegram.js";
import { addAdmin, createInvite, isAllowed, isOwner, listAdmins, redeemInvite, removeAdmin } from "./_lib/team.js";
import { cancelDraft, getDraft, loadCurrent, previewOf, proposeFromInstruction, publishDraft } from "./_lib/flow.js";
import { deployState, lastCommit } from "./_lib/github.js";
import { dataGet, dataPut, mediaPut } from "./_lib/storage.js";
import { mediaPath, validateUpload } from "./_lib/files.js";
import { logActivity } from "./_lib/activity.js";
import { approve, getStats, holdUpload, takeUpload, getStatus, isDuplicate, listAccess, recordUpload, reject, requestAccess, validId } from "./_lib/access.js";
import { driveConfigured, isBlockedName, MAX_DRIVE_BYTES, safeFileName, uploadToDrive } from "./_lib/drive.js";

const STATE = "telegram/state.json";
const UPLOAD_TTL = 60 * 60e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const POLL_MS = Number(env("DEPLOY_POLL_MS", "5000")) || 5000;

const HELP = `DISE website manager

Just write what you want, for example:
• Add a notice that the institute will remain closed tomorrow
• Change the class 10 Maths timetable to 8 AM
• Update the homepage announcement
Send a photo or PDF with a caption such as "add to gallery" or "class 12 Maths study material".

Commands
/status – website and deploy status
/notice <text> – add a notice
/fees [text] – show or change fees
/contact [text] – show or change contact details
/schedule [text] – show or change the timetable
/upload – turn on Google Drive upload mode for 30 minutes (/upload off to stop)
/approve <id> · /reject <id> · /users · /stats – (owner) who may upload to Drive
/invite – (owner) get a one-time code to add another admin
/admins – (owner) list admins; /removeadmin <id> removes one
/publish – publish the change waiting for approval
/cancel – discard it

Nothing goes live until you press Publish (or send /publish).

Google Drive: after /upload, every file you send (or any file whose caption starts with "drive") is saved to the DISE Drive folder instead of the website. Add "class 10" in the caption to put it in that class folder.`;

const USER_HELP = `DISE Drive upload

Send me a file (document, PDF, photo, video or audio) and I will save it in the DISE Google Drive folder.
Tip: send photos as "File" to keep the full quality.
I will ask which class folder (8th, 10th or 12th) to save it in.
Files up to 20 MB.

/upload – how uploading works
/help – this message`;

const KINDS = ["document", "video", "audio", "voice", "video_note", "animation"];
const DEFAULT_EXT = { document: "bin", video: "mp4", audio: "mp3", voice: "ogg", video_note: "mp4", animation: "mp4" };
const EXT_MIME = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime", mkv: "video/x-matroska", mp3: "audio/mpeg", ogg: "audio/ogg", m4a: "audio/mp4", wav: "audio/wav", txt: "text/plain", csv: "text/csv", zip: "application/zip", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", doc: "application/msword", ppt: "application/vnd.ms-powerpoint", xls: "application/vnd.ms-excel" };
const ORD = { 8: "8th", 9: "9th", 10: "10th", 11: "11th", 12: "12th" };
const MB = n => (n / 1048576).toFixed(n < 1048576 ? 2 : 1) + " MB";

// Any file type Telegram can send to a bot → { id, uid (stable Telegram unique id), name, mime, size }
function describeFile(m) {
  if (Array.isArray(m.photo) && m.photo.length) { const p = m.photo[m.photo.length - 1]; return { id: p.file_id, uid: p.file_unique_id || p.file_id, name: `photo-${p.file_unique_id || Date.now()}.jpg`, mime: "image/jpeg", size: p.file_size || 0 }; }
  const k = KINDS.find(x => m[x] && m[x].file_id); if (!k) return null;
  const o = m[k], uid = o.file_unique_id || o.file_id;
  const name = safeFileName(o.file_name, `${k}-${String(uid).slice(0, 12)}.${DEFAULT_EXT[k]}`);
  const ext = (name.split(".").pop() || "").toLowerCase();
  return { id: o.file_id, uid, name, mime: o.mime_type || EXT_MIME[ext] || "application/octet-stream", size: o.file_size || 0 };
}
const classFolder = caption => { const n = /(?:class|क्लास)\s*(\d{1,2})/i.exec(String(caption || ""))?.[1]; return ORD[n] ? `Class ${ORD[n]}` : ""; };
const inflight = new Set();
const FOLDERS = ["Class 8th", "Class 10th", "Class 12th"]; // the folders inside the DISE Drive folder

// Saves a Telegram file into Google Drive. Used by approved users, and by admins in Drive mode.
async function uploadFlow(chat, from, m, isAdmin) {
  const f = describeFile(m); if (!f) return;
  if (!rateLimit(`drive:${from.id}`, 30, 3600e3)) return sendMessage(chat, "⏳ Too many uploads this hour. Please try again later.");
  if (!driveConfigured()) return sendMessage(chat, isAdmin ? "Drive upload is not set up yet. Add GOOGLE_SCRIPT_URL and GOOGLE_SCRIPT_SECRET in Vercel (see DRIVE_UPLOAD.md)." : "Uploads are temporarily unavailable. Please tell the DISE administrator.");
  if (isBlockedName(f.name)) return sendMessage(chat, "❌ This file type is not allowed (programs and scripts cannot be uploaded).");
  if (f.size > MAX_DRIVE_BYTES) return sendMessage(chat, `❌ ${f.name} is ${MB(f.size)}. Telegram bots can only receive files up to 20 MB.`);
  if (inflight.has(f.uid) || await isDuplicate(f.uid)) return sendMessage(chat, `ℹ️ ${f.name} was already uploaded. I did not save it again.`);
  const folder = classFolder(m.caption);
  if (folder) return doUpload(chat, from, f, folder, isAdmin);
  // No class in the caption: ask where to save it. The file is only downloaded after the choice.
  const token = await holdUpload({ uid: from.id, f });
  await sendMessage(chat, `📁 Where should I save “${f.name}”?`, { reply_markup: { inline_keyboard: [
    FOLDERS.map(n => ({ text: n, callback_data: `d:${token}:${n.replace(/\D/g, "")}` })),
    [{ text: "📁 Main folder", callback_data: `d:${token}:0` }, { text: "✖ Cancel", callback_data: `d:${token}:x` }]] } });
}

// A folder button was pressed.
async function folderChosen(chat, from, cb, isAdmin) {
  const [, token, code] = String(cb.data || "").split(":");
  const ok = text => answerCallback(cb.id, text).catch(() => {});
  const held = /^[a-f0-9]{10}$/.test(token || "") ? await takeUpload(token, from.id) : null;
  if (!held) return ok("This file is no longer waiting. Please send it again.");
  await tg("editMessageReplyMarkup", { chat_id: chat, message_id: cb.message?.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
  if (code === "x") { await ok("Cancelled"); return sendMessage(chat, "Cancelled. Nothing was saved."); }
  const folder = ORD[code] ? `Class ${ORD[code]}` : "";
  if (code !== "0" && !FOLDERS.includes(folder)) return ok("Unknown folder");
  await ok("Saving…");
  return doUpload(chat, from, held.f, folder, isAdmin);
}

async function doUpload(chat, from, f, folder, isAdmin) {
  if (inflight.has(f.uid) || await isDuplicate(f.uid)) return sendMessage(chat, `ℹ️ ${f.name} was already uploaded. I did not save it again.`);
  inflight.add(f.uid);
  try {
    const { buffer } = await downloadFile(f.id, MAX_DRIVE_BYTES);
    const r = await uploadToDrive({ name: f.name, mime: f.mime, buffer, subfolder: folder, requestId: String(f.uid).replace(/[^\w-]/g, "").slice(0, 100), uploader: from.id });
    await recordUpload({ uid: from.id, uniqueId: f.uid, name: r.name, size: buffer.length, driveId: r.id });
    await logActivity({ actor: `telegram:${from.id}`, action: "drive_upload", summary: `${r.name} → ${folder || "main folder"} (${MB(buffer.length)})`, meta: { driveId: r.id } });
    // The Drive link is only shown to the administrators; other users just get a confirmation.
    await sendMessage(chat, `✅ Saved to DISE Drive › ${folder || "main folder"}: ${r.name} (${MB(buffer.length)})${r.duplicate ? "\n(It had already been saved.)" : ""}${isAdmin ? `\nhttps://drive.google.com/file/d/${r.id}/view` : ""}`);
  } catch (e) {
    const reason = e instanceof HttpError ? e.message : "Unexpected error.";
    if (!(e instanceof HttpError)) console.error("drive upload error:", e.message);
    await logActivity({ actor: `telegram:${from.id}`, action: "drive_upload_failed", summary: `${f.name}: ${reason}`.slice(0, 200) }).catch(() => {});
    await sendMessage(chat, `❌ Upload failed: ${reason}`);
  } finally { inflight.delete(f.uid); }
}

const who = u => `${u.name || u.id} (${u.id})${u.username ? " @" + u.username : ""}`;

async function loadState() { try { return JSON.parse((await dataGet(STATE)) || "{}"); } catch { return {}; } }
const saveState = s => dataPut(STATE, JSON.stringify(s));

const buttons = id => ({ reply_markup: { inline_keyboard: [[{ text: "✅ Publish", callback_data: `p:${id}` }, { text: "✖ Cancel", callback_data: `c:${id}` }]] } });

function previewText(d) {
  const p = previewOf(d);
  const lines = p.changes.slice(0, 15).map(c => "• " + c.text);
  if (p.changes.length > 15) lines.push(`…and ${p.changes.length - 15} more`);
  return `Preview – ${p.summary}\n\n${lines.join("\n")}\n\nPublish this to the website?`;
}

async function runInstruction(chat, state, instruction) {
  const fresh = (state.uploads || []).filter(u => Date.now() - u.at < UPLOAD_TTL);
  await sendMessage(chat, "Working on it…");
  const r = await proposeFromInstruction(instruction, fresh, { source: "telegram" });
  if (!r.draft) return sendMessage(chat, r.clarification || "I could not find a change to make.");
  state.draft = r.draft.id; state.uploads = [];
  await saveState(state);
  await sendMessage(chat, previewText(r.draft), buttons(r.draft.id));
}

async function publish(chat, state, id) {
  id = id || state.draft;
  if (!id) return sendMessage(chat, "There is nothing waiting for approval.");
  const d = await getDraft(id);
  if (d.status !== "pending") return sendMessage(chat, `That change was already ${d.status}.`);
  const r = await publishDraft(id, "telegram");
  state.draft = null; await saveState(state);
  await sendMessage(chat, `✅ Saved to GitHub: ${r.summary}\n${r.commit.url}\nVercel is deploying…`);
  let last = "unknown";
  for (let i = 0; i < 9; i++) {
    await sleep(POLL_MS);
    last = await deployState(r.commit.sha);
    if (last === "ready" || last === "failed") break;
  }
  const msg = last === "ready" ? `🚀 Live now: ${cfg().siteUrl}` : last === "failed" ? "⚠️ The Vercel deployment failed. Your change is saved in GitHub; check the Vercel dashboard." : "⏳ Still deploying. Send /status in a minute to check.";
  await sendMessage(chat, msg);
}

async function showStatus(chat, state) {
  const [c, last] = await Promise.all([loadCurrent(), lastCommit()]);
  const dep = await deployState(last.sha);
  const x = c.content;
  await sendMessage(chat, `Website: ${cfg().siteUrl}\nLast update: ${last.message}\nDeploy: ${dep}\nNotices ${x.notices.length} · Courses ${x.courses.length} · Teachers ${x.teachers.length} · Gallery ${x.gallery.length} · Study materials ${x.materials.length}\nWaiting for approval: ${state.draft ? "yes (/publish or /cancel)" : "nothing"}`);
}

const list = (arr, f, n = 12) => arr.length ? arr.slice(0, n).map(f).join("\n") + (arr.length > n ? `\n…and ${arr.length - n} more` : "") : "Nothing added yet.";

async function handleFile(chat, state, m, from) {
  // Drive mode (/upload) or a caption starting with "drive" sends the file to Google Drive; otherwise it goes to the website flow.
  if ((state.driveUntil?.[from.id] || 0) > Date.now() || /^\s*drive\b/i.test(String(m.caption || ""))) return uploadFlow(chat, from, m, true);
  const f = m.photo ? { id: m.photo[m.photo.length - 1].file_id, name: `photo-${Date.now()}.jpg` } : m.document ? { id: m.document.file_id, name: m.document.file_name || "file" } : null;
  if (!f) return sendMessage(chat, "Videos, audio and other file types can only be saved to Google Drive. Send /upload first, then send the file.");
  const { buffer } = await downloadFile(f.id, 20 * 1024 * 1024);
  const v = validateUpload(buffer, f.name);
  if (!v.ok) return sendMessage(chat, "❌ " + v.error);
  const caption = String(m.caption || "").trim();
  const guessCls = /(?:class|क्लास)\s*(\d{1,2})/i.exec(caption)?.[1];
  const subject = /math/i.test(caption) ? "Maths" : /science|physics|chem|bio/i.test(caption) ? "Science" : "";
  const category = v.kind === "image" ? (/gallery/i.test(caption) || !caption ? "gallery" : "other") : "materials";
  const saved = await mediaPut(mediaPath({ category, cls: guessCls ? `class-${guessCls}` : "", subject, name: f.name, ext: v.ext }), buffer, v.contentType);
  state.uploads = [...(state.uploads || []).filter(u => Date.now() - u.at < UPLOAD_TTL), { url: saved.url, name: f.name, kind: v.kind, at: Date.now() }].slice(-5);
  await saveState(state);
  await logActivity({ actor: "telegram", action: "file_uploaded", summary: `${f.name} (${v.kind})`, meta: { url: saved.url } });
  if (caption) return runInstruction(chat, state, caption);
  await sendMessage(chat, `📎 Received ${f.name}. What should I do with it? For example: "add to gallery" or "class 12 Maths study material".`);
}

async function handleText(chat, state, text, from) {
  const [cmdRaw, ...rest] = text.split(/\s+/);
  const cmd = cmdRaw.startsWith("/") ? cmdRaw.toLowerCase().replace(/@\w+$/, "") : null;
  const arg = rest.join(" ").trim();
  switch (cmd) {
    case "/start": case "/help": return sendMessage(chat, HELP);
    case "/approve": case "/reject": {
      if (!isOwner(from.id)) return sendMessage(chat, "Only the owner can approve or reject upload users.");
      if (!validId(arg)) return sendMessage(chat, `Send the person's numeric Telegram ID, e.g. ${cmd} 123456789.`);
      if (cmd === "/approve") {
        await approve(arg); await logActivity({ actor: "telegram", action: "drive_user_approved", summary: `Approved ${arg}` });
        const told = await sendMessage(arg, "✅ You have been approved by the DISE administrator. Send me a file to save it in the DISE Drive, or /help.").then(() => true, () => false);
        return sendMessage(chat, `✅ ${arg} can now upload files to Drive.${told ? "" : "\n(I could not message them. Ask them to send /start to the bot.)"}`);
      }
      const r = await reject(arg);
      if (!r) return sendMessage(chat, "That ID cannot be rejected.");
      await logActivity({ actor: "telegram", action: "drive_user_rejected", summary: `Rejected ${arg}` });
      return sendMessage(chat, `⛔ ${arg} can no longer upload.`);
    }
    case "/users": {
      if (!isOwner(from.id)) return sendMessage(chat, "Only the owner can see the user list.");
      const a = await listAccess(), co = await listAdmins();
      return sendMessage(chat, `Approved to upload (${a.approved.length}):\n${a.approved.length ? a.approved.map(u => `• ${who(u)} – ${u.uploads || 0} files`).join("\n") : "none"}\n\nWaiting for approval (${a.pending.length}):\n${a.pending.length ? a.pending.map(u => `• ${who(u)} → /approve ${u.id}`).join("\n") : "none"}\n\nRejected: ${a.rejected.length}\nCo-admins: ${co.length}`);
    }
    case "/stats": {
      if (!isOwner(from.id)) return sendMessage(chat, "Only the owner can see statistics.");
      const x = await getStats();
      return sendMessage(chat, `Drive uploads\nTotal: ${x.total} files (${MB(x.bytes)})\nToday: ${x.today}\nApproved users: ${x.approved} · waiting: ${x.pending} · rejected: ${x.rejected}\n\nTop uploaders:\n${x.top.length ? x.top.map(u => `• ${u.name || u.id} – ${u.uploads}`).join("\n") : "none yet"}\n\nRecent:\n${x.recent.length ? x.recent.map(l => `• ${l.name} (${MB(l.size)})`).join("\n") : "none yet"}`);
    }
    case "/status": return showStatus(chat, state);
    case "/invite": {
      if (!isOwner(from.id)) return sendMessage(chat, "Only the owner can add admins.");
      const code = await createInvite();
      await logActivity({ actor: "telegram", action: "admin_invite_created", summary: "Owner created an admin invite" });
      return sendMessage(chat, `Invite code (valid 24 hours, works once):\n\n${code}\n\nAsk the person to open this bot and send:\n/join ${code}\n\nThey will be able to prepare and publish website changes. Only share it with someone you trust.`);
    }
    case "/admins": {
      if (!isOwner(from.id)) return sendMessage(chat, "Only the owner can see the admin list.");
      const a = await listAdmins();
      return sendMessage(chat, "Owner: you\n" + (a.length ? a.map(x => `• ${x.name} (${x.id})`).join("\n") : "No other admins yet. Send /invite to add one."));
    }
    case "/addadmin": case "/removeadmin": {
      if (!isOwner(from.id)) return sendMessage(chat, "Only the owner can manage admins.");
      if (!/^\d{5,15}$/.test(arg)) return sendMessage(chat, `Send the person's numeric Telegram ID, e.g. ${cmd} 123456789. Or use /invite so they can join with a code.`);
      if (cmd === "/addadmin") { await addAdmin(arg); await logActivity({ actor: "telegram", action: "admin_added", summary: `Added admin ${arg}` }); return sendMessage(chat, `✅ ${arg} can now manage the website.`); }
      const ok = await removeAdmin(arg); await logActivity({ actor: "telegram", action: "admin_removed", summary: `Removed admin ${arg}` });
      return sendMessage(chat, ok ? `✅ ${arg} was removed.` : "That ID is not in the admin list.");
    }
    case "/publish": return publish(chat, state);
    case "/cancel": {
      if (!state.draft) return sendMessage(chat, "Nothing to cancel.");
      await cancelDraft(state.draft, "telegram"); state.draft = null; state.uploads = []; await saveState(state);
      return sendMessage(chat, "Cancelled. Nothing was changed on the website.");
    }
    case "/upload": {
      state.driveUntil = { ...(state.driveUntil || {}) };
      if (/^off$/i.test(arg)) { delete state.driveUntil[from.id]; await saveState(state); return sendMessage(chat, "Drive upload mode is off. Files go to the website flow again."); }
      state.driveUntil[from.id] = Date.now() + 30 * 60e3; await saveState(state);
      return sendMessage(chat, "📤 Drive upload mode is ON for 30 minutes. Every file you send now is saved to the DISE Google Drive folder (I will ask which class folder to use). Send /upload off to stop.\n\nWebsite uploads: send a JPG, PNG, WEBP, PDF, DOCX or XLSX with a caption such as “add to gallery” while Drive mode is off.");
    }
    case "/notice": return arg ? runInstruction(chat, state, `Add a notice: ${arg}`) : sendMessage(chat, "Write the notice after the command, e.g. /notice Institute closed tomorrow.");
    case "/fees": if (arg) return runInstruction(chat, state, `Fees: ${arg}`);
      return sendMessage(chat, "Fees\n" + list((await loadCurrent()).content.fees, f => `• ${f.item}: ${f.amount}${f.note ? " (" + f.note + ")" : ""}`));
    case "/contact": if (arg) return runInstruction(chat, state, `Contact details: ${arg}`);
      { const c = (await loadCurrent()).content.contact; return sendMessage(chat, `Contact\nCall: ${c.call}\nWhatsApp: ${c.whatsapp}\nEmail: ${c.email}\nAddress: ${c.address}`); }
    case "/schedule": if (arg) return runInstruction(chat, state, `Timetable: ${arg}`);
      return sendMessage(chat, "Timetable\n" + list((await loadCurrent()).content.timetable, t => `• Class ${t.class} ${t.subject} – ${t.day} ${t.time}`));
    case null: return runInstruction(chat, state, text);
    default: return sendMessage(chat, "Unknown command. Send /help.");
  }
}

// Approved users may only send files to Drive and read the help. Their text never reaches the website editor or the AI.
async function approvedUser(res, chat, from, msg, cb) {
  try {
    if (cb) { if (String(cb.data || "").startsWith("d:")) await folderChosen(chat, from, cb, false); return send(res, 200, { ok: true }); }
    if (msg && describeFile(msg)) await uploadFlow(chat, from, msg, false);
    else if (msg && typeof msg.text === "string") {
      const cmd = msg.text.trim().split(/\s+/)[0].toLowerCase().replace(/@\w+$/, "");
      if (cmd === "/start" || cmd === "/help") await sendMessage(chat, USER_HELP);
      else if (cmd === "/upload") await sendMessage(chat, "Just send me the file (as a document, photo, video or audio, up to 20 MB) and I will save it in the DISE Drive. Add “class 10” in the caption to put it in that class folder.");
      else if (["/approve", "/reject", "/users", "/stats", "/invite", "/admins", "/addadmin", "/removeadmin", "/publish", "/status"].includes(cmd)) await sendMessage(chat, "Only the DISE administrator can do that.");
      else await sendMessage(chat, "Send me a file to save it in the DISE Drive, or /help.");
    }
  } catch (e) { console.error("approved user error:", e.message); try { await sendMessage(chat, "⚠️ Something went wrong. Please try again."); } catch { /* ignore */ } }
  return send(res, 200, { ok: true });
}

export default wrap(async (req, res) => {
  if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
  if (!verifyWebhookSecret(req)) throw new HttpError(401, "Unauthorized.");
  const u = await readJson(req, 256 * 1024);
  const msg = u.message, cb = u.callback_query;
  const from = (msg || cb)?.from, chat = (msg || cb?.message)?.chat?.id;
  if (!from || !chat) return send(res, 200, { ok: true });

  if (!(await isAllowed(from.id))) {
    // The only thing a stranger may do: redeem a valid one-time invite code.
    const m = msg && typeof msg.text === "string" ? /^\/join(?:@\w+)?\s+([A-Za-z0-9]{12})\s*$/.exec(msg.text.trim()) : null;
    if (m && rateLimit(`tg-join:${from.id}`, 5, 3600e3)) {
      const rec = await redeemInvite(m[1], from);
      if (rec) {
        await logActivity({ actor: `telegram:${from.id}`, action: "admin_joined", summary: `${rec.name} joined as admin` });
        try { await sendMessage(chat, "✅ You are now an admin. Send /help to see what you can do."); await sendMessage(ownerId(), `👤 ${rec.name} (${rec.id}) joined as an admin using your invite.`); } catch { /* ignore */ }
        return send(res, 200, { ok: true });
      }
    }
    const status = await getStatus(from.id);
    if (status === "approved") return approvedUser(res, chat, from, msg, cb);
    // Not approved: no uploads, no AI, no website access. Tell the owner once so they can /approve.
    if (status === "none" && msg && await requestAccess(from).catch(() => false)) {
      const nm = [from.first_name, from.last_name].filter(Boolean).join(" ") || from.username || from.id;
      await sendMessage(ownerId(), `🔔 ${nm}${from.username ? " (@" + from.username + ")" : ""} asked to upload files.\nTelegram ID: ${from.id}\n/approve ${from.id}  or  /reject ${from.id}`).catch(() => {});
    }
    await logActivity({ actor: `telegram:${from.id}`, action: "unauthorized_telegram", summary: "Rejected a non-approved Telegram user" });
    if (rateLimit(`tg-deny:${from.id}`, 3, 3600e3)) { try { await sendMessage(chat, `🔒 You are not authorized to upload yet. Please contact the DISE administrator to get approved.\nYour Telegram ID: ${from.id}`); } catch { /* ignore */ } }
    return send(res, 200, { ok: true });
  }
  if (!rateLimit("tg-admin", 60, 60e3)) return send(res, 200, { ok: true });

  // Telegram retries on failure/timeouts: ignore updates we already handled.
  const state = await loadState();
  if (u.update_id && state.lastUpdate && u.update_id <= state.lastUpdate) return send(res, 200, { ok: true });
  state.lastUpdate = u.update_id; await saveState(state);

  try {
    if (cb) {
      const [kind, id] = String(cb.data || "").split(":");
      await answerCallback(cb.id).catch(() => {});
      if (kind === "d") await folderChosen(chat, from, cb, true);
      else if (kind === "p") await publish(chat, state, id);
      else if (kind === "c") { await cancelDraft(id, "telegram"); if (state.draft === id) { state.draft = null; await saveState(state); } await sendMessage(chat, "Cancelled. Nothing was changed on the website."); }
    } else if (describeFile(msg)) await handleFile(chat, state, msg, from);
    else if (typeof msg.text === "string" && msg.text.trim()) await handleText(chat, state, msg.text.trim().slice(0, 2000), from);
  } catch (e) {
    const text = e instanceof HttpError ? e.message : "Something went wrong. Please try again.";
    if (!(e instanceof HttpError)) console.error("telegram error:", e.message);
    try { await sendMessage(chat, "⚠️ " + text); } catch { /* ignore */ }
  }
  send(res, 200, { ok: true });
});
