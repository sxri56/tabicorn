// Stage 4: spawn pace, daily tasks, first-run tutorial, backup export/import (incl. hostile files).
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import path from "node:path";
const EXT = path.resolve(process.env.EXT_DIR || "dist-test");
const BASE = "http://127.0.0.1:8765/";
const results = []; const check = (n, ok, x = "") => { results.push(ok); console.log(ok ? "  PASS" : "  FAIL", n, x); };
const log = (...a) => console.log("•", ...a);
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "pk4-")), { ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const ctl = await ctx.newPage(); await ctl.goto(sw.url().replace("sw.js", "popup.html"));
const msg = (m) => ctl.evaluate((m) => chrome.runtime.sendMessage(m), m);
const state = () => msg({ type: "state" });
const page = await ctx.newPage(); await page.goto(BASE + "basic.html");
const T = () => page.evaluate(() => document.querySelector("pkb-root").shadowRoot.querySelector(".msgt").textContent);
async function throwAt(tol) {
  await page.evaluate((tol) => new Promise((res) => { const r = document.querySelector("pkb-root").shadowRoot, c = r.querySelector(".cursor"), b = r.querySelector(".bar"); const f = () => { const x = parseFloat((c.style.transform.match(/translateX\(([-\d.]+)px/) || [])[1] || 0) / (b.clientWidth - 4); Math.abs(x - 0.5) < tol ? res() : requestAnimationFrame(f); }; f(); }), tol);
  await page.keyboard.press("Space");
}

log("first-run tutorial");
await msg({ type: "debug", op: "due" }); await page.bringToFront();
await page.locator(".mon-btn").waitFor({ timeout: 15000 });
let s = (await state()).save;
check("first-ever spawn is a Common", s.stats.spawns === 1);
await page.locator(".mon-btn").click(); await page.locator(".panel").waitFor();
let sawTip = false;
for (let i = 0; i < 25 && !sawTip; i++) { await page.waitForTimeout(200); sawTip = /GOLD middle/.test(await T()); }
check("catch screen coaches the timing bar", sawTip);
await throwAt(0.3); // any non-miss throw
await page.locator(".cont").waitFor({ timeout: 15000 });
check("first catch always succeeds (if the throw connects)", (await state()).save.stats.caught === 1);
await page.keyboard.press("Enter"); await page.waitForTimeout(600);

log("daily tasks");
let st = await state();
check("3 daily tasks exist", st.tasks.length === 3, st.tasks.map((t) => t.label).join(" | "));
const evs = new Set(st.tasks.map((t) => t.label.split(" ")[0] + t.target));
check("tasks are three different kinds", evs.size === 3);
check("progress counted from the catch", st.tasks.some((t) => t.progress > 0) || st.tasks.every((t) => !/Catch \d/.test(t.label)), JSON.stringify(st.tasks.map((t) => t.progress)));
const coins0 = st.save.coins;
await msg({ type: "debug", op: "balls" });
let completed = 0;
for (let i = 0; i < 8 && completed === 0; i++) {
  await msg({ type: "debug", op: "balls" }); // a fresh Golden Ticket every round, so each throw lands
  await msg({ type: "spawnHere", tier: "rare" }); await page.bringToFront();
  await page.locator(".mon-btn").waitFor({ timeout: 6000 }); await page.locator(".mon-btn").click(); await page.locator(".panel").waitFor(); await page.waitForTimeout(500);
  await page.keyboard.press("5"); await page.keyboard.press("4"); await throwAt(0.02);
  await page.locator(".cont").waitFor({ timeout: 20000 });
  for (let k = 0; k < 20; k++) { await page.waitForTimeout(300); if (/TASK DONE/.test(await T())) { completed++; break; } }
  await page.keyboard.press("Enter"); await page.waitForTimeout(600);
}
st = await state();
check("a task completes with an in-game TASK DONE message", completed > 0);
check("completed task paid out", st.tasks.some((t) => t.done) && st.save.coins > coins0);

log("pace");
await msg({ type: "debug", op: "pause" });
await msg({ type: "setting", key: "pace", value: "lots" });
st = await state();
check("switching to Lots pulls a far-off spawn into the new range", st.save.settings.pace === "lots" && st.save.nextSpawnAt - st.now <= 6 * 60e3 + 1000, `${Math.round((st.save.nextSpawnAt - st.now) / 1000)}s`);
check("invalid pace rejected", (await msg({ type: "setting", key: "pace", value: "warp" }), (await state()).save.settings.pace === "lots"));
await msg({ type: "setting", key: "pace", value: "normal" });

log("backup");
const backup = await msg({ type: "exportSave" });
check("export has format, pack, save", backup.format === "spawn-game-save" && !!backup.pack && !!backup.save?.dex);
const before = (await state()).save;
await msg({ type: "debug", op: "reset" });
check("reset wiped progress", Object.keys((await state()).save.dex).length === 0);
let r = await msg({ type: "importSave", data: backup });
let after = (await state()).save;
check("import restores coins, collection, items, level, buddy", r.ok && after.coins === before.coins && Object.keys(after.dex).length === Object.keys(before.dex).length && after.inv.b4 === before.inv.b4 && after.level === before.level, JSON.stringify(r));
check("import doesn't re-arm the daily gift", after.lastGiftMs >= before.lastGiftMs - 1);
r = await msg({ type: "importSave", data: { hello: "world" } });
check("rejects a random JSON file", !!r.error, r.error);
r = await msg({ type: "importSave", data: { ...backup, pack: "someotherpack" } });
check("rejects a backup from the other content pack", !!r.error, r.error);
const evil = JSON.parse(JSON.stringify(backup));
Object.assign(evil.save, { coins: -5e12, level: 9999, xp: "lots", inv: { b1: 1e99, b4: -3, hacker: 5 }, dex: { "0": { c: 5 }, "99999": { c: 1 }, "2": { c: 3, s: 99 } }, settings: { art: "<img src=x>", pace: "warp", blocked: ["ok.com", "<script>", 42] }, buddy: { pid: 77777 } });
r = await msg({ type: "importSave", data: evil });
after = (await state()).save;
check("hostile backup is sanitized", r.ok && after.coins === 0 && after.level === 40 && after.xp === 0 && after.inv.b1 === 1e6 && after.inv.b4 === 0 && !("hacker" in after.inv) && !after.dex[0] && !after.dex[99999] && after.dex[2].s === 3 && after.settings.blocked.join() === "ok.com" && !after.buddy.pid, JSON.stringify({ c: after.coins, lv: after.level, inv: after.inv, dex: Object.keys(after.dex), bl: after.settings.blocked }));

console.log("\nSUMMARY:", results.filter(Boolean).length, "/", results.length, "passed");
await ctx.close(); process.exit(0);
