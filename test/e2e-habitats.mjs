// Habitats + website secrets. Uses dev-only ops: "choose" (roll the real spawn choice N times for a URL) and
// "fakeHost" (make the next real spawns think they're on a given host/path/hour). Needs a pack with habitats.
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import path from "node:path";
const EXT = path.resolve(process.env.EXT_DIR || "dist-test");
const results = []; const check = (n, ok, x = "") => { results.push(ok); console.log(ok ? "  PASS" : "  FAIL", n, x); };
const log = (...a) => console.log("•", ...a);
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "pkh-")), { ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const ctl = await ctx.newPage(); await ctl.goto(sw.url().replace("sw.js", "popup.html"));
const msg = (m) => ctl.evaluate((m) => chrome.runtime.sendMessage(m), m);
const choose = (url, n = 3000) => msg({ type: "debug", op: "choose", url, n });
const state = () => msg({ type: "state" });
const N = 3000;

log("habitat odds (no route)");
let r = await choose("https://x.com/home", N);
check("x.com leans toward its habitat (~half of spawns)", r.habitat > N * 0.35 && r.habitat < N * 0.75, `${r.habitat}/${N}`);
r = await choose("https://m.x.com/home", N);
check("subdomains count (m.x.com)", r.habitat > N * 0.35);
r = await choose("https://example.com/", N);
check("unrelated site: no habitat spawns", r.habitat === 0);
r = await choose("https://notx.com/", N);
check("look-alike domain doesn't match (notx.com)", r.habitat === 0);

log("routes override habitats and secrets");
await msg({ type: "route", id: "sandhill" });
r = await choose("https://x.com/home", N);
check("route on: no habitat spawns", r.habitat === 0);
r = await choose("https://github.com/a/b/issues", 50);
check("route on: no secrets", Object.keys(r.secret).length === 0);
await msg({ type: "route", id: null });

log("secrets");
r = await choose("https://github.com/someone/thing/issues/12", 50);
check("issues page: the CONTRIBUTING secret", r.secret.contributing === 50, JSON.stringify(r.secret));
r = await choose("https://github.com/someone/thing", 50);
check("plain repo page: no secret", !r.secret.contributing);
await msg({ type: "debug", op: "fakeHost", host: "x.com", path: "/home", hour: 2 });
r = await choose("https://ignored/", 20);
check("x.com at 2am: the doomscroll secret", r.secret.doomscroll === 20, JSON.stringify(r.secret));
await msg({ type: "debug", op: "fakeHost", host: "x.com", path: "/home", hour: 14 });
r = await choose("https://ignored/", 20);
check("x.com at 2pm: no doomscroll", !r.secret.doomscroll);
await msg({ type: "debug", op: "fakeHost" });

log("finding a secret in-game");
const page = await ctx.newPage(); await page.goto("http://127.0.0.1:8765/basic.html");
const T = () => page.evaluate(() => document.querySelector("pkb-root")?.shadowRoot.querySelector(".msgt")?.textContent || "");
async function aimThrow() {
  await page.evaluate(() => new Promise((res) => { const r = document.querySelector("pkb-root").shadowRoot, c = r.querySelector(".cursor"), b = r.querySelector(".bar"); const f = () => { const x = parseFloat((c.style.transform.match(/translateX\(([-\d.]+)px/) || [])[1] || 0) / (b.clientWidth - 4); Math.abs(x - 0.5) < 0.3 ? res() : requestAnimationFrame(f); }; f(); }));
  await page.keyboard.press("Space");
}
async function encounter() {
  await msg({ type: "debug", op: "due" }); await page.bringToFront();
  await page.locator(".mon-btn").waitFor({ timeout: 20000 }); await page.locator(".mon-btn").click(); await page.locator(".panel").waitFor(); await page.waitForTimeout(1500);
}
// burn the tutorial encounters' special-casing: mark engaged
await ctl.evaluate(async () => { const { save } = await chrome.storage.local.get("save"); save.stats.engaged = 5; save.stats.spawns = 5; save.stats.caught = 3; await chrome.storage.local.set({ save }); });
await msg({ type: "debug", op: "fakeHost", host: "github.com", path: "/someone/thing/issues" });
await msg({ type: "debug", op: "balls" });
let s0 = (await state()).save;
await encounter();
check("secret encounter shows its line", /CONTRIBUTING/.test(await T()), (await T()).slice(0, 120));
await page.keyboard.press("4"); await aimThrow();
let saw = false; for (let i = 0; i < 80 && !saw; i++) { await page.waitForTimeout(250); saw = /SECRET FOUND/.test(await T()); }
let s1 = (await state()).save;
check("in-game SECRET FOUND message", saw);
check("secret recorded once and paid (150 coins + 2 Warm Intros)", !!s1.secrets.contributing && s1.inv.b2 >= s0.inv.b2 + 2, `b2 ${s0.inv.b2}->${s1.inv.b2}`);
await page.locator(".cont").waitFor({ timeout: 15000 }); await page.keyboard.press("Enter"); await page.waitForTimeout(800);
r = await choose("https://github.com/someone/thing/issues/12", 50);
check("a found secret doesn't repeat", !r.secret.contributing);

log("habitat catch bonus");
await msg({ type: "debug", op: "fakeHost", host: "uwaterloo.ca", path: "/" });
let bonus = false;
for (let i = 0; i < 8 && !bonus; i++) {
  await msg({ type: "debug", op: "balls" }); await encounter();
  const home = /On campus/.test(await T());
  await page.keyboard.press("4"); await aimThrow();
  for (let k = 0; k < 60; k++) { await page.waitForTimeout(250); const t = await T(); if (/Habitat bonus/.test(t)) { bonus = home; break; } if (/^NEW|LEVEL|TASK|SECRET|ROUTE|MILESTONE/.test(t)) break; }
  await page.locator(".cont").waitFor({ timeout: 15000 }).catch(() => {}); await page.keyboard.press("Enter"); await page.waitForTimeout(800);
}
check("catching on home turf pays a Habitat bonus", bonus);
await msg({ type: "debug", op: "fakeHost" });

await msg({ type: "pickStarter", pid: 73 }); // v1.2: past the onboarding gate so the stats are on screen
await ctl.reload(); await ctl.waitForTimeout(400);
check("popup stats show Secrets found", await ctl.evaluate(() => /Secrets found\s*1\//.test(document.body.innerText)));

const ok = results.filter(Boolean).length;
console.log(`\nSUMMARY ${ok}/${results.length} passed`);
await ctx.close(); process.exit(ok === results.length ? 0 : 1);
