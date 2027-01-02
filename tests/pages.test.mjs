// The committed docs/ is the published build (npm run build): it calls the hosted
// Fieldcraft, is signed for the hosted origins, scores 100/100 there, and matches the
// sources byte for byte apart from the files the build rewrites.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { verifyManifestAttestation } from "../packages/agentify-dom/agentify-dom.js";
import { ATTESTED, HOSTED, SITES } from "../scripts/paths.mjs";
import { probeSite } from "../site/verifier.js";
import { ROOT, fieldcraftBridge, partnerLabels, readJson, readText } from "./helpers.mjs";

const HOSTED_SITES = [
  { site: SITES[0], folder: "docs", base: HOSTED.pages, origins: [new URL(HOSTED.pages).origin] },
  { site: SITES[1], folder: "docs/demo-shop", base: HOSTED.partner, origins: [new URL(HOSTED.partner).origin, new URL(HOSTED.pages).origin] },
];

test("published BeaconGrid keeps all five HTTPS networks and four external origins under closed policy", async () => {
  const network = await readJson("docs/beacongrid.network.json");
  const front = network.tools.find((t) => t.name === "beacongrid_desk");
  const manifest = await readJson("docs/agent-manifest.json");
  const labels = partnerLabels(HOSTED.partner);
  assert.deepEqual(network.link_labels, labels);
  assert.deepEqual(front.tools.filter((ref) => /^https?:/.test(ref)), Object.keys(labels));
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.deepEqual(manifest.allowed_peers, Object.keys(labels).map((url) => new URL(url).origin));
  assert.equal(manifest.allowed_peers.filter((origin) => origin !== new URL(HOSTED.pages).origin).length, 4);
  const { App } = await import("../docs/app.js");
  assert.deepEqual(App.page.get_registry_state().partners.map((p) => p.networkUrl), Object.keys(labels));
  assert.deepEqual((await readJson("docs/demo-shop/agent-manifest.json")).allowed_peers, []);
  for (const file of ["docs/beacongrid.network.json", "docs/beacongrid.hocon", "docs/agent-manifest.json"]) assert.doesNotMatch(await readText(file), /localhost|127\.0\.0\.1/, file);
  assert.ok((await readText("docs/partner-config.js")).includes(`export const PARTNER_BASE = "${HOSTED.partner}";`));
  // The source tree keeps the local partner for development.
  assert.match(await readText("site/beacongrid.network.json"), /"http:\/\/localhost:8083\/fieldcraft"/);
});

/** Serve a docs folder at its hosted address, as GitHub Pages and Cloudflare Pages do. */
const hostedFetch = (base, folder) => async (url) => {
  const headers = { "access-control-allow-origin": "*" };
  if (!String(url).startsWith(base)) throw new TypeError("Failed to fetch");
  try {
    return new Response(await readFile(path.join(ROOT, folder, new URL(url).pathname.slice(new URL(base).pathname.length))), { status: 200, headers });
  } catch {
    return new Response("Not found", { status: 404, headers });
  }
};

for (const { site, folder, base, origins } of HOSTED_SITES) {
  test(`${folder} is signed for its hosted origin and scores 100/100 Attested there`, async () => {
    const attestation = await readJson(`${folder}/attestation.json`);
    const files = {};
    for (const rel of ATTESTED(site)) files[rel] = await readFile(path.join(ROOT, folder, rel));
    const verdict = await verifyManifestAttestation(attestation, files);
    assert.equal(verdict.ok, true, verdict.reason);
    assert.deepEqual(attestation.origins, origins);
    const passport = await probeSite(base, { fetch: hostedFetch(base, folder), bridgeProbe: fieldcraftBridge, callerOrigin: new URL(HOSTED.pages).origin });
    assert.deepEqual([passport.score, passport.tier], [100, "attested"], passport.checks.filter((c) => c.points < c.weight).map((c) => c.detail).join(" "));
    // The same publisher key as the source tree signs, so pins made before still match.
    assert.equal(attestation.keyFingerprint, (await readJson(path.relative(ROOT, path.join(site.dir, "attestation.json")))).keyFingerprint);
  });
}

async function files(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await files(rel, base)));
    else out.push(path.relative(base, rel));
  }
  return out;
}

test("docs/ is in step with site/ and demo-shop/", async () => {
  // What the build writes itself; every other published file is a copy of its source.
  const rewritten = {
    site: ["agent-manifest.json", "attestation.json", "beacongrid.hocon", "beacongrid.network.json", "index.html", "partner-config.js"],
    "demo-shop": ["attestation.json"],
  };
  for (const [source, target] of [["site", "docs"], ["demo-shop", "docs/demo-shop"]]) {
    for (const rel of await files(source)) {
      if (rewritten[source].includes(rel)) continue;
      assert.ok((await readFile(path.join(ROOT, source, rel))).equals(await readFile(path.join(ROOT, target, rel))), `${target}/${rel} differs from ${source}/${rel}: run npm run build`);
    }
  }
});
