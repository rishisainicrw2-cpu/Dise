// Sends a file to the owner's Google Drive through a Google Apps Script Web App (DriveApp runs as the owner).
// The script URL and shared secret are server-side environment variables only.
import { env } from "./env.js";
import { HttpError } from "./http.js";

export const MAX_DRIVE_BYTES = 20 * 1024 * 1024; // Telegram lets bots download files up to 20 MB
const URL_OK = /^(https:\/\/script\.google\.com\/(?:a\/[^/]+\/)?macros\/s\/[\w-]+\/exec|http:\/\/127\.0\.0\.1:\d+\/.*)$/;

export const driveConfigured = () => URL_OK.test(env("GOOGLE_SCRIPT_URL")) && env("GOOGLE_SCRIPT_SECRET").length >= 16;

const BLOCKED = /\.(exe|bat|cmd|com|scr|msi|dll|js|jse|vbs|vbe|wsf|ps1|sh|apk|jar|app|dmg|iso|lnk|hta|cpl|reg|php|py)$/i;
export const isBlockedName = n => BLOCKED.test(n);

export function safeFileName(name, fallback = "file") {
  let n = String(name || "").normalize("NFC").replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "_").replace(/^[\s.]+|[\s.]+$/g, "");
  if (n.length > 120) { const m = /(\.[A-Za-z0-9]{1,8})$/.exec(n); const ext = m ? m[1] : ""; n = n.slice(0, 120 - ext.length) + ext; }
  return n || fallback;
}

// Resolves with { id, name, size, duplicate }. Errors are HttpError with messages that are safe to show in Telegram.
export async function uploadToDrive({ name, mime, buffer, subfolder = "", requestId, uploader }) {
  if (!driveConfigured()) throw new HttpError(503, "Drive upload is not set up yet.");
  if (buffer.length > MAX_DRIVE_BYTES) throw new HttpError(413, "That file is larger than 20 MB.");
  let res;
  try {
    res = await fetch(env("GOOGLE_SCRIPT_URL"), {
      method: "POST", redirect: "follow", signal: AbortSignal.timeout(50e3),
      headers: { "Content-Type": "text/plain;charset=utf-8" }, // text/plain avoids a CORS-style preflight on Apps Script
      body: JSON.stringify({ secret: env("GOOGLE_SCRIPT_SECRET"), name, mimeType: mime || "application/octet-stream", data: buffer.toString("base64"), subfolder, requestId, uploader: String(uploader || "") })
    });
  } catch (e) {
    throw new HttpError(504, e && e.name === "TimeoutError" ? "Google Drive took too long to answer. Please try again." : "Could not reach the Google Drive uploader.");
  }
  const text = await res.text();
  let j = null; try { j = JSON.parse(text); } catch { /* not JSON */ }
  if (!j) throw new HttpError(502, "The Google Drive uploader sent an unexpected reply. Check that the Apps Script Web App is deployed with access “Anyone”.");
  if (!j.ok) throw new HttpError(502, j.error === "unauthorized" ? "The Drive uploader rejected the secret (GOOGLE_SCRIPT_SECRET must match UPLOAD_SECRET in Apps Script)." : `Google Drive: ${String(j.error || "upload failed").slice(0, 160)}`);
  if (!j.id || typeof j.id !== "string") throw new HttpError(502, "The Google Drive uploader did not return a file ID.");
  return { id: j.id, name: String(j.name || name), size: Number(j.size) || buffer.length, duplicate: !!j.duplicate };
}
