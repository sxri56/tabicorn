// Verifies the exact Chrome Web Store upload: unpacks store/<game>-<version>.zip and checks it.
//   1. static: manifest.json at the zip root, MV3, minimal permissions, version matches package.json,
//      no source maps / dev files, no remote code or network calls, no dev-only handlers
//   2. browser (skip with --static): loads the unpacked zip as-is (service worker starts, popup renders,
//      debug intents refused), then a copy with site access pre-granted runs test/release-smoke.mjs
//      (starts the fixtures server on :8765 itself if it isn't already running).
// usage: node scripts/verify-zip.mjs [path/to.zip] [--static]
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, existsSync, readdirSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { execFileSync, spawn } from "node:child_process";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const zip = process.argv.slice(2).find((a) => !a.startsWith("--")) || `store/tabicorn-${pkg.version}.zip`;
const staticOnly = process.argv.includes("--static");
if (!existsSync(zip)) { console.error(`No zip at ${zip}. Build it first: node build.mjs --store --pack=startup`); process.exit(1); }

let fails = 0;
const check = (name, ok, extra = "") => { if (!ok) fails++; console.log(ok ? "  PASS" : "  FAIL", name, extra); };

// ---- unzip (central directory; stored or deflated entries) ----
const buf = readFileSync(zip);
const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
const count = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
const entries = {};
for (let i = 0; i < count; i++) {
  const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
  const name = buf.toString("utf8", p + 46, p + 46 + nlen);
  const ds = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
  const raw = buf.subarray(ds, ds + csize);
  entries[name] = method === 8 ? inflateRawSync(raw) : raw;
  p += 46 + nlen + xlen + clen;
}
const names = Object.keys(entries);
const out = mkdtempSync(path.join(tmpdir(), "zipcheck-"));
for (const n of names) { if (n.endsWith("/")) continue; mkdirSync(path.join(out, path.dirname(n)), { recursive: true }); writeFileSync(path.join(out, n), entries[n]); }

console.log(`\n${zip}: ${names.length} files, ${(buf.length / 1024).toFixed(0)} KB zipped\n\nStatic checks`);
check("manifest.json at the zip root", names.includes("manifest.json"));
const m = JSON.parse(entries["manifest.json"]?.toString() || "{}");
check("Manifest V3", m.manifest_version === 3);
check(`description fits the store limit (${(m.description || "").length}/132)`, (m.description || "").length > 0 && m.description.length <= 132);
check(`name fits the store limit (${(m.name || "").length}/75)`, (m.name || "").length > 0 && m.name.length <= 75);
check(`version ${m.version} matches package.json`, m.version === pkg.version);
check("permissions are exactly storage + scripting + activeTab", JSON.stringify([...(m.permissions || [])].sort()) === JSON.stringify(["activeTab", "scripting", "storage"]), JSON.stringify(m.permissions));
check("no install-time host_permissions (site access is optional only)", !m.host_permissions);
check("optional site access is http/https only", (m.optional_host_permissions || []).every((h) => /^https?:\/\/\*\/\*$/.test(h)));
check("no content_scripts, web_accessible_resources, externally_connectable", !m.content_scripts && !m.web_accessible_resources && !m.externally_connectable);
check("no CSP loosening", !m.content_security_policy);
check("128px icon present", !!entries[m.icons?.["128"]]);
check("no source maps, tests, docs or dot-files", !names.some((n) => /\.map$|^test\/|\.md$|(^|\/)\./.test(n)), names.filter((n) => /\.map$|^test\/|\.md$|(^|\/)\./.test(n)).join(", "));
const js = names.filter((n) => n.endsWith(".js")).map((n) => [n, entries[n].toString()]);
const remote = js.flatMap(([n, t]) => (t.match(/https?:\/\/[^\s"'`)]+/g) || []).filter((u) => !/^https?:\/\/\*\/\*$/.test(u)).map((u) => `${n}: ${u}`));
check("no hard-coded URLs in code", remote.length === 0, remote.join(" | "));
check("no eval / new Function / importScripts", !js.some(([, t]) => /\beval\(|new Function\(|importScripts\(/.test(t)));
check("no XHR / WebSocket / sendBeacon", !js.some(([, t]) => /XMLHttpRequest|WebSocket|sendBeacon/.test(t)));
const fetches = js.flatMap(([n, t]) => (t.match(/fetch\([^)]{0,40}/g) || []).map((f) => `${n}: ${f}`));
check("fetch only reads the extension's own files", fetches.every((f) => f.includes("chrome.runtime.getURL")), fetches.join(" | "));
check("dev-only debug handlers stripped", !js.some(([, t]) => /fakeHost|catchIds/.test(t)));

if (!staticOnly) {
  console.log("\nBrowser checks (the unpacked zip, exactly as uploaded)");
  const { chromium } = await import("playwright");
  const launch = (ext) => chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "zipl-")), {
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const ctx = await launch(out);
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker", { timeout: 20000 }).catch(() => null));
  check("service worker starts", !!sw);
  if (sw) {
    const pop = await ctx.newPage(); await pop.goto(sw.url().replace("sw.js", "popup.html"));
    check("popup renders with the game name", (await pop.title()).includes(m.name) || (await pop.textContent("body")).includes(m.name));
    check("debug intents refused", (await pop.evaluate(() => chrome.runtime.sendMessage({ type: "debug", op: "coins" }))).error === "dev only");
    const st = await pop.evaluate(() => chrome.runtime.sendMessage({ type: "state" }));
    check(`state loads (${st.total} characters, ${(st.save && Object.keys(st.save).length) || 0} save fields)`, !!st.save && st.total > 0);
  }
  await ctx.close();
  console.log("\nFull spawn + catch smoke test (same zip, site access pre-granted, fixtures on :8765)");
  const granted = out + "-granted";
  execFileSync(process.execPath, ["scripts/make-test-build.mjs", out, granted], { stdio: "inherit" });
  mkdirSync("test/shots", { recursive: true });
  // start the local test pages unless `npm run fixtures` is already running
  const up = () => new Promise((res) => { const c = net.connect(8765, "127.0.0.1", () => { c.end(); res(true); }); c.on("error", () => res(false)); });
  let server = null;
  if (!(await up())) {
    server = spawn(process.execPath, ["test/server.mjs"], { stdio: "ignore" });
    for (let i = 0; i < 50 && !(await up()); i++) await new Promise((r) => setTimeout(r, 100));
  }
  try { execFileSync(process.execPath, ["test/release-smoke.mjs"], { stdio: "inherit", env: { ...process.env, EXT_DIR: granted } }); }
  catch { fails++; console.log("  FAIL release smoke test crashed"); }
  finally { server?.kill(); }
}
console.log(fails ? `\n✗ ${fails} check(s) failed` : `\n✓ ${zip} is ready to upload`);
process.exit(fails ? 1 : 0);
