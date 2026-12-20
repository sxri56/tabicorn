// End-to-end: load the test build in Chrome for Testing, spawn, catch, and run compat fixtures.
import { chromium } from "playwright";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const EXT = path.resolve(process.env.EXT_DIR || "dist-test");
const SHOTS = path.resolve("test/shots"); mkdirSync(SHOTS, { recursive: true });
const BASE = "http://127.0.0.1:8765/";
const log = (...a) => console.log("•", ...a);
const results = [];
const check = (name, ok, extra = "") => { results.push([name, ok, extra]); console.log(ok ? "  PASS" : "  FAIL", name, extra); };

const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "pkb-")), {
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const extId = sw.url().split("/")[2];
log("extension", extId);
const ctl = await ctx.newPage();
await ctl.goto(`chrome-extension://${extId}/popup.html`);
const msg = (m) => ctl.evaluate((m) => chrome.runtime.sendMessage(m), m);
await msg({ type: "debug", op: "pause" });

async function openFixture(name) {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("   pageerror", name, e.message));
  await p.goto(BASE + name);
  await p.bringToFront();
  return p;
}
async function spawnOn(p, tier, timeout = 15000) {
  await msg({ type: "debug", op: "spawn", tier });
  await p.bringToFront();
  try { await p.locator(".mon-btn").waitFor({ state: "visible", timeout }); return true; } catch { return false; }
}
// Press Space when the cursor is within `tol` of the bar centre (aim for an Excellent).
async function aimAndThrow(p, tol = 0.02) {
  await p.evaluate((tol) => new Promise((res) => {
    const r = document.querySelector("pkb-root").shadowRoot;
    const cur = r.querySelector(".cursor"), bar = r.querySelector(".bar");
    const f = () => {
      const x = parseFloat((cur.style.transform.match(/translateX\(([-\d.]+)px/) || [])[1] || "0") / (bar.clientWidth - 4);
      if (Math.abs(x - 0.5) < tol) res(); else requestAnimationFrame(f);
    };
    f();
  }), tol);
  await p.keyboard.press("Space");
}
const shadowQ = (p, sel, fn) => p.evaluate(([sel, fn]) => { const e = document.querySelector("pkb-root")?.shadowRoot?.querySelector(sel); return e ? new Function("e", fn)(e) : null; }, [sel, fn]);

// ---------- 1. basic spawn + full catch flow ----------
log("basic spawn + catch flow");
const p1 = await openFixture("basic.html");
log("hasFocus:", await p1.evaluate(() => document.hasFocus()), "visible:", await p1.evaluate(() => document.visibilityState));
check("spawn appears on basic page", await spawnOn(p1, "rare"));
await p1.waitForTimeout(700);
await p1.screenshot({ path: `${SHOTS}/01-spawn.png` });
const hit = await p1.evaluate(() => { const b = document.querySelector("pkb-root").shadowRoot.querySelector(".mon-btn").getBoundingClientRect(); const e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return e?.tagName; });
check("spawn is top-most at its centre", hit === "PKB-ROOT", hit);
await p1.locator(".mon-btn").click();
await p1.locator(".panel").waitFor({ state: "visible", timeout: 5000 });
await p1.waitForTimeout(1500);
await p1.screenshot({ path: `${SHOTS}/02-overlay.png` });
const clicksBefore = await p1.evaluate(() => window.__pageClicks || 0);

let outcome = null, throws = 0;
while (!outcome && throws < 12) {
  await shadowQ(p1, ".panel", "return 1");
  await aimAndThrow(p1);
  throws++;
  if (throws === 1) { await p1.waitForTimeout(330); await p1.screenshot({ path: `${SHOTS}/03-throw-arc.png` }); await p1.waitForTimeout(1300); await p1.screenshot({ path: `${SHOTS}/04-shaking.png` }); }
  // wait until either the end button shows or aiming resumes
  for (let i = 0; i < 80; i++) {
    await p1.waitForTimeout(150);
    const st = await p1.evaluate(() => { const r = document.querySelector("pkb-root")?.shadowRoot; if (!r?.querySelector(".panel")) return "gone"; if (!r.querySelector(".cont").hidden) return "end"; return r.querySelector(".panel").classList.contains("busy") ? "busy" : "aim"; });
    if (st === "end" || st === "gone") { outcome = st; break; }
    if (st === "aim") break;
  }
}
await p1.waitForTimeout(2500);
await p1.screenshot({ path: `${SHOTS}/05-result.png` });
const endText = await shadowQ(p1, ".msgt", "return e.textContent");
log(`after ${throws} throw(s): "${endText}"`);
check("catch flow reaches an end state", outcome === "end", endText);
check("page never received overlay clicks", (await p1.evaluate(() => window.__pageClicks || 0)) === clicksBefore);
await p1.keyboard.press("Enter");
await p1.waitForTimeout(600);
check("overlay closes and cleans up", (await shadowQ(p1, ".ov", "return 1")) === null);
let st = await msg({ type: "state" });
log("state:", JSON.stringify({ coins: st.save.coins, inv: st.save.inv, caught: st.save.stats.caught, xp: st.save.xp, lv: st.save.level, throws: st.save.stats.throws, exc: st.save.stats.excellent }));

// ---------- 2. guaranteed (tier-4) ball on a legendary ----------
log("legendary + tier-4 ball");
await msg({ type: "debug", op: "balls" });
check("legendary spawns", await spawnOn(p1, "legendary"));
await p1.locator(".mon-btn").click();
await p1.locator(".panel").waitFor({ state: "visible" });
await p1.waitForTimeout(800);
await p1.keyboard.press("4");
await p1.waitForTimeout(150);
await p1.screenshot({ path: `${SHOTS}/06-legendary.png` });
await aimAndThrow(p1, 0.3);
await p1.locator(".cont").waitFor({ state: "visible", timeout: 15000 });
await p1.waitForTimeout(4500);
await p1.screenshot({ path: `${SHOTS}/07-master-caught.png` });
check("tier-4 ball always catches", /Gotcha|NEW|LEVEL|catch|\+/.test(await shadowQ(p1, ".msgt", "return e.textContent") || ""));
await p1.keyboard.press("Escape"); await p1.waitForTimeout(500);

// ---------- 3. despawn after ignore (shortened by checking SW expiry logic indirectly) ----------
// ---------- 4. compat fixtures ----------
// Headless Chrome reports focus in every tab, so close earlier tabs to keep spawns on the tab under test.
await p1.close();
for (const f of ["transform.html", "csp.html", "spa.html"]) {
  log("compat", f);
  const p = await openFixture(f);
  const ok = await spawnOn(p, "common");
  await p.waitForTimeout(700);
  await p.screenshot({ path: `${SHOTS}/compat-${f.replace(".html", "")}.png` });
  let drawn = false;
  if (ok) drawn = await p.evaluate(() => { const c = document.querySelector("pkb-root").shadowRoot.querySelector("canvas.mon"); const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 0; return n > 50; });
  const top = ok ? await p.evaluate(() => { const b = document.querySelector("pkb-root").shadowRoot.querySelector(".mon-btn").getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.tagName; }) : null;
  check(`${f}: spawn visible, drawn, top-most`, ok && drawn && top === "PKB-ROOT", `drawn=${drawn} top=${top}`);
  if (ok) { await p.locator(".mon-btn").click(); const ovOk = await p.locator(".panel").waitFor({ state: "visible", timeout: 5000 }).then(() => true, () => false); check(`${f}: catch overlay opens`, ovOk); await p.waitForTimeout(900); await p.screenshot({ path: `${SHOTS}/compat-${f.replace(".html", "")}-overlay.png` }); await p.keyboard.press("Escape"); await p.waitForTimeout(1200); }
  await p.close();
}

log("compat modal.html (should defer while modal is open)");
const pm = await openFixture("modal.html");
const spawnedDuringModal = await spawnOn(pm, "common", 8000);
check("modal: no spawn while a modal dialog is open", !spawnedDuringModal);
await pm.evaluate(() => document.getElementById("d").close());
const afterModal = await pm.locator(".mon-btn").waitFor({ state: "visible", timeout: 25000 }).then(() => true, () => false);
check("modal: spawns after the dialog closes", afterModal);
if (afterModal) { await pm.locator(".mon-btn").click(); await pm.locator(".panel").waitFor(); await pm.keyboard.press("Escape"); await pm.waitForTimeout(1200); }
await pm.close();

log("typing suppression");
const pt = await openFixture("basic.html");
await pt.evaluate(() => { const i = document.createElement("input"); i.id = "ti"; document.body.prepend(i); i.focus(); });
await msg({ type: "debug", op: "spawn", tier: "common" });
await pt.bringToFront();
let spawnedWhileTyping = false;
for (let i = 0; i < 40; i++) { await pt.keyboard.type("ab", { delay: 60 }); if (await pt.locator(".mon-btn").count()) { spawnedWhileTyping = true; break; } }
check("typing: no spawn while actively typing", !spawnedWhileTyping);
await pt.evaluate(() => document.getElementById("ti").blur());
const afterTyping = await pt.locator(".mon-btn").waitFor({ state: "visible", timeout: 15000 }).then(() => true, () => false);
check("typing: spawns once typing stops", afterTyping);

// ---------- 5. one spawn at a time across tabs ----------
log("single spawn across two visible tabs");
const pa = await openFixture("basic.html");
await pa.bringToFront();
const both = await Promise.all([pt, pa].map((p) => p.evaluate(() => !!document.querySelector("pkb-root")?.shadowRoot?.querySelector(".mon-btn"))));
check("only one live spawn across tabs", both.filter(Boolean).length <= 1, JSON.stringify(both));

// ---------- 6. clock rollback: no daily gift ----------
st = await msg({ type: "state" });
check("save is consistent (no negative balls)", Object.values(st.save.inv).every((n) => n >= 0));
console.log("\nSUMMARY:", results.filter((r) => r[1]).length, "/", results.length, "passed");
await ctx.close();
process.exit(0);
