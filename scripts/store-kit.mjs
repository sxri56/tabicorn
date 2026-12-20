// Generates everything the Chrome Web Store asks for, from the ORIGINAL pack only:
//   store/kit/screenshot-1..5.png (1280x800), promo-small.png (440x280), promo-marquee.png (1400x560),
//   icon-128.png. Then runs the IP guard over the kit. (Listing text: store/SUBMISSION.md.)
// Usage: node scripts/store-kit.mjs   (set CHROME_PATH to use a specific Chrome for Testing binary)
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, readFileSync, writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ipGuard } from "./ip-guard.mjs";

const PACK_ID = "startup";
const KIT = path.resolve("store/kit");
const { PACK, NAMES, TIER_IDS } = await import(pathToFileURL(path.resolve(`content/${PACK_ID}/pack.js`)).href);
if (PACK.personalOnly) { console.error("Refusing: kit must come from a publishable pack."); process.exit(1); }

// 1. builds: store build (the thing you upload) + a dev build of the same pack for scripted screenshots
execFileSync(process.execPath, ["build.mjs", "--store", `--pack=${PACK_ID}`], { stdio: "inherit" });
execFileSync(process.execPath, ["build.mjs", `--pack=${PACK_ID}`], { stdio: "ignore" });
execFileSync(process.execPath, ["scripts/make-test-build.mjs", `dist-${PACK_ID}`, `dist-${PACK_ID}-kit`], { stdio: "ignore" });
const manifest = JSON.parse(readFileSync("dist-store/manifest.json", "utf8"));
rmSync(KIT, { recursive: true, force: true }); mkdirSync(KIT, { recursive: true });

// 2. local page to play on
const demo = readFileSync("test/fixtures/demo.html");
const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(demo); }).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const DEMO = `http://127.0.0.1:${server.address().port}/`;

