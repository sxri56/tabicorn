// Popup status line + "Spawn now" on the tab behind it, including pages Chrome won't let us draw on.
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import path from "node:path";
const EXT = path.resolve(process.env.EXT_DIR || "dist-test");
const results = []; const check = (n, ok, x = "") => { results.push(ok); console.log(ok ? "  PASS" : "  FAIL", n, x); };
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "pks-")), { ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
// The SW answers diagnose/spawnHere for the *active tab*; drive it from the SW so the target tab stays active.
const pop = await ctx.newPage(); await pop.goto(sw.url().replace("sw.js", "popup.html"));
const msg = (m) => pop.evaluate((m) => chrome.runtime.sendMessage(m), m);
await msg({ type: "debug", op: "pause" });

// 1) chrome:// page in front
const cp = await ctx.newPage(); await cp.goto("chrome://version"); await cp.bringToFront();
let d = await msg({ type: "diagnose" });
check("chrome:// page → not-injectable", d.status === "not-injectable", d.status + " " + d.url);
let r = await msg({ type: "spawnHere", tier: "common" });
check("Spawn now on chrome:// reports an error instead of failing silently", r.error === "not-injectable", JSON.stringify(r).slice(0, 80));

// 2) normal page
const p = await ctx.newPage(); await p.goto("http://127.0.0.1:8765/basic.html"); await p.bringToFront();
d = await msg({ type: "diagnose" });
check("normal page → ok", d.status === "ok", d.status);
// typing in a field (would normally defer) — force spawn must still work
await p.evaluate(() => { const i = document.createElement("input"); document.body.prepend(i); i.focus(); });
await p.keyboard.type("hello");
r = await msg({ type: "spawnHere", tier: "rare" });
check("Spawn now puts a creature on the tab right away", r.ok && await p.locator(".mon-btn").waitFor({ timeout: 5000 }).then(() => true, () => false), JSON.stringify(r));
await p.locator(".mon-btn").click(); await p.locator(".panel").waitFor(); await p.keyboard.press("Escape"); await p.waitForTimeout(1200);

// 3) blocked + snoozed
await msg({ type: "block", host: "127.0.0.1", on: true });
d = await msg({ type: "diagnose" }); check("blocked site → blocked", d.status === "blocked", d.status);
await msg({ type: "block", host: "127.0.0.1", on: false });
await msg({ type: "snooze", minutes: 60 });
d = await msg({ type: "diagnose" }); check("snoozed → snoozed", d.status === "snoozed", d.status);
await msg({ type: "snooze", minutes: 0 });

// 4) a tab whose loader is missing (simulate: fresh page with registration removed first)
await sw.evaluate(() => chrome.scripting.unregisterContentScripts({ ids: ["pkb-loader"] }));
const p2 = await ctx.newPage(); await p2.goto("http://127.0.0.1:8765/basic.html?x"); await p2.bringToFront();
d = await msg({ type: "diagnose" }); check("tab without loader → no-loader", d.status === "no-loader", d.status);
r = await msg({ type: "fixTab" });
d = await msg({ type: "diagnose" }); check("Fix this tab → ok", r.ok && d.status === "ok", d.status);

// 5) popup renders the status line (screenshot): open popup page as a tab while a chrome:// page is "active" is not representable; render with ok state
await pop.reload(); await pop.waitForTimeout(800); await pop.screenshot({ path: "test/shots/popup-status.png", clip: { x: 0, y: 0, width: 400, height: 200 } });
console.log("\nSUMMARY:", results.filter(Boolean).length, "/", results.length, "passed");
await ctx.close(); process.exit(0);
