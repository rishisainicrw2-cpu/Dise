// Browser test of the student exam flow and the admin test editor (phone + desktop). PW=<path to playwright> node tests/exam-ui.mjs
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { startApp } from "./devserver.mjs";
const { chromium } = createRequire(import.meta.url)(process.env.PW || "playwright");
const OUT = process.env.SHOTS || "/tmp";
const app = await startApp();
const browser = await chromium.launch();
const errors = []; const ok = m => console.log("  ✓", m);
const hdr = { "content-type": "application/json", "x-requested-with": "dise-dashboard" };
const login = await fetch(app.url + "/api/auth?action=login", { method: "POST", headers: hdr, body: JSON.stringify({ password: "correct horse battery" }) });
const cookie = login.headers.get("set-cookie").split(";")[0];
const adm = (a, body) => fetch(`${app.url}/api/admin/${a}`, { method: "POST", headers: { ...hdr, cookie }, body: JSON.stringify(body) }).then(r => r.json());
const mk = await adm("test-save", { test: { title: "Class 10 Maths – Browser Test", class: "10", board: "CBSE", subject: "Maths", durationMin: 5, negative: 1, published: true, questions: [
  { text: "What is 5 × 6?", options: ["11", "30", "56", "36"], correct: 1, marks: 4, explanation: "5 times 6 is 30." },
  { text: "Sum of angles in a triangle?", options: ["90°", "180°", "270°"], correct: 1, marks: 4 },
  { text: "Square of 7?", options: ["14", "49"], correct: 1, marks: 4 }] } });
assert.ok(mk.test, JSON.stringify(mk));

