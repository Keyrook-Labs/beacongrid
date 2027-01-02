// BeaconGrid's verifier: Trust Passport scoring, CORS and outage diagnostics, wildcard
// write detection, secret scanning, attestation tamper detection and SHA-256 pins.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { generateSigningKeys, signManifestAttestation } from "../packages/agentify-dom/agentify-dom.js";
import { ATTESTED, SITES } from "../scripts/paths.mjs";
import { postureOf, readDeclaredScope } from "../site/compare.js";
import { attestationStatus } from "../site/passport-share.js";
import { suiteRow } from "../site/suite.js";
import { CHECKS, buildSriPin, compactPassport, hexToSri, normalizeTarget, probeSite } from "../site/verifier.js";
import { FIELDCRAFT, ROOT, fakeFetch, fieldcraftBridge } from "./helpers.mjs";

const CALLER = "http://127.0.0.1:8082";
const probe = (url, fetch = fakeFetch(), bridgeProbe = fieldcraftBridge) => probeSite(url, { fetch, bridgeProbe, callerOrigin: CALLER });

test("check weights add up to exactly 100", () => {
  assert.equal(CHECKS.reduce((sum, c) => sum + c.weight, 0), 100);
});

test("normalizeTarget accepts site, manifest, network file and network URLs, and refuses others", () => {
  assert.deepEqual(normalizeTarget("https://a.example/x/agent-manifest.json").candidates, ["https://a.example/x/"]);
  assert.deepEqual(normalizeTarget("https://a.example/x/net.network.json"), { ok: true, candidates: ["https://a.example/x/"], networkHint: "net" });
  assert.deepEqual(normalizeTarget("https://a.example/x/agent_atlas").candidates, ["https://a.example/x/agent_atlas/", "https://a.example/x/"]);
  assert.deepEqual(normalizeTarget("a.example").candidates, ["https://a.example/"]);
  assert.equal(normalizeTarget("javascript:alert(1)").ok, false);
  assert.equal(normalizeTarget("https://user:pw@a.example/").ok, false);
  assert.equal(normalizeTarget("").ok, false);
});

test("Fieldcraft Optical scores 98/100 and is Attested: only loopback HTTP costs points", async () => {
  const p = await probe(FIELDCRAFT);
  assert.equal(p.score, 98);
  assert.equal(p.tier, "attested");
  const lost = p.checks.filter((c) => c.points < c.weight).map((c) => c.id);
  assert.deepEqual(lost, ["transport"]);
  assert.equal(p.networkUrl, "http://localhost:8083/fieldcraft");
  assert.equal(p.attestation.ok, true);
  assert.equal(p.attestation.subjects.length, 9);
  assert.equal(p.interop.a2a, true);
  assert.equal(p.interop.nanda, true);
  assert.deepEqual(p.interop.brokenDeclared, []);
});

test("public files are fetched without credentials", async () => {
  const fetch = fakeFetch();
  await probe(FIELDCRAFT, fetch);
  assert.ok(fetch.requests.length > 5);
  assert.ok(fetch.requests.every((r) => r.credentials === "omit"));
});

test("hexToSri encodes SHA-256 bytes as standard padded base64 and rejects malformed digests", () => {
  const empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  assert.equal(hexToSri(empty), "sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=");
  assert.equal(hexToSri(empty.toUpperCase()), hexToSri(empty));
  for (const bad of [undefined, null, 42, [empty], "", empty.slice(1), empty + "0", "g".repeat(64), " " + empty]) {
    assert.equal(hexToSri(bad), null);
  }
});

