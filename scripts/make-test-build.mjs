// <src> + site access pre-granted, so automated tests skip the permission prompt.
// usage: node scripts/make-test-build.mjs [src=dist] [out=dist-test]
import { cpSync, rmSync, readFileSync, writeFileSync } from "node:fs";
const [src = "dist", out = "dist-test"] = process.argv.slice(2);
rmSync(out, { recursive: true, force: true });
cpSync(src, out, { recursive: true });
const m = JSON.parse(readFileSync(`${out}/manifest.json`, "utf8"));
m.host_permissions = ["http://*/*", "https://*/*"];
writeFileSync(`${out}/manifest.json`, JSON.stringify(m, null, 2));
