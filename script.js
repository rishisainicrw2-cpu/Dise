// WhatsApp number (country code + number, digits only). It is overridden by
// content.json, which can be edited from admin.html.
let WHATSAPP_NUMBER = "919694082583";

const menuToggle = document.getElementById("menuToggle");
const mainNav = document.getElementById("mainNav");

menuToggle.addEventListener("click", () => {
  const isOpen = mainNav.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(isOpen));
  menuToggle.textContent = isOpen ? "✕" : "☰";
});

mainNav.querySelectorAll("a").forEach(link => {
  link.addEventListener("click", () => {
    mainNav.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.textContent = "☰";
  });
});

document.getElementById("year").textContent = new Date().getFullYear();

document.getElementById("enquiryForm").addEventListener("submit", event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const name = String(form.get("name")).trim();
  const phone = String(form.get("phone")).trim();
  const studentClass = String(form.get("class"));
  const subject = String(form.get("subject"));

  if (WHATSAPP_NUMBER.includes("X")) {
    document.getElementById("formStatus").textContent =
      "Please add the institute's WhatsApp number in script.js before using this form.";
    return;
  }

  const message = [
    "Hello DISE Career Institute,",
    "I would like to enquire about admission.",
    `Name: ${name}`,
    `Mobile: ${phone}`,
    `Class: ${studentClass}`,
    `Subject: ${subject}`,
    "Please share the batch and fee details. Thank you."
  ].join("\n");

  // Save the enquiry for the admin dashboard (best effort: WhatsApp opens even if this fails).
  try { fetch("/api/exam?action=enquiry", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, phone, class: studentClass, subject, website: String(form.get("website") || "") }) }).catch(() => {}); } catch { /* ignore */ }

  const url = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
  window.open(url, "_blank", "noopener,noreferrer");
});


// Scroll-triggered reveal animations. Content remains visible if the browser
// does not support IntersectionObserver or the visitor prefers reduced motion.
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (!reduceMotion && "IntersectionObserver" in window) {
  const revealTargets = document.querySelectorAll(
    ".section-heading, .value-card, .class-card, .subject-card, .contact-copy, .enquiry-form, .quick-strip > div"
  );
  revealTargets.forEach((element, index) => {
    element.classList.add("reveal");
    if (index % 4 === 1) element.classList.add("reveal-delay-1");
    if (index % 4 === 2) element.classList.add("reveal-delay-2");
    if (index % 4 === 3) element.classList.add("reveal-delay-3");
  });

  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.14, rootMargin: "0px 0px -35px 0px" });

  revealTargets.forEach(element => revealObserver.observe(element));
}


