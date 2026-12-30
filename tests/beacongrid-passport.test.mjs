// <beacongrid-passport> community Web Component: live Web Crypto ECDSA P-256 verification,
// 1-byte tamper detection, origin-binding rejection, URL safety, embed HTML escaping, and
// byte-identity between packages/beacongrid-passport/ and site/lib/.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { generateSigningKeys, signManifestAttestation } from "../packages/agentify-dom/agentify-dom.js";
import { COMPONENT_VERSION, checkKeyHygiene, inspectPassport, validateSrc } from "../packages/beacongrid-passport/beacongrid-passport.js";
import { embedSnippet } from "../site/passport-share.js";
import { ROOT } from "./helpers.mjs";

const MANIFEST_JSON = JSON.stringify({
  brand: "Atlas Customs Desk",
  peer_policy: { mode: "closed" },
  allowed_peers: ["https://readable.example", "https://blocked.example"],
  llm_router: { base_url: "https://api.otari.ai/api/v1", byok_router: "https://api.otari.ai/api/v1" },
  actions: { bridge: "./bridge/action-bridge.html" },
  networks: [{ name: "atlas", front_man: "atlas_desk", hocon: "./atlas.network.json" }],
}, null, 2);

function mockFetch(files) {
  return async (url) => {
    const rel = new URL(url).pathname.replace(/^\/+/, "");
    if (!Object.hasOwn(files, rel)) return new Response("Not found", { status: 404 });
    return new Response(files[rel], { status: 200, headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  };
}

test("packages/beacongrid-passport/beacongrid-passport.js matches site/lib/beacongrid-passport.js byte-for-byte", async () => {
  const pkg = await readFile(path.join(ROOT, "packages/beacongrid-passport/beacongrid-passport.js"));
  const vendored = await readFile(path.join(ROOT, "site/lib/beacongrid-passport.js"));
  assert.ok(pkg.equals(vendored), "site/lib/beacongrid-passport.js must match packages/beacongrid-passport/beacongrid-passport.js");
  assert.equal(COMPONENT_VERSION, "1.2.0");
});

test("validateSrc accepts https:// and loopback http://, and refuses unsafe schemes and credentials", () => {
  assert.equal(validateSrc("https://atlas.example/desk").ok, true);
  assert.equal(validateSrc("https://atlas.example/desk/agent-manifest.json").base, "https://atlas.example/desk/");
  assert.equal(validateSrc("http://127.0.0.1:8082/").ok, true);
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "http://atlas.example/", "https://user:pw@atlas.example/", ""]) {
    assert.equal(validateSrc(bad).ok, false, bad);
  }
});

