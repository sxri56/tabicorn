// Routes: no route = anyone can spawn at global odds; on a route = only that route's D-A group (at route odds),
// legends from the global pool at their global odds; a tier the route lacks never rolls.
// Uses the dev-only "sample" op (rolls spawns without showing them). Needs a pack with routes.
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import path from "node:path";
const EXT = path.resolve(process.env.EXT_DIR || "dist-test");
const results = []; const check = (n, ok, x = "") => { results.push(ok); console.log(ok ? "  PASS" : "  FAIL", n, x); };
const log = (...a) => console.log("•", ...a);
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "pkr-")), { ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const ctl = await ctx.newPage(); await ctl.goto(sw.url().replace("sw.js", "popup.html"));
const msg = (m) => ctl.evaluate((m) => chrome.runtime.sendMessage(m), m);
const sample = (n) => msg({ type: "debug", op: "sample", n });
const N = 40000;

// v1.2: the Waterloo starter opens the Waterloo route (routes otherwise unlock progressively)
await msg({ type: "pickStarter", pid: 73 });
await ctl.reload();
await ctl.waitForSelector("#routes .route", { state: "attached" });
await ctl.evaluate(() => document.querySelectorAll("#routes details.region").forEach((d) => { d.open = true; }));
const routes = await ctl.evaluate(() => Array.from(document.querySelectorAll("#routes .route .dname")).map((e) => e.textContent));
const regions = await ctl.evaluate(() => Array.from(document.querySelectorAll("#routes details.region > summary")).map((e) => e.textContent));
check("routes are grouped into regions", regions.length >= 2, regions.join(" | "));
if (!routes.length) { console.log("pack has no routes: skipping"); await ctx.close(); process.exit(0); }
log(`${routes.length} routes in the popup`);
check("open routes show a signed counter, the rest show LOCKED", routes.every((r) => /\d+\/\d+ signed/.test(r) || /LOCKED/.test(r)), routes.join(" | "));
check("SoMa, Sand Hill + the starter's campus route are open", ["SoMa", "Sand Hill Road", "Waterloo"].every((n) => routes.some((r) => r.startsWith(n) && /signed/.test(r))) && routes.some((r) => /LOCKED/.test(r)), routes.filter((r) => /signed/.test(r)).join(" | "));

const legend = (t) => /^s+$/.test(t);
const pct = (o, k) => (100 * (o[k] || 0)) / N;

log("no route: global odds, anyone");
let r = await sample(N);
const allPids = Object.keys(r.pids).length;
check("no route: most of the roster can spawn", allPids > 100, `${allPids} distinct`);
check("no route: legends are hyper rare (S+ under 1.5%)", pct(r.tiers, "s") + pct(r.tiers, "ss") + pct(r.tiers, "sss") < 1.5, JSON.stringify(r.tiers));

for (const rid of ["sandhill", "waterloo"]) {
  log(`route ${rid}`);
  await msg({ type: "route", id: rid });
  const on = (await msg({ type: "state" })).route;
  check(`${rid}: route is on`, on && on.id === rid);
  r = await sample(N);
  const pool = (await msg({ type: "debug", op: "routePool" })).ids;
  const nonLegend = Object.keys(r.pids).map(Number).filter((pid) => !legend(r.tierOf[pid]));
  check(`${rid}: every D-A spawn is from this route's group`, nonLegend.every((p) => pool.includes(p)), `${nonLegend.length} distinct vs pool ${pool.length}`);
  check(`${rid}: the whole group shows up`, pool.every((p) => r.pids[p] > 0));
  const leg = Object.keys(r.pids).map(Number).filter((pid) => legend(r.tierOf[pid]));
  check(`${rid}: legends can still appear, and rarely`, leg.length > 0 && pct(r.tiers, "s") + pct(r.tiers, "ss") + pct(r.tiers, "sss") < 1.5, `${leg.length} legend ids`);
  if (rid === "waterloo") check("waterloo: its A-tier rolls only its own A", r.tiers.a > 0 && Object.keys(r.pids).filter((p) => r.tierOf[p] === "a").length === 1, JSON.stringify(r.tiers));
  else check("sandhill: B+A tilted up vs global (route odds)", pct(r.tiers, "b") + pct(r.tiers, "a") > 22, JSON.stringify(r.tiers));
}
await msg({ type: "route", id: null });
r = await sample(N);
check("route ended: back to the whole roster", Object.keys(r.pids).length > 100);

log("route stamp");
const page = await ctx.newPage(); await page.goto("http://127.0.0.1:8765/basic.html");
await msg({ type: "route", id: "waterloo" });
const wpool = (await msg({ type: "debug", op: "routePool" })).ids, last = wpool[wpool.length - 1];
await msg({ type: "route", id: null }); // stamps don't need the route running
await msg({ type: "debug", op: "catchIds", ids: wpool.slice(0, -1) });
let sv = (await msg({ type: "state" })).save;
check("no stamp while one is missing", !sv.stamps.waterloo);
const coinsBefore = sv.coins, termBefore = sv.inv.b3;
await msg({ type: "debug", op: "balls" });
await page.bringToFront(); await msg({ type: "spawnHere", pid: last }); await page.bringToFront();
await page.locator(".mon-btn").waitFor({ timeout: 15000 });
await page.locator(".mon-btn").click(); await page.locator(".panel").waitFor(); await page.waitForTimeout(400);
await page.keyboard.press("4");
await page.evaluate(() => new Promise((res) => { const r = document.querySelector("pkb-root").shadowRoot, c = r.querySelector(".cursor"), b = r.querySelector(".bar"); const f = () => { const x = parseFloat((c.style.transform.match(/translateX\(([-\d.]+)px/) || [])[1] || 0) / (b.clientWidth - 4); Math.abs(x - 0.5) < 0.3 ? res() : requestAnimationFrame(f); }; f(); }));
await page.keyboard.press("Space");
let sawStamp = false;
for (let i = 0; i < 80 && !sawStamp; i++) { await page.waitForTimeout(250); sawStamp = /ROUTE STAMP!/.test(await page.evaluate(() => document.querySelector("pkb-root").shadowRoot.querySelector(".msgt")?.textContent || "")); }
sv = (await msg({ type: "state" })).save;
check("signing the last one stamps the route", !!sv.stamps.waterloo);
check("in-game ROUTE STAMP message", sawStamp);
check("stamp paid out (coins + 3 Term Sheets)", sv.coins >= coinsBefore + 500 && sv.inv.b3 >= termBefore + 3, `${sv.coins - coinsBefore} coins, b3 ${termBefore}->${sv.inv.b3}`);
await ctl.reload(); await ctl.waitForSelector("#routes details.region"); await ctl.evaluate(() => document.querySelectorAll("#routes details.region").forEach((d) => { d.open = true; }));
check("popup shows the route as stamped", await ctl.evaluate(() => [...document.querySelectorAll("#routes .route")].some((r) => /Waterloo/.test(r.textContent) && /STAMPED/.test(r.textContent))));
const t0 = sv.stamps.waterloo;
await msg({ type: "debug", op: "spawn", pid: last });
check("stamp is one-time", (await msg({ type: "state" })).save.stamps.waterloo === t0);

log("retroactive stamp");
await page.close(); const page2 = await ctx.newPage(); await page2.goto("http://127.0.0.1:8765/basic.html"); await page2.waitForTimeout(500);
await msg({ type: "debug", op: "catchIds", ids: (await msg({ type: "debug", op: "routePool", id: "nyu" })).ids }); // NYU is locked: read its pool directly
await msg({ type: "route", id: null });
check("filling a group without a catch doesn't stamp yet", !(await msg({ type: "state" })).save.stamps.nyu);
await msg({ type: "debug", op: "balls" }); await page2.bringToFront(); await msg({ type: "spawnHere", tier: "d" }); await page2.bringToFront();
await page2.locator(".mon-btn").waitFor({ timeout: 15000 }); await page2.locator(".mon-btn").click(); await page2.locator(".panel").waitFor(); await page2.waitForTimeout(400);
await page2.keyboard.press("4");
await page2.evaluate(() => new Promise((res) => { const r = document.querySelector("pkb-root").shadowRoot, c = r.querySelector(".cursor"), b = r.querySelector(".bar"); const f = () => { const x = parseFloat((c.style.transform.match(/translateX\(([-\d.]+)px/) || [])[1] || 0) / (b.clientWidth - 4); Math.abs(x - 0.5) < 0.3 ? res() : requestAnimationFrame(f); }; f(); }));
await page2.keyboard.press("Space");
for (let i = 0; i < 80 && !(await msg({ type: "state" })).save.stamps.nyu; i++) await page2.waitForTimeout(250);
check("next catch of anyone awards the already-earned stamp", !!(await msg({ type: "state" })).save.stamps.nyu);

const ok = results.filter(Boolean).length;
console.log(`\nSUMMARY ${ok}/${results.length} passed`);
await ctx.close(); process.exit(ok === results.length ? 0 : 1);
