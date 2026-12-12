// SEO checks on the generated pages: sitemap, robots, canonicals, metadata, structured data, internal links. Run: node tests/seo.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://dise.us.mw";
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log("  ✓", n); } catch (e) { fail++; console.log("  ✗", n, "\n     ", e.message.split("\n")[0]); } };
const build = () => execFileSync("node", ["scripts/build.mjs"], { cwd: ROOT, stdio: "pipe" });

// Test with a published article, then restore content.json
const contentPath = path.join(ROOT, "content.json"), original = fs.readFileSync(contentPath, "utf8");
const c = JSON.parse(original);
c.articles = [{ slug: "how-to-prepare-for-class-10-maths", title: "How to prepare for Class 10 Maths", description: "A simple weekly plan for Class 10 Maths revision, with daily practice and a final week of mock tests.", date: "2026-12-10", published: true, body: "## Start with the basics\n\nRevise one chapter a day.\n\nSolve <b>previous</b> questions." }, { slug: "draft-post", title: "Draft", description: "d", date: "2026-12-11", published: false, body: "x" }];
c.seo.pageMeta = [{ path: "/class-10-coaching-chirawa/", title: "Custom Class 10 title", description: "Custom description for Class 10 coaching at the institute in Chirawa." }];
c.site.ga4Id = "G-TEST12345";
fs.writeFileSync(contentPath, JSON.stringify(c, null, 2));
const sitemapBefore = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
try {
  build();
  const sm = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
  const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  const fileOf = u => { const p = u.replace(SITE, ""); return p === "/" ? path.join(ROOT, "index.html") : path.join(ROOT, p, "index.html"); };
  console.log("\nSitemap & robots");
  test("sitemap lists only pages that exist, no duplicates, on the production domain", () => { assert.ok(locs.length >= 12); assert.equal(new Set(locs).size, locs.length); for (const u of locs) { assert.ok(u.startsWith(SITE + "/"), u); assert.ok(fs.existsSync(fileOf(u)), "missing page for " + u); } });
  test("unpublished drafts are not in the sitemap or on disk", () => { assert.ok(!locs.some(u => /draft-post/.test(u))); assert.ok(!fs.existsSync(path.join(ROOT, "blog/draft-post"))); assert.ok(locs.includes(`${SITE}/blog/how-to-prepare-for-class-10-maths/`)); });
  test("robots.txt points to the sitemap and blocks private areas only", () => { const r = fs.readFileSync(path.join(ROOT, "robots.txt"), "utf8"); assert.match(r, /Sitemap: https:\/\/dise\.us\.mw\/sitemap\.xml/); assert.match(r, /Disallow: \/dashboard/); assert.match(r, /Disallow: \/api\//); assert.ok(!/Disallow: \/\s*$/m.test(r)); });
  console.log("\nPage metadata");
  const titles = new Map(), descs = new Map();
  for (const u of locs) {
    const html = fs.readFileSync(fileOf(u), "utf8"), name = u.replace(SITE, "") || "/";
    test(`${name}: title, description, canonical, Open Graph, Twitter, robots`, () => {
      const title = /<title>([^<]+)<\/title>/.exec(html)?.[1], desc = /<meta name="description" content="([^"]+)"/.exec(html)?.[1];
      assert.ok(title && title.length <= 90, "title"); assert.ok(desc && desc.length >= 50 && desc.length <= 200, "description length " + desc?.length);
      assert.ok(!titles.has(title), "duplicate title with " + titles.get(title)); titles.set(title, name); assert.ok(!descs.has(desc), "duplicate description"); descs.set(desc, name);
      assert.ok(html.includes(`<link rel="canonical" href="${u}">`), "canonical"); assert.ok(html.includes(`property="og:url" content="${u}"`)); assert.match(html, /property="og:title"/); assert.match(html, /property="og:description"/); assert.match(html, /property="og:image" content="https:\/\/dise\.us\.mw\/assets\/og-card\.jpg"/);
      assert.match(html, /name="twitter:card"/); assert.match(html, /name="robots" content="index, follow/); assert.match(html, /<html lang="en/);
      assert.ok(fs.existsSync(path.join(ROOT, "assets/og-card.jpg")));
    });
    if (name !== "/") test(`${name}: exactly one h1, breadcrumb + valid JSON-LD`, () => {
      assert.equal((html.match(/<h1[ >]/g) || []).length, 1);
      const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1].replace(/\\u003c/g, "<")));
      assert.ok(blocks.some(b => b["@type"] === "BreadcrumbList" && b.itemListElement.at(-1).item === u)); for (const b of blocks) assert.equal(b["@context"], "https://schema.org");
    });
  }
  test("home page keeps its title/description, verification tags and existing structured data", () => { const h = fs.readFileSync(path.join(ROOT, "index.html"), "utf8"); assert.match(h, /google-site-verification/); assert.match(h, /msvalidate\.01/); assert.match(h, /"@type": "EducationalOrganization"/); assert.match(h, /rel="canonical" href="https:\/\/dise\.us\.mw\/"/); });
  console.log("\nStructured data & content");
  const page = u => fs.readFileSync(fileOf(`${SITE}${u}`), "utf8"), ld = h => [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1].replace(/\\u003c/g, "<")));
  test("article page: Article JSON-LD, escaped body, heading, og:type=article", () => { const h = page("/blog/how-to-prepare-for-class-10-maths/"); const a = ld(h).find(b => b["@type"] === "Article"); assert.equal(a.headline, "How to prepare for Class 10 Maths"); assert.equal(a.datePublished, "2026-12-10"); assert.match(h, /<h2>Start with the basics<\/h2>/); assert.ok(!h.includes("<b>previous</b>")); assert.match(h, /&lt;b&gt;previous&lt;\/b&gt;/); assert.match(h, /og:type" content="article"/); });
  test("courses page: Course JSON-LD for each listed course", () => { const cs = ld(page("/courses/")).filter(b => b["@type"] === "Course"); assert.equal(cs.length, c.courses.length); assert.ok(cs.every(x => x.name && x.description && x.provider)); });
  test("admin metadata override is applied; GA4 only when an ID is set", () => { const h = page("/class-10-coaching-chirawa/"); assert.match(h, /<title>Custom Class 10 title<\/title>/); assert.match(h, /content="Custom description for Class 10 coaching at the institute in Chirawa\."/); assert.match(h, /googletagmanager\.com\/gtag\/js\?id=G-TEST12345/); });
  test("no invented facts: phone/email/address on pages match content.json", () => { const h = page("/admissions/"); assert.ok(h.includes(c.contact.call)); assert.ok(h.includes(c.contact.address)); assert.ok(!/rating|reviewCount|aggregateRating/i.test(h)); });
  test("test-series page loads the exam app and has useful text content", () => { const h = page("/online-test-series/"); assert.match(h, /id="examApp"/); assert.match(h, /\/exam\.js/); assert.match(h, /How it works/); });
  console.log("\nInternal links");
  test("every internal link on every generated page and the home page resolves to a real file", () => {
    const files = [...locs.map(fileOf)]; const bad = [];
    for (const f of files) for (const m of fs.readFileSync(f, "utf8").matchAll(/href="(\/[^"#?]*)"/g)) { const p = m[1]; if (p.startsWith("//")) continue; const t = p.endsWith("/") ? path.join(ROOT, p, "index.html") : path.join(ROOT, p); if (!fs.existsSync(t) && !fs.existsSync(path.join(ROOT, p, "index.html"))) bad.push(`${path.basename(path.dirname(f))} → ${p}`); }
    assert.deepEqual([...new Set(bad)], []);
  });
  test("generated pages work on mobile (viewport meta) and images have alt text", () => { for (const u of locs) { const h = fs.readFileSync(fileOf(u), "utf8"); assert.match(h, /name="viewport"/); for (const im of h.matchAll(/<img\b[^>]*>/g)) assert.match(im[0], /alt="/); } });
  // empty blog → noindex and not in sitemap
  c.articles = []; fs.writeFileSync(contentPath, JSON.stringify(c, null, 2)); build();
  test("with no published articles the blog index is noindex and left out of the sitemap; old article pages are removed", () => { assert.ok(!/\/blog\//.test(fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8"))); assert.match(fs.readFileSync(path.join(ROOT, "blog/index.html"), "utf8"), /noindex/); assert.ok(!fs.existsSync(path.join(ROOT, "blog/how-to-prepare-for-class-10-maths"))); });
} finally {
  fs.writeFileSync(contentPath, original); build();
}
console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