test("inspectPassport verifies a real ECDSA P-256 publisher attestation end-to-end and catches 1-byte tampering & origin mismatch", async () => {
  const keys = await generateSigningKeys(false);
  const origin = "https://atlas.example";
  const att = await signManifestAttestation({
    files: { "agent-manifest.json": MANIFEST_JSON },
    privateKey: keys.privateKey,
    publicKey: keys.publicKey,
    publisher: { name: "Atlas Trade Systems" },
    origins: [origin],
  });

  // 1. Valid attested site -> Attested (good)
  const good = await inspectPassport(`${origin}/`, {
    fetch: mockFetch({ "agent-manifest.json": MANIFEST_JSON, "attestation.json": JSON.stringify(att) }),
  });
  assert.equal(good.ok, true);
  assert.equal(good.tier, "attested");
  assert.equal(good.tone, "good");
  assert.equal(good.attestation.status, "verified");
  assert.equal(good.attestation.publisher, "Atlas Trade Systems");
  assert.equal(good.peerPolicy, "closed");
  assert.equal(good.allowedPeers, 2);
  assert.equal(good.peerReachability, null);
  assert.equal(good.hasBridge, true);

  // 2. 1-byte manifest tamper -> Tampered (bad)
  const tamperedManifest = MANIFEST_JSON.replace("Atlas Customs Desk", "Atlas Customs Dtsk");
  const tampered = await inspectPassport(`${origin}/`, {
    fetch: mockFetch({ "agent-manifest.json": tamperedManifest, "attestation.json": JSON.stringify(att) }),
  });
  assert.equal(tampered.ok, false);
  assert.equal(tampered.tier, "tampered");
  assert.equal(tampered.tone, "bad");
  assert.match(tampered.attestation.reason, /digest differs/);

  // 3. Wrong origin -> Origin Mismatch (bad)
  const wrongOrigin = await inspectPassport("https://clone.evil.example/", {
    fetch: mockFetch({ "agent-manifest.json": MANIFEST_JSON, "attestation.json": JSON.stringify(att) }),
  });
  assert.equal(wrongOrigin.ok, false);
  assert.equal(wrongOrigin.tier, "origin-mismatch");
  assert.equal(wrongOrigin.tone, "bad");

  // 4. Conformant without attestation -> Conformant (fair)
  const noAtt = await inspectPassport(`${origin}/`, {
    fetch: mockFetch({ "agent-manifest.json": MANIFEST_JSON }),
  });
  assert.equal(noAtt.ok, true);
  assert.equal(noAtt.tier, "conformant");
  assert.equal(noAtt.tone, "fair");
  assert.equal(noAtt.attestation.status, "absent");

  // 5. CORS / network error -> blocked (bad)
  const blocked = await inspectPassport(`${origin}/`, {
    fetch: async () => { throw new TypeError("Failed to fetch"); },
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.tier, "blocked");
});

test("verifyPeers counts readable manifests, dedupes origins and bounds hanging reads", async () => {
  const origin = "https://atlas.example";
  const requested = [];
  const fetch = async (url, init) => {
    if (url.origin === origin) return mockFetch({ "agent-manifest.json": MANIFEST_JSON })(url);
    requested.push(url.href);
    assert.equal(init.credentials, "omit");
    if (url.origin === "https://blocked.example") return new Promise(() => {});
    return Response.json({ brand: "Readable peer" });
  };
  const off = await inspectPassport(origin, { fetch });
  assert.equal(off.allowedPeers, 2);
  assert.deepEqual(requested, []);
  const on = await inspectPassport(origin, { fetch, verifyPeers: true, peerTimeoutMs: 15 });
  assert.deepEqual(on.peerReachability, { total: 2, reachable: 1 });
  assert.deepEqual(requested, ["https://readable.example/agent-manifest.json", "https://blocked.example/agent-manifest.json"]);
  const manifest = JSON.parse(MANIFEST_JSON);
  manifest.allowed_peers.push(origin, "https://readable.example/again", "http://evil.example", ...Array.from({ length: 9 }, (_, i) => `https://peer${i}.example`));
  const capped = await inspectPassport(origin, { verifyPeers: true, fetch: async (url) => {
    if (url.origin !== origin) return Response.json({});
    return url.pathname === "/agent-manifest.json" ? Response.json(manifest) : new Response(null, { status: 404 });
  } });
  assert.equal(capped.allowedPeers, 14);
  assert.deepEqual(capped.peerReachability, { total: 8, reachable: 8 });
  delete manifest.allowed_peers;
  const none = await inspectPassport(origin, { fetch: mockFetch({ "agent-manifest.json": JSON.stringify(manifest) }) });
  assert.equal(none.allowedPeers, 0);
});

test("embedSnippet produces a safe two-line HTML snippet escaping quotes and angle brackets", () => {
  const html = embedSnippet({ base: "https://keyrook-labs.github.io/portdesk/" });
  assert.equal(
    html,
    `<script type="module" src="https://keyrook-labs.github.io/beacongrid/packages/beacongrid-passport/beacongrid-passport.js"></script>\n<beacongrid-passport src="https://keyrook-labs.github.io/portdesk/"></beacongrid-passport>`,
  );
  const hostile = embedSnippet({ base: 'https://a.example/" onmouseover="alert(1)' });
  assert.doesNotMatch(hostile, /" onmouseover=/);
  assert.ok(hostile.includes("&quot;"));
});

test("v1.2.0 checkKeyHygiene flags leaked provider keys, mock routers, and same-origin BYOK proxies", async () => {
  const origin = "https://atlas.example";
  const clean = checkKeyHygiene(JSON.parse(MANIFEST_JSON), MANIFEST_JSON, origin);
  assert.equal(clean.ok, true);
  assert.equal(clean.byokOrigin, "https://api.otari.ai");

  const leaked = MANIFEST_JSON.replace("Atlas Customs Desk", "sk-proj-1234567890abcdefghijklmnopqrstuvwxyz");
  const leakedRes = await inspectPassport(`${origin}/`, { fetch: mockFetch({ "agent-manifest.json": leaked }) });
  assert.equal(leakedRes.ok, false);
  assert.equal(leakedRes.tier, "unsafe-key");
  assert.equal(leakedRes.keyHygiene.ok, false);

  const proxyManifest = JSON.stringify({
    ...JSON.parse(MANIFEST_JSON),
    llm_router: { base_url: "https://atlas.example/api/llm", byok_router: "https://atlas.example/api/llm", mock: false },
  });
  const proxyRes = await inspectPassport(`${origin}/`, { fetch: mockFetch({ "agent-manifest.json": proxyManifest }) });
  assert.equal(proxyRes.ok, false);
  assert.equal(proxyRes.tier, "unsafe-key");
  assert.match(proxyRes.keyHygiene.issues[0], /own origin/);

  const netDoc = JSON.stringify({
    llm_config: { model_name: "gpt-4o-mini" },
    tools: [{ name: "atlas_desk" }, { name: "helper_agent" }],
  });
  const withNet = await inspectPassport(`${origin}/`, {
    verifyNetwork: true,
    fetch: mockFetch({ "agent-manifest.json": MANIFEST_JSON, "atlas.network.json": netDoc }),
  });
  assert.deepEqual(withNet.networkGraph, {
    ok: true,
    agentCount: 2,
    frontManValid: true,
    duplicateAgents: [],
    modelName: "gpt-4o-mini",
  });
});
