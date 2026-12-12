// Content model: defaults, validation, JSON-pointer patching, diffing and SEO patching.
// Everything the AI or the dashboard wants to change goes through validateContent().

const clone = v => JSON.parse(JSON.stringify(v));
const isObj = v => v && typeof v === "object" && !Array.isArray(v);

export const DEFAULT_CONTENT = {
  announcement: { enabled: false, text: "", link: "" },
  hero: {
    eyebrow: "LEARN WITH CLARITY. GROW WITH CONFIDENCE.",
    titleLine1: "Build a stronger",
    titleEm: "future",
    titleLine2: "through learning.",
    text: "A focused learning environment for students from Class 1 to 12. Strengthen your fundamentals in Mathematics and Science with DISE Career Institute."
  },
  about: {
    eyebrow: "ABOUT DISE",
    heading: "Learning that makes\nthe difference.",
    text: "Every student can make progress with clear concepts, consistent practice and the right guidance. Our aim is to make learning simpler, structured and more meaningful.",
    values: [
      { title: "Strong fundamentals", text: "Build a clear understanding of important concepts before moving to advanced topics." },
      { title: "Practice with purpose", text: "Learn through regular exercises, examples and problem-solving practice." },
      { title: "Steady progress", text: "Stay focused on learning goals and keep improving one step at a time." }
    ]
  },
  classes: [
    { tag: "FOUNDATION", title: "Classes 1–5", text: "Build confidence in core concepts and everyday learning." },
    { tag: "MIDDLE SCHOOL", title: "Classes 6–8", text: "Strengthen understanding, curiosity and problem-solving skills." },
    { tag: "SECONDARY", title: "Classes 9–10", text: "Develop subject clarity and prepare with focused practice." },
    { tag: "SENIOR SECONDARY", title: "Classes 11–12", text: "Deepen subject knowledge and work towards academic goals." }
  ],
  subjects: [
    { label: "SUBJECT 01", title: "Mathematics", text: "Build logical thinking, numerical confidence and step-by-step problem-solving skills.", symbol: "∑", decoration: "＋ ÷ ×", theme: "math" },
    { label: "SUBJECT 02", title: "Science", text: "Understand scientific ideas through clear explanations, concepts and practical examples.", symbol: "⚛", decoration: "H₂O", theme: "science" }
  ],
  site: { tagline: "Prepare · Practice · Perform — Together Towards Success.", ga4Id: "" },
  seo: {
    title: "DISE Career Institute, Chirawa | Coaching for Class 1-12 | DTS Exam 2027",
    description: "DISE Career Institute, Chirawa. Classes 1–12, Maths and Science coaching, DTS Exam 2027 with 14 board-preparation tests.",
    keywords: "DISE, DISE Career Institute, Chirawa coaching, Class 10 Maths Science, DTS Exam 2027, RBSE, CBSE",
    pageMeta: []
  },
  contact: { address: "", call: "", whatsapp: "", email: "" },
  dts: { fee: "", schedule: "", groups: [] },
  toppers: [],
  resultsPoster: "assets/dise-results-poster.jpg",
  gallery: [],
  notices: [],
  courses: [],
  fees: [],
  timetable: [],
  teachers: [],
  materials: [],
  driveFolder: { title: "Study material folder", url: "" },
  driveFolders: [],
  articles: []
};

// ---- schema -------------------------------------------------------------
const S = (max = 200, kind) => ({ t: "str", max, kind });
const B = () => ({ t: "bool" });
const O = (props, req = []) => ({ t: "obj", props, req });
const A = (items, max = 200) => ({ t: "arr", items, max });
const E = values => ({ t: "str", max: 40, enum: values });

