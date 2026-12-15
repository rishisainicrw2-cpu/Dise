// Generates the crawlable SEO pages (landing pages, blog, test-series page) and sitemap.xml from content.json.
// Runs on every Vercel build (see package.json "build"), so an article published from the dashboard appears on Google-visible pages automatically.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = (process.env.SITE_URL || "https://dise.us.mw").replace(/\/+$/, "");
const c = JSON.parse(fs.readFileSync(path.join(ROOT, "content.json"), "utf8"));
const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ct = c.contact || {}, ga = /^G-[A-Z0-9]{4,14}$/.test(c.site?.ga4Id || "") ? c.site.ga4Id : "";
const tel = String(ct.call || "").replace(/\D/g, ""), wa = String(ct.whatsapp || "").replace(/\D/g, "");
const metaOverride = Object.fromEntries((c.seo?.pageMeta || []).map(m => [m.path, m]));
const OG = `${SITE}/assets/og-card.jpg`;
const pages = []; // { path, title, description, lastmod? }

const ORG = { "@type": "EducationalOrganization", "@id": `${SITE}/#org`, name: "DISE Career Institute", alternateName: ["DISE Career Institute Chirawa", "DISE Coaching Chirawa"], url: `${SITE}/`, logo: `${SITE}/assets/favicon-512.png`, telephone: tel ? "+91" + tel.slice(-10) : undefined, email: ct.email || undefined, address: { "@type": "PostalAddress", streetAddress: "Karmasthali, Jangir Colony, Mandrela Bypass", addressLocality: "Chirawa", addressRegion: "Rajasthan", postalCode: "333026", addressCountry: "IN" } };

function layout({ p, title, description, h1, body, ld = [], crumbs = [], type = "website", noindex = false, canonical = "", keywords = "", extraHead = "", extraScript = "" }) {
  const o = metaOverride[p] || {}; title = o.title || title; description = o.description || description;
  const url = `${SITE}${canonical || p}`;
  const bc = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ name: "Home", url: `${SITE}/` }, ...crumbs, { name: h1, url }].map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.name, item: x.url })) };
  const graph = [bc, ...ld].map(x => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, "\\u003c")}</script>`).join("\n  ");
  const html = `<!doctype html>