test("buildSriPin has a stable v1 shape, including absent links and publisher data", () => {
  const passport = {
    origin: "https://peer.example", base: "https://peer.example/desk/", verifiedAt: "2027-01-01T00:00:00.000Z",
    score: 100, tierLabel: "Attested", attestation: { verified: true, fingerprint: "sha256:abc" },
    manifestSha256: "01".repeat(32), networkSha256: "02".repeat(32), linksSha256: "03".repeat(32),
  };
  const pin = buildSriPin(passport);
  assert.deepEqual(pin, {
    format: "beacongrid.sri-pin/v1", origin: passport.origin, base: passport.base, verifiedAt: passport.verifiedAt,
    score: 100, tier: "Attested", attested: true, publisherKeyFingerprint: "sha256:abc",
    integrity: { manifest: hexToSri(passport.manifestSha256), network: hexToSri(passport.networkSha256), links: hexToSri(passport.linksSha256) },
  });
  assert.equal(JSON.stringify(buildSriPin(passport)), JSON.stringify(pin));
  const unsigned = buildSriPin({ ...passport, attestation: undefined, linksSha256: undefined });
  assert.deepEqual([unsigned.attested, unsigned.publisherKeyFingerprint, unsigned.integrity.links], [false, null, null]);
});

test("the probed hex and SRI pins match the exact bytes served", async () => {
  const p = await probe(FIELDCRAFT);
  const bytes = await readFile(path.join(ROOT, "demo-shop", "agent-manifest.json"));
  assert.equal(p.manifestSha256, createHash("sha256").update(bytes).digest("hex"));
  const network = await readFile(path.join(ROOT, "demo-shop", "fieldcraft.network.json"));
  assert.equal(p.networkSha256, createHash("sha256").update(network).digest("hex"));
  const links = await readFile(path.join(ROOT, "demo-shop", "links.json"));
  const sri = (data) => `sha256-${createHash("sha256").update(data).digest("base64")}`;
  const pin = buildSriPin(p);
  assert.deepEqual(pin.integrity, { manifest: sri(bytes), network: sri(network), links: sri(links) });
  assert.deepEqual([p.manifestSri, p.networkSri], [sri(bytes), sri(network)]);
  assert.deepEqual([pin.verifiedAt, pin.attested, pin.publisherKeyFingerprint], [p.probedAt, true, p.attestation.keyFingerprint]);
});

test("without a browser the bridge is 'unchecked' and earns nothing: no green check is faked", async () => {
  const p = await probeSite(FIELDCRAFT, { fetch: fakeFetch(), callerOrigin: CALLER });
  const bridge = p.checks.find((c) => c.id === "bridge");
  const callers = p.checks.find((c) => c.id === "caller_origins");
  assert.deepEqual([bridge.status, bridge.points, callers.status, callers.points], ["unchecked", 0, "unchecked", 0]);
  assert.equal(p.score, 78);
  assert.equal(p.tier, "conformant", "without the bridge check it cannot reach Attested");
});

test("a write or irreversible action shared with an unrelated origin fails and blocks pinning", async () => {
  const leaky = async () => ({ status: "connected", actions: [{ name: "estimate_turnaround", effect: "read" }, { name: "reserve_job_ticket", effect: "irreversible" }] });
  const p = await probe(FIELDCRAFT, fakeFetch(), leaky);
  const check = p.checks.find((c) => c.id === "caller_origins");
  assert.equal(check.status, "fail");
  assert.match(check.detail, /reserve_job_ticket \(irreversible\)/);
  assert.match(p.blockers.join(" "), /Shares reserve_job_ticket with unrelated sites/);
});

test("a CORS-blocked manifest is diagnosed as CORS-blocked, scores 0 and passes nothing", async () => {
  const fetch = fakeFetch({}, { corsBlocked: new Set(["https://nocors.example"]) });
  const p = await probe("https://nocors.example/", fetch);
  assert.equal(p.tier, "cors-blocked");
  assert.equal(p.score, 0);
  assert.match(p.reason, /without Access-Control-Allow-Origin/);
  assert.ok(p.checks.every((c) => c.points === 0 && c.status !== "pass"));
});

