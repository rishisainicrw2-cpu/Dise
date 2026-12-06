// Upload validation: type is decided by the file's real content (magic bytes), never only by its name.
const MB = 1024 * 1024;
const startsWith = (b, sig, off = 0) => sig.every((x, i) => b[off + i] === x);

export const LIMITS = { image: 5 * MB, pdf: 15 * MB, docx: 15 * MB, xlsx: 15 * MB };
export const WEB_UPLOAD_LIMIT = 4.4 * MB;

export function detectKind(buf, name = "") {
  const ext = (name.split(".").pop() || "").toLowerCase();
  if (buf.length < 12) return null;
  if (startsWith(buf, [0xff, 0xd8, 0xff]) && ["jpg", "jpeg"].includes(ext)) return { kind: "image", ext: "jpg", contentType: "image/jpeg" };
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) && ext === "png") return { kind: "image", ext: "png", contentType: "image/png" };
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP" && ext === "webp") return { kind: "image", ext: "webp", contentType: "image/webp" };
  if (buf.toString("ascii", 0, 5) === "%PDF-" && ext === "pdf") return { kind: "pdf", ext: "pdf", contentType: "application/pdf" };
  if (startsWith(buf, [0x50, 0x4b, 0x03, 0x04]) && ["docx", "xlsx"].includes(ext)) {
    const head = buf.toString("latin1");
    if (ext === "docx" && head.includes("word/")) return { kind: "docx", ext, contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
    if (ext === "xlsx" && head.includes("xl/")) return { kind: "xlsx", ext, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  }
  return null;
}

export function validateUpload(buf, name, { maxBytes } = {}) {
  const d = detectKind(buf, name);
  if (!d) return { ok: false, error: "Unsupported or damaged file. Allowed: JPG, PNG, WEBP, PDF, DOCX, XLSX." };
  const limit = Math.min(LIMITS[d.kind], maxBytes || Infinity);
  if (buf.length > limit) return { ok: false, error: `File too large (max ${(limit / MB).toFixed(1)} MB for this type).` };
  return { ok: true, ...d };
}

export const slug = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 40) || "file";

export function mediaPath({ category = "other", cls = "", subject = "", name = "file", ext }) {
  const cat = ["gallery", "materials", "teachers", "toppers", "other"].includes(category) ? category : "other";
  const parts = [cat];
  if (cat === "materials") { if (cls) parts.push(slug(cls)); if (subject) parts.push(slug(subject)); }
  return `${parts.join("/")}/${slug(name.replace(/\.[^.]+$/, ""))}.${ext}`;
}