<html lang="en-IN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="keywords" content="${esc(keywords ? keywords + ", DISE Career Institute Chirawa" : (c.seo?.keywords || ""))}">
  <meta name="robots" content="${noindex ? "noindex, follow" : "index, follow, max-image-preview:large"}">
  <link rel="canonical" href="${url}">
  <meta name="theme-color" content="#101b35">
  <meta name="google-site-verification" content="ynOsUIdy9XIEm0akQg0W4W24MYqOyzDORJKoh_TWdTE" />
  <meta name="msvalidate.01" content="C1332F6BCA913DBC71F48D87C1118E1E" />
  <meta property="og:type" content="${type}">
  <meta property="og:site_name" content="DISE Career Institute">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${OG}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:locale" content="en_IN">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${OG}">
  <link rel="icon" href="/favicon.ico" sizes="48x48">
  <link rel="icon" type="image/png" sizes="192x192" href="/assets/favicon-192.png">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <link rel="stylesheet" href="/style.css">
  <link rel="stylesheet" href="/seo-pages.css">
  ${extraHead}
  ${graph}
  ${ga ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${ga}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${ga}');</script>` : ""}
</head>
<body>
  <header class="site-header">
    <a class="brand" href="/" aria-label="DISE Career Institute home"><img class="brand-logo" src="/assets/dise-institute-logo.jpg" alt="DISE Institute logo" width="44" height="44"><span><strong>DISE</strong><small>CAREER INSTITUTE</small></span></a>
    <button class="menu-toggle" id="menuToggle" aria-label="Open navigation" aria-expanded="false">☰</button>
    <nav id="mainNav" aria-label="Main"><a href="/">Home</a><a href="/classes-1-to-12-chirawa/">Classes</a><a href="/courses/">Courses</a><a href="/online-tests/">Test series</a><a href="/results/">Results</a><a href="/blog/">Blog</a><a href="/admissions/" class="nav-cta">Admissions <span>↗</span></a></nav>
  </header>
  <main class="pg">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a>${crumbs.map(x => ` › <a href="${x.url.replace(SITE, "")}">${esc(x.name)}</a>`).join("")} › <span>${esc(h1)}</span></nav>
    <h1>${esc(h1)}</h1>
    ${body}
  </main>
  <footer><div class="section-wrap footer-inner"><a class="brand footer-brand" href="/"><span class="brand-mark">D</span><span><strong>DISE</strong><small>CAREER INSTITUTE</small></span></a><p>${esc(c.site?.tagline || "")}</p>${tel ? `<a href="tel:+91${tel.slice(-10)}">${esc(ct.call)}</a>` : ""}<span>© <span id="year"></span> DISE Career Institute · Chirawa, Rajasthan</span></div></footer>
  ${extraScript}<script src="/page.js"></script>
</body>
</html>
`;
  const dir = path.join(ROOT, p.replace(/^\/|\/$/g, "")); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "index.html"), html);
  return url;
}
const add = (p, title, description, extra = {}) => { pages.push({ path: p, ...extra }); return { p, title, description }; };
const cta = `<div class="pg-cta"><p><strong>Want to know more?</strong> Call <a href="tel:+91${tel.slice(-10)}">${esc(ct.call)}</a>, message us on <a href="https://wa.me/${wa}">WhatsApp</a> or send an <a href="/admissions/">admission enquiry</a>.</p></div>`;
const addr = `<p class="pg-addr"><strong>Address:</strong> ${esc(ct.address || "Chirawa, Rajasthan")}. <a href="https://www.google.com/maps/search/?api=1&query=DISE+Career+Institute+Chirawa+Rajasthan" rel="noopener">View on Google Maps</a></p>`;
const related = `<h2>Explore more</h2><ul class="pg-links"><li><a href="/online-tests/">Online test series</a></li><li><a href="/classes-1-to-12-chirawa/">Classes 1–12</a></li><li><a href="/class-10-coaching-chirawa/">Class 10 coaching</a></li><li><a href="/class-12-coaching-chirawa/">Class 12 coaching</a></li><li><a href="/maths-coaching-chirawa/">Maths coaching</a></li><li><a href="/science-coaching-chirawa/">Science coaching</a></li><li><a href="/courses/">Courses</a></li><li><a href="/results/">Results</a></li><li><a href="/admissions/">Admissions</a></li></ul>`;
const dtsBlock = () => { const d = c.dts; if (!d?.groups?.length) return ""; return `<h2>DTS Exam 2027 – board-preparation tests for Class 10</h2><p>The DISE Test Series (DTS) runs from ${esc(d.schedule)} with ${d.groups.reduce((n, g) => n + g.tests.length, 0)} tests in Maths and Science. Registration fee: ${esc(d.fee)}.</p>` + d.groups.map(g => `<h3>${esc(g.title)}</h3><div class="pg-table"><table><thead><tr><th>Test</th><th>Date</th><th>Subject</th><th>Syllabus</th></tr></thead><tbody>${g.tests.map(t => `<tr><td>${esc(t.test)}</td><td>${esc(t.date)} (${esc(t.day)})</td><td>${esc(t.subject)}</td><td>${esc(t.syllabus)}</td></tr>`).join("")}</tbody></table></div>`).join(""); };
const crumbsFor = (...x) => x.map(([name, p]) => ({ name, url: SITE + p }));

// ---- landing pages (copy is built from facts already on the website) ----
function landing(slug, { title, description, h1, intro, sections }) {
  const p = `/${slug}/`; const m = add(p, title, description);
  layout({ ...m, h1, body: `<p class="lead">${intro}</p>${sections.join("")}${addr}${cta}${related}`, ld: [{ "@context": "https://schema.org", ...ORG }] });
}
const WHO = "DISE Career Institute is a coaching institute in Chirawa, Jhunjhunu district, Rajasthan, for CBSE and RBSE students from Class 1 to Class 12, with a focus on Mathematics and Science.";
landing("rbse-coaching-chirawa", { title: "RBSE Coaching in Chirawa | DISE Career Institute", description: "RBSE coaching in Chirawa for Class 8 to 12: Maths and Science with regular practice and tests at DISE Career Institute. Enquire for admission.", h1: "RBSE Coaching in Chirawa", intro: `${WHO} Students of the Rajasthan Board (RBSE) can prepare for their school exams with clear concepts, regular practice and tests.`, sections: [
  `<h2>What RBSE students get</h2><ul><li>Concept-first teaching in Mathematics and Science.</li><li>Regular exercises and problem-solving practice.</li><li>The DTS Exam 2027 for Class 10 board preparation (RBSE and CBSE).</li><li>Online practice tests with instant marks and answer review: <a href="/online-test-series/">try the online test series</a>.</li></ul>`, dtsBlock()] });
landing("cbse-coaching-chirawa", { title: "CBSE Coaching in Chirawa | DISE Career Institute", description: "CBSE coaching in Chirawa, Rajasthan: Maths and Science for Classes 6 to 12 with practice tests at DISE Career Institute.", h1: "CBSE Coaching in Chirawa", intro: `${WHO} CBSE students can strengthen fundamentals and practise regularly for school and board examinations.`, sections: [
  `<h2>Preparation for CBSE students</h2><ul><li>Step-by-step Mathematics and Science teaching.</li><li>Practice tests: take a <a href="/online-test-series/">free online mock test</a> and see your marks instantly.</li><li>Foundation courses (VIII–X pre-foundation, XI–XII foundation) – see <a href="/courses/">all courses</a>.</li></ul>`, dtsBlock()] });
landing("class-10-coaching-chirawa", { title: "Class 10 Coaching in Chirawa – Maths & Science | DISE", description: "Class 10 coaching in Chirawa for CBSE and RBSE: Maths and Science, DTS Exam 2027 with 14 board-preparation tests, and online mock tests.", h1: "Class 10 Coaching in Chirawa", intro: `Class 10 is the first board examination. ${WHO} Our Class 10 preparation combines concept teaching, regular practice and the DTS Exam 2027.`, sections: [
  dtsBlock(), `<h2>Practise online</h2><p>Use the <a href="/online-test-series/">Class 10 online mock tests</a> to check your preparation. Results appear instantly with the correct answers explained.</p>`] });
landing("class-12-coaching-chirawa", { title: "Class 12 Coaching in Chirawa | DISE Career Institute", description: "Class 12 coaching in Chirawa, Rajasthan: subject clarity, regular practice and online mock tests at DISE Career Institute.", h1: "Class 12 Coaching in Chirawa", intro: `${WHO} For Classes 11–12 we help students deepen subject knowledge and work towards their academic goals.`, sections: [
  `<h2>Senior secondary preparation</h2><ul><li>Clear explanations and consistent practice.</li><li>XI–XII Foundation, NDA, CUET and other courses – see <a href="/courses/">our courses</a>.</li><li>Practise with the <a href="/online-test-series/">Class 12 online mock tests</a> when they are published.</li></ul>`] });
landing("maths-coaching-chirawa", { title: "Maths Coaching in Chirawa | DISE Career Institute", description: "Mathematics coaching in Chirawa for Classes 1 to 12: build logical thinking and step-by-step problem-solving at DISE Career Institute.", h1: "Maths Coaching in Chirawa", intro: `${esc(c.subjects?.[0]?.text || "Build logical thinking, numerical confidence and step-by-step problem-solving skills.")} ${WHO}`, sections: [`<h2>How we teach Mathematics</h2><ul><li>Understand the idea first, then practise.</li><li>Regular exercises and worked examples.</li><li>Topic-wise tests, including DTS-01, DTS-03 and DTS-05 for Class 10 – see the <a href="/class-10-coaching-chirawa/">Class 10 schedule</a>.</li></ul>`] });
landing("science-coaching-chirawa", { title: "Science Coaching in Chirawa | DISE Career Institute", description: "Science coaching in Chirawa for Classes 1 to 12: Physics, Chemistry and Biology concepts explained clearly at DISE Career Institute.", h1: "Science Coaching in Chirawa", intro: `${esc(c.subjects?.[1]?.text || "Understand scientific ideas through clear explanations.")} ${WHO}`, sections: [`<h2>How we teach Science</h2><ul><li>Clear explanations of concepts with practical examples.</li><li>Chapter-wise practice and revision.</li><li>Topic-wise tests such as DTS-02 (Complete Physics) and DTS-04 (Complete Chemistry) – see the <a href="/class-10-coaching-chirawa/">Class 10 schedule</a>.</li></ul>`] });
landing("classes-1-to-12-chirawa", { title: "Classes 1 to 12 Coaching in Chirawa | DISE Career Institute", description: "Coaching for Classes 1–12 in Chirawa, Rajasthan: foundation, middle school, secondary and senior secondary at DISE Career Institute.", h1: "Coaching for Classes 1 to 12 in Chirawa", intro: WHO, sections: [`<h2>Classes we teach</h2>`, `<div class="pg-cards">${(c.classes || []).map(x => `<div><small>${esc(x.tag)}</small><h3>${esc(x.title)}</h3><p>${esc(x.text)}</p></div>`).join("")}</div>`, `<h2>Subjects</h2><div class="pg-cards">${(c.subjects || []).map(x => `<div><small>${esc(x.label)}</small><h3>${esc(x.title)}</h3><p>${esc(x.text)}</p></div>`).join("")}</div>`] });

// ---- courses (Course structured data only for courses that are listed on the site) ----
{
  const p = "/courses/", m = add(p, "Courses at DISE Career Institute, Chirawa", "Courses at DISE Career Institute, Chirawa: NDA, CUET, NESJS, STSE, Olympiads, XI–XII Foundation and VIII–X Pre-Foundation.");
  const list = c.courses || [];
  layout({ ...m, h1: "Our courses", body: `<p class="lead">${WHO}</p><div class="pg-cards">${list.map(x => `<div><h3>${esc(x.name)}</h3><p>${esc(x.description || "Enquire for batch details and fees.")}</p>${x.duration ? `<p><strong>Duration:</strong> ${esc(x.duration)}</p>` : ""}${x.fee ? `<p><strong>Fee:</strong> ${esc(x.fee)}</p>` : ""}</div>`).join("")}</div>${cta}${related}`,
    ld: list.map(x => ({ "@context": "https://schema.org", "@type": "Course", name: x.name, description: x.description || `${x.name} course at DISE Career Institute, Chirawa.`, provider: { "@type": "EducationalOrganization", name: "DISE Career Institute", sameAs: `${SITE}/` } })) });
}
// ---- results (only what is already published on the home page) ----
{
  const p = "/results/", m = add(p, "Student Results & Toppers | DISE Career Institute, Chirawa", "Meet the DISE Career Institute toppers from Chirawa: Class 10 RBSE results in Mathematics and Science.");
  const tp = c.toppers || [];
  layout({ ...m, h1: "Student results", body: `<p class="lead">Congratulations to our students. These results were shared by the institute.</p><div class="pg-cards">${tp.map(t => `<div>${t.photo ? `<img src="/${esc(t.photo)}" alt="${esc(t.name)}, ${esc(t.board)} ${esc(t.subject)} topper" width="120" height="120" loading="lazy" class="pg-photo">` : ""}<h3>${esc(t.name)}</h3><p>${esc(t.subject)} · ${esc(t.board)}</p><p><strong>${esc(t.score)}</strong> · ${esc(t.percent)}</p></div>`).join("")}</div>${cta}${related}` });
}
// ---- admissions ----
{
  const p = "/admissions/", m = add(p, "Admissions Enquiry | DISE Career Institute, Chirawa", "Send an admission enquiry to DISE Career Institute, Chirawa for Classes 1–12. We will contact you with batch and fee details.");
  const opts = ["Class 1–5", "Class 6–8", "Class 9", "Class 10", "Class 11", "Class 12"].map(x => `<option>${x}</option>`).join("");
  layout({ ...m, h1: "Admission enquiry", body: `<p class="lead">${WHO} Fill in the form and our team will get back to you. You can also call <a href="tel:+91${tel.slice(-10)}">${esc(ct.call)}</a> or message us on <a href="https://wa.me/${wa}">WhatsApp</a>.</p>
<form class="pg-form" id="enqForm"><label for="n">Student / Parent name</label><input id="n" name="name" required maxlength="60"><label for="p">Mobile number</label><input id="p" name="phone" type="tel" inputmode="numeric" required maxlength="14"><label for="c">Class</label><select id="c" name="class" required><option value="">Select class</option>${opts}</select><label for="s">Subject</label><select id="s" name="subject" required><option value="">Select subject</option><option>Mathematics</option><option>Science</option><option>Mathematics and Science</option></select><input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><button class="button button-primary" type="submit">Send enquiry</button><p id="enqMsg" role="status"></p></form>${addr}${related}`,
    extraScript: `<script>document.getElementById("enqForm").addEventListener("submit",async e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target)),m=document.getElementById("enqMsg");m.textContent="Sending…";try{const r=await fetch("/api/exam?action=enquiry",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(f)});const d=await r.json();if(!r.ok)throw new Error(d.error);m.textContent="Thank you! Our team will contact you soon.";e.target.reset()}catch(x){m.textContent=(x.message||"Could not send.")+" Please call or WhatsApp us."}});</script>` });
}
// ---- online test series (the app) ----
{
  const p = "/online-test-series/", m = add(p, "Online Test Series – Class 10 & 12 Mock Tests | DISE Career Institute", "Free online mock tests for CBSE and RBSE students: choose class, board and subject, take a timed MCQ test and get instant marks, answers and a PDF marksheet.");
  layout({ ...m, h1: "Online test series", canonical: "/online-tests/", extraHead: `<link rel="stylesheet" href="/exam.css">`,
    body: `<p class="lead">Practise with timed multiple-choice tests for CBSE and RBSE students. Choose your class, board and subject, take the test, and see your marks and the correct answers instantly. Class 10 and Class 12 tests come first, more classes are added over time.</p>