export const SCHEMA = O({
  announcement: O({ enabled: B(), text: S(200), link: S(300, "url") }),
  hero: O({ eyebrow: S(100), titleLine1: S(80), titleEm: S(40), titleLine2: S(80), text: S(500) }),
  about: O({ eyebrow: S(60), heading: S(120), text: S(600), values: A(O({ title: S(60), text: S(300) }, ["title"]), 6) }),
  classes: A(O({ tag: S(40), title: S(60), text: S(200) }, ["title"]), 12),
  subjects: A(O({ label: S(30), title: S(60), text: S(300), symbol: S(6), decoration: S(20), theme: E(["math", "science"]) }, ["title"]), 8),
  site: O({ tagline: S(160), ga4Id: S(20, "ga4") }),
  seo: O({ title: S(100), description: S(250), keywords: S(300), pageMeta: A(O({ path: S(80, "path"), title: S(70), description: S(170) }, ["path"]), 30) }),
  contact: O({ address: S(250), call: S(25, "phone"), whatsapp: S(25, "phone"), email: S(120, "email") }),
  dts: O({
    fee: S(40), schedule: S(80),
    groups: A(O({ title: S(100), tests: A(O({ test: S(30), date: S(30), day: S(20), subject: S(30), syllabus: S(100) }, ["test"]), 40) }, ["title"]), 12)
  }),
  toppers: A(O({ name: S(60), score: S(20), subject: S(40), percent: S(20), board: S(30), photo: S(400, "url") }, ["name"]), 80),
  resultsPoster: S(400, "url"),
  gallery: A(O({ src: S(400, "url"), caption: S(120) }, ["src"]), 120),
  notices: A(O({ title: S(120), text: S(600), date: S(10, "date"), pinned: B(), link: S(300, "url") }, ["title"]), 100),
  courses: A(O({ name: S(80), description: S(300), duration: S(60), fee: S(60) }, ["name"]), 40),
  fees: A(O({ item: S(100), amount: S(40), note: S(200) }, ["item"]), 60),
  timetable: A(O({ class: S(40), subject: S(40), day: S(40), time: S(40), teacher: S(60), note: S(120) }, ["class"]), 120),
  teachers: A(O({ name: S(60), subject: S(60), qualification: S(100), experience: S(60), photo: S(400, "url") }, ["name"]), 60),
  driveFolder: O({ title: S(80), url: S(300, "url") }),
  driveFolders: A(O({ title: S(80), url: S(300, "url"), image: S(400, "url") }, ["title", "url"]), 40),
  articles: A(O({ slug: S(60, "slug"), title: S(100), description: S(170), date: S(10, "date"), body: S(12000), published: B() }, ["slug", "title"]), 100),
  materials: A(O({ title: S(120), class: S(40), subject: S(40), url: S(500, "url"), type: E(["pdf", "docx", "xlsx", "image", "link"]) }, ["title", "url"]), 300)
});

export const SECTION_KEYS = Object.keys(SCHEMA.props);

const URL_OK = /^(https:\/\/[^\s<>"']+|\/?assets\/[^\s<>"']+|\/[^\s<>"'/][^\s<>"']*)$/i;
const KIND_CHECK = {
  url: v => v === "" || URL_OK.test(v),
  email: v => v === "" || /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(v),
  phone: v => v === "" || /^\+?[0-9][0-9 ()-]{5,20}$/.test(v),
  slug: v => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v),
  ga4: v => v === "" || /^G-[A-Z0-9]{4,14}$/.test(v),
  path: v => /^\/[a-z0-9\/-]*\/$/.test(v),
  date: v => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)))
};
const KIND_HELP = { slug: "lowercase letters, numbers and hyphens (e.g. how-to-score-well)", ga4: "a Google Analytics 4 ID like G-XXXXXXXXXX", path: "a page path ending in a slash, e.g. /class-10-coaching-chirawa/", url: "an https:// link or a site path like assets/…", email: "an email address", phone: "a phone number", date: "a date as YYYY-MM-DD" };
// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function check(v, sc, path, errs) {
  switch (sc.t) {
    case "str":
      if (typeof v !== "string") return errs.push(`${path}: must be text`);
      if (v.length > sc.max) errs.push(`${path}: too long (max ${sc.max} characters)`);
      if (CTRL.test(v)) errs.push(`${path}: contains invalid characters`);
      if (sc.enum && !sc.enum.includes(v)) errs.push(`${path}: must be one of ${sc.enum.join(", ")}`);
      if (sc.kind && !KIND_CHECK[sc.kind](v)) errs.push(`${path}: must be ${KIND_HELP[sc.kind]}`);
      return;
    case "bool":
      if (typeof v !== "boolean") errs.push(`${path}: must be true or false`);
      return;
    case "arr":
      if (!Array.isArray(v)) return errs.push(`${path}: must be a list`);
      if (v.length > sc.max) errs.push(`${path}: too many items (max ${sc.max})`);
      v.forEach((it, i) => check(it, sc.items, `${path}[${i}]`, errs));
      return;
    case "obj": {
      if (!isObj(v)) return errs.push(`${path || "content"}: must be an object`);
      for (const k of Object.keys(v)) if (!sc.props[k]) errs.push(`${path ? path + "." : ""}${k}: unknown field`);
      for (const k of sc.req || []) if (typeof v[k] !== "string" || !v[k].trim()) errs.push(`${path ? path + "." : ""}${k}: is required`);
      for (const [k, sub] of Object.entries(sc.props)) if (k in v) check(v[k], sub, path ? `${path}.${k}` : k, errs);
    }
  }
}

