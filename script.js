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

fetch("content.json", { cache: "no-cache" })
  .then(r => (r.ok ? r.json() : null))
  .then(applyContent)
  .catch(() => {});