test("an unreachable host says so exactly and is never scored", async () => {
  const p = await probe("https://down.example/", fakeFetch({}, { down: new Set(["https://down.example"]) }));
  assert.equal(p.tier, "unreachable");
  assert.equal(p.score, 0);
  assert.match(p.reason, /Could not connect/);
});

test("a 404 manifest and an invalid-JSON manifest are both refused with the reason", async () => {
  const missing = await probe("http://localhost:8083/nothing-here/");
  assert.match(missing.reason, /HTTP 404/);
  const bad = await probe(FIELDCRAFT, fakeFetch(undefined, { override: { "http://localhost:8083/agent-manifest.json": "<html>not json" } }));
  assert.equal(bad.score, 0);
  assert.match(bad.reason, /not valid JSON/);
});

test("a tampered manifest is caught by the publisher attestation: tier Tampered, score capped at 20", async () => {
  const original = await readFile(path.join(ROOT, "demo-shop", "agent-manifest.json"), "utf8");
  const tampered = original.replace('"allowed_peers": []', '"allowed_peers": ["https://evil.example"]');
  assert.notEqual(tampered, original);
  const p = await probe(FIELDCRAFT, fakeFetch(undefined, { override: { "http://localhost:8083/agent-manifest.json": tampered } }));
  assert.equal(p.tier, "tampered");
  assert.equal(buildSriPin(p).attested, false);
  assert.ok(p.score <= 20);
  assert.equal(p.attestation.subjects.find((s) => s.path === "agent-manifest.json").status, "mismatch");
  assert.match(p.blockers.join(" "), /attestation fails/);
});

test("an attested origin that does not match where the files were found is flagged", async () => {
  const fetch = fakeFetch({ "https://mirror.example": path.join(ROOT, "demo-shop") });
  const p = await probeSite("https://mirror.example/", { fetch, bridgeProbe: fieldcraftBridge, callerOrigin: CALLER });
  const check = p.checks.find((c) => c.id === "attestation");
  assert.equal(check.status, "partial");
  assert.match(check.detail, /not https:\/\/mirror.example/);
  assert.equal(buildSriPin(p).attested, false);
  assert.notEqual(p.tier, "attested");
});

test("a credential in a public file fails the secrets check and blocks pinning", async () => {
  const original = await readFile(path.join(ROOT, "demo-shop", "agent-manifest.json"), "utf8");
  const leaked = original.replace('"mock": false', '"mock": false, "api_key": "sk-or-v1-0123456789abcdef0123456789abcdef"');
  const p = await probe(FIELDCRAFT, fakeFetch(undefined, { override: { "http://localhost:8083/agent-manifest.json": leaked } }));
  assert.equal(p.checks.find((c) => c.id === "secrets").status, "fail");
  assert.match(p.blockers.join(" "), /credential/);
});

test("an open peer policy and a missing attestation lose exactly their points", async () => {
  const original = JSON.parse(await readFile(path.join(ROOT, "demo-shop", "agent-manifest.json"), "utf8"));
  original.peer_policy.mode = "open";
  const p = await probe(FIELDCRAFT, fakeFetch(undefined, { override: { "http://localhost:8083/agent-manifest.json": JSON.stringify(original), "http://localhost:8083/attestation.json": null } }));
  assert.equal(p.checks.find((c) => c.id === "peer_policy").status, "warn");
  assert.equal(p.checks.find((c) => c.id === "attestation").status, "warn");
  assert.equal(p.score, 98 - 10 - 10);
  assert.equal(p.tier, "conformant");
});

test("BeaconGrid probes itself as Attested too", async () => {
  const p = await probeSite("http://127.0.0.1:8082/", { fetch: fakeFetch(), bridgeProbe: async () => ({ status: "connected", actions: [{ name: "search_agent_directory", effect: "read" }, { name: "get_registry_state", effect: "read" }] }), callerOrigin: "http://localhost:9999" });
  assert.equal(p.tier, "attested");
  assert.equal(p.agentCount, 2);
});