export function validateContent(c) {
  const errs = [];
  check(c, SCHEMA, "", errs);
  return errs;
}

// Fill sections an older content.json does not have yet (never overwrites existing values).
export function normalizeContent(raw) {
  const c = isObj(raw) ? clone(raw) : {};
  for (const [k, def] of Object.entries(DEFAULT_CONTENT)) {
    if (!(k in c)) c[k] = clone(def);
    else if (isObj(def) && isObj(c[k])) for (const [kk, dv] of Object.entries(def)) if (!(kk in c[k])) c[k][kk] = clone(dv);
  }
  return c;
}

// ---- JSON-pointer operations (add / replace / remove) --------------------------
const BAD_TOKENS = new Set(["__proto__", "constructor", "prototype"]);
const tokens = p => {
  if (typeof p !== "string" || !p.startsWith("/")) throw new Error(`Invalid path "${p}"`);
  const t = p.slice(1).split("/").map(s => s.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (!t.length || t.some(x => BAD_TOKENS.has(x) || x === "")) throw new Error(`Invalid path "${p}"`);
  if (!SECTION_KEYS.includes(t[0])) throw new Error(`Unknown section "${t[0]}"`);
  return t;
};

export function applyOps(content, ops) {
  if (!Array.isArray(ops)) throw new Error("operations must be a list");
  if (ops.length > 40) throw new Error("Too many operations in one change (max 40)");
  const c = clone(content);
  for (const op of ops) {
    if (!isObj(op) || !["add", "replace", "remove"].includes(op.op)) throw new Error("Each operation needs op = add, replace or remove");
    const t = tokens(op.path);
    let parent = c;
    for (let i = 0; i < t.length - 1; i++) {
      parent = Array.isArray(parent) ? parent[Number(t[i])] : parent?.[t[i]];
      if (parent === undefined || parent === null || typeof parent !== "object") throw new Error(`Path not found: ${op.path}`);
    }
    const last = t[t.length - 1];
    if (op.op !== "remove" && !("value" in op)) throw new Error(`Operation on ${op.path} needs a value`);
    const value = op.op === "remove" ? undefined : clone(op.value);
    if (Array.isArray(parent)) {
      if (op.op === "add") {
        if (last === "-") parent.push(value);
        else { const i = Number(last); if (!Number.isInteger(i) || i < 0 || i > parent.length) throw new Error(`Bad index in ${op.path}`); parent.splice(i, 0, value); }
      } else {
        const i = Number(last);
        if (!Number.isInteger(i) || i < 0 || i >= parent.length) throw new Error(`Index not found: ${op.path}`);
        if (op.op === "replace") parent[i] = value; else parent.splice(i, 1);
      }
    } else {
      if (op.op === "add" || op.op === "replace") {
        if (op.op === "replace" && !(last in parent)) throw new Error(`Field not found: ${op.path}`);
        parent[last] = value;
      } else {
        if (!(last in parent)) throw new Error(`Field not found: ${op.path}`);
        delete parent[last];
      }
    }
  }
  return c;
}

// ---- diff for previews -----------------------------------------------------------
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function diffContent(a, b, path = "", out = []) {
  if (eq(a, b)) return out;
  if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) diffContent(a[i], b[i], `${path}[${i}]`, out);
    for (let i = n; i < b.length; i++) out.push({ type: "add", path: `${path}[${i}]`, after: b[i] });
    for (let i = a.length - 1; i >= n; i--) out.push({ type: "remove", path: `${path}[${i}]`, before: a[i] });
  } else if (isObj(a) && isObj(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const p = path ? `${path}.${k}` : k;
      if (!(k in a)) out.push({ type: "add", path: p, after: b[k] });
      else if (!(k in b)) out.push({ type: "remove", path: p, before: a[k] });
      else diffContent(a[k], b[k], p, out);
    }
  } else out.push({ type: "change", path, before: a, after: b });
  return out;
}

