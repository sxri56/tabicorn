// One command for the whole e2e suite: builds dist/ + dist-test/, starts the fixtures server on :8765
// (unless it's already running), runs every suite in order, prints a summary, stops the server.
// usage: npm run test:all
import { execFileSync, spawn } from "node:child_process";
import net from "node:net";

const SUITES = ["test/e2e.mjs", "test/e2e-stage2.mjs", "test/e2e-stage3.mjs", "test/e2e-stage4.mjs", "test/e2e-status.mjs", "test/e2e-routes.mjs", "test/e2e-habitats.mjs", "test/e2e-traits.mjs", "test/e2e-onboarding.mjs"];
const up = () => new Promise((res) => { const c = net.connect(8765, "127.0.0.1", () => { c.end(); res(true); }); c.on("error", () => res(false)); });

console.log("building dist/ + dist-test/ ...");
execFileSync(process.execPath, ["build.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/make-test-build.mjs"], { stdio: "inherit" });

let server = null;
if (!(await up())) {
  server = spawn(process.execPath, ["test/server.mjs"], { stdio: "ignore" });
  for (let i = 0; i < 50 && !(await up()); i++) await new Promise((r) => setTimeout(r, 100));
}
const results = [];
for (const f of SUITES) {
  console.log(`\n=== ${f} ===`);
  try { execFileSync(process.execPath, [f], { stdio: "inherit" }); results.push([f, "ran"]); }
  catch { results.push([f, "CRASHED"]); }
}
server?.kill();
console.log("\nSUITES:"); for (const [f, r] of results) console.log(`  ${r === "ran" ? "ran    " : "CRASHED"} ${f}`);
console.log('\nEach suite prints its own PASS/FAIL lines above; look for "FAIL".');
process.exit(results.some(([, r]) => r !== "ran") ? 1 : 0);
