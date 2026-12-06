import crypto from "node:crypto";
import { dataGet, dataList, dataPut } from "./storage.js";

// Activity log: one small private file per event. Logging must never break the action it records.
export async function logActivity({ actor = "admin", action, summary = "", meta }) {
  try {
    const ts = new Date().toISOString();
    const entry = { ts, actor: String(actor).slice(0, 80), action, summary: String(summary).slice(0, 300), ...(meta ? { meta } : {}) };
    await dataPut(`logs/${ts.replace(/[:.]/g, "-")}-${crypto.randomBytes(3).toString("hex")}.json`, JSON.stringify(entry));
  } catch (e) { console.error("log failed:", e.message); }
}

export async function readLogs(limit = 40) {
  const items = (await dataList("logs/")).sort((a, b) => b.pathname.localeCompare(a.pathname)).slice(0, limit);
  const out = [];
  for (const it of items) { try { const t = await dataGet(it.pathname); if (t) out.push(JSON.parse(t)); } catch { /* skip bad entry */ } }
  return out;
}
