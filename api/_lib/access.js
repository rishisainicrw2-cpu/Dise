// Persistent access list for Telegram → Drive uploads (kept in the private data store, never in memory only).
// status: "pending" (asked for access) | "approved" | "rejected". The owner (and invited co-admins) are handled in team.js.
import { dataGet, dataPut } from "./storage.js";
import { isAdminId } from "./telegram.js";
import { todayInZone } from "./env.js";
import crypto from "node:crypto";

const FILE = "telegram/drive-access.json";
const MAX_PENDING = 50, MAX_SEEN = 1000, MAX_LOG = 100;
const ID = /^\d{5,15}$/;

async function load() {
  try { const t = JSON.parse((await dataGet(FILE)) || "{}"); return { users: t.users || {}, seen: t.seen || {}, log: t.log || [], waiting: t.waiting || {} }; }
  catch { return { users: {}, seen: {}, log: [], waiting: {} }; }
}
const save = t => dataPut(FILE, JSON.stringify(t));
const nameOf = u => [u.first_name, u.last_name].filter(Boolean).join(" ") || u.username || String(u.id);

export const validId = id => ID.test(String(id));
export async function getStatus(id) { return (await load()).users[String(id)]?.status || "none"; }

// Records that someone asked for access. Returns true only the first time (so the owner is told once).
export async function requestAccess(user) {
  const t = await load(), id = String(user.id);
  if (t.users[id]) return false;
  if (Object.values(t.users).filter(u => u.status === "pending").length >= MAX_PENDING) return false;
  t.users[id] = { status: "pending", name: nameOf(user), username: user.username || "", requestedAt: new Date().toISOString(), uploads: 0, bytes: 0 };
  await save(t); return true;
}
export async function approve(id) {
  if (!validId(id)) return null;
  const t = await load(); id = String(id);
  const u = t.users[id] || { name: id, requestedAt: new Date().toISOString(), uploads: 0, bytes: 0 };
  t.users[id] = { ...u, status: "approved", approvedAt: new Date().toISOString() };
  await save(t); return t.users[id];
}
export async function reject(id) {
  if (!validId(id) || isAdminId(id)) return null;
  const t = await load(); id = String(id);
  const u = t.users[id] || { name: id, requestedAt: new Date().toISOString(), uploads: 0, bytes: 0 };
  t.users[id] = { ...u, status: "rejected", rejectedAt: new Date().toISOString() };
  await save(t); return t.users[id];
}
export async function isDuplicate(uniqueId) { return !!(await load()).seen[String(uniqueId)]; }

export async function recordUpload({ uid, uniqueId, name, size, driveId }) {
  const t = await load(), now = new Date().toISOString();
  t.seen[String(uniqueId)] = { name, at: now };
  const keys = Object.keys(t.seen); if (keys.length > MAX_SEEN) for (const k of keys.slice(0, keys.length - MAX_SEEN)) delete t.seen[k];
  const u = t.users[String(uid)] || (t.users[String(uid)] = { status: "admin", name: String(uid), uploads: 0, bytes: 0 });
  u.uploads = (u.uploads || 0) + 1; u.bytes = (u.bytes || 0) + size; u.lastUpload = now;
  t.log = [...t.log, { at: now, day: todayInZone(), uid: String(uid), name, size, driveId }].slice(-MAX_LOG);
  await save(t);
}
export async function listAccess() {
  const t = await load(), all = Object.entries(t.users).map(([id, u]) => ({ id, ...u }));
  return { approved: all.filter(u => u.status === "approved"), pending: all.filter(u => u.status === "pending"), rejected: all.filter(u => u.status === "rejected") };
}
export async function getStats() {
  const t = await load(), users = Object.entries(t.users).map(([id, u]) => ({ id, ...u }));
  const today = todayInZone();
  return {
    total: users.reduce((n, u) => n + (u.uploads || 0), 0), bytes: users.reduce((n, u) => n + (u.bytes || 0), 0),
    today: t.log.filter(l => l.day === today).length,
    approved: users.filter(u => u.status === "approved").length, pending: users.filter(u => u.status === "pending").length, rejected: users.filter(u => u.status === "rejected").length,
    top: users.filter(u => u.uploads).sort((a, b) => b.uploads - a.uploads).slice(0, 5),
    recent: t.log.slice(-5).reverse()
  };
}

// Files waiting for the sender to choose a Drive folder (kept 1 hour, in the persistent store).
const WAIT_TTL = 3600e3, MAX_WAIT = 60;
export async function holdUpload(rec) {
  const t = await load(), now = Date.now();
  for (const [k, v] of Object.entries(t.waiting)) if (now - v.at > WAIT_TTL) delete t.waiting[k];
  const keys = Object.keys(t.waiting); if (keys.length >= MAX_WAIT) delete t.waiting[keys[0]];
  const token = crypto.randomBytes(5).toString("hex");
  t.waiting[token] = { ...rec, at: now }; await save(t); return token;
}
// Returns the held file only for the person who sent it, and only once.
export async function takeUpload(token, uid) {
  const t = await load(), v = t.waiting[token];
  if (!v || Date.now() - v.at > WAIT_TTL || String(v.uid) !== String(uid)) return null;
  delete t.waiting[token]; await save(t); return v;
}