<div class="ex-wrap-in"><div id="examApp"><noscript>Please enable JavaScript to take the online tests.</noscript></div></div>
<h2>How it works</h2><ol><li>Pick a test and enter your name and mobile number.</li><li>Answer within the time limit. You can move between questions and mark questions for review.</li><li>The test submits itself when time is up. Marks are calculated on our server.</li><li>Review correct answers and download a PDF marksheet.</li></ol>${cta}${related}`,
    extraScript: `<script src="/exam.js"></script>`, ld: [{ "@context": "https://schema.org", ...ORG }] });
}
pages.splice(pages.findIndex(x => x.path === "/online-test-series/"), 1); // its canonical is /online-tests/
// ---- RBSE Class 10 online tests: hub + one page per test (clean URLs) ----
const PDF = "/assets/RBSE_Class_10_Maths_Science_100_MCQ_Practice_Set.pdf";
const pdfBlock = `<h2>Question bank PDF</h2><p>Download all 100 MCQs (50 Maths + 50 Science) with the answer key and explanations, or open the PDF in your browser. It works on mobile and desktop.</p><div class="ex-pdf"><a class="ex-btn" href="${PDF}" download="RBSE_Class_10_Maths_Science_100_MCQ_Practice_Set.pdf">Download Question Bank</a><a class="ex-btn ghost" href="${PDF}" target="_blank" rel="noopener">View PDF</a></div><p class="pg-note">These are practice questions aligned to common RBSE/NCERT Class 10 topics. They are not presented as verified previous-year questions.</p>`;
const testFacts = `<ul><li>50 multiple-choice questions, 4 options each, 1 mark per question (50 marks)</li><li>60 minutes, with a countdown timer and automatic submission</li><li>No negative marking</li><li>Instant result with pass/fail, correct and wrong answers, time taken and a full answer review</li></ul>`;
const testLinks = `<div class="pg-cards"><div><small>RBSE · Class 10</small><h3>Mathematics</h3><p>50 MCQ practice test · 50 marks · 60 minutes</p><p><a href="/online-tests/rbse-class-10-maths/">Take the Maths test →</a></p></div><div><small>RBSE · Class 10</small><h3>Science</h3><p>50 MCQ practice test · 50 marks · 60 minutes</p><p><a href="/online-tests/rbse-class-10-science/">Take the Science test →</a></p></div></div>`;
const appBox = slug => `<div class="ex-wrap-in"><div id="examApp"${slug ? ` data-slug="${slug}"` : ""}><noscript>Please enable JavaScript to take the online tests.</noscript></div></div>`;
const examHead = `<link rel="stylesheet" href="/exam.css">`, examJs = `<script src="/exam.js"></script>`;
{
  const p = "/online-tests/", m = add(p, "Rajasthan Board Class 10 Test Series | RBSE Class 10 MCQ Practice – DISE", "Free RBSE Class 10 Maths and Science online tests: 50 MCQs each, 60-minute timer, instant result and answer review. Download the 100-MCQ question bank PDF.");
  layout({ ...m, keywords: "Rajasthan Board Class 10 Test Series, RBSE Class 10 MCQ Practice, RBSE Class 10 Maths Online Test, RBSE Class 10 Science Online Test, Class 10 MCQ question bank PDF", h1: "Rajasthan Board Class 10 Test Series", extraHead: examHead, extraScript: examJs, ld: [{ "@context": "https://schema.org", ...ORG }],
    body: `<p class="lead">Practise for the RBSE Class 10 board exam with timed MCQ tests in Mathematics and Science from DISE Career Institute, Chirawa. Each test has 50 questions and a 60-minute timer.</p>${testLinks}${testFacts}<h2>All published tests</h2>${appBox("")}${pdfBlock}<h2>RBSE Class 10 MCQ practice</h2><p>Attempt the tests as many times as you like. After submitting you see which answers were right, which were wrong and the explanation for each question. For regular classes in Chirawa see <a href="/class-10-coaching-chirawa/">Class 10 coaching</a>.</p>${cta}${related}` });
}
for (const [slug, subj, title, h1, desc] of [
  ["rbse-class-10-maths", "Mathematics", "RBSE Class 10 Maths Online Test | 50 MCQ Practice – DISE Career Institute", "RBSE Class 10 Maths Online Test", "Take the RBSE Class 10 Maths online test: 50 MCQs, 60 minutes, instant result with answers and explanations. Free practice from DISE Career Institute, Chirawa."],
  ["rbse-class-10-science", "Science", "RBSE Class 10 Science Online Test | 50 MCQ Practice – DISE Career Institute", "RBSE Class 10 Science Online Test", "Take the RBSE Class 10 Science online test: 50 MCQs on Physics, Chemistry and Biology, 60 minutes, instant result and answer review. Free practice from DISE."]]) {
  const p = `/online-tests/${slug}/`, m = add(p, title, desc), other = slug.endsWith("maths") ? "science" : "maths";
  layout({ ...m, keywords: `RBSE Class 10 ${slug.endsWith("maths") ? "Maths" : "Science"} Online Test, RBSE Class 10 ${slug.endsWith("maths") ? "Maths" : "Science"} MCQ, RBSE Class 10 ${slug.endsWith("maths") ? "Maths" : "Science"} 50 MCQ practice, Rajasthan Board Class 10 ${slug.endsWith("maths") ? "Maths" : "Science"} test`, h1, extraHead: examHead, extraScript: examJs, crumbs: crumbsFor(["Online tests", "/online-tests/"]), ld: [{ "@context": "https://schema.org", ...ORG }],
    body: `<p class="lead">Practise ${subj} for the Rajasthan Board (RBSE) Class 10 exam. Start the test below, enter your name and mobile number, and finish within 60 minutes.</p>${testFacts}${appBox(slug)}${pdfBlock}<h2>More tests</h2><ul class="pg-links"><li><a href="/online-tests/rbse-class-10-${other}/">RBSE Class 10 ${other === "maths" ? "Maths" : "Science"} online test</a></li><li><a href="/online-tests/">Rajasthan Board Class 10 test series</a></li></ul>${cta}${related}` });
}
// ---- blog (articles published from the dashboard) ----
const arts = (c.articles || []).filter(a => a.published && a.slug && a.title && a.body).sort((a, b) => String(b.date).localeCompare(String(a.date)));
const bodyHtml = t => String(t).split(/\n{2,}/).map(b => b.trim()).filter(Boolean).map(b => /^##\s+/.test(b) ? `<h2>${esc(b.replace(/^##\s+/, ""))}</h2>` : `<p>${esc(b).replace(/\n/g, "<br>")}</p>`).join("\n");
for (const a of arts) {
  const p = `/blog/${a.slug}/`, m = add(p, `${a.title} | DISE Career Institute`, a.description || a.title, { lastmod: a.date });
  layout({ ...m, h1: a.title, type: "article", crumbs: crumbsFor(["Blog", "/blog/"]), body: `<p class="pg-date"><time datetime="${esc(a.date)}">${esc(a.date)}</time> · DISE Career Institute</p>${bodyHtml(a.body)}${cta}${related}`,
    ld: [{ "@context": "https://schema.org", "@type": "Article", headline: a.title, description: a.description || a.title, datePublished: a.date, dateModified: a.date, image: OG, mainEntityOfPage: `${SITE}${p}`, author: { "@type": "Organization", name: "DISE Career Institute", url: `${SITE}/` }, publisher: { "@type": "Organization", name: "DISE Career Institute", logo: { "@type": "ImageObject", url: `${SITE}/assets/favicon-512.png` } } }] });
}
{
  const p = "/blog/", m = add(p, "Study Tips & Education Blog | DISE Career Institute, Chirawa", "Educational articles and study tips for CBSE and RBSE students from DISE Career Institute, Chirawa.");
  layout({ ...m, h1: "Blog", body: arts.length ? `<ul class="pg-posts">${arts.map(a => `<li><a href="/blog/${a.slug}/"><strong>${esc(a.title)}</strong></a><br><span>${esc(a.date)} · ${esc(a.description || "")}</span></li>`).join("")}</ul>` : `<p class="lead">Articles are coming soon.</p>${related}`, noindex: !arts.length });
}
if (!arts.length) pages.splice(pages.findIndex(x => x.path === "/blog/"), 1); // an empty blog page is not listed in the sitemap

// remove article folders that no longer exist
const blogDir = path.join(ROOT, "blog");
if (fs.existsSync(blogDir)) for (const d of fs.readdirSync(blogDir)) { const full = path.join(blogDir, d); if (fs.statSync(full).isDirectory() && !arts.some(a => a.slug === d)) fs.rmSync(full, { recursive: true }); }

// ---- sitemap.xml: only pages that exist ----
const today = new Date().toISOString().slice(0, 10);
const urls = [{ path: "/", lastmod: today, priority: "1.0" }, ...pages.map(x => ({ ...x, priority: x.path.startsWith("/blog/") && x.path !== "/blog/" ? "0.6" : "0.8" }))];
fs.writeFileSync(path.join(ROOT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${SITE}${u.path}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}<priority>${u.priority}</priority></url>`).join("\n")}\n</urlset>\n`);
console.log(`SEO build: ${pages.length} pages + home → sitemap.xml`);
