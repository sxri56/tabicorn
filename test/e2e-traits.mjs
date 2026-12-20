// Page-trait encounters: 404 -> The Pivot, paywall -> Ghostwriter, dark sites -> the night crew.
// Detection runs on real fixture pages; odds use the dev-only "choose" op. Needs a pack with pageTraits.
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import path from "node:path";
const EXT = path.resolve(process.env.EXT_DIR || "dist-test"), BASE = "http://127.0.0.1:8765/";
const results = []; const check = (n, ok, x = "") => { results.push(ok); console.log(ok ? "  PASS" : "  FAIL", n, x); };
const log = (...a) => console.log("•", ...a);
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "pkt-")), { ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
const ctl = await ctx.newPage(); await ctl.goto(sw.url().replace("sw.js", "popup.html"));
const msg = (m) => ctl.evaluate((m) => chrome.runtime.sendMessage(m), m);
const choose = (traits, n = 3000, url = "https://example.com/") => msg({ type: "debug", op: "choose", url, n, traits });

log("detection on real pages");
const want = { "basic.html": {}, "dark.html": { dark: true }, "paywall.html": { paywall: true }, "notfound.html": { notFound: true } };
for (const [f, exp] of Object.entries(want)) {
  const p = await ctx.newPage(); await p.goto(BASE + f); await p.waitForTimeout(300);
  const t = await msg({ type: "debug", op: "traits", url: BASE + f });
  const ok = ["dark", "paywall", "notFound"].every((k) => !!t[k] === !!exp[k]);
  check(`${f}: detected ${JSON.stringify(exp)}`, ok, JSON.stringify(t));
  await p.close();
}

log("odds");
let r = await choose({ notFound: true }, 200);
const pivot = Object.keys(r.pids)[0]; // The Pivot: the one character a 404 page always brings
check("404: always The Pivot", Object.keys(r.pids).length === 1 && r.pids[pivot] === 200, JSON.stringify(r.pids).slice(0, 80));
r = await choose({}, 20000);
check("The Pivot never spawns at random", !r.pids[pivot]);
r = await choose({ paywall: true }, 3000);
const ghost = Object.entries(r.pids).sort((a, b) => b[1] - a[1])[0];
check("paywall: the Ghostwriter about half the time", ghost[1] > 1200 && ghost[1] < 1800, JSON.stringify(ghost));
r = await choose({ dark: true }, 4000);
check("dark site: the night crew shows up a lot more", r.habitat > 4000 * 0.12, `${r.habitat} crew spawns`);
await msg({ type: "route", id: "soma" });
r = await choose({ notFound: true, paywall: true, dark: true }, 400);
check("route on: no trait spawns", !r.pids[pivot] && r.habitat === 0);
await msg({ type: "route", id: null });

log("a real 404 spawn");
await ctl.evaluate(async () => { const { save } = await chrome.storage.local.get("save"); save.stats.engaged = 5; save.stats.spawns = 5; save.stats.caught = 3; await chrome.storage.local.set({ save }); });
const p = await ctx.newPage(); await p.goto(BASE + "notfound.html"); await p.bringToFront();
await msg({ type: "debug", op: "due" }); await p.bringToFront();
await p.locator(".mon-btn").waitFor({ timeout: 20000 }); await p.locator(".mon-btn").click(); await p.locator(".panel").waitFor(); await p.waitForTimeout(1500);
const txt = await p.evaluate(() => document.querySelector("pkb-root").shadowRoot.querySelector(".panel").textContent);
check("The Pivot spawns on a real 404 page with its line", /THE PIVOT/.test(txt) && /new direction/.test(txt), txt.slice(0, 120));

const ok = results.filter(Boolean).length;
console.log(`\nSUMMARY ${ok}/${results.length} passed`);
await ctx.close(); process.exit(ok === results.length ? 0 : 1);