const EXT = path.resolve(`dist-${PACK_ID}-kit`);
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "kit-")), {
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const popupURL = sw.url().replace("sw.js", "popup.html");
const ctl = await ctx.newPage(); await ctl.goto(popupURL);
const msg = (m) => ctl.evaluate((m) => chrome.runtime.sendMessage(m), m);
await msg({ type: "debug", op: "pause" });
for (const op of ["coins", "coins", "coins", "balls", "items"]) await msg({ type: "debug", op });
for (let i = 0; i < 3; i++) await msg({ type: "debug", op: "level" });
await msg({ type: "debug", op: "dex", count: 14 });
await msg({ type: "pickStarter", pid: 73 }); // v1.2: skip the onboarding card in the shots
const st = (await msg({ type: "state" })).save;
await msg({ type: "setBuddy", pid: +Object.keys(st.dex)[2] });

// backdrop: the University of Waterloo homepage by default (KIT_URL=local uses the bundled sample page); falls back if it won't load
const SITE = process.env.KIT_URL === "local" ? DEMO : process.env.KIT_URL || "https://uwaterloo.ca/";
const page = await ctx.newPage();
try {
  await page.goto(SITE, { waitUntil: "domcontentloaded", timeout: 20000 });
  if (/consent\.|\/sorry\//.test(page.url())) throw new Error("consent or bot wall");
} catch (e) { console.log(`couldn't use ${SITE} (${e.message}), using the sample page`); await page.goto(DEMO); }
await page.bringToFront(); await page.waitForTimeout(1500);
for (const t of [/^accept all/i, /^reject all/i, /^accept/i, /^got it/i]) { const b = page.getByRole("button", { name: t }).first(); if (await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); await page.waitForTimeout(600); break; } }
await page.evaluate(() => document.activeElement?.blur());
// blur photos on real sites (they often show real people); logos and icons stay sharp
const blurPhotos = () => page.url() === DEMO ? null : page.evaluate(() => {
  for (const e of document.querySelectorAll("img, picture, video, iframe")) {
    const r = e.getBoundingClientRect();
    if (r.width >= 160 && r.height >= 120) e.style.filter = "blur(16px)";
  }
  for (const e of document.querySelectorAll("body *")) {
    if (e.dataset.kitBlur || e.closest("pkb-root, pkb-buddy, #kitcap")) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 160 || r.height < 120 || getComputedStyle(e).backgroundImage === "none" || !/url\(/.test(getComputedStyle(e).backgroundImage)) continue;
    e.dataset.kitBlur = "1";
    const o = document.createElement("div");
    o.style.cssText = "position:absolute;inset:0;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);pointer-events:none;z-index:0";
    if (getComputedStyle(e).position === "static") e.style.position = "relative";
    e.prepend(o);
  }
});
await blurPhotos(); await page.waitForTimeout(400);
const caption = (text) => page.evaluate((t) => {
  document.getElementById("kitcap")?.remove();
  const d = document.createElement("div"); d.id = "kitcap"; d.textContent = t;
  d.style.cssText = "position:fixed;left:0;right:0;bottom:0;padding:18px 0;text-align:center;font:700 26px/1.2 system-ui,sans-serif;color:#fff;background:linear-gradient(transparent,rgba(20,20,30,.82) 40%);z-index:2147483000;pointer-events:none";
  document.body.append(d);
}, text);
const shot = async (n) => { await blurPhotos(); await page.waitForTimeout(150); return page.screenshot({ path: `${KIT}/screenshot-${n}.png` }); };

// screenshot 1: a character appears on a normal page (+ the buddy in the corner)
await msg({ type: "spawnHere", pid: +(process.env.KIT_PID || 77) }); await page.bringToFront(); // 77 = The Co-op Legend (Waterloo)
await page.locator(".mon-btn").waitFor(); await page.waitForTimeout(1600);
await caption("Founders, VCs and startup legends show up on the pages you browse");
await shot(1);
// screenshot 2: the catch screen
await page.locator(".mon-btn").click(); await page.locator(".panel").waitFor(); await page.waitForTimeout(4200);
await caption("Time your pitch: land it in the gold zone for an Excellent");
await shot(2);
// screenshot 3: the catch moment
await page.keyboard.press("4");
await page.evaluate(() => new Promise((res) => { const r = document.querySelector("pkb-root").shadowRoot, c = r.querySelector(".cursor"), b = r.querySelector(".bar"); const f = () => { const x = parseFloat((c.style.transform.match(/translateX\(([-\d.]+)px/) || [])[1] || 0) / (b.clientWidth - 4); Math.abs(x - 0.5) < 0.02 ? res() : requestAnimationFrame(f); }; f(); }));
await page.keyboard.press("Space");
await page.getByText(/Signed!/).first().waitFor({ timeout: 20000 }); await page.waitForTimeout(350); // the signed moment, before any task toast
await caption("Sign them, earn coins, level up");
await shot(3);
await page.locator(".cont").waitFor({ timeout: 20000 });
await page.keyboard.press("Enter"); await page.waitForTimeout(700);

// popup captures (dev bits hidden)
async function popupShot(tab) {
  const p = await ctx.newPage(); await p.setViewportSize({ width: 380, height: 600 }); await p.goto(popupURL);
  await p.addStyleTag({ content: "#devBadge,#devtools,#status{display:none!important}" });
  await p.click(`[data-tab=${tab}]`); await p.waitForTimeout(400);
  if (tab === "dex") { await p.click(".tile.got"); await p.waitForTimeout(200); }
  const b = await p.screenshot(); await p.close(); return b.toString("base64");
}
await msg({ type: "route", id: "soma" }); // trainer shot shows a route running
const [dexPng, storePng, trainerPng] = [await popupShot("dex"), await popupShot("store"), await popupShot("trainer")];
const b64 = (f) => readFileSync(f).toString("base64");
const sprite = (id) => b64(`content/${PACK_ID}/assets/sprites/${PACK.defaultSet}/${id}.png`);
const comp = async (file, w, h, body) => {
  const p = await ctx.newPage(); await p.setViewportSize({ width: w, height: h });
  await p.setContent(`<!doctype html><html><body style="margin:0;width:${w}px;height:${h}px;overflow:hidden;font-family:system-ui,sans-serif">${body}</body></html>`);
  await p.waitForTimeout(150); await p.screenshot({ path: `${KIT}/${file}` }); await p.close();
};
const bg = "background:linear-gradient(135deg,#2c3e78,#4b6cc1 55%,#7fb0ff)";
const popImg = (d) => `<img src="data:image/png;base64,${d}" style="width:380px;height:600px;border:4px solid #202028;box-shadow:10px 10px 0 rgba(0,0,0,.3);image-rendering:auto">`;
// screenshot 4 + 5: popup tabs on a branded background
await comp("screenshot-4.png", 1280, 800, `<div style="${bg};width:100%;height:100%;display:flex;align-items:center;justify-content:center;gap:70px">
  <div style="color:#fff;max-width:420px"><div style="font:800 46px/1.1 system-ui">Build your ${PACK.dex}</div><p style="font:22px/1.4 system-ui;opacity:.9">${NAMES.length - 1} characters across seven tiers, from D up to the rainbow SSS. Viral variants are 1 in 256.</p></div>${popImg(dexPng)}</div>`);
await comp("screenshot-5.png", 1280, 800, `<div style="${bg};width:100%;height:100%;display:flex;align-items:center;justify-content:center;gap:40px">
  ${popImg(trainerPng)}${popImg(storePng)}<div style="color:#fff;max-width:300px"><div style="font:800 40px/1.1 system-ui">Routes, daily tasks, a buddy & a shop</div><p style="font:20px/1.4 system-ui;opacity:.9">Run SF and campus routes for faster spawns. Warm Intros, Term Sheets, perks and a Hype Train. No ads, no accounts, no tracking.</p></div></div>`);
// promo tiles
const icon = b64(`content/${PACK_ID}/assets/icons/icon128.png`);
const picks = [TIER_IDS.d[0], TIER_IDS.b[0], TIER_IDS.a[0], TIER_IDS.s[0]]; // one per tier band, low to high
const row = (px) => picks.map((id) => `<img src="data:image/png;base64,${sprite(id)}" style="height:${px}px;image-rendering:pixelated">`).join("");
await comp("promo-small.png", 440, 280, `<div style="${bg};width:440px;height:280px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:#fff">
  <div style="display:flex;align-items:center;gap:12px"><img src="data:image/png;base64,${icon}" style="width:54px;image-rendering:pixelated"><span style="font:800 44px/1 system-ui">${PACK.gameName}</span></div>
  <div style="display:flex;gap:14px;align-items:flex-end">${row(64)}</div><div style="font:600 17px system-ui;opacity:.92">Sign startup legends while you browse</div></div>`);
await comp("promo-marquee.png", 1400, 560, `<div style="${bg};width:1400px;height:560px;display:flex;align-items:center;justify-content:center;gap:80px;color:#fff">
  <div><div style="display:flex;align-items:center;gap:18px"><img src="data:image/png;base64,${icon}" style="width:96px;image-rendering:pixelated"><span style="font:800 86px/1 system-ui">${PACK.gameName}</span></div>
  <div style="font:600 30px system-ui;opacity:.92;margin-top:14px">Sign startup legends on the pages you browse</div></div>
  <div style="display:flex;gap:26px;align-items:flex-end">${row(150)}</div></div>`);
copyFileSync(`content/${PACK_ID}/assets/icons/icon128.png`, `${KIT}/icon-128.png`);
await ctx.close(); server.close();

// 3. listing text
const summary = `Catch ${PACK.creatures} that pop up on the pages you browse. Timing-based throws, a collection to fill, a buddy. Offline.`.slice(0, 132);
// Listing, privacy and reviewer text live in store/SUBMISSION.md (hand-written); this script only makes images.
const findings = await ipGuard(KIT);
if (findings.length) { console.error("✋ IP guard found problems in the store kit:"); for (const f of findings) console.error("  " + f); process.exit(1); }
console.log(`✓ Store kit ready in store/kit (IP guard passed)`);
process.exit(0);
