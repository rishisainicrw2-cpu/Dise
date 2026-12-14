// Runs the real API handlers + static files locally (same routing as vercel.json).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";
import { startGitHub, startAI, startTelegram, startDrive } from "./mocks.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".txt": "text/plain", ".xml": "application/xml" };

export async function startApp() {
  const gh = await startGitHub(ROOT), ai = await startAI(), tg = await startTelegram(), drive = await startDrive();
  Object.assign(process.env, {
    ADMIN_PASSWORD: "correct horse battery", SESSION_SECRET: "s".repeat(48), GITHUB_TOKEN: "ghp_test", GITHUB_REPO: "owner/repo", GITHUB_BRANCH: "main",
    GITHUB_API_URL: gh.url, AI_GATEWAY_API_KEY: "ai_test", AI_GATEWAY_URL: ai.url, TELEGRAM_BOT_TOKEN: "123:TESTTOKEN", TELEGRAM_API_URL: tg.url,
    TELEGRAM_ADMIN_ID: "777", TELEGRAM_WEBHOOK_SECRET: "w".repeat(32), SITE_URL: "https://dise.example", GOOGLE_SCRIPT_URL: drive.url, GOOGLE_SCRIPT_SECRET: drive.secret, DISE_STORAGE: "local", DISE_NO_SEED: "1",
    LOCAL_STORAGE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "dise-test-"))
  });
  delete process.env.BLOB_READ_WRITE_TOKEN; delete process.env.DATA_BLOB_READ_WRITE_TOKEN;
  const mods = {};
  for (const n of ["auth", "admin", "telegram", "exam"]) mods[n] = (await import(`../api/${n}.js`)).default;
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    let m;
    if (u.pathname === "/api/auth") return mods.auth(req, res);
    if ((m = u.pathname.match(/^\/api\/admin\/([\w-]+)$/))) { u.searchParams.set("action", m[1]); req.url = `/api/admin?${u.searchParams}`; return mods.admin(req, res); }
    if (u.pathname === "/api/telegram") return mods.telegram(req, res);
    if (u.pathname === "/api/exam") return mods.exam(req, res);
    let p = u.pathname.endsWith("/") ? u.pathname + "index.html" : u.pathname === "/dashboard" ? "/dashboard.html" : u.pathname;
    if (/^\/(api|tests|node_modules)\//.test(p)) { res.statusCode = 404; return res.end("not found"); }
    try {
      const file = path.join(ROOT, decodeURIComponent(p));
      if (!file.startsWith(ROOT)) throw new Error("x");
      const b = fs.readFileSync(file); res.setHeader("content-type", MIME[path.extname(file)] || "application/octet-stream"); res.end(b);
    } catch { res.statusCode = 404; res.end("not found"); }
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  return { url, gh, ai, tg, drive, close: () => { srv.close(); gh.close(); ai.close(); tg.close(); drive.close(); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { const a = await startApp(); console.log("DEV SERVER", a.url, "password: correct horse battery"); }