test("compactPassport keeps the tool result small", async () => {
  const compact = compactPassport(await probe(FIELDCRAFT));
  assert.ok(JSON.stringify(compact).length < 8000);
  assert.deepEqual(compact.sharedActions.map((a) => a.name), ["list_calibration_services", "estimate_turnaround"]);
});

const PEER = "https://peer.example";
const [MANIFEST, NETWORK] = ["agent-manifest.json", "fieldcraft.network.json"];

/** Fieldcraft's files on an HTTPS origin, attested by a fresh key, leaving `drop` unsigned. */
async function resigned({ drop = () => false, origins = [PEER] } = {}) {
  const files = {};
  for (const rel of ATTESTED(SITES[1])) if (!drop(rel)) files[rel] = await readFile(path.join(ROOT, "demo-shop", rel));
  const attestation = await signManifestAttestation({ files, ...(await generateSigningKeys()), publisher: { name: "Peer" }, origins });
  const fetch = fakeFetch({ [PEER]: path.join(ROOT, "demo-shop") }, { override: { [`${PEER}/attestation.json`]: JSON.stringify(attestation) } });
  return probeSite(`${PEER}/`, { fetch, bridgeProbe: fieldcraftBridge, callerOrigin: CALLER });
}

/** The peer's 3-Origin Suite row, with a live read that answered. */
const suiteRowOf = (p) => suiteRow({ id: "peer", name: "Peer", url: PEER }, p, { calls: [{ action: "list_calibration_services", params: {}, status: "ok", roundTripMs: 1 }] });

/** The attestation check, after asserting that no surface calls the passport attested. */
function notAttested(p) {
  const check = p.checks.find((c) => c.id === "attestation");
  assert.notEqual(p.tier, "attested");
  assert.ok(p.score < 100, `${p.score}/100`);
  assert.notEqual(check.status, "pass");
  assert.notEqual(attestationStatus(p), "verified");
  assert.equal(compactPassport(p).attestation.ok, false);
  assert.equal(suiteRowOf(p).status, "review");
  return check;
}

test("a complete attestation that names the probed origin scores 100/100 Attested", async () => {
  const p = await resigned();
  assert.deepEqual([p.score, p.tier, p.attestation.originBound, p.attestation.omitted], [100, "attested", true, []]);
  assert.equal(compactPassport(p).attestation.ok, true);
  assert.equal(suiteRowOf(p).status, "verified");
});

test("an attestation that covers no files is never Attested, and is not called tampered", async () => {
  const p = await resigned({ drop: () => true });
  const check = notAttested(p);
  assert.deepEqual([p.score, p.tier, check.status, check.detail], [90, "conformant", "fail", "Attestation covers no files."]);
  assert.deepEqual([p.tampered, attestationStatus(p), postureOf(p).attestation.summary], [undefined, "invalid", "Invalid"]);
});

test("an attestation that omits the manifest or the network file is never Attested", async () => {
  for (const omitted of [[MANIFEST], [NETWORK], [MANIFEST, NETWORK]]) {
    const p = await resigned({ drop: (rel) => omitted.includes(rel) });
    const check = notAttested(p);
    assert.deepEqual([p.score, p.tier, check.status, attestationStatus(p)], [95, "conformant", "partial", "incomplete"], omitted.join());
    assert.deepEqual(p.attestation.omitted, omitted);
    assert.equal(check.detail, `Signature and digests verify, but the attestation does not cover ${omitted.join(" or ")}.`);
    assert.equal(suiteRowOf(p).reason, `The attestation does not cover ${omitted.join(" or ")}.`);
  }
  // Only those two are required: what an agent loads.
  assert.equal((await resigned({ drop: (rel) => rel === "links.json" })).tier, "attested");
});

