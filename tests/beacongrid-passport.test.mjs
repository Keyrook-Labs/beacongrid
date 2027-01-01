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

test("the source, local preview and both published paths ship the same passport bundle", async () => {
  const pkg = await readFile(path.join(ROOT, "packages/beacongrid-passport/beacongrid-passport.js"));
  for (const rel of ["site/lib", "docs/lib", "docs/packages/beacongrid-passport"]) {
    assert.ok(pkg.equals(await readFile(path.join(ROOT, rel, "beacongrid-passport.js"))), rel);
  }
  assert.equal(COMPONENT_VERSION, "1.2.1");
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

test("v1.2.1 every read the embed makes omits cookies, referrer and redirects, and the network file stays on the checked origin", async () => {
  const origin = "https://atlas.example";
  const requested = [];
  const files = (manifest) => async (url, init) => {
    requested.push(url.href);
    assert.deepEqual({ credentials: init.credentials, redirect: init.redirect, referrerPolicy: init.referrerPolicy }, { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" }, url.href);
    assert.ok(init.signal instanceof AbortSignal, url.href);
    return url.origin === origin ? mockFetch({ "agent-manifest.json": manifest, "atlas.network.json": JSON.stringify({ llm_config: { model_name: "m" }, tools: [{ name: "atlas_desk" }] }) })(url) : Response.json({});
  };
  const good = await inspectPassport(origin, { fetch: files(MANIFEST_JSON), verifyPeers: true, verifyNetwork: true });
  assert.equal(good.networkGraph.ok, true);
  assert.deepEqual(requested.sort(), [`${origin}/agent-manifest.json`, `${origin}/atlas.network.json`, `${origin}/attestation.json`, "https://blocked.example/agent-manifest.json", "https://readable.example/agent-manifest.json"]);

  // A hostile manifest aims networks[0].hocon at the page that embeds the card.
  for (const hocon of ["https://embedder.example/account/delete?confirm=1", "//embedder.example/x.json", "http://atlas.example/atlas.network.json"]) {
    requested.length = 0;
    const manifest = JSON.stringify({ ...JSON.parse(MANIFEST_JSON), networks: [{ name: "atlas", front_man: "atlas_desk", hocon }] });
    const out = await inspectPassport(origin, { fetch: files(manifest), verifyNetwork: true });
    assert.equal(out.networkGraph.ok, false, hocon);
    assert.match(out.networkGraph.reason, /off-origin/, hocon);
    assert.ok(requested.every((u) => u.startsWith(`${origin}/`)), `${hocon} → ${requested}`);
  }
});

test("v1.2.1 a hung host, a cancelled check and a missing Web Crypto each end in a clear tier instead of VERIFYING forever", async () => {
  const origin = "https://atlas.example";
  const hang = () => new Promise(() => {}); // ignores its signal, as a broken polyfill might
  const started = Date.now();
  const slow = await inspectPassport(origin, { fetch: hang, timeoutMs: 30 });
  assert.deepEqual([slow.ok, slow.tier, slow.label], [false, "timeout", "Timed Out"]);
  assert.ok(Date.now() - started < 2000);

  // A body that never finishes counts against the same budget.
  const stalled = await inspectPassport(origin, { fetch: async () => ({ ok: true, status: 200, arrayBuffer: hang }), timeoutMs: 30 });
  assert.equal(stalled.tier, "timeout");

  const controller = new AbortController();
  const pending = inspectPassport(origin, { fetch: hang, signal: controller.signal });
  controller.abort();
  assert.equal((await pending).tier, "blocked");

  // A redirect is refused, and the reason says so.
  const redirected = await inspectPassport(origin, { fetch: async (url, init) => { if (init.redirect === "error") throw new TypeError("Failed to fetch"); return Response.json({}); } });
  assert.equal(redirected.tier, "blocked");
  assert.match(redirected.reason, /redirects \(the passport follows none\)/);

  const real = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", { value: {}, configurable: true });
  try {
    const insecure = await inspectPassport(origin, { fetch: async () => { throw new Error("must not fetch"); } });
    assert.deepEqual([insecure.ok, insecure.tier, insecure.label], [false, "unsupported", "Needs HTTPS"]);
  } finally {
    Object.defineProperty(globalThis, "crypto", real);
  }
});

test("embedSnippet produces a safe two-line HTML snippet escaping quotes and angle brackets", () => {
  const html = embedSnippet({ base: "https://keyrook-labs.github.io/portdesk/" });
  assert.equal(
    html,
    `<script type="module" src="https://keyrook-labs.github.io/beacongrid/lib/beacongrid-passport.js"></script>\n<beacongrid-passport src="https://keyrook-labs.github.io/portdesk/"></beacongrid-passport>`,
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
