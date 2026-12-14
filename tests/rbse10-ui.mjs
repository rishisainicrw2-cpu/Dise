// Browser test of the RBSE Class 10 test pages (phone + desktop). PW=playwright node tests/rbse10-ui.mjs
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { startApp } from "./devserver.mjs";
const { chromium } = createRequire(import.meta.url)(process.env.PW || "playwright");
const app = await startApp(); delete process.env.DISE_NO_SEED;
const browser = await chromium.launch(); const errors = []; const ok = m => console.log("  ✓", m);
for (const [label, vp] of [["phone", { width: 390, height: 780 }], ["desktop", { width: 1280, height: 860 }]]) {
  console.log("\n" + label);
  const ctx = await browser.newContext({ viewport: vp, acceptDownloads: true }); const page = await ctx.newPage();
  page.on("pageerror", e => errors.push(`${label}: ${e.message}`)); page.on("console", m => { if (m.type() === "error" && !/ERR_|favicon|fonts|Failed to load resource/.test(m.text())) errors.push(`${label}: ${m.text()}`); }); page.on("dialog", d => d.accept());
  await page.goto(app.url + "/online-tests/"); await page.waitForSelector(".ex-card"); assert.equal(await page.$$eval(".ex-card", c => c.length), 2); ok("hub lists both tests");
  const pdfHref = await page.getAttribute("a:has-text('Download Question Bank')", "href"); const pr = await fetch(app.url + pdfHref); assert.equal(pr.status, 200); assert.equal((await pr.arrayBuffer()).byteLength, 51396); ok("PDF link returns the file");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("a:has-text('Download Question Bank')")]); assert.match(dl.suggestedFilename(), /RBSE_Class_10_Maths_Science_100_MCQ_Practice_Set\.pdf/); ok("Download Question Bank downloads the PDF");
  assert.equal(await page.getAttribute("a:has-text('View PDF')", "target"), "_blank"); ok("View PDF opens in a new tab");
  await page.goto(app.url + "/online-tests/rbse-class-10-maths/"); await page.waitForSelector(".ex-card"); assert.equal(await page.$$eval(".ex-card", c => c.length), 1); assert.match(await page.textContent(".ex-card"), /Mathematics/); assert.match(await page.textContent(".ex-card"), /50 questions · 50 marks · 60 min/); ok("Maths page shows only the Maths test (50 Q · 50 marks · 60 min)");
  await page.click(".ex-card button"); await page.fill("#exName", "Ravi Kumar"); await page.fill("#exPhone", "9876543210"); await page.click("text=Begin test"); await page.waitForSelector(".ex-clock");
  assert.match(await page.textContent(".ex-clock"), /^(59|60):\d\d$/); assert.equal(await page.$$eval(".ex-dot", d => d.length), 50); ok("60:00 timer, 50 numbered question buttons, one question at a time");
  assert.equal(await page.$$eval(".ex-opt", o => o.length), 4); assert.match(await page.textContent("#examApp"), /Question 1 of 50/);
  await page.click(".ex-opt >> nth=1"); await page.click("text=Next →"); await page.click(".ex-opt >> nth=2"); assert.ok((await page.$$eval(".ex-dot.done", d => d.length)) === 2); ok("answer + next, attempted indicators");
  await page.reload(); await page.waitForSelector(".ex-clock"); assert.equal(await page.$$eval(".ex-dot.done", d => d.length), 2); ok("refresh keeps progress and timer");
  await page.click(".ex-side >> text=Submit test"); await page.waitForSelector(".ex-stats"); const txt = await page.textContent("#examApp");
  assert.match(txt, /FAIL/); assert.match(txt, /pass mark 16\.5 of 50 \(33%\)/); assert.match(txt, /Total questions/); assert.match(txt, /Attempted/); assert.match(txt, /Time taken/); assert.match(txt, /Practice question/); assert.ok(!/Verified PYQ/.test(txt)); ok("result: FAIL badge, pass mark, totals, attempted, time taken, review labelled Practice");
  assert.equal(await page.$$eval(".ex-review", r => r.length), 50); ok("full 50-question answer review");
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); assert.ok(over <= 1, "sideways scroll " + over); ok("no sideways scrolling");
  await page.goto(app.url + "/online-tests/rbse-class-10-science/"); await page.waitForSelector(".ex-card"); await page.click(".ex-card button"); await page.click("text=Begin test"); await page.waitForSelector(".ex-clock");
  await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 61 * 60e3; }); await page.waitForSelector(".ex-stats", { timeout: 6000 }); ok("Science test auto-submits when the 60 minutes end");
  await page.screenshot({ path: `/tmp/rbse-${label}.png` }); await ctx.close();
}
await browser.close(); assert.deepEqual(errors, []); console.log("\nno browser errors"); process.exit(0);