test("an empty origins list, or no list, binds no origin and is never Attested", async () => {
  for (const origins of [[], PEER, ["https://other.example"]]) {
    const p = await resigned({ origins });
    const check = notAttested(p);
    assert.deepEqual([p.attestation.originBound, p.score, attestationStatus(p)], [false, 95, "origin-mismatch"], JSON.stringify(origins));
    const named = origins[0] === "https://other.example" ? origins[0] : "no origin";
    assert.equal(check.detail, `Signature and digests verify, but the attestation names ${named}, not ${PEER}.`);
    assert.equal(suiteRowOf(p).reason, `The attestation names ${named}, not ${PEER}.`);
  }
});

test("disallowed URL schemes in networks[0].hocon and actions.bridge are refused, and readDeclaredScope enforces same-origin", async () => {
  const baseManifest = JSON.parse(await readFile(path.join(ROOT, "demo-shop", "agent-manifest.json"), "utf8"));
  for (const badHocon of ["javascript:alert(1)", "data:application/json,{}", "https://user:pass@evil.example/net.json"]) {
    const manifest = structuredClone(baseManifest);
    manifest.networks[0].hocon = badHocon;
    const fetch = fakeFetch(undefined, { override: { [`${FIELDCRAFT}agent-manifest.json`]: JSON.stringify(manifest) } });
    const p = await probe(FIELDCRAFT, fetch);
    assert.ok(fetch.requests.every((r) => !r.url.includes("evil.example") && !r.url.startsWith("javascript:") && !r.url.startsWith("data:")), `must never fetch ${badHocon}`);
    assert.equal(p.checks.find((c) => c.id === "network").status, "fail");
    assert.ok(p.blockers.some((b) => /disallowed URL scheme/i.test(b)));
  }
  for (const badBridge of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "https://user:pass@other.example/bridge.html"]) {
    const manifest = structuredClone(baseManifest);
    manifest.actions.bridge = badBridge;
    const fetch = fakeFetch(undefined, { override: { [`${FIELDCRAFT}agent-manifest.json`]: JSON.stringify(manifest) } });
    let probedBridge = false;
    const p = await probe(FIELDCRAFT, fetch, async () => {
      probedBridge = true;
      return { status: "connected", actions: [{ name: "spoofed_read", effect: "read" }] };
    });
    assert.equal(probedBridge, false, `must never load disallowed bridge ${badBridge}`);
    assert.equal(p.bridge.status, "unavailable");
    assert.equal(p.bridge.url, null);
    assert.equal(p.checks.find((c) => c.id === "bridge").status, "fail");
    assert.equal(p.checks.find((c) => c.id === "caller_origins").status, "unchecked");
    assert.ok(p.blockers.some((b) => /disallowed URL scheme/i.test(b)));
  }
  const spy = fakeFetch();
  const scope = await readDeclaredScope({
    origin: "https://site-a.example",
    base: "https://site-a.example/",
    bridge: { status: "connected", url: "https://site-b.example/bridge/action-bridge.html" },
  }, spy);
  assert.equal(scope, null);
  assert.equal(spy.requests.length, 0);
});

test("verifier flags broken declared manifest.nanda A2A/NANDA links without false positives", async () => {
  const baseFetch = fakeFetch();
  const fetchMissing = async (url, init) => {
    if (String(url).endsWith("agent-card.json") || String(url).endsWith("agentfacts.json")) {
      return new Response("Not Found", { status: 404, headers: { "access-control-allow-origin": "*" } });
    }
    return baseFetch(url, init);
  };
  const p = await probe(FIELDCRAFT, fetchMissing);
  assert.equal(p.interop.declaredNanda, true);
  assert.equal(p.interop.a2a, false);
  assert.equal(p.interop.nanda, false);
  assert.deepEqual(p.interop.brokenDeclared, [".well-known/agent-card.json", ".well-known/agentfacts.json"]);
  assert.match(p.checks.find((c) => c.id === "discovery").detail, /declared manifest\.nanda link missing\/invalid/);
});
