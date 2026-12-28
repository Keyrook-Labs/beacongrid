// Everything a reviewer would check, in one command:
//   1. agentify-dom's build is current and under 15,000 bytes (scripts/build-lib.mjs --check)
//   2. the official build_network.mjs --check passes both sites with 0 errors, 0 warnings
//   3. the Node test suite (tests/*.test.mjs)
import { spawnSync } from "node:child_process";
import path from "node:path";
import { ROOT } from "./paths.mjs";

const steps = [
  ["agentify-dom build", [path.join(ROOT, "scripts", "build-lib.mjs"), "--check"]],
  ["official builder, both networks", [path.join(ROOT, "scripts", "build-networks.mjs"), "--check"]],
  ["node tests", ["--test", path.join(ROOT, "tests", "*.test.mjs")]],
];

for (const [label, args] of steps) {
  console.log(`\n▸ ${label}`);
  const run = spawnSync(process.execPath, args, { stdio: "inherit", cwd: ROOT });
  if (run.status !== 0) {
    console.error(`\n✕ ${label} failed.`);
    process.exit(1);
  }
}
console.log("\n✓ verify: library, both networks and all tests pass.");
