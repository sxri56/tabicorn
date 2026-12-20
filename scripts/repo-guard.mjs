import { statSync } from "node:fs";
import { join } from "node:path";
// Repo guard: scans every file git would commit (tracked + new, minus .gitignore'd) for third-party IP.
// Runs as the pre-commit hook (.githooks/pre-commit) and in CI. Exit 1 = do not commit/publish.
//   node scripts/repo-guard.mjs           check what git would commit
//   node scripts/repo-guard.mjs --all     check every file in the folder (no git needed)
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { scanFiles, walk, personalPackId } from "./ip-guard.mjs";

const ALLOWED = ["scripts/ip-guard.mjs"]; // the blocklist itself has to name what it blocks
const root = process.cwd();
let files;
if (process.argv.includes("--all") || !existsSync(".git")) {
  const skipDirs = /^(node_modules|\.git|dist[^/]*|store|extension[^/]*|local|test\/shots)(\/|$)/;
  files = walk(root).map((f) => path.relative(root, f).replace(/\\/g, "/")).filter((f) => !skipDirs.test(f) && f !== ".pack");
  const pid = personalPackId();
  if (pid) files = files.filter((f) => !f.startsWith(`content/${pid}/`));
} else {
  files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" }).split("\n").filter(Boolean).filter((f) => existsSync(join(root, f))); // skip tracked files deleted from disk
  const pid = personalPackId();
  if (pid && files.some((f) => f.startsWith(`content/${pid}/`))) {
    console.error(`✋ The personal pack (content/${pid}/) is visible to git. It must stay in .gitignore.`);
    process.exit(1);
  }
  if (files.includes(".pack")) { console.error("✋ .pack must be gitignored."); process.exit(1); }
}
// Assets are never committed: the repo is code only. Art lives in gitignored content packs.
const IMG = /\.(png|gif|webp|jpe?g|ico|bmp|svg|psd|aseprite|ase)$/i;
// One exception: README showcase media in docs/media/ (png/gif, < 4 MB). Still IP-scanned below.
const MEDIA = /^docs\/media\/[\w.-]+\.(png|gif)$/i;
const isMedia = (f) => MEDIA.test(f) && statSync(join(root, f)).size < 4 * 1024 * 1024;
const assetFiles = files.filter((f) => (IMG.test(f) && !isMedia(f)) || (f.startsWith("content/") && f !== "content/example/pack.js"));
if (assetFiles.length && !process.argv.includes("--all")) {
  console.error(`✋ ${assetFiles.length} asset/content file(s) would be committed. Art and content packs stay out of the repo:`);
  for (const f of assetFiles.slice(0, 20)) console.error("  " + f);
  process.exit(1);
}
const findings = await scanFiles(root, files, ALLOWED);
if (findings.length) {
  console.error(`✋ Repo guard: ${findings.length} third-party IP finding(s). Nothing should be committed until these are gone:`);
  for (const f of findings.slice(0, 60)) console.error("  " + f);
  process.exit(1);
}
console.log(`✓ Repo guard: ${files.length} files clean.`);