// ---- Editable content (content.json, managed from admin.html) ----
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const digits = v => String(v ?? "").replace(/\D/g, "");
const withCountry = v => { const d = digits(v); return d.length === 10 ? "91" + d : d; };
const setText = (id, v) => { const el = document.getElementById(id); if (el && v != null && v !== "") el.textContent = v; };
// Only allow normal web links / site-relative paths in editable content.
const safeUrl = u => /^(https?:\/\/|\/|[\w.-]+\/|#|mailto:|tel:)/i.test(String(u || "")) ? String(u) : "";

function applyContent(c) {
  if (!c) return;
  try { renderSections(c); } catch (e) { console.error(e); }
  const ann = document.getElementById("announce");
  if (ann && c.announcement && c.announcement.enabled && c.announcement.text) {
    ann.textContent = c.announcement.text;
    const href = safeUrl(c.announcement.link);
    if (href) ann.setAttribute("href", href); else ann.removeAttribute("href");
    ann.hidden = false;
  }
  if (c.hero) setText("heroText", c.hero.text);

  const k = c.contact || {};
  setText("cAddress", k.address);
  if (k.call) {
    const tel = "tel:+" + withCountry(k.call);
    ["cCall", "footCall"].forEach(id => { const a = document.getElementById(id); if (a) { a.textContent = k.call; a.href = tel; } });
  }
  if (k.whatsapp) {
    const w = withCountry(k.whatsapp);
    if (w) {
      WHATSAPP_NUMBER = w;
      const a = document.getElementById("cWhats");
      if (a) {
        a.href = "https://wa.me/" + w;
        a.textContent = w.length === 12 && w.startsWith("91") ? `+91 ${w.slice(2, 7)} ${w.slice(7)}` : "+" + w;
      }
    }
  }
  if (k.email) { const a = document.getElementById("cEmail"); if (a) { a.textContent = k.email; a.href = "mailto:" + k.email; } }

  const d = c.dts;
  if (d) {
    setText("dtsFee", d.fee);
    setText("dtsSchedule", d.schedule);
    if (Array.isArray(d.groups)) {
      const all = d.groups.flatMap(g => g.tests || []);
      const maths = all.filter(t => /math/i.test(t.subject)).length;
      const sci = all.filter(t => /sci/i.test(t.subject)).length;
      const two = n => String(n).padStart(2, "0");
      setText("mathCount", two(maths)); setText("sciCount", two(sci));
      setText("totalTests", `${all.length} TOTAL TESTS`);
      const box = document.getElementById("dtsTables");
      if (box) box.innerHTML = d.groups.map(g => `<h3 class="schedule-title">${esc(g.title)}</h3>
        <div class="table-scroll"><table class="test-table"><thead><tr><th>Test</th><th>Date</th><th>Day</th><th>Subject</th><th>Syllabus</th></tr></thead><tbody>${
          (g.tests || []).map(t => `<tr><td>${esc(t.test)}</td><td>${esc(t.date)}</td><td>${esc(t.day)}</td><td>${esc(t.subject)}</td><td>${esc(t.syllabus)}</td></tr>`).join("")
        }</tbody></table></div>`).join("");
    }
  }

  const grid = document.getElementById("toppersGrid");
  if (grid && Array.isArray(c.toppers)) {
    grid.innerHTML = c.toppers.map(t => {
      const p = safeUrl(t.photo);
      return `<article class="${p ? "has-photo" : ""}">${p ? `<img class="topper-photo" src="${esc(p)}" alt="${esc(t.name)}" loading="lazy">` : ""}<div class="topper-info"><strong>${esc(t.name)}</strong><b>${esc(t.score)}</b><span>${[t.subject, t.percent, t.board].filter(Boolean).map(esc).join(" · ")}</span></div></article>`;
    }).join("");
  }
  const poster = document.getElementById("resultsImg");
  if (poster && c.resultsPoster) { const u = safeUrl(c.resultsPoster); if (u) poster.src = u; }
  const gal = document.getElementById("gallery");
  if (gal && Array.isArray(c.gallery) && c.gallery.length) {
    gal.innerHTML = c.gallery.map(g => safeUrl(g.src) ? `<figure><img src="${esc(safeUrl(g.src))}" alt="${esc(g.caption || "DISE")}" loading="lazy">${g.caption ? `<figcaption>${esc(g.caption)}</figcaption>` : ""}</figure>` : "").join("");
    gal.hidden = false;
  }
}


// ---- Editable sections (hidden when empty). All text is inserted with textContent, never as HTML. ----
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null && text !== "") n.textContent = text; return n; };
const fill = (id, nodes) => { const box = document.getElementById(id); if (!box) return; box.replaceChildren(...nodes); const sec = box.closest("section"); if (sec) sec.hidden = nodes.length === 0; };
const fmtDate = d => { const t = Date.parse(d); return Number.isNaN(t) ? "" : new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); };

