// Telegram team: the owner (TELEGRAM_ADMIN_ID) can invite co-admins with a one-time code.
// Co-admins can manage the website (preview/publish/upload) but cannot add or remove people.
import crypto from "node:crypto";
import { dataGet, dataPut } from "./storage.js";
import { isAdminId } from "./telegram.js";

const FILE = "telegram/team.json";
const INVITE_TTL = 24 * 3600e3;
const hash = c => crypto.createHash("sha256").update(String(c).trim().toUpperCase()).digest("hex");

async function load() { try { const t = JSON.parse((await dataGet(FILE)) || "{}"); return { admins: t.admins || [], invites: t.invites || [] }; } catch { return { admins: [], invites: [] }; } }
const save = t => dataPut(FILE, JSON.stringify(t));

export const isOwner = isAdminId;
export async function listAdmins() { return (await load()).admins; }
export async function isAllowed(id) { return isOwner(id) || (await load()).admins.some(a => String(a.id) === String(id)); }

export async function createInvite() {
  const t = await load();
  const code = crypto.randomBytes(6).toString("hex").toUpperCase();
  t.invites = t.invites.filter(i => i.exp > Date.now()).concat({ h: hash(code), exp: Date.now() + INVITE_TTL });
  await save(t);
  return code;
}
// Returns the new admin record, or null if the code is wrong/expired/used.
export async function redeemInvite(code, user) {
  const t = await load(), h = hash(code);
  const i = t.invites.findIndex(x => x.h === h && x.exp > Date.now());
  if (i < 0) return null;
  t.invites.splice(i, 1);
  const rec = { id: String(user.id), name: [user.first_name, user.last_name].filter(Boolean).join(" ") || user.username || String(user.id), addedAt: new Date().toISOString() };
  t.admins = t.admins.filter(a => a.id !== rec.id).concat(rec);
  await save(t);
  return rec;
}
export async function addAdmin(id, name = "") {
  const t = await load(); id = String(id);
  if (!/^\d{5,15}$/.test(id)) return null;
  t.admins = t.admins.filter(a => a.id !== id).concat({ id, name: name || id, addedAt: new Date().toISOString() });
  await save(t); return id;
}
export async function removeAdmin(id) {
  const t = await load(), n = t.admins.length;
  t.admins = t.admins.filter(a => a.id !== String(id));
  await save(t); return t.admins.length < n;
}
