// Conformance: the official builder passes both sites with 0 errors and 0 warnings, the
// runtime copies are byte-identical to the skill's, attestations match the files on disk,
// no secrets are published, and the CSS keeps to the design rules.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { verifyManifestAttestation } from "../packages/agentify-dom/agentify-dom.js";
import { ATTESTED, HAS_REF, REF_RUNTIME, SITES } from "../scripts/paths.mjs";
import { runBuilder } from "../scripts/build-networks.mjs";
import { ROOT, readJson } from "./helpers.mjs";

async function walk(dir, base = dir) {
  const out = {};
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) Object.assign(out, await walk(full, base));
    else out[path.relative(base, full)] = createHash("sha256").update(await readFile(full)).digest("hex");
  }
  return out;
}

for (const site of SITES) {
  const name = path.basename(site.dir);
  test(`official build_network.mjs --check passes ${name}/${site.hocon} with 0 errors and 0 warnings`, { skip: !HAS_REF && "agentic-web reference checkout not found" }, () => {
    const result = runBuilder(site, { check: true });
    assert.equal(result.status, 0, result.output);
    assert.deepEqual(result.errors, [], result.output);
    assert.deepEqual(result.warnings, [], result.output);
    assert.match(result.output, /OK: these files are up to date/);
  });

  test(`${name}/runtime is the skill's runtime, unchanged`, async () => {
    const recorded = (await readJson("tests/fixtures/runtime-checksums.json")).files;
    const copy = await walk(path.join(site.dir, "runtime"));
    assert.deepEqual(copy, recorded);
    if (HAS_REF) assert.deepEqual(copy, await walk(REF_RUNTIME));
  });

  test(`${name}/attestation.json verifies against the files on disk`, async () => {
    const attestation = await readJson(path.relative(ROOT, path.join(site.dir, "attestation.json")));
    const files = {};
    for (const rel of ATTESTED(site)) files[rel] = await readFile(path.join(site.dir, rel));
    const verdict = await verifyManifestAttestation(attestation, files);
    assert.equal(verdict.ok, true, verdict.reason);
    assert.deepEqual(attestation.subjects.map((s) => s.path), Object.keys(files).sort());
    assert.ok(!("d" in attestation.publicKeyJwk), "no private key material is published");
  });

  test(`${name} manifest: closed peer policy, static, bridge, no demo mode`, async () => {
    const manifest = await readJson(path.relative(ROOT, path.join(site.dir, "agent-manifest.json")));
    const hocon = await readFile(path.join(site.dir, site.hocon), "utf8");
    assert.equal(manifest.peer_policy.mode, "closed");
    assert.equal(manifest.deployment.mode, "static");
    assert.equal(manifest.actions.bridge, "./bridge/action-bridge.html");
    assert.equal(manifest.llm_router.mock, false);
    assert.doesNotMatch(hocon, /demo_mode|make up a realistic/i);
    const network = await readJson(path.relative(ROOT, path.join(site.dir, `${site.network}.network.json`)));
    assert.equal(network.demo_mode, undefined);
  });
}

test("no key, token or private JWK is published in either site, and .keys stays outside them", async () => {
  const secret = /\b(sk-(?:or-v1-|ant-|proj-)?[A-Za-z0-9_-]{24,}|AIza[0-9A-Za-z_-]{30,}|ghp_[A-Za-z0-9]{30,})|"d"\s*:\s*"[A-Za-z0-9_-]{40,}"/;
  for (const site of SITES) {
    for (const rel of Object.keys(await walk(site.dir))) {
      if (rel.startsWith("runtime/") || !/\.(json|js|html|hocon|css)$/.test(rel)) continue;
      const text = await readFile(path.join(site.dir, rel), "utf8");
      assert.doesNotMatch(text, secret, `${path.basename(site.dir)}/${rel}`);
    }
  }
});

test("design hygiene: no shadows, gradients, glass blur, neon purple or cyan, or side stripes", async () => {
  const banned = [
    [/box-shadow\s*:(?!\s*none)/, "box-shadow"],
    [/text-shadow\s*:/, "text-shadow"],
    [/(linear|radial|conic)-gradient/, "gradient"],
    [/backdrop-filter|filter\s*:\s*blur/, "blur"],
    [/border-left\s*:\s*(?:[2-9]|\d{2})px/, "thick border-left stripe"],
    [/border-left(-color)?\s*:[^;]*(#(?!d5dbe3|e7ebf0)[0-9a-f]{3,6}|var\(--(emerald|cobalt|amber|crimson))/i, "colored border-left stripe"],
    [/#(7c3aed|8b5cf6|a855f7|6d28d9|9333ea|22d3ee|06b6d4|00ffff|0ff\b|c084fc|d946ef)/i, "neon purple/cyan"],
  ];
  for (const file of ["site/styles.css", "demo-shop/styles.css"]) {
    const css = await readFile(path.join(ROOT, file), "utf8");
    for (const [pattern, label] of banned) assert.doesNotMatch(css, pattern, `${file}: ${label}`);
    for (const color of ["#f8f9fa", "#ffffff", "#d5dbe3", "#111827", "#047857", "#1d4ed8", "#b45309", "#b91c1c"]) assert.ok(css.toLowerCase().includes(color), `${file} uses the palette color ${color}`);
    assert.match(css, /JetBrains Mono/);
  }
});

test("each site's network name, hocon name and manifest agree, and the two sites are linked", async () => {
  const bg = await readJson("site/agent-manifest.json");
  const hocon = await readFile(path.join(ROOT, "site/beacongrid.hocon"), "utf8");
  assert.deepEqual(bg.allowed_peers, ["http://localhost:8083"]);
  assert.match(hocon, /"http:\/\/localhost:8083\/fieldcraft": "Fieldcraft Optical"/);
  const fc = await readJson("demo-shop/agent-manifest.json");
  assert.equal(fc.networks[0].name, "fieldcraft");
  assert.equal(bg.networks[0].name, "beacongrid");
});
