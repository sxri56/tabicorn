// IP guard: blocks third-party franchise IP from anything we publish.
//   node scripts/ip-guard.mjs <dir>     scan a built extension folder (run automatically by `build.mjs --store`)
//   node scripts/repo-guard.mjs         scan every file git would commit (pre-commit hook + CI)
// Checks:
//   1. text files for franchise names, item names, trainer classes, slogans and verbatim game lines,
//      after decoding \xE9 / \u00e9 / HTML-entity escapes (so nothing hides behind character codes)
//   2. file paths for the same terms
//   3. if a local personal pack is configured (gitignored `.pack` file), its creature names and a
//      byte-for-byte comparison against its images
// The term list below is a blocklist: it names franchise terms only so they can be refused.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const TERMS = [
  /pok[eé]/i, /\bpocket\s*monsters?\b/i, /\bnintendo\b/i, /\bgame\s*freak\b/i, /\bcreatures\s+inc\b/i,
  /\b(great|ultra|master|safari|premier|luxury|dusk|quick|timer|repeat|net|dive|nest|heal|friend|level|lure|moon|love|heavy|fast|sport|park|dream|beast)\s*ball\b/i,
  /\brazz\b/i, /\bnanab\b/i, /\bpinap\b/i, /\blucky\s*egg\b/i, /\bincense\b/i, /\bstardust\b/i,
  /\bgotcha!/i, /broke\s+free/i, /appeared\s+to\s+be\s+caught/i, /almost\s+had\s+it/i, /\bwild\s+\S+\s+appeared!/i,
  /\bteam\s+rocket\b/i, /\bprofessor\s+oak\b/i, /\bgym\s+leader\b/i, /\bbug\s+catcher\b/i, /\bace\s+trainer\b/i,
  /\bpallet\s+town\b/i, /\bkanto\b/i, /\bred\s*\/\s*blue\b/i,
  /gotta\s+catch/i, /catch\s+['’]?em\s+all/i, /catch\s+them\s+all!/i, /\bfan[-\s]made\b/i,
  /\bgo[-\s]*style\b/i, /\bniantic\b/i, /\bpkmn\b/i, /\bash\s+ketchum\b/i, /\btrainer\s+battles?\b/i, /\bwild\s+\S+\s+seen\b/i,
  /\bpikachu\b/i, /\bmewtwo\b/i, /\bcharizard\b/i, /\bbulbasaur\b/i, /\bsquirtle\b/i, /\beevee\b/i,
];

const TEXT_EXT = new Set([".js", ".mjs", ".cjs", ".json", ".html", ".css", ".md", ".txt", ".svg", ".yml", ".yaml", ".py", ".sh", ""]);
const IMG_EXT = new Set([".png", ".gif", ".webp", ".jpg", ".jpeg", ".ico"]);

export function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
function decode(s) {
  return s
    .replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u\{?([0-9a-f]{4,5})\}?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&eacute;/gi, "é").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const md5 = (b) => createHash("md5").update(b).digest("hex");

// The personal pack id lives in a local, gitignored `.pack` file, never in the public repo.
export function personalPackId() {
  try { return readFileSync(".pack", "utf8").trim() || null; } catch { return null; }
}

async function loadRules() {
  const terms = [...TERMS];
  const protectedImages = new Map();
  const id = personalPackId();
  const dir = id ? path.resolve("content", id) : null;
  if (dir && existsSync(`${dir}/pack.js`)) {
    const { NAMES, PACK } = await import(pathToFileURL(`${dir}/pack.js`).href);
    const own = new Set(PACK?.ownAssets || []); // files in that pack that are our own art, not third-party
    for (const n of NAMES.slice(1)) {
      const base = n.replace(/[♀♂]/g, "").trim();
      if (base.length > 2) terms.push(new RegExp(`(^|[^\\p{L}])${escRe(base)}(?=$|[^\\p{L}])`, "iu"));
    }
    if (existsSync(`${dir}/assets`)) for (const f of walk(`${dir}/assets`)) {
      const rel = path.relative(`${dir}/assets`, f).replace(/\\/g, "/");
      if (IMG_EXT.has(path.extname(f).toLowerCase()) && !own.has(rel)) protectedImages.set(md5(readFileSync(f)), path.relative(dir, f));
    }
  }
  return { terms, protectedImages };
}

// Scan an explicit list of files (relative to root). `skip` = files allowed to name terms (this blocklist).
export async function scanFiles(root, files, skip = []) {
  const { terms, protectedImages } = await loadRules();
  const findings = [];
  for (const rel of files) {
    if (skip.includes(rel)) continue;
    const f = path.join(root, rel);
    for (const re of terms) if (re.test(rel)) findings.push(`path   ${rel}  matches ${re}`);
    const ext = path.extname(f).toLowerCase();
    if (IMG_EXT.has(ext)) {
      const hit = protectedImages.get(md5(readFileSync(f)));
      if (hit) findings.push(`image  ${rel} is identical to a protected personal-pack asset (${hit})`);
    } else if (TEXT_EXT.has(ext) || path.basename(f).startsWith(".")) {
      let text; try { text = decode(readFileSync(f, "utf8")); } catch { continue; }
      for (const re of terms) {
        const m = text.match(re);
        if (m) { const i = m.index ?? 0; findings.push(`text   ${rel}: "${text.slice(Math.max(0, i - 25), i + 35).replace(/\s+/g, " ")}"  (${re})`); }
      }
    }
  }
  return findings;
}

export async function ipGuard(dir) {
  const root = path.resolve(dir);
  return scanFiles(root, walk(root).map((f) => path.relative(root, f).replace(/\\/g, "/")));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  if (!dir) { console.error("usage: node scripts/ip-guard.mjs <dir>"); process.exit(2); }
  const f = await ipGuard(dir);
  if (f.length) { console.error(`✋ ${f.length} finding(s):`); for (const x of f) console.error("  " + x); process.exit(1); }
  console.log(`✓ ${dir}: clean`);
}