const POP = ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) ? " pop" : "";
function renderSections(c) {
  const h = c.hero || {};
  const eb = document.getElementById("heroEyebrow");
  if (eb && h.eyebrow) { const sp = eb.querySelector("span"); eb.replaceChildren(sp, document.createTextNode(" " + h.eyebrow)); }
  const t = document.getElementById("heroTitle");
  if (t && h.titleLine1) {
    const keep = t.querySelector(".sr-only");
    const em = el("em", "", h.titleEm || "");
    t.replaceChildren(...(keep ? [keep] : []), document.createTextNode(h.titleLine1), document.createElement("br"), ...(h.titleEm ? [em, document.createTextNode(" ")] : []), document.createTextNode(h.titleLine2 || ""));
  }
  const a = c.about;
  if (a) {
    const e1 = document.getElementById("aboutEyebrow"); if (e1 && a.eyebrow) e1.textContent = a.eyebrow;
    setText("aboutHeading", a.heading); setText("aboutText", a.text);
    if (Array.isArray(a.values) && a.values.length) {
      const icons = ["◎", "✳", "↗", "◆", "●", "▲"];
      document.getElementById("valueGrid").replaceChildren(...a.values.map((v, i) => {
        const card = el("article", "value-card" + POP + (i === 1 ? " featured" : ""));
        card.append(el("span", "value-number", String(i + 1).padStart(2, "0")), el("div", "value-icon", icons[i % icons.length]), el("h3", "", v.title), el("p", "", v.text));
        return card;
      }));
    }
  }
  if (Array.isArray(c.classes) && c.classes.length) {
    document.getElementById("classGrid").replaceChildren(...c.classes.map(x => {
      const card = el("article", "class-card" + POP);
      card.append(el("span", "class-tag", x.tag), el("h3", "", x.title), el("p", "", x.text), el("span", "class-arrow", "↗"));
      return card;
    }));
  }
  if (Array.isArray(c.subjects) && c.subjects.length) {
    document.getElementById("subjectGrid").replaceChildren(...c.subjects.map((x, i) => {
      const card = el("article", "subject-card" + POP + " " + (x.theme === "science" ? "science-card" : "math-card"));
      const body = el("div"); body.append(el("span", "subject-label", x.label || `SUBJECT ${String(i + 1).padStart(2, "0")}`), el("h3", "", x.title), el("p", "", x.text));
      card.append(el("div", "subject-symbol", x.symbol), body, el("span", "subject-decoration", x.decoration));
      return card;
    }));
  }
  if (c.site) setText("footTag", c.site.tagline);

  const today = new Date().toISOString().slice(0, 10);
  const notices = (c.notices || []).slice().sort((x, y) => (y.pinned ? 1 : 0) - (x.pinned ? 1 : 0) || String(y.date).localeCompare(String(x.date))).slice(0, 12);
  fill("noticeList", notices.map(n => {
    const card = el("article", "info-card" + POP + (n.pinned ? " pinned" : ""));
    if (n.date) card.append(el("span", "info-meta", (n.pinned ? "📌 " : "") + fmtDate(n.date)));
    card.append(el("h3", "", n.title));
    if (n.text) card.append(el("p", "", n.text));
    const href = safeUrl(n.link); if (href) { const l = el("a", "info-link", "Read more →"); l.href = href; l.rel = "noopener"; card.append(l); }
    return card;
  }));
  fill("courseList", (c.courses || []).map(x => {
    const card = el("article", "info-card" + POP);
    card.append(el("h3", "", x.name));
    if (x.description) card.append(el("p", "", x.description));
    const meta = [x.duration, x.fee].filter(Boolean).join(" · "); if (meta) card.append(el("span", "info-meta", meta));
    return card;
  }));
  const rows = (id, list, cols) => { const body = document.getElementById(id); if (!body) return; body.replaceChildren(...list.map(r => { const tr = document.createElement("tr"); cols.forEach(k => tr.append(el("td", "", r[k] || ""))); return tr; })); const s = body.closest("section"); if (s) s.hidden = list.length === 0; };
  rows("feeRows", c.fees || [], ["item", "amount", "note"]);
  rows("ttRows", c.timetable || [], ["class", "subject", "day", "time", "teacher"]);
  fill("teacherList", (c.teachers || []).map(x => {
    const card = el("article", "info-card teacher" + POP);
    const ph = safeUrl(x.photo); if (ph) { const im = el("img", "teacher-photo"); im.src = ph; im.alt = x.name; im.loading = "lazy"; card.append(im); }
    card.append(el("h3", "", x.name));
    const meta = [x.subject, x.qualification, x.experience].filter(Boolean).join(" · "); if (meta) card.append(el("p", "", meta));
    return card;
  }));
  fill("materialList", (c.materials || []).map(x => {
    const href = safeUrl(x.url); if (!href) return null;
    const card = el("article", "info-card" + POP);
    card.append(el("span", "info-meta", [x.class ? "Class " + x.class.replace(/^class\s*/i, "") : "", x.subject, (x.type || "").toUpperCase()].filter(Boolean).join(" · ")), el("h3", "", x.title));
    const l = el("a", "info-link", x.type === "image" ? "View →" : x.type === "link" ? "Open →" : "Download →"); l.href = href; l.target = "_blank"; l.rel = "noopener"; card.append(l);
    return card;
  }).filter(Boolean));
  // Google Drive study material: class folders as picture cards (opened inside the page), or one main folder.
  const driveId = u => (/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]{10,})/.exec(String(u || "")) || [])[1];
  const embed = id => "https://drive.google.com/embeddedfolderview?id=" + id + "#grid";
  const box = document.getElementById("driveBox"), grid = document.getElementById("folderGrid"), back = document.getElementById("folderBack");
  const frame = document.getElementById("driveFrame"), dTitle = document.getElementById("driveTitle");
  const cards = (c.driveFolders || []).filter(f => driveId(f.url));
  const mainId = driveId((c.driveFolder || {}).url);
  const show = (id, title) => { dTitle.textContent = title || "Study material"; if (frame.getAttribute("src") !== embed(id)) frame.src = embed(id); box.hidden = false; };
  if (box && grid) {
    grid.hidden = true; box.hidden = true; if (back) back.hidden = true;
    if (cards.length) {
      grid.replaceChildren(...cards.map(f => {
        const b = el("button", "folder-card" + POP); b.type = "button";
        const im = safeUrl(f.image); if (im) { const i = el("img"); i.src = im; i.alt = f.title; i.loading = "lazy"; b.append(i); }
        b.append(el("span", "folder-name", f.title));
        b.onclick = () => { grid.hidden = true; back.hidden = false; show(driveId(f.url), f.title); box.scrollIntoView({ behavior: "smooth", block: "start" }); };
        return b;
      }));
      grid.hidden = false;
      back.onclick = () => { box.hidden = true; back.hidden = true; grid.hidden = false; };
    } else if (mainId) show(mainId, (c.driveFolder || {}).title);
    if (cards.length || mainId) { const sec = box.closest("section"); if (sec) sec.hidden = false; }
  }
  void today;
}

