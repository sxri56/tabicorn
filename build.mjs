// Builds the extension from the engine (src/) + one content pack (content/<pack>/).
//
//   node build.mjs                          dev build, your local pack (.pack) or original -> dist/
//   node build.mjs --release                release build, same pack                       -> dist-release/
//   node build.mjs --pack=startup           dev build, Tabicorn pack      -> dist-startup/
//   node build.mjs --store                  STORE build: release + IP guard + upload zip -> dist-store/, store/*.zip
//
// The store target refuses any pack marked personalOnly and fails if the IP guard finds anything.
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ipGuard, personalPackId } from "./scripts/ip-guard.mjs";
import { zipDir } from "./scripts/zip.mjs";

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const store = process.argv.includes("--store");
const release = store || process.argv.includes("--release");
// default: the local personal pack named in the gitignored .pack file (if any), else the original pack
const PUBLIC_PACK = "startup"; // the game people download (Tabicorn)
const defaultPack = personalPackId() || [PUBLIC_PACK, "original"].find((p) => existsSync(`content/${p}/pack.js`)) || "example";
const packId = arg("pack") || (store ? PUBLIC_PACK : defaultPack);
const packDir = path.resolve("content", packId);
if (!existsSync(`${packDir}/pack.js`)) { console.error(`No content pack at content/${packId}/pack.js` + ([PUBLIC_PACK, "original"].includes(packId) ? "\n(The original game's content is private and not in the public repo. Try --pack=example.)" : "")); process.exit(1); }
if (!existsSync(`${packDir}/assets`)) { console.error(`content/${packId}/assets is missing.` + (packId === "example" ? " Run: npm run example" : "")); process.exit(1); }
const { PACK, NAMES } = await import(pathToFileURL(`${packDir}/pack.js`).href);

if (store && PACK.personalOnly) {
  console.error(`\n✋ STORE BUILD REFUSED: content pack "${packId}" is marked personalOnly (it contains third-party IP).\n   Build the store version from an original pack: node build.mjs --store --pack=startup\n`);
  process.exit(1);
}

const out = store ? "dist-store" : (release ? "dist-release" : "dist") + (packId === defaultPack ? "" : `-${packId}`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const common = {
  bundle: true, minify: !process.argv.includes("--nomin"), target: "chrome120", legalComments: "none", logLevel: "warning",
  define: { __DEV__: String(!release), __SHADOW__: JSON.stringify(release ? "closed" : "open"), __LEGACY__: String(!store) },
  alias: { pack: `${packDir}/pack.js` },
};
await build({ ...common, entryPoints: ["src/sw.js"], format: "esm", outfile: `${out}/sw.js` });
await build({ ...common, entryPoints: ["src/popup.js"], format: "esm", outfile: `${out}/popup.js` });
await build({ ...common, entryPoints: ["src/loader.js"], format: "iife", outfile: `${out}/loader.js` });
await build({ ...common, entryPoints: ["src/game.js"], format: "iife", outfile: `${out}/game.js` });
await build({ ...common, entryPoints: ["src/buddy.js"], format: "iife", outfile: `${out}/buddy.js` });

const manifest = JSON.parse(readFileSync("src/manifest.json", "utf8"));
manifest.name = PACK.gameName + (release ? "" : " (dev)");
manifest.description = PACK.description;
manifest.action.default_title = PACK.gameName;
writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest, null, 2));

// popup.html: fill {{tokens}} from the pack
const tokens = {
  gameName: PACK.gameName, creature: PACK.creature, creatures: PACK.creatures, dex: PACK.dex, player: PACK.player,
  total: String(NAMES.length - 1), footer: PACK.footer || "Offline. No accounts, no tracking.", bagHint: "Catch gear and treats are picked in the catch screen (keys 1–4 and 5–6).",
};
const esc = (v) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const html = readFileSync("src/popup.html", "utf8").replace(/\{\{(\w+)\}\}/g, (_, k) => {
  if (!(k in tokens)) throw new Error(`popup.html: unknown token {{${k}}}`);
  return esc(tokens[k]);
});
writeFileSync(`${out}/popup.html`, html);
cpSync("src/popup.css", `${out}/popup.css`);
for (const d of ["sprites", "items", "icons"]) cpSync(`${packDir}/assets/${d}`, `${out}/${d}`, { recursive: true });
// every character needs a sprite in every art set, or its spawn fails at runtime
const missing = Object.keys(PACK.spriteSets || { main: 1 }).flatMap((set) =>
  NAMES.slice(1).map((_, i) => `sprites/${set}/${i + 1}.png`).filter((f) => !existsSync(`${packDir}/assets/${f}`)));
if (missing.length) { console.error(`\n✋ Missing sprites: ${missing.join(", ")}`); process.exit(1); }

const sz = (f) => { const b = readFileSync(`${out}/${f}`); return `${f.padEnd(10)} ${String(b.length).padStart(6)} B min  ${String(gzipSync(b).length).padStart(5)} B gz`; };
console.log(`${out}  (pack: ${packId}${PACK.personalOnly ? ", PERSONAL ONLY" : ""}, ${NAMES.length - 1} creatures)`);
for (const f of ["loader.js", "buddy.js", "game.js", "sw.js", "popup.js"]) console.log("  " + sz(f));

if (store) {
  const findings = await ipGuard(out);
  if (findings.length) {
    console.error(`\n✋ IP GUARD FAILED: ${findings.length} problem(s) in ${out}/ — nothing was packaged.`);
    for (const f of findings.slice(0, 40)) console.error(`   ${f}`);
    process.exit(1);
  }
  console.log("\n✓ IP guard passed: no third-party names, terms, game lines or sprites found.");
  mkdirSync("store", { recursive: true });
  const zipName = `store/${PACK.gameName.replace(/[^\w-]+/g, "-").toLowerCase()}-${manifest.version}.zip`;
  await zipDir(out, zipName);
  console.log(`✓ Upload-ready zip: ${zipName}`);
}
