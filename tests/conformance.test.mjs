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
import { FIELDCRAFT, ROOT, partnerLabels, readJson } from "./helpers.mjs";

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

// Elevation is allowed only as soft neutral shadows: every layer is an offset, a blur of at
// most 32px, no spread, and a dark slate or stone color at no more than 12% opacity. That
// bans neon glow, colored halos and hard drop shadows, without banning a sheet's depth.
const NEUTRAL_SHADOW_LAYER = /^(?:inset\s+)?-?\d+(?:\.\d+)?(?:px)?\s+-?\d+(?:\.\d+)?(?:px)?\s+(\d+(?:\.\d+)?)(?:px)?\s+rgba\(\s*(15,\s*23,\s*42|28,\s*25,\s*23)\s*,\s*(0?\.\d+)\s*\)$/;

function shadowProblems(css) {
  const problems = [];
  for (const [, prop, raw] of css.matchAll(/(box-shadow|--shadow[\w-]*)\s*:\s*([^;}]+)/g)) {
    const value = raw.trim();
    if (value === "none" || /^var\(--shadow[\w-]*\)$/.test(value)) continue;
    for (const layer of value.split(/,(?![^(]*\))/).map((l) => l.trim())) {
      const m = layer.match(NEUTRAL_SHADOW_LAYER);
      if (!m) problems.push(`${prop}: "${layer}" is not a neutral elevation layer`);
      else if (Number(m[1]) > 32 || Number(m[3]) > 0.12) problems.push(`${prop}: "${layer}" is too strong (blur <= 32px, alpha <= 0.12)`);
    }
  }
  return problems;
}

test("design hygiene: neutral elevation only; no glow, gradients, glass blur, neon purple or cyan, or side stripes", async () => {
  const banned = [
    [/text-shadow\s*:/, "text-shadow"],
    [/drop-shadow\(/, "drop-shadow filter"],
    [/(linear|radial|conic)-gradient/, "gradient"],
    [/backdrop-filter|filter\s*:\s*blur/, "blur"],
    [/border-left\s*:\s*(?:[2-9]|\d{2})px/, "thick border-left stripe"],
    [/border-left(-color)?\s*:[^;]*(#(?!d5dbe3|e7ebf0|e3e7ed|e7e2d8)[0-9a-f]{3,6}|var\(--(emerald|cobalt|amber|crimson))/i, "colored border-left stripe"],
    [/border-left-width\s*:\s*(?:[2-9]|\d{2})px/, "thick border-left stripe"],
    [/#(7c3aed|8b5cf6|a855f7|6d28d9|9333ea|22d3ee|06b6d4|00ffff|0ff\b|c084fc|d946ef)/i, "neon purple/cyan"],
  ];
  const palettes = {
    "site/styles.css": ["#f3f1eb", "#fcfbf8", "#eae6dc", "#cfc9bc", "#9b9486", "#14161a", "#0a6b4b", "#9a5b13", "#b42318"],
    "demo-shop/styles.css": ["#f6f3ee", "#ffffff", "#111827", "#047857", "#1d4ed8", "#b45309", "#b91c1c"],
  };
  for (const [file, palette] of Object.entries(palettes)) {
    const css = await readFile(path.join(ROOT, file), "utf8");
    for (const [pattern, label] of banned) assert.doesNotMatch(css, pattern, `${file}: ${label}`);
    assert.deepEqual(shadowProblems(css), [], `${file}: shadows`);
    for (const color of palette) assert.ok(css.toLowerCase().includes(color), `${file} uses the palette color ${color}`);
    assert.match(css, /JetBrains Mono/);
  }
});

test("design hygiene: the shadow rule rejects glow and accepts soft elevation", () => {
  assert.deepEqual(shadowProblems(".a { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04), 0 8px 24px rgba(15, 23, 42, 0.05); }"), []);
  assert.deepEqual(shadowProblems(":root { --shadow-x: 0 1px 2px rgba(28, 25, 23, 0.06); } .b { box-shadow: var(--shadow-x); }"), []);
  assert.equal(shadowProblems(".c { box-shadow: 0 0 24px rgba(34, 211, 238, 0.6); }").length, 1, "cyan glow");
  assert.equal(shadowProblems(".d { box-shadow: 0 0 0 4px rgba(15, 23, 42, 0.1); }").length, 1, "spread ring");
  assert.equal(shadowProblems(".e { box-shadow: 0 20px 60px rgba(15, 23, 42, 0.3); }").length, 1, "heavy drop shadow");
  assert.equal(shadowProblems(".f { box-shadow: 0 2px 4px #000; }").length, 1, "hex shadow");
});

test("BeaconGrid allows exactly its five labelled partners and Fieldcraft remains a closed provider", async () => {
  const bg = await readJson("site/agent-manifest.json");
  const network = await readJson("site/beacongrid.network.json");
  const front = network.tools.find((t) => t.name === bg.networks[0].front_man);
  const labels = partnerLabels(FIELDCRAFT);
  assert.equal(bg.peer_policy.mode, "closed");
  assert.deepEqual(bg.allowed_peers, Object.keys(labels).map((url) => new URL(url).origin));
  assert.deepEqual(network.link_labels, labels);
  assert.deepEqual(front.tools.filter((ref) => /^https?:/.test(ref)), Object.keys(labels));
  const { registerActions } = await import("../site/site-actions.js");
  const actions = new Map();
  registerActions({ register: (action) => actions.set(action.name, action) });
  const state = await actions.get("get_registry_state").execute({});
  assert.deepEqual(state.partners, Object.entries(labels).map(([networkUrl, name]) => ({ name, networkUrl, page: new URL("./", networkUrl).href })));
  assert.deepEqual(state.partner, state.partners[0]);
  const fc = await readJson("demo-shop/agent-manifest.json");
  assert.equal(fc.peer_policy.mode, "closed");
  assert.deepEqual(fc.allowed_peers, []);
  assert.equal(fc.networks[0].name, "fieldcraft");
  assert.equal(bg.networks[0].name, "beacongrid");
});