// Google Analytics 4 is switched on only when a valid measurement ID (G-…) is set in the dashboard.
function startAnalytics(c) {
  const id = c && c.site && c.site.ga4Id;
  if (!/^G-[A-Z0-9]{4,14}$/.test(id || "") || window.gtag) return;
  const s = document.createElement("script"); s.async = true; s.src = "https://www.googletagmanager.com/gtag/js?id=" + id; document.head.append(s);
  window.dataLayer = window.dataLayer || []; window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag("js", new Date()); window.gtag("config", id);
}

fetch("content.json", { cache: "no-cache" })
  .then(r => (r.ok ? r.json() : null))
  .then(c => { applyContent(c); startAnalytics(c); })
  .catch(() => {})
  .finally(() => { initPops(); initCounters(); });


// ---- Extra motion: scroll progress, header, scrollspy, counters, pop-ins, parallax, back-to-top ----
const header = document.querySelector(".site-header");
const bar = document.createElement("div"); bar.className = "scroll-progress"; document.body.append(bar);
const toTop = document.createElement("button"); toTop.className = "to-top"; toTop.type = "button"; toTop.setAttribute("aria-label", "Back to top"); toTop.textContent = "↑";
toTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" }));
document.body.append(toTop);

let ticking = false;
function onScroll() {
  const y = window.scrollY, max = document.documentElement.scrollHeight - window.innerHeight;
  bar.style.transform = `scaleX(${max > 0 ? Math.min(1, y / max) : 0})`;
  if (header) header.classList.toggle("scrolled", y > 20);
  toTop.classList.toggle("show", y > 700);
  ticking = false;
}
window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
onScroll();

