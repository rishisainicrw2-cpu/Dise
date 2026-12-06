// Storage: two Vercel Blob stores.
//   data  (private)  – drafts, activity log, Telegram state   → DATA_BLOB_READ_WRITE_TOKEN
//   media (public)   – gallery images, PDFs, study material  → BLOB_READ_WRITE_TOKEN
// DISE_STORAGE=local uses a temp folder instead (tests only).
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { env } from "./env.js";
import { HttpError } from "./http.js";

const local = () => env("DISE_STORAGE") === "local";
const root = () => env("LOCAL_STORAGE_DIR", path.join(os.tmpdir(), "dise-storage"));
const lp = (kind, p) => path.join(root(), kind, ...p.split("/").filter(x => x && x !== ".."));
let blob;
async function sdk() { return (blob ||= await import("@vercel/blob")); }
// Private data store: either its own read/write token, or (when connected to the project) the
// BLOB_STORE_ID + Vercel OIDC route, which needs no token. Public media store always uses its token.
const dataOpts = () => {
  const t = env("DATA_BLOB_READ_WRITE_TOKEN");
  if (t) return { token: t };
  if (env("BLOB_STORE_ID")) return { storeId: env("BLOB_STORE_ID") };
  throw new HttpError(503, "Storage is not set up yet (connect the dise-data store to the project).");
};
const tok = kind => {
  if (kind === "data") throw new Error("use dataOpts");
  const t = env("BLOB_READ_WRITE_TOKEN");
  if (!t) throw new HttpError(503, `Storage is not set up yet (${kind === "data" ? "DATA_BLOB_READ_WRITE_TOKEN" : "BLOB_READ_WRITE_TOKEN"} missing).`);
  return t;
};

export async function dataPut(pathname, text) {
  if (local()) { const f = lp("data", pathname); await fs.mkdir(path.dirname(f), { recursive: true }); await fs.writeFile(f, text); return; }
  const { put } = await sdk();
  await put(pathname, text, { access: "private", ...dataOpts(), addRandomSuffix: false, allowOverwrite: true, contentType: "application/json" });
}
export async function dataGet(pathname) {
  if (local()) { try { return await fs.readFile(lp("data", pathname), "utf8"); } catch { return null; } }
  const { get } = await sdk();
  const r = await get(pathname, { access: "private", ...dataOpts(), useCache: false });
  if (!r || r.statusCode !== 200) return null;
  return await new Response(r.stream).text();
}
export async function dataList(prefix) {
  if (local()) {
    const dir = lp("data", prefix.replace(/\/?$/, "/"));
    let names = []; try { names = await fs.readdir(dir); } catch { return []; }
    return names.map(n => ({ pathname: `${prefix.replace(/\/?$/, "/")}${n}` }));
  }
  const { list } = await sdk();
  const out = []; let cursor;
  do {
    const r = await list({ prefix, ...dataOpts(), limit: 1000, cursor });
    out.push(...r.blobs.map(b => ({ pathname: b.pathname, uploadedAt: b.uploadedAt, size: b.size })));
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor && out.length < 5000);
  return out;
}
export async function dataDel(pathname) {
  if (local()) { try { await fs.unlink(lp("data", pathname)); } catch { /* ignore */ } return; }
  const { del } = await sdk();
  await del(pathname, dataOpts());
}

export async function mediaPut(pathname, buffer, contentType) {
  if (local()) {
    const f = lp("media", pathname); await fs.mkdir(path.dirname(f), { recursive: true }); await fs.writeFile(f, buffer);
    return { url: `https://media.local.test/${pathname}`, pathname };
  }
  const { put } = await sdk();
  const r = await put(pathname, buffer, { access: "public", token: tok("media"), addRandomSuffix: true, contentType });
  return { url: r.url, pathname: r.pathname };
}
export async function mediaList() {
  if (local()) {
    const out = []; const walk = async (d, rel) => { let es = []; try { es = await fs.readdir(d, { withFileTypes: true }); } catch { return; }
      for (const e of es) { if (e.isDirectory()) await walk(path.join(d, e.name), `${rel}${e.name}/`); else { const st = await fs.stat(path.join(d, e.name)); out.push({ url: `https://media.local.test/${rel}${e.name}`, pathname: `${rel}${e.name}`, size: st.size, uploadedAt: st.mtime }); } } };
    await walk(lp("media", ""), ""); return out;
  }
  const { list } = await sdk();
  const out = []; let cursor;
  do {
    const r = await list({ token: tok("media"), limit: 1000, cursor });
    out.push(...r.blobs.map(b => ({ url: b.url, pathname: b.pathname, size: b.size, uploadedAt: b.uploadedAt })));
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor && out.length < 5000);
  return out;
}
export async function mediaDel(urlOrPath) {
  if (local()) { try { await fs.unlink(lp("media", urlOrPath.replace("https://media.local.test/", ""))); } catch { /* ignore */ } return; }
  const { del } = await sdk();
  await del(urlOrPath, { token: tok("media") });
}
