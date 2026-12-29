// Build both networks with the official agentify-website builder, then sign them.
//   1. build packages/agentify-dom/agentify-dom.js and vendor it into site/lib, demo-shop/lib
//   2. node <skill>/scripts/build_network.mjs <hocon> --manifest <manifest>   (each site)
//   3. sign each site's attestation.json
// Fails on any builder error or warning. Usage: node scripts/build-networks.mjs [--check]
import { spawnSync } from "node:child_process";
import path from "node:path";
import { BUILDER, HAS_REF, ROOT, SITES } from "./paths.mjs";
import { signSite } from "./sign-attestations.mjs";

const check = process.argv.includes("--check");
const beaconGridOnly = process.argv.includes("--beacongrid-only");

/**
 * Run the official builder on one site.
 *
 * :return: {ok, status, output, warnings, errors}: the builder's WARNING: and ERROR: lines.
 */
export function runBuilder(site, { check: checkOnly = false } = {}) {
  const args = [BUILDER, path.join(site.dir, site.hocon), "--manifest", path.join(site.dir, "agent-manifest.json")];
  if (checkOnly) args.push("--check");
  const run = spawnSync(process.execPath, args, { encoding: "utf8" });
  const output = `${run.stdout}${run.stderr}`;
  const lines = output.split("\n");
  const warnings = lines.filter((line) => line.startsWith("WARNING: "));
  const errors = lines.filter((line) => line.startsWith("ERROR: "));
  return { ok: run.status === 0 && !errors.length, status: run.status, output, warnings, errors };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!HAS_REF) {
    console.error(`The agentic-web reference checkout is missing at ${BUILDER}. Set AGENTIC_WEB_REF.`);
    process.exit(1);
  }
  const sites = beaconGridOnly ? [SITES[0]] : SITES;
  const lib = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build-lib.mjs"), ...process.argv.slice(2)], { stdio: "inherit" });
  if (lib.status !== 0) process.exit(1);
  let failed = false;
  for (const site of sites) {
    const result = runBuilder(site, { check });
    console.log(`\n== ${path.relative(ROOT, site.dir)}/${site.hocon}\n${result.output.trim()}`);
    if (!result.ok || result.warnings.length) {
      console.error(`\n${site.hocon}: ${result.ok ? "" : "errors"}${result.warnings.length ? ` ${result.warnings.length} warning(s)` : ""}`);
      failed = true;
    }
  }
  if (failed) process.exit(1);
  if (!check) for (const site of sites) await signSite(site);
  console.log(`\n${beaconGridOnly ? "BeaconGrid network" : "Both networks"} built: 0 errors, 0 warnings.`);
}
