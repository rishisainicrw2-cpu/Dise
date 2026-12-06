// Telegram webhook. Only the owner (TELEGRAM_ADMIN_ID) and co-admins invited by the owner may control it; every request must carry the webhook secret.
import { HttpError, rateLimit, readJson, send, wrap } from "./_lib/http.js";
import { cfg, env } from "./_lib/env.js";
import { answerCallback, downloadFile, sendMessage, verifyWebhookSecret } from "./_lib/telegram.js";
import { addAdmin, createInvite, isAllowed, isOwner, listAdmins, redeemInvite, removeAdmin } from "./_lib/team.js";
import { cancelDraft, getDraft, loadCurrent, previewOf, proposeFromInstruction, publishDraft } from "./_lib/flow.js";
import { deployState, lastCommit } from "./_lib/github.js";
import { dataGet, dataPut, mediaPut } from "./_lib/storage.js";
import { mediaPath, validateUpload } from "./_lib/files.js";
import { logActivity } from "./_lib/activity.js";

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
/upload – how to upload files
/invite – (owner) get a one-time code to add another admin
/admins – (owner) list admins; /removeadmin <id> removes one
/publish – publish the change waiting for approval
/cancel – discard it

Nothing goes live until you press Publish (or send /publish).`;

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

async function handleFile(chat, state, m) {
  const f = m.photo ? { id: m.photo[m.photo.length - 1].file_id, name: `photo-${Date.now()}.jpg` } : m.document ? { id: m.document.file_id, name: m.document.file_name || "file" } : null;
  if (!f) return;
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
    case "/upload": return sendMessage(chat, "Send a JPG, PNG, WEBP, PDF, DOCX or XLSX file (up to 15 MB; images up to 5 MB) with a caption, e.g. “add to gallery” or “class 12 Maths study material”. I will show a preview before anything goes live.");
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
        try { await sendMessage(chat, "✅ You are now an admin. Send /help to see what you can do."); await sendMessage(env("TELEGRAM_ADMIN_ID"), `👤 ${rec.name} (${rec.id}) joined as an admin using your invite.`); } catch { /* ignore */ }
        return send(res, 200, { ok: true });
      }
    }
    await logActivity({ actor: `telegram:${from.id}`, action: "unauthorized_telegram", summary: "Rejected a non-admin Telegram user" });
    if (rateLimit(`tg-deny:${from.id}`, 2, 3600e3)) { try { await sendMessage(chat, "Sorry, you are not authorized to use this bot."); } catch { /* ignore */ } }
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
      if (kind === "p") await publish(chat, state, id);
      else if (kind === "c") { await cancelDraft(id, "telegram"); if (state.draft === id) { state.draft = null; await saveState(state); } await sendMessage(chat, "Cancelled. Nothing was changed on the website."); }
    } else if (msg.photo || msg.document) await handleFile(chat, state, msg);
    else if (typeof msg.text === "string" && msg.text.trim()) await handleText(chat, state, msg.text.trim().slice(0, 2000), from);
  } catch (e) {
    const text = e instanceof HttpError ? e.message : "Something went wrong. Please try again.";
    if (!(e instanceof HttpError)) console.error("telegram error:", e.message);
    try { await sendMessage(chat, "⚠️ " + text); } catch { /* ignore */ }
  }
  send(res, 200, { ok: true });
});
