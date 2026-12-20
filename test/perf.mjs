// Idle cost: same page, 60s windows. Baseline (no extension) vs loader-only vs after a spawn+catch (game module resident).
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import path from "node:path";
const EXT = path.resolve(process.env.EXT_DIR || "dist-test"), URL = "http://127.0.0.1:8765/basic.html", WIN = 60000;
async function launch(ext) {
  const args = ext ? [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] : [];
  return chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "pkbp-")), { ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, args });
}
async function measure(page, label) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const get = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  const a = await get(); await page.waitForTimeout(WIN); const b = await get();
  const d = (k) => b[k] - a[k];
  const r = { label, taskMs: (d("TaskDuration") * 1000).toFixed(2), scriptMs: (d("ScriptDuration") * 1000).toFixed(2), layouts: d("LayoutCount"), styleRecalcs: d("RecalcStyleCount"), heapMB: (b.JSHeapUsedSize / 1048576).toFixed(2), nodes: b.Nodes };
  console.log(JSON.stringify(r));
  return r;
}
// baseline
let ctx = await launch(false);
let p = await ctx.newPage(); await p.goto(URL); await p.waitForTimeout(3000);
await measure(p, "baseline (no extension)");
await ctx.close();
// with extension
ctx = await launch(true);
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const ctl = await ctx.newPage(); await ctl.goto(sw.url().replace("sw.js", "popup.html"));
const msg = (m) => ctl.evaluate((m) => chrome.runtime.sendMessage(m), m);
await msg({ type: "debug", op: "pause" });
await ctl.close();
p = await ctx.newPage(); await p.goto(URL); await p.waitForTimeout(3000);
await measure(p, "extension idle (loader only)");
// spawn cost: long tasks
await p.evaluate(() => { window.__lt = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push(Math.round(e.duration)))).observe({ type: "longtask", buffered: false }); });
const ctl2 = await ctx.newPage(); await ctl2.goto(sw.url().replace("sw.js", "popup.html"));
await ctl2.evaluate(() => chrome.runtime.sendMessage({ type: "debug", op: "spawn", tier: "common" })); await ctl2.close();
await p.bringToFront();
await p.locator(".mon-btn").waitFor({ timeout: 15000 });
await p.waitForTimeout(1500);
console.log("long tasks during spawn (>50ms):", JSON.stringify(await p.evaluate(() => window.__lt)));
await p.locator(".mon-btn").click(); await p.locator(".panel").waitFor(); await p.waitForTimeout(1500);
console.log("long tasks after overlay open:", JSON.stringify(await p.evaluate(() => window.__lt)));
await p.keyboard.press("Escape"); await p.waitForTimeout(2000);
await measure(p, "extension idle after a catch (game module resident)");
await ctx.close();
