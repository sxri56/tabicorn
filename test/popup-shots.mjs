// Screenshots of every popup tab with a seeded save.
import { chromium } from "playwright";
import { mkdtempSync, mkdirSync } from "node:fs"; import { tmpdir } from "node:os"; import path from "node:path";
const EXT = path.resolve(process.env.EXT_DIR || "dist-test"); mkdirSync("test/shots", { recursive: true });
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "pp-")), { ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, viewport: { width: 380, height: 640 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const p = await ctx.newPage(); p.on("pageerror", (e) => console.log("pageerror", e.message));
await p.goto(sw.url().replace("sw.js", "popup.html"));
const msg = (m) => p.evaluate((m) => chrome.runtime.sendMessage(m), m);
for (const op of ["coins", "coins", "balls", "items", "level", "level", "dex", "dex", "dex"]) await msg({ type: "debug", op });
await msg({ type: "use", item: "boost" });
await msg({ type: "pickStarter", pid: 73 }); // v1.2: past the onboarding gate (packs without starters just say no)
await p.reload(); await p.waitForTimeout(500);
for (const t of ["trainer", "dex", "store", "bag", "settings"]) {
  await p.click(`[data-tab=${t}]`); await p.waitForTimeout(300);
  if (t === "dex") { await p.click(".tile.got"); await p.waitForTimeout(200); }
  await p.screenshot({ path: `test/shots/popup-${t}.png` });
}
await ctx.close();
