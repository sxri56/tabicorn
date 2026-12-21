// v1.2: onboarding gate (guide intro -> first signing -> spawns prompt) and pitch rules in the catch screen.
// Needs a pack with `onboarding` + `starters` (skips otherwise) and the fixtures server on :8765.
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import path from "node:path";
const EXT = path.resolve(process.env.EXT_DIR || "dist-test");
const results = []; const check = (n, ok, x = "") => { results.push(ok); console.log(ok ? "  PASS" : "  FAIL", n, x); };
const log = (...a) => console.log("•", ...a);
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "pko-")), { ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const pop = await ctx.newPage(); await pop.setViewportSize({ width: 380, height: 640 });
await pop.goto(sw.url().replace("sw.js", "popup.html"));
const msg = (m) => pop.evaluate((m) => chrome.runtime.sendMessage(m), m);
await pop.waitForTimeout(500);
if (await pop.locator("#onboard").isHidden()) { console.log("pack has no onboarding: skipping"); await ctx.close(); process.exit(0); }

log("gate");
check("fresh popup is gated to the guide", await pop.evaluate(() => document.body.classList.contains("gated")));
check("tabs are hidden while gated", await pop.locator("#tabs").isHidden());
check("store/settings unreachable while gated", await pop.locator("#tab-store").isHidden() && await pop.locator("#tab-settings").isHidden());
check("guide picture + name show", await pop.locator(".guidepic").isVisible() && /AI Research Scientist/.test(await pop.locator("#onboard").textContent()));

log("intro steps");
let steps = 0;
for (let i = 0; i < 8; i++) {
  const next = pop.locator("#onboard .btn.ok");
  if (!(await next.count())) break;
  steps++; await next.click(); await pop.waitForTimeout(150);
}
check("guide has 4 steps", steps === 4, `${steps} clicks`);
const tiles = pop.locator("#onboard .starter");
check("three starters offered", (await tiles.count()) === 3, (await pop.locator("#onboard .sname").allTextContents()).join(" | "));

log("pick");
const name = (await pop.locator("#onboard .sname").nth(2).textContent()).trim();
await tiles.nth(2).click(); await pop.waitForTimeout(800);
check("gate lifts after the pick", !(await pop.evaluate(() => document.body.classList.contains("gated"))));
check("onboarding card gone", await pop.locator("#onboard").isHidden());
check("spawns prompt appears (site access already on in tests)", await pop.locator("#ready").isVisible(), (await pop.locator("#ready").textContent()).slice(0, 60));
const s = (await msg({ type: "state" })).save;
check("starter signed + buddy", s.starter && s.dex[s.starter.pid]?.c === 1 && s.buddy.pid === s.starter.pid, `${name} #${s.starter?.pid}`);
check("first spawn pulled within a minute", s.nextSpawnAt - Date.now() <= 61000, `${Math.round((s.nextSpawnAt - Date.now()) / 1000)}s`);
check("reputation meter on the Scout tab", await pop.locator("#repLine").isVisible() && /50\/100/.test(await pop.locator("#repLine").textContent()));
await pop.locator("#ready .btn").click(); await pop.waitForTimeout(200);
check("Let's go dismisses the prompt", await pop.locator("#ready").isHidden());
check("starter's campus route open in the popup", await pop.evaluate(() => [...document.querySelectorAll("#routes .route")].filter((r) => !r.classList.contains("locked")).length) >= 3);

log("practice signing on the welcome page (v1.3)");
const w = await ctx.newPage(); await w.goto(sw.url().replace("sw.js", "popup.html?welcome=1")); await w.bringToFront(); await w.waitForTimeout(700);
check("practice card shows after the pick", await w.locator("#practice").isVisible());
await w.locator("#practice .btn.ok").click();
const practiceUp = await w.locator(".mon-btn").waitFor({ timeout: 10000 }).then(() => true, () => false);
check("practice spawn appears on the welcome page", practiceUp);
let practiced = false;
if (practiceUp) {
  const enc = (await msg({ type: "state" })).enc;
  check("practice is from the starter's home crowd, lowest tier", !!enc?.practice && enc.tier === "d", JSON.stringify({ pid: enc?.pid, tier: enc?.tier }));
  await w.locator(".mon-btn").click(); await w.locator(".panel").waitFor(); await w.waitForTimeout(2600);
  for (let i = 0; i < 8 && !practiced; i++) {
    await w.evaluate(() => new Promise((res) => { const r = document.querySelector("pkb-root").shadowRoot, c = r.querySelector(".cursor"), b = r.querySelector(".bar"); const f = () => { const x = parseFloat((c.style.transform.match(/translateX\(([-\d.]+)px/) || [])[1] || 0) / (b.clientWidth - 4); Math.abs(x - 0.5) < 0.03 ? res() : requestAnimationFrame(f); }; f(); }));
    await w.keyboard.press("Space"); await w.waitForTimeout(6500);
    practiced = (await msg({ type: "state" })).save.stats.caught === 1;
  }
}
check("practice catch signs them (first catch can't fail)", practiced);
await w.keyboard.press("Enter").catch(() => {}); await w.waitForTimeout(600);
check("practice card gone after the first signing", await w.locator("#practice").isHidden());
check("a second practice is refused", !!(await w.evaluate(() => chrome.runtime.sendMessage({ type: "practice" }))).error);
await w.close();

log("pitch rules in the catch screen");
await msg({ type: "debug", op: "balls" }); // stock every pitch type
const page = await ctx.newPage(); await page.goto("http://127.0.0.1:8765/basic.html"); await page.bringToFront();
await msg({ type: "spawnHere", tier: "s" }); await page.bringToFront();
await page.locator(".mon-btn").waitFor({ timeout: 15000 });
await page.locator(".mon-btn").click(); await page.locator(".panel").waitFor(); await page.waitForTimeout(2500);
const before = (await msg({ type: "state" })).save.inv.b1;
check("Cold Email greyed out for an S-tier", await page.evaluate(() => document.querySelector("pkb-root").shadowRoot.querySelectorAll(".ballbtn.nogo").length >= 1));
await page.keyboard.press("1"); await page.waitForTimeout(150); await page.keyboard.press("Space"); await page.waitForTimeout(1500);
const txt = await page.evaluate(() => document.querySelector("pkb-root").shadowRoot.querySelector(".msgt")?.textContent || "");
check("blocked pitch explains what they want", /Warm Intro/i.test(txt), txt.slice(0, 90));
check("blocked pitch isn't spent", (await msg({ type: "state" })).save.inv.b1 === before);
check("still aiming after a block (bar visible)", await page.evaluate(() => !document.querySelector("pkb-root").shadowRoot.querySelector(".bar").hidden));

console.log("\nSUMMARY", results.filter(Boolean).length + "/" + results.length, "passed");
await ctx.close(); process.exit(0);