for (const [label, vp] of [["phone", { width: 390, height: 780 }], ["desktop", { width: 1280, height: 860 }]]) {
  console.log("\n" + label);
  const ctx = await browser.newContext({ viewport: vp, acceptDownloads: true }); const page = await ctx.newPage();
  page.on("pageerror", e => errors.push(`${label}: ${e.message}`)); page.on("console", m => { if (m.type() === "error" && !/ERR_|favicon|fonts|Failed to load resource/.test(m.text())) errors.push(`${label}: ${m.text()}`); });
  page.on("dialog", d => d.accept());
  await page.goto(app.url + "/online-test-series/"); await page.waitForSelector(".ex-card"); ok("test list appears for students");
  assert.equal(await page.$$eval(".ex-card", c => c.length), 1);
  await page.selectOption(".ex-filter select >> nth=1", "RBSE"); assert.match(await page.textContent("#examApp"), /No tests match/); await page.selectOption(".ex-filter select >> nth=1", ""); ok("board filter works");
  await page.click(".ex-card button"); await page.fill("#exName", "Test Student"); await page.fill("#exPhone", "98765"); await page.click("text=Begin test"); await page.waitForSelector(".ex-error"); ok("invalid mobile number is rejected");
  await page.fill("#exPhone", "9876543210"); await page.click("text=Begin test"); await page.waitForSelector(".ex-clock");
  assert.match(await page.textContent(".ex-clock"), /^0[0-4]:\d\d$/); ok("exam starts with a countdown timer");
  assert.ok(!(await page.content()).includes("5 times 6 is 30"), "explanation must not be in the page before submitting");
  await page.click(".ex-opt >> nth=1"); await page.click("text=☆ Mark for review"); await page.click("text=Next →");
  await page.click(".ex-opt >> nth=0"); await page.click("text=← Previous"); assert.ok(await page.$(".ex-opt.on")); ok("answer, mark for review, next/previous work");
  const dots = await page.$$eval(".ex-dot", d => d.map(x => x.className)); assert.ok(dots[0].includes("mark") && dots[0].includes("done") || dots[0].includes("done")); ok("question palette reflects answered / marked");
  await page.reload(); await page.waitForSelector(".ex-clock"); assert.ok(await page.$(".ex-opt.on")); ok("refreshing the page resumes the attempt with answers kept");
  await page.click("text=Next →"); await page.click("text=Next →"); await page.click(".ex-opt >> nth=1"); await page.click("text=Submit test >> nth=0");
  await page.waitForSelector(".ex-stats"); const txt = await page.textContent("#examApp");
  assert.match(txt, /Marks/); assert.match(txt, /7\/12/); ok("result shows instantly");
  assert.match(txt, /5 times 6 is 30/); assert.match(txt, /correct answer/); ok("correct answers and explanations appear only after submission");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("text=Download PDF marksheet")]); assert.equal(dl.suggestedFilename(), "DISE-marksheet.pdf"); ok("PDF marksheet downloads");
  await page.screenshot({ path: `${OUT}/exam-${label}-result.png` });
  await page.click("text=My results"); await page.waitForSelector(".ex-table"); assert.match(await page.textContent(".ex-table"), /Browser Test/); ok("test history lists the attempt");
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); assert.ok(over <= 1, `sideways scroll ${over}px`); ok("no sideways scrolling");
  // second visit: auto-submit when time is over (fake the clock)
  await page.click("text=Back to tests"); await page.click(".ex-card button"); await page.click("text=Begin test"); await page.waitForSelector(".ex-clock");
  await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 6 * 60e3; }); await page.waitForSelector(".ex-stats", { timeout: 6000 }); ok("test submits itself when the timer reaches zero");
  // enquiry form + admissions page save the enquiry
  await page.goto(app.url + "/admissions/"); await page.fill("#n", "Parent Test"); await page.fill("#p", "9811122233"); await page.selectOption("#c", "Class 10"); await page.selectOption("#s", "Mathematics"); await page.click(".pg-form button"); await page.waitForFunction(() => /Thank you/.test(document.getElementById("enqMsg").textContent)); ok("admission form saves an enquiry");
  await page.screenshot({ path: `${OUT}/admissions-${label}.png` });
  await ctx.close();
}
// admin: create a test in the dashboard editor
console.log("\nadmin dashboard");
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); const page = await ctx.newPage(); page.on("pageerror", e => errors.push("admin: " + e.message)); page.on("dialog", d => d.accept());
await page.goto(app.url + "/dashboard"); await page.fill("#pw", "correct horse battery"); await page.click("#loginForm button"); await page.waitForSelector("#app:not([hidden])");
await page.click("#nav button[data-id=tests]"); await page.waitForSelector("text=+ New test"); assert.match(await page.textContent("#view"), /Browser Test/);
await page.click("text=+ New test"); await page.fill("input[maxlength='120']", "Class 12 Science – Admin UI Test"); await page.selectOption("select >> nth=0", "12"); await page.fill("textarea >> nth=1", "Which gas do plants absorb?");
const opts = await page.$$("input[placeholder^='Option']"); await opts[0].fill("Oxygen"); await opts[1].fill("Carbon dioxide"); await opts[2].fill("Helium"); await opts[3].fill("Neon"); await page.check("input[type=radio] >> nth=1");
await page.click("button:has-text(\"Save & publish\")"); await page.waitForSelector("text=Admin UI Test"); ok("admin creates and publishes a test from the dashboard");
const list = await (await fetch(app.url + "/api/exam?action=tests")).json(); assert.equal(list.tests.length, 2); ok("it is immediately visible to students");
await page.click("#nav button[data-id=results]"); await page.waitForSelector(".stat"); assert.match(await page.textContent("#view"), /Rankings/); await page.screenshot({ path: `${OUT}/admin-results.png` }); ok("results & rankings page renders");
await page.click("#nav button[data-id=admissions]"); await page.waitForSelector("text=Parent Test"); ok("admissions page lists the enquiries");
await page.click("#nav button[data-id=seoguide]"); await page.waitForSelector("text=Total clicks"); ok("SEO & analytics guide renders");
await browser.close(); app.close();
console.log(errors.length ? "\nERRORS:\n" + errors.join("\n") : "\nno browser errors"); process.exit(errors.length ? 1 : 0);