// highlight the nav link of the section on screen
if ("IntersectionObserver" in window) {
  const links = [...document.querySelectorAll("#mainNav a[href^='#']")];
  const spy = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (en.isIntersecting) links.forEach(a => a.classList.toggle("active", a.getAttribute("href") === "#" + en.target.id));
    });
  }, { rootMargin: "-45% 0px -50% 0px" });
  links.forEach(a => { const t = document.querySelector(a.getAttribute("href")); if (t) spy.observe(t); });
}

// pop-in animation for cards, table rows, images (runs after content.json is applied)
function initPops() {
  if (reduceMotion || !("IntersectionObserver" in window)) return;
  const groups = [".toppers-grid article", ".dts-facts article", ".dts-benefits span", ".gallery-grid figure", ".achievement-images img", ".trust-row", ".dts-cta"];
  groups.forEach(sel => document.querySelectorAll(sel).forEach((el, i) => { el.classList.add("pop"); el.style.setProperty("--i", i % 8); }));
  document.querySelectorAll("#dtsTables .table-scroll").forEach(el => {
    el.classList.add("pop-rows");
    el.querySelectorAll("tbody tr").forEach((tr, i) => tr.style.setProperty("--r", i));
  });
  const io = new IntersectionObserver((entries, o) => entries.forEach(en => {
    if (en.isIntersecting) { en.target.classList.add("is-in"); o.unobserve(en.target); }
  }), { threshold: 0.12, rootMargin: "0px 0px -30px 0px" });
  document.querySelectorAll(".pop, .pop-rows").forEach(el => io.observe(el));
}

// count-up numbers
function initCounters() {
  const els = [...document.querySelectorAll(".quick-strip strong, #mathCount, #sciCount")].filter(el => /^\d+\+?$/.test(el.textContent.trim()));
  if (reduceMotion || !("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver((entries, o) => entries.forEach(en => {
    if (!en.isIntersecting) return;
    o.unobserve(en.target);
    const el = en.target, txt = el.textContent.trim(), m = txt.match(/^(\d+)(\+?)$/), end = parseInt(m[1], 10), pad = m[1].length, t0 = performance.now(), dur = 1300;
    const step = now => {
      const p = Math.min(1, (now - t0) / dur), v = Math.round(end * (1 - Math.pow(1 - p, 3)));
      el.textContent = String(v).padStart(pad, "0") + m[2];
      if (p < 1) requestAnimationFrame(step); else el.textContent = txt;
    };
    requestAnimationFrame(step);
  }), { threshold: 0.6 });
  els.forEach(el => io.observe(el));
}

// gentle hero parallax following the pointer (desktop only)
const heroSection = document.querySelector(".hero"), heroArt = document.querySelector(".hero-art");
if (heroSection && heroArt && !reduceMotion && window.matchMedia("(hover:hover) and (pointer:fine)").matches) {
  heroSection.addEventListener("mousemove", e => {
    const r = heroSection.getBoundingClientRect();
    heroArt.style.setProperty("--mx", ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
    heroArt.style.setProperty("--my", ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
  });
  heroSection.addEventListener("mouseleave", () => { heroArt.style.setProperty("--mx", 0); heroArt.style.setProperty("--my", 0); });
}
