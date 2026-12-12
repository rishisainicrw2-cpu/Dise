// Browser test of the dashboard (desktop + phone). Needs Playwright: PW=<path to playwright> node tests/ui.mjs
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
import { startApp } from "./devserver.mjs";
const { chromium } = createRequire(import.meta.url)(process.env.PW || "playwright");
const OUT = process.env.SHOTS || "/tmp";
process.env.DEPLOY_POLL_MS = "50";
const app = await startApp(); app.gh.state.autoReady = true;
const browser = await chromium.launch();
const errors = [];
let n = 0; const ok = m => console.log("  ✓", m);

for (const [label, vp] of [["desktop", { width: 1280, height: 860 }], ["phone", { width: 390, height: 780 }]]) {
  console.log("\n" + label);
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, colorScheme: "dark" });
  const page = await ctx.newPage();
  page.on("pageerror", e => errors.push(`${label}: ${e.message}`));
  page.on("console", m => { if (m.type() === "error" && !/ERR_|favicon/.test(m.text())) errors.push(`${label}: ${m.text()}`); });
  page.on("dialog", d => d.accept());
  await page.goto(app.url + "/dashboard");
  await page.waitForSelector("#loginForm:not([hidden]), #login:not([hidden])");
  await page.fill("#pw", "wrong"); await page.click("#loginForm button"); await page.waitForFunction(() => document.getElementById("loginErr").textContent.length > 0); ok("wrong password shows an error");
  await page.fill("#pw", "correct horse battery"); await page.click("#loginForm button");
  await page.waitForSelector("#app:not([hidden])"); ok("login works");
  await page.waitForSelector(".stat"); await page.screenshot({ path: `${OUT}/dash-${label}-overview.png` });
  // horizontal overflow check on every section
  const ids = await page.$$eval("#nav button", b => b.map(x => x.dataset.id)); assert.equal(ids.length, 20); ok("20 sections in the menu");
  for (const id of ids) {
    if (label === "phone") await page.click("#menuBtn");
    await page.click(`#nav button[data-id=${id}]`); await page.waitForTimeout(250);
    await page.waitForFunction(() => !/Loading…/.test(document.getElementById("view").textContent));
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 1, `${id}: horizontal overflow ${over}px`);
    const err = await page.$$eval("#view .error", e => e.map(x => x.textContent).filter(Boolean)); assert.deepEqual(err, [], id + " shows an error");
  }
  ok("every section renders without errors or sideways scrolling");
  // add a notice through the form, preview, publish
  if (label === "phone") await page.click("#menuBtn");
  await page.click("#nav button[data-id=notices]"); await page.waitForSelector("text=+ Add new");
  await page.click("text=+ Add new"); await page.waitForSelector(".item");
  await page.fill(".item input[type=text]", `UI notice ${label}`); await page.waitForSelector("#dirty:not([hidden])"); ok("editing marks changes as unpublished");
  await page.screenshot({ path: `${OUT}/dash-${label}-notices.png` });
  await page.click("text=Review & publish"); await page.waitForSelector("#modal:not([hidden])"); assert.match(await page.textContent("#modalBody"), new RegExp(`UI notice ${label}`)); ok("preview is shown before publishing");
  assert.ok(!app.gh.state.current().notices.some(x => x.title === `UI notice ${label}`)); ok("nothing is live before confirmation");
  await page.screenshot({ path: `${OUT}/dash-${label}-preview.png` });
  await page.click("#modalActions .primary"); await page.waitForSelector("text=Published ✓"); await page.waitForSelector("text=Live ✓", { timeout: 20000 });
  assert.ok(app.gh.state.current().notices.some(x => x.title === `UI notice ${label}`)); ok("publish commits to GitHub and shows deploy status");
  await page.click("#modalActions button");
  // AI assistant
  if (label === "phone") await page.click("#menuBtn");
  await page.click("#nav button[data-id=assistant]"); await page.fill(".composer textarea", "Add a notice: Assistant test " + label); await page.click(".composer .primary");
  await page.waitForSelector(".msg.ai .changes"); await page.screenshot({ path: `${OUT}/dash-${label}-assistant.png` });
  await page.click(".msg.ai .btn.primary"); await page.waitForSelector("text=Published ✓"); await page.click("#modalActions button");
  assert.ok(app.gh.state.current().notices.some(x => x.title === "Assistant test " + label)); ok("AI assistant: preview → Publish works");
  // theme
  await page.click("#themeBtn"); assert.equal(await page.getAttribute("html", "data-theme"), "light"); await page.screenshot({ path: `${OUT}/dash-${label}-light.png` }); ok("light mode works");
  // file upload through the file manager
  if (label === "phone") await page.click("#menuBtn");
  await page.click("#nav button[data-id=files]"); await page.waitForSelector("text=Choose file & upload");
  fs.writeFileSync(`${OUT}/t.pdf`, Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(300, 32)]));
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("text=Choose file & upload")]); await chooser.setFiles(`${OUT}/t.pdf`);
  await page.waitForSelector(".file .meta strong"); ok("PDF upload appears in the file manager");
  await page.screenshot({ path: `${OUT}/dash-${label}-files.png` });
  await page.click("text=→ Study material"); await page.waitForSelector("#dirty:not([hidden])"); ok("one click adds the file to study material");
  await ctx.close();
}
// public website shows published notice
const site = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
site.on("pageerror", e => errors.push("site: " + e.message));
const c = app.gh.state.current(); fs.writeFileSync(`${OUT}/content-published.json`, JSON.stringify(c));
await site.route("**/content.json", r => r.fulfill({ contentType: "application/json", body: JSON.stringify(c) }));
await site.goto(app.url + "/"); await site.waitForTimeout(700);
assert.match(await site.textContent("#noticeList"), /UI notice desktop/); ok("published notice appears on the public website");
await site.evaluate(() => document.getElementById("notices").scrollIntoView()); await site.waitForTimeout(900); await site.screenshot({ path: `${OUT}/site-notices.png` });
await browser.close(); app.close();
console.log(errors.length ? "\nCONSOLE/PAGE ERRORS:\n" + errors.join("\n") : "\nno browser errors");
process.exit(errors.length ? 1 : 0);
