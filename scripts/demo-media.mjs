// Records README media from the Tabicorn (startup) pack: docs/media/demo.gif (spawn → catch) + screenshots.
// Usage: node scripts/demo-media.mjs   (needs Python 3 + Pillow to encode the GIF; CHROME_PATH optional)
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, readFileSync, writeFileSync, mkdtempSync, copyFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import http from "node:http";
import path from "node:path";

const OUT = path.resolve("docs/media");
const FR = path.join(mkdtempSync(path.join(tmpdir(), "frames-")));
mkdirSync(OUT, { recursive: true });

execFileSync(process.execPath, ["build.mjs", "--pack=startup"], { stdio: "ignore" });
execFileSync(process.execPath, ["scripts/make-test-build.mjs", "dist-startup", "dist-startup-media"], { stdio: "ignore" });

const demo = readFileSync("test/fixtures/demo.html");
const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(demo); }).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const DEMO = `http://127.0.0.1:${server.address().port}/`;

const EXT = path.resolve("dist-startup-media");
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "media-")), {
  // channel "chromium" = full Chromium in new headless mode; the default headless shell can't load extensions
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, viewport: { width: 960, height: 640 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const ctl = await ctx.newPage(); await ctl.goto(sw.url().replace("sw.js", "popup.html"));
const msg = (m) => ctl.evaluate((m) => chrome.runtime.sendMessage(m), m);
await msg({ type: "debug", op: "pause" });
for (const op of ["coins", "balls", "level", "level"]) await msg({ type: "debug", op });
await msg({ type: "debug", op: "dex", count: 6 });
await msg({ type: "pickStarter", pid: 73 }); // v1.2: skip the onboarding card
// buddy in the corner for flavour
const st = (await msg({ type: "state" })).save;
await msg({ type: "setBuddy", pid: +Object.keys(st.dex)[1] });
// first encounters are a tutorial (coaching text); burn them so the GIF shows the normal flow
await ctl.evaluate(async () => {
  const { save } = await chrome.storage.local.get("save");
  save.stats.engaged = 5; save.stats.caught = Math.max(save.stats.caught, 3);
  await chrome.storage.local.set({ save });
});

// Real site by default (the University of Waterloo homepage, a Waterloo habitat); falls back to the local fixture page.
const SITE = process.env.DEMO_URL || "https://uwaterloo.ca/";
const page = await ctx.newPage();
try { await page.goto(SITE, { waitUntil: "domcontentloaded", timeout: 20000 }); } catch { console.log("couldn't load " + SITE + ", using the local demo page"); await page.goto(DEMO); }
await page.bringToFront();
await page.waitForTimeout(2500);
// best effort: close a cookie banner so it isn't in the GIF
for (const t of [/^accept/i, /^agree/i, /^got it/i, /^ok$/i]) { const b = page.getByRole("button", { name: t }).first(); if (await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); await page.waitForTimeout(600); break; } }

// ---- frame recorder (runs alongside the scripted actions) ----
const frames = []; let rec = false;
async function recordLoop() {
  while (rec) {
    const t = Date.now();
    const buf = await page.screenshot({ type: "jpeg", quality: 85 }).catch(() => null);
    if (buf) { const f = path.join(FR, `${String(frames.length).padStart(4, "0")}.jpg`); writeFileSync(f, buf); frames.push({ f, t }); }
    const wait = 70 - (Date.now() - t); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
}
rec = true; const loop = recordLoop();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await sleep(700);
await msg({ type: "spawnHere", pid: +(process.env.DEMO_PID || 80) }); await page.bringToFront(); // 80 = WaterlooWorks Refresher
await page.locator(".mon-btn").waitFor({ timeout: 8000 });
await sleep(1700);
const box = await page.locator(".mon-btn").boundingBox();
await page.mouse.move(480, 240);
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 14 });
await sleep(400);
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await page.locator(".panel").waitFor();
await sleep(1500);
await page.keyboard.press("4"); // star orb: guaranteed, so the demo always ends in a catch
await sleep(300);
await page.evaluate(() => new Promise((res) => { const r = document.querySelector("pkb-root").shadowRoot, c = r.querySelector(".cursor"), b = r.querySelector(".bar"); const f = () => { const x = parseFloat((c.style.transform.match(/translateX\(([-\d.]+)px/) || [])[1] || 0) / (b.clientWidth - 4); Math.abs(x - 0.5) < 0.02 ? res() : requestAnimationFrame(f); }; f(); }));
await page.keyboard.press("Space");
await page.locator(".cont").waitFor({ timeout: 20000 });
await sleep(3200);
rec = false; await loop;

// still screenshots
await page.screenshot({ path: `${OUT}/catch.png` });
await page.keyboard.press("Enter"); await sleep(800);
const pop = await ctx.newPage(); await pop.setViewportSize({ width: 380, height: 600 }); await pop.goto(sw.url().replace("sw.js", "popup.html"));
await pop.addStyleTag({ content: "#devBadge,#devtools,#status{display:none!important}" });
for (const tab of ["dex", "trainer", "store"]) {
  await pop.click(`[data-tab=${tab}]`); await pop.waitForTimeout(400);
  if (tab === "dex") { await pop.click(".tile.got"); await pop.waitForTimeout(200); }
  await pop.screenshot({ path: `${OUT}/popup-${tab}.png` });
}
await ctx.close(); server.close();

// encode GIF (timings from real capture times)
const list = path.join(FR, "list.json");
writeFileSync(list, JSON.stringify(frames.map((x, i) => ({ f: x.f, d: i + 1 < frames.length ? frames[i + 1].t - x.t : 1500 }))));
const PY = process.platform === "win32" ? "python" : "python3";
execFileSync(PY, ["-c", `
import json,sys
from PIL import Image
fr=json.load(open(sys.argv[1])); out=sys.argv[2]
imgs=[]; durs=[]; acc=999
for x in fr:
    if imgs and acc < 90: durs[-1]+=int(x['d']); acc+=int(x['d']); continue
    acc=int(x['d'])
    im=Image.open(x['f']).convert('RGB').resize((720,480), Image.LANCZOS)
    imgs.append(im.quantize(colors=96, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)); durs.append(max(40,min(1500,int(x['d']/1.6))))
durs[-1]=2200
imgs[0].save(out, save_all=True, append_images=imgs[1:], duration=durs, loop=0, optimize=False, disposal=1)
print(len(imgs),'frames')
# second pass: re-saving lets Pillow store only changed regions per frame (~2-3x smaller)
g=Image.open(out); fr=[]; d=[]
for i in range(g.n_frames): g.seek(i); fr.append(g.copy()); d.append(g.info.get('duration',100))
fr[0].save(out, save_all=True, append_images=fr[1:], duration=d, loop=0, disposal=1)
`, list, `${OUT}/demo.gif`], { stdio: "inherit" });
rmSync(FR, { recursive: true, force: true });
console.log("✓ docs/media: demo.gif, catch.png, popup-dex.png, popup-trainer.png, popup-store.png");
process.exit(0);
