// Stage 3: buddy — appears in open + new tabs, drag + persisted position, pet, reactions, hide/show,
// coin ticks with dedupe + daily cap, blocked sites, and idle cost with the buddy on screen.
import { chromium } from "playwright";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const EXT = path.resolve(process.env.EXT_DIR || "dist-test");
mkdirSync("test/shots", { recursive: true });
const BASE = "http://127.0.0.1:8765/";
const results = [];
const check = (n, ok, x = "") => { results.push(ok); console.log(ok ? "  PASS" : "  FAIL", n, x); };
const log = (...a) => console.log("•", ...a);

const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "pkb3-")), {
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const ctl = await ctx.newPage();
await ctl.goto(sw.url().replace("sw.js", "popup.html"));
const msg = (m) => ctl.evaluate((m) => chrome.runtime.sendMessage(m), m);
const state = async () => (await msg({ type: "state" })).save;
await msg({ type: "debug", op: "pause" });
await msg({ type: "debug", op: "dex" }); // a few caught species to choose from

const pA = await ctx.newPage(); await pA.goto(BASE + "basic.html");
const buddyRect = (p) => p.evaluate(() => { const r = document.querySelector("pkb-buddy")?.shadowRoot?.querySelector(".b"); if (!r) return null; const b = r.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
const hasBuddy = (p, timeout = 4000) => p.locator("pkb-buddy .b").waitFor({ state: "visible", timeout }).then(() => true, () => false);

log("no buddy by default");
check("no buddy element before one is chosen", !(await hasBuddy(pA, 1500)));
check("buddy script not registered while no buddy", (await sw.evaluate(() => chrome.scripting.getRegisteredContentScripts({ ids: ["pkb-buddy"] }))).length === 0);

log("set buddy");
const pid = +Object.keys((await state()).dex)[0];
let r = await msg({ type: "setBuddy", pid });
check("setBuddy ok", r.ok, JSON.stringify(r));
check("rejects a creature you haven't caught", !!(await msg({ type: "setBuddy", pid: 150 })).error);
await pA.bringToFront();
check("buddy appears in an already-open tab", await hasBuddy(pA));
const pB = await ctx.newPage(); await pB.goto(BASE + "basic.html"); await pB.bringToFront();
check("buddy appears on a newly loaded page", await hasBuddy(pB));
let rect = await buddyRect(pB);
check("default spot: bottom-right corner", rect && rect.x > 1100 && rect.y > 650, JSON.stringify(rect));
await pB.waitForTimeout(300);
await pB.screenshot({ path: "test/shots/s3-buddy-corner.png" });
const top = await pB.evaluate(() => { const b = document.querySelector("pkb-buddy").shadowRoot.querySelector(".b").getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.tagName; });
check("buddy is clickable on top of the page", top === "PKB-BUDDY", top);

log("pet");
await pB.locator("pkb-buddy .b").click();
await pB.waitForTimeout(150);
check("tap = pet (heart floats)", await pB.evaluate(() => !!document.querySelector("pkb-buddy").shadowRoot.querySelector(".fl.h")));

log("drag");
rect = await buddyRect(pB);
await pB.mouse.move(rect.x + rect.w / 2, rect.y + rect.h / 2);
await pB.mouse.down();
for (let i = 1; i <= 10; i++) await pB.mouse.move(rect.x + rect.w / 2 - i * 100, rect.y + rect.h / 2 - i * 60);
await pB.mouse.up();
await pB.waitForTimeout(500);
const pos = (await state()).buddy.pos;
check("drag saves position", pos && pos.x < 0.35 && pos.y < 0.35, JSON.stringify(pos));
check("dragging didn't click the page", (await pB.evaluate(() => window.__pageClicks || 0)) === 0);
await pA.bringToFront(); await pA.waitForTimeout(400);
const ra = await buddyRect(pA);
check("position syncs to other tabs", ra && ra.x < 500 && ra.y < 320, JSON.stringify(ra));

log("reacts to a wild spawn");
await pB.bringToFront();
await msg({ type: "spawnHere", tier: "common" });
await pB.locator(".mon-btn").waitFor({ timeout: 6000 });
await pB.waitForTimeout(100);
check("buddy shows '!' when a wild creature appears", await pB.evaluate(() => !!document.querySelector("pkb-buddy").shadowRoot.querySelector(".fl.e")));
await pB.waitForTimeout(400);
await pB.screenshot({ path: "test/shots/s3-buddy-spawn.png" });
await pB.locator(".mon-btn").click(); await pB.locator(".panel").waitFor(); await pB.keyboard.press("Escape"); await pB.waitForTimeout(1200);

log("coin ticks");
let s0 = await state();
await msg({ type: "debug", op: "buddyTick" }); // put the buddy 5 min from a reward
r = await msg({ type: "buddyTick" });
let s1 = await state();
check("30 active minutes → +5 coins +50 XP", r.reward?.coins === 5 && s1.coins === s0.coins + 5, JSON.stringify(r));
r = await msg({ type: "buddyTick" });
check("ticks from several tabs at once are deduped", r.dup === true);
let total = 5;
for (let i = 0; i < 8; i++) { await msg({ type: "debug", op: "buddyTick" }); const t = await msg({ type: "buddyTick" }); total += t.reward?.coins || 0; }
check("daily buddy coins capped at 30", total === 30, `${total}`);

log("hide / show");
await pB.evaluate(() => { const x = document.querySelector("pkb-buddy").shadowRoot.querySelector(".x"); x.style.opacity = 1; });
await pB.locator("pkb-buddy .x").click();
await pB.waitForTimeout(600);
check("× hides the buddy on this page", !(await pB.locator("pkb-buddy").count()));
check("…and on other open tabs", !(await pA.locator("pkb-buddy").count()));
check("buddy script unregistered while hidden", (await sw.evaluate(() => chrome.scripting.getRegisteredContentScripts({ ids: ["pkb-buddy"] }))).length === 0);
await msg({ type: "buddyHide", hidden: false });
await pB.bringToFront();
check("Show brings it back", await hasBuddy(pB));

log("art change updates sprite");
const sets = (await msg({ type: "state" })).sets;
if (sets.length < 2) { console.log("  SKIP sprite-set switch (this pack has one sprite set)"); } else {
const w1 = await pB.evaluate(() => document.querySelector("pkb-buddy").shadowRoot.querySelector("canvas").toDataURL().length);
await msg({ type: "setting", key: "art", value: sets[1] });
await pB.waitForTimeout(700);
const w2 = await pB.evaluate(() => document.querySelector("pkb-buddy").shadowRoot.querySelector("canvas").toDataURL().length);
check("switching sprite set redraws the buddy", w1 !== w2);
await msg({ type: "setting", key: "art", value: sets[0] });
}

log("blocked site");
await msg({ type: "block", host: "127.0.0.1", on: true });
const pC = await ctx.newPage(); await pC.goto(BASE + "basic.html?b"); await pC.bringToFront();
check("no buddy on a blocked site", !(await hasBuddy(pC, 2500)));
await msg({ type: "block", host: "127.0.0.1", on: false });

log("idle cost with buddy on screen (60s)");
await pC.close(); await pA.close();
await pB.reload(); await pB.bringToFront(); await hasBuddy(pB);
await pB.waitForTimeout(2000);
const cdp = await ctx.newCDPSession(pB);
await cdp.send("Performance.enable");
const get = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
const a = await get(); await pB.waitForTimeout(60000); const b = await get();
const taskMs = (b.TaskDuration - a.TaskDuration) * 1000, scriptMs = (b.ScriptDuration - a.ScriptDuration) * 1000;
console.log(JSON.stringify({ label: "buddy on screen, idle 60s", taskMs: taskMs.toFixed(2), scriptMs: scriptMs.toFixed(2), layouts: b.LayoutCount - a.LayoutCount, styleRecalcs: b.RecalcStyleCount - a.RecalcStyleCount }));
check("buddy idle cost ≤ 5 ms/min script", scriptMs <= 5, `${scriptMs.toFixed(2)} ms`);

// popup with buddy
await ctl.bringToFront(); await ctl.setViewportSize({ width: 380, height: 640 }); await ctl.reload(); await ctl.waitForTimeout(600);
await ctl.evaluate(() => document.querySelector("[data-tab=trainer]")?.click()); await ctl.waitForTimeout(300);
await ctl.screenshot({ path: "test/shots/s3-popup-buddy.png" });

console.log("\nSUMMARY:", results.filter(Boolean).length, "/", results.length, "passed");
await ctx.close(); process.exit(0);