const short = (v, n = 90) => {
  let s = typeof v === "string" ? v : JSON.stringify(v);
  s = s.replace(/\s+/g, " ");
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
};
export function describeChange(ch) {
  if (ch.type === "add") return `+ ${ch.path}: ${short(ch.after)}`;
  if (ch.type === "remove") return `− ${ch.path}: ${short(ch.before)}`;
  return `~ ${ch.path}: ${short(ch.before, 60)} → ${short(ch.after, 60)}`;
}

// Turn a diff into add/replace/remove operations (used when the dashboard sends a whole edited content object).
export function opsFromDiff(changes) {
  const ptr = p => "/" + p.replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean).map(s => s.replace(/~/g, "~0").replace(/\//g, "~1")).join("/");
  const ops = [];
  for (const ch of changes) {
    if (ch.type === "add") ops.push({ op: "add", path: ptr(ch.path), value: ch.after });
    else if (ch.type === "remove") ops.push({ op: "remove", path: ptr(ch.path) });
    else ops.push({ op: "replace", path: ptr(ch.path), value: ch.after });
  }
  return ops;
}

// ---- SEO: patch <title>/<meta> in index.html -------------------------------------------
const escAttr = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escText = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function applySeoToHtml(html, seo) {
  let out = html;
  const missing = [];
  const sub = (re, fn, name) => { if (re.test(out)) out = out.replace(re, fn); else missing.push(name); };
  sub(/<title>[\s\S]*?<\/title>/i, `<title>${escText(seo.title)}</title>`, "title");
  sub(/(<meta\s+name="description"\s+content=")[^"]*(")/i, (_, a, b) => a + escAttr(seo.description) + b, "description");
  sub(/(<meta\s+name="keywords"\s+content=")[^"]*(")/i, (_, a, b) => a + escAttr(seo.keywords) + b, "keywords");
  sub(/(<meta\s+property="og:title"\s+content=")[^"]*(")/i, (_, a, b) => a + escAttr(seo.title) + b, "og:title");
  sub(/(<meta\s+property="og:description"\s+content=")[^"]*(")/i, (_, a, b) => a + escAttr(seo.description) + b, "og:description");
  return { html: out, changed: out !== html, missing };
}

export const SECTION_DOC = `
announcement {enabled:boolean,text,link}            – banner strip at top of the website
hero {eyebrow,titleLine1,titleEm,titleLine2,text}   – homepage heading and intro
about {eyebrow,heading,text,values:[{title,text}]}  – about section
classes [{tag,title,text}]                          – class cards (Classes 1–12)
subjects [{label,title,text,symbol,decoration,theme:"math"|"science"}]
site {tagline, ga4Id}                               – footer tagline; ga4Id = Google Analytics 4 measurement ID (G-…), empty = off
articles [{slug,title,description,date,body,published}] – blog posts (body: paragraphs separated by a blank line; "## " starts a heading). Published ones appear at /blog/<slug>/
seo.pageMeta [{path,title,description}]             – custom Google title/description for generated pages such as /class-10-coaching-chirawa/
seo {title(<=100, ideally 60),description(<=250, ideally 155),keywords}       – Google title/description
contact {address,call,whatsapp,email}               – contact details (whatsapp = digits with country code)
dts {fee,schedule,groups:[{title,tests:[{test,date,day,subject,syllabus}]}]}  – DTS exam tables
toppers [{name,score,subject,percent,board,photo}]  – student results
resultsPoster (url)                                 – main results poster image
gallery [{src,caption}]                             – photo gallery
notices [{title,text,date:"YYYY-MM-DD",pinned:boolean,link}]
courses [{name,description,duration,fee}]
fees [{item,amount,note}]
timetable [{class,subject,day,time,teacher,note}]
teachers [{name,subject,qualification,experience,photo}]
driveFolders [{title,url,image}]                    – class folders from Google Drive shown as picture cards (url = shared Drive folder link, image = card picture)
driveFolder {title,url}                             – a shared Google Drive FOLDER link; its files are shown on the site's Study material section
materials [{title,class,subject,url,type:"pdf"|"docx"|"xlsx"|"image"|"link"}]  – study material downloads`.trim();
