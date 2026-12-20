// Release build: no dev tools, closed shadow roots, natural spawn path works end to end.
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import path from "node:path";
const EXT = path.resolve(process.env.EXT_DIR || "dist-release-test");
const results = []; const check = (n, ok, x = "") => { results.push(ok); console.log(ok ? "  PASS" : "  FAIL", n, x); };
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "pkr-")), { ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
let sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const pop = await ctx.newPage(); await pop.goto(sw.url().replace("sw.js", "popup.html"));
check("dev tools hidden in popup", await pop.locator("#devtools").isHidden());
check("debug intents refused", (await pop.evaluate(() => chrome.runtime.sendMessage({ type: "debug", op: "coins" }))).error === "dev only");
check("spawnHere refused", !!(await pop.evaluate(() => chrome.runtime.sendMessage({ type: "spawnHere" }))).error);
// natural path: make the next spawn due (write storage, then restart the SW so it reloads it)
await sw.evaluate(async () => { const { save } = await chrome.storage.local.get("save"); save.nextSpawnAt = Date.now(); save.inv.b3 = Math.max(save.inv.b3 || 0, 5); /* a Term Sheet reaches any tier (v1.2 pitch rules) */ await chrome.storage.local.set({ save, sched: { nextSpawnAt: save.nextSpawnAt } }); });
const cdp = await ctx.newCDPSession(pop);
await cdp.send("ServiceWorker.enable").catch(() => {});
await cdp.send("ServiceWorker.stopAllWorkers").catch(() => {});
await pop.close();
const p = await ctx.newPage(); await p.goto("http://127.0.0.1:8765/basic.html"); await p.bringToFront();
const appeared = await p.waitForFunction(() => !!document.querySelector("pkb-root"), null, { timeout: 15000 }).then(() => true, () => false);
check("natural spawn appears on a normal page", appeared);
check("shadow root is closed (page can't read the game)", await p.evaluate(() => document.querySelector("pkb-root")?.shadowRoot === null));
// click the sprite by position: it's drawn in the lower part of the viewport; scan for the top-most pkb-root hit
const hit = await p.evaluate(() => { for (let y = 790; y > 200; y -= 8) for (let x = 20; x < 1260; x += 8) if (document.elementFromPoint(x, y)?.tagName === "PKB-ROOT") return { x, y }; return null; });
check("sprite is hit-testable", !!hit, JSON.stringify(hit));
if (hit) {
  await p.mouse.click(hit.x, hit.y); await p.waitForTimeout(1500);
  const full = await p.evaluate(() => document.elementFromPoint(5, 5)?.tagName === "PKB-ROOT" && document.elementFromPoint(1270, 790)?.tagName === "PKB-ROOT");
  check("catch overlay covers the page", full);
  await p.screenshot({ path: "test/shots/release-overlay.png" });
  await p.keyboard.press("Space"); await p.waitForTimeout(7000);
  await p.keyboard.press("Escape"); await p.keyboard.press("Enter"); await p.waitForTimeout(1500);
  sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  const s = await sw.evaluate(async () => (await chrome.storage.local.get("save")).save);
  check("throw recorded in the save", s.stats.throws >= 1, `throws=${s.stats.throws}`);
}
console.log("\nSUMMARY:", results.filter(Boolean).length, "/", results.length, "passed");
await ctx.close(); process.exit(0);
