// Stage 2: store, level locks, lure, boost, treats, transfers, milestones, snooze, site block.
import { chromium } from "playwright";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const EXT = path.resolve(process.env.EXT_DIR || "dist-test");
const SHOTS = path.resolve("test/shots"); mkdirSync(SHOTS, { recursive: true });
const BASE = "http://127.0.0.1:8765/";
const log = (...a) => console.log("•", ...a);
const results = [];
const check = (name, ok, extra = "") => { results.push([name, ok]); console.log(ok ? "  PASS" : "  FAIL", name, extra); };

const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "pkb2-")), {
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const ctl = await ctx.newPage();
await ctl.goto(sw.url().replace("sw.js", "popup.html"));
const msg = (m) => ctl.evaluate((m) => chrome.runtime.sendMessage(m), m);
const state = async () => (await msg({ type: "state" }));
await msg({ type: "debug", op: "pause" });

const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("   pageerror", e.message));
await page.goto(BASE + "basic.html");
const spawned = (p = page, timeout = 15000) => p.locator(".mon-btn").waitFor({ state: "visible", timeout }).then(() => true, () => false);
async function spawnOn(tier) { await msg({ type: "debug", op: "spawn", tier }); await page.bringToFront(); return spawned(); }
async function openCatch() { await page.locator(".mon-btn").click(); await page.locator(".panel").waitFor({ state: "visible" }); await page.waitForTimeout(700); }
async function throwAt(tol = 0.3) {
  await page.evaluate((tol) => new Promise((res) => {
    const r = document.querySelector("pkb-root").shadowRoot, cur = r.querySelector(".cursor"), bar = r.querySelector(".bar");
    const f = () => { const x = parseFloat((cur.style.transform.match(/translateX\(([-\d.]+)px/) || [])[1] || "0") / (bar.clientWidth - 4); if (Math.abs(x - 0.5) < tol) res(); else requestAnimationFrame(f); };
    f();
  }), tol);
  await page.keyboard.press("Space");
}
const msgText = () => page.evaluate(() => document.querySelector("pkb-root").shadowRoot.querySelector(".msgt").textContent);
async function untilEnd() { await page.locator(".cont").waitFor({ state: "visible", timeout: 20000 }); }

// ---------- store ----------
log("store");
let s = (await state()).save;
let r = await msg({ type: "buy", id: "b1x10" });
let s2 = (await state()).save;
check("buy 10 basic balls: -50 coins, +10 balls", r.ok && s2.coins === s.coins - 50 && s2.inv.b1 === s.inv.b1 + 10, JSON.stringify(r));
r = await msg({ type: "buy", id: "b3" });
check("tier-3 ball locked below Lv 12", r.error === "Unlocks at Lv 12", r.error);
r = await msg({ type: "buy", id: "lure" });
check("can't buy with too few coins (or level)", !!r.error, r.error);
await msg({ type: "debug", op: "coins", amount: 5000 });
for (let i = 0; i < 5; i++) await msg({ type: "debug", op: "level" });
r = await msg({ type: "buy", id: "b4" });
const r2 = await msg({ type: "buy", id: "b4" });
check("tier-4 ball: 1 per week", r.ok && r2.error === "Weekly limit reached", r2.error);

// ---------- lure ----------
log("lure");
await msg({ type: "buy", id: "lure" });
await msg({ type: "debug", op: "pause" });
r = await msg({ type: "use", item: "lure" });
let st = await state();
const wait = st.save.nextSpawnAt - st.now;
check("lure pulls the next spawn within 60s", r.ok && wait <= 60000 && wait >= 15000, `${Math.round(wait / 1000)}s`);
check("lure can't be stacked", (await msg({ type: "use", item: "lure" })).error === "Already active");
await page.bringToFront();
await msg({ type: "debug", op: "due" });
check("spawn while lure active", await spawned());
st = await state();
const gap = st.save.nextSpawnAt - st.now;
check("lure gap is 1-3 min", gap >= 55000 && gap <= 181000, `${Math.round(gap / 1000)}s`);
await openCatch(); await page.keyboard.press("Escape"); await page.waitForTimeout(1200);

// ---------- treats + boost + tier-4 ball ----------
log("treats + boost");
await msg({ type: "debug", op: "balls" });
await msg({ type: "buy", id: "boost" });
check("boost activates", (await msg({ type: "use", item: "boost" })).ok);
const before = (await state()).save;
check("spawn for treat test", await spawnOn("common"));
await openCatch();
await page.keyboard.press("5");
await page.waitForTimeout(400);
const treatSel = await page.evaluate(() => !!document.querySelector("pkb-root").shadowRoot.querySelector(".ballbtn.berry.sel"));
check("5 selects the first treat", treatSel);
const chip = await page.evaluate(() => !!document.querySelector("pkb-root").shadowRoot.querySelector(".chip"));
check("2× boost chip in the catch screen", chip);
await page.screenshot({ path: `${SHOTS}/s2-treat.png` });
await page.keyboard.press("4");
await throwAt(0.3);
await untilEnd();
await page.waitForTimeout(4000);
await page.screenshot({ path: `${SHOTS}/s2-boost-catch.png` });
const after = (await state()).save;
check("treat consumed on hit", after.inv.t1 === before.inv.t1 - 1, `${before.inv.t1}→${after.inv.t1}`);
const txt = await msgText();
check("boost doubles the payout", after.coins - before.coins >= 2 * 8 && after.stats.coinsEarned - before.stats.coinsEarned === after.coins - before.coins, `+${after.coins - before.coins}`);
await page.keyboard.press("Enter"); await page.waitForTimeout(600);

// ---------- transfer ----------
log("transfer duplicates");
await msg({ type: "debug", op: "dex" });
s = (await state()).save;
const dupes = Object.values(s.dex).reduce((a, d) => a + Math.max(0, d.c - Math.max(1, d.s)), 0);
r = await msg({ type: "transfer" });
s2 = (await state()).save;
check("transfer all dupes: +3 coins each, keeps one of each", r.transferred === dupes && s2.coins === s.coins + dupes * 3 && Object.values(s2.dex).every((d) => d.c >= 1), `${dupes} dupes`);

// ---------- milestones ----------
log("milestones");
const ms = (await state()).save.milestones;
check("milestone 10 granted once dex ≥ 10", ms.includes(10), JSON.stringify(ms));
// catch a brand-new species with a tier-4 ball to trigger the second milestone (whatever it is for this pack)
const st2 = await state();
const target = st2.milestoneAts[1];
// hold back one species we haven't caught (the last legendary), fill the rest, then spawn exactly that one
const reserve = [...Array(st2.total).keys()].map((i) => i + 1).reverse().find((id) => !st2.save.dex[id]);
await msg({ type: "debug", op: "dex", count: target - 1 - Object.keys(st2.save.dex).length, except: reserve });
const uniqBefore = Object.keys((await state()).save.dex).length;
await msg({ type: "debug", op: "spawn", pid: reserve }); await page.bringToFront();
check("reserved species spawns for the milestone", await spawned());
await openCatch(); await page.keyboard.press("4"); await throwAt(0.3); await untilEnd();
let sawMilestone = false;
for (let i = 0; i < 30 && !sawMilestone; i++) { await page.waitForTimeout(300); sawMilestone = /MILESTONE/.test(await msgText()); }
await page.screenshot({ path: `${SHOTS}/s2-milestone.png` });
const s3 = (await state()).save;
check(`catching species #${target} shows MILESTONE + grants reward`, uniqBefore === target - 1 && sawMilestone && s3.milestones.includes(target), `uniq ${uniqBefore}`);
await page.keyboard.press("Enter"); await page.waitForTimeout(600);

// ---------- snooze ----------
log("snooze");
await msg({ type: "snooze", minutes: 60 });
await msg({ type: "debug", op: "due" });
await page.bringToFront();
check("no spawn while snoozed", !(await spawned(page, 8000)));
await msg({ type: "snooze", minutes: 0 });
await page.bringToFront();
check("spawn returns after Resume", await spawned(page, 70000));
await openCatch(); await page.keyboard.press("Escape"); await page.waitForTimeout(1200);

// ---------- site block ----------
log("site block");
r = await msg({ type: "block", host: "127.0.0.1", on: true });
check("block 127.0.0.1", r.ok && r.blocked.includes("127.0.0.1"), r.error || "");
const regs = await sw.evaluate(() => chrome.scripting.getRegisteredContentScripts());
check("content script registration still valid", regs.length === 1 && regs[0].excludeMatches?.includes("*://127.0.0.1/*"), JSON.stringify(regs[0]?.excludeMatches));
const pb = await ctx.newPage(); await pb.goto(BASE + "basic.html"); await pb.bringToFront();
await msg({ type: "debug", op: "due" }); await pb.bringToFront();
check("no spawn on a blocked site (fresh load)", !(await spawned(pb, 8000)));
check("no spawn on a blocked site (already-open tab)", !(await page.locator(".mon-btn").count()));
await msg({ type: "block", host: "127.0.0.1", on: false });
const stray = await page.locator(".mon-btn").count();
await page.close(); // headless Chrome gives every tab focus; keep the spawn on the tab under test
await pb.reload(); await pb.bringToFront(); await msg({ type: "debug", op: "due" }); await pb.bringToFront();
check("spawns again after unblock", await spawned(pb, 15000), `stray spawn on old tab before close: ${stray}`);

s = (await state()).save;
check("inventory never negative", Object.values(s.inv).every((n) => n >= 0));
console.log("\nSUMMARY:", results.filter((r) => r[1]).length, "/", results.length, "passed");
await ctx.close();
process.exit(0);
