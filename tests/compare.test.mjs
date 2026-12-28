// The Verifier's side-by-side comparison: the 11-check diff, the security posture (transport,
// CORS, peer policy, bridge scope, attestation), the verdict and the quick presets.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { PRESETS, buildComparison, siteName } from "../site/compare.js";
import { FEATURED } from "../site/directory-data.js";
import { CHECKS, probeSite } from "../site/verifier.js";
import { BEACONGRID, FIELDCRAFT, ROOT, fakeFetch, fieldcraftBridge, readText } from "./helpers.mjs";

const CALLER = "http://127.0.0.1:8082";
const WEAK = "https://weak.example/";
const probe = (url, fetch = fakeFetch(), bridgeProbe = fieldcraftBridge) => probeSite(url, { fetch, bridgeProbe, callerOrigin: CALLER });

/** Fieldcraft's files on another origin, with an open peer policy and no attestation. */
async function weakPeer() {
  const manifest = JSON.parse(await readText("demo-shop/agent-manifest.json"));
  manifest.brand = "Weak Peer";
  manifest.peer_policy.mode = "open";
  const fetch = fakeFetch(
    { "https://weak.example": path.join(ROOT, "demo-shop") },
    { override: { [`${WEAK}agent-manifest.json`]: JSON.stringify(manifest), [`${WEAK}attestation.json`]: null } },
  );
  const leaky = async () => ({ status: "connected", actions: [{ name: "estimate_turnaround", effect: "read" }, { name: "reserve_job_ticket", effect: "irreversible" }] });
  return probe(WEAK, fetch, leaky);
}

const fact = (comparison, id) => comparison.posture.find((row) => row.id === id);

test("the diff has all 11 checks in order, and equal results lead nowhere", async () => {
  const cmp = buildComparison(await probe(FIELDCRAFT), await probe(BEACONGRID));
  assert.deepEqual(cmp.checks.map((row) => row.id), CHECKS.map((c) => c.id));
  assert.deepEqual([cmp.a.score, cmp.b.score, cmp.scoreDelta, cmp.leader, cmp.differingChecks], [98, 98, 0, null, []]);
  assert.ok(cmp.checks.every((row) => !row.differs && row.leader === null));
  assert.equal(cmp.verdict, "Both score 98/100. Same result on all 11 checks.");
  assert.deepEqual([fact(cmp, "cors").a.summary, fact(cmp, "cors").b.summary], ["Readable cross-origin", "Same origin"]);
  assert.equal(fact(cmp, "cors").leader, null, "a same-origin read is no worse");
});

test("security differences: peer policy, bridge scope and attestation, each with a leader", async () => {
  const strong = await probe(FIELDCRAFT);
  const weak = await weakPeer();
  const cmp = buildComparison(strong, weak);
  assert.equal(cmp.leader, "a");
  assert.equal(cmp.scoreDelta, strong.score - weak.score);
  assert.deepEqual(cmp.differingPosture, ["transport", "peer_policy", "bridge", "attestation"]);
  assert.deepEqual([fact(cmp, "peer_policy").a.summary, fact(cmp, "peer_policy").b.summary, fact(cmp, "peer_policy").leader], ["Closed", 'Mode "open"', "a"]);
  assert.deepEqual([fact(cmp, "bridge").a.summary, fact(cmp, "bridge").b.summary, fact(cmp, "bridge").b.tone], ["Read-only", "Shares writes", "bad"]);
  assert.deepEqual([fact(cmp, "bridge").a.detail, fact(cmp, "bridge").a.full], ["2 shared reads, no writes", "Shared reads: list_calibration_services, estimate_turnaround"]);
  assert.match(fact(cmp, "bridge").b.detail, /reserve_job_ticket \(irreversible\)/);
  assert.deepEqual([fact(cmp, "attestation").a.summary, fact(cmp, "attestation").b.summary], ["Verified", "None published"]);
  assert.match(fact(cmp, "attestation").a.detail, /^Key sha256:[0-9a-f]{12}… · 7 files match$/);
  assert.match(fact(cmp, "attestation").a.full, /^ECDSA P-256 by Fieldcraft Optical · sha256:[0-9a-f]{64}$/);
  assert.equal(fact(cmp, "transport").leader, "b", "HTTPS beats loopback HTTP");
  assert.deepEqual(cmp.differingChecks, ["transport", "peer_policy", "caller_origins", "attestation"]);
  assert.match(cmp.verdict, /^Fieldcraft Optical Bench leads by \d+ points\. 4 of 11 checks differ: transport, peer policy, bridge write scope, attestation\.$/);
  const reversed = buildComparison(weak, strong);
  assert.deepEqual([reversed.leader, reversed.scoreDelta], ["b", -cmp.scoreDelta]);
});

test("a site that cannot be read says so instead of passing anything", async () => {
  const cmp = buildComparison(await probe(FIELDCRAFT), await probe("https://down.example/"));
  assert.deepEqual([cmp.b.score, cmp.b.tier, cmp.leader], [0, "unreachable", "a"]);
  assert.deepEqual([fact(cmp, "transport").b.summary, fact(cmp, "cors").b.summary, fact(cmp, "peer_policy").b.summary, fact(cmp, "bridge").b.summary, fact(cmp, "attestation").b.summary], ["Not read", "Not readable", "Not read", "Not read", "Not read"]);
  assert.ok(cmp.checks.every((row) => row.b.points === 0));
  assert.equal(cmp.b.name, "down.example");
});

test("names fall back from brand to host, and the presets are the featured peers", () => {
  assert.equal(siteName({ brand: null, networkName: null, base: "https://a.example:8443/x/" }), "a.example:8443");
  assert.equal(siteName({ brand: "Brand", base: "https://a.example/" }), "Brand");
  assert.deepEqual(PRESETS.map((p) => [p.name, p.url]), FEATURED.map((e) => [e.name, e.url]));
});
