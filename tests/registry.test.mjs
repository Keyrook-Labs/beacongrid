// BeaconGrid's registry and site actions: directory search, trust pins (preview, commit,
// stale version and changed manifest refusals), the signed ledger chain, and the actions
// registered with the real runtime, page and bridge.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { ActionRegistry } from "../site/runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../site/runtime/kernel.js";
import { buildToolTable } from "../site/runtime/runner.js";
import { TraceBus } from "../site/runtime/trace.js";
import { LedgerKey, ReceiptStore, TrustLedger, TrustRegistry, localPeerBase } from "../site/registry-core.js";
import { DIRECTORY, DIRECTORY_META, FEATURED, FEATURED_META } from "../site/directory-data.js";
import { SPECS } from "../site/action-specs.js";
import { canonicalJson, generateSigningKeys, signManifestAttestation, verifyPayload } from "../site/lib/agentify-dom.js";
import { FIELDCRAFT, ROOT, fakeFetch, fieldcraftBridge, readJson } from "./helpers.mjs";
import { ATTESTED, REF, SITES } from "../scripts/paths.mjs";

const registry = (fetch = fakeFetch()) => new TrustRegistry({ fetch, bridgeProbe: fieldcraftBridge, callerOrigin: "http://127.0.0.1:8082", href: "http://127.0.0.1:8082/", ledger: new TrustLedger({ store: new ReceiptStore("t", null), key: new LedgerKey(null) }) });

test("the directory indexes every site in the official list, plus the local Fieldcraft peer and the featured peers", async () => {
  const md = REF ? await readFile(path.join(REF, "docs/agentic_websites.md"), "utf8").catch(() => null) : null;
  if (md) assert.equal(DIRECTORY.length, md.split("\n").filter((l) => /^\|\s*https?:\/\//.test(l)).length);
  assert.equal(DIRECTORY_META.count, DIRECTORY.length);
  const r = registry();
  assert.equal(r.entries.length, DIRECTORY.length + FEATURED.length + 1);
  assert.equal(r.entries[0].id, "fieldcraft-optical");
  const ids = r.entries.map((e) => e.id);
  assert.ok(new Set(ids).size === ids.length, "ids are unique");
  const summary = r.summary();
  assert.equal(summary.official, DIRECTORY.length);
  assert.equal(summary.featured, FEATURED.length);
});

test("Keyrook Labs peers are listed in the official directory (PR #481 merged) with snapshot facts and zero featured duplicates", () => {
  assert.equal(FEATURED_META.count, FEATURED.length);
  assert.match(FEATURED_META.snapshotAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  const officialKeys = Object.keys(DIRECTORY.find((e) => e.snapshot.status === "reachable").snapshot).sort();
  const listed = new Set(DIRECTORY.map((e) => e.url));
  for (const entry of FEATURED) {
    assert.equal(entry.featured, true);
    assert.equal(new URL(entry.base).protocol, "https:");
    assert.ok(!listed.has(entry.url), `${entry.name} is not duplicated from the official list`);
    if (entry.snapshot.status !== "reachable") continue;
    assert.deepEqual(Object.keys(entry.snapshot).sort(), officialKeys);
    assert.match(entry.snapshot.manifestSha256, /^[0-9a-f]{64}$/);
    assert.ok(entry.snapshot.agentTools.length > 0);
  }
  const all = [...DIRECTORY, ...FEATURED];
  for (const url of ["https://keyrook-labs.github.io/portdesk/", "https://harborquote-peer.pages.dev/", "https://keyrook-labs.github.io/beacongrid/", "https://fieldcraft-optical.pages.dev/"]) {
    const found = all.find((e) => e.url === url);
    assert.ok(found, `${url} is indexed in BeaconGrid`);
    assert.equal(new URL(found.base).protocol, "https:");
    if (found.snapshot.status === "reachable") {
      assert.match(found.snapshot.manifestSha256, /^[0-9a-f]{64}$/);
      assert.ok(found.snapshot.agentTools.length > 0);
    }
  }
  const r = registry();
  const found = r.search({ query: "harborquote", limit: 25 });
  assert.ok(found.results.some((entry) => entry.url === "https://harborquote-peer.pages.dev/"));
  assert.ok(r.findEntry("https://keyrook-labs.github.io/portdesk/"));
});

test("search filters by capability, category, tier and callable-by-peers", () => {
  const r = registry();
  const byCap = r.search({ capability: "estimate_turnaround" });
  assert.equal(byCap.results[0].id, "fieldcraft-optical");
  const trust = r.search({ category: "Trust & Safety", tier: "reachable", callableByPeers: true, limit: 25 });
  assert.ok(trust.total > 0);
  for (const e of trust.results) {
    assert.equal(e.category, "Trust & Safety");
    assert.equal(e.snapshotTier, "reachable");
    assert.equal(e.callableByPeers, true);
  }
  assert.equal(r.search({ query: "zzzz-no-such-site" }).total, 0);
});

test("search results stay small enough for one tool result, at the largest limit", () => {
  const result = registry().search({ limit: 25 });
  assert.equal(result.shown, 25);
  assert.ok(JSON.stringify(result).length < 64 * 1024 / 2);
});

test("local peer URLs follow where BeaconGrid is served", () => {
  assert.equal(localPeerBase("http://127.0.0.1:8082/"), "http://localhost:8083/");
  assert.equal(localPeerBase("https://me.github.io/beacongrid/"), "https://me.github.io/beacongrid/demo-shop/");
});

test("preview_trust_pin returns version, manifest digest and trust score, and changes nothing", async () => {
  const r = registry();
  const preview = await r.preview({ url: FIELDCRAFT });
  assert.equal(preview.ok, true, preview.reason);
  assert.deepEqual([preview.version, preview.trustScore, preview.tier], [0, 98, "attested"]);
  assert.match(preview.manifestSha256, /^[0-9a-f]{64}$/);
  assert.match(preview.publisherKeyFingerprint, /^sha256:[0-9a-f]{64}$/);
  assert.equal(r.ledger.receipts.length, 0);
});

test("commit_trust_pin refuses a stale version, older or newer, and a changed manifest digest", async () => {
  const r = registry();
  const preview = await r.preview({ url: FIELDCRAFT });
  for (const stale of [preview.version + 1, preview.version + 5]) {
    const refused = await r.commit({ url: FIELDCRAFT, expectedVersion: stale, expectedManifestSha256: preview.manifestSha256 });
    assert.equal(refused.field, "expectedVersion");
  }
  const changed = await r.commit({ url: FIELDCRAFT, expectedVersion: preview.version, expectedManifestSha256: "0".repeat(64) });
  assert.equal(changed.field, "expectedManifestSha256");
  assert.equal(r.ledger.receipts.length, 0);
  // A pin elsewhere moves the version on, so the first preview is now stale (older).
  await r.commit({ url: FIELDCRAFT, expectedVersion: 0, expectedManifestSha256: preview.manifestSha256 });
  const older = await r.commit({ url: "http://127.0.0.1:8082/", expectedVersion: 0, expectedManifestSha256: "x".repeat(64) });
  assert.equal(older.field, "expectedVersion");
});

test("a manifest that changes between preview and commit is refused (live re-check)", async () => {
  const overrides = {};
  const r = registry(fakeFetch(undefined, { override: overrides }));
  const preview = await r.preview({ url: FIELDCRAFT });
  const original = await readFile(path.join(ROOT, "demo-shop/agent-manifest.json"), "utf8");
  overrides["http://localhost:8083/agent-manifest.json"] = original.replace("Fieldcraft Optical Bench", "Fieldcraft Optical Bench 2");
  const result = await r.commit({ url: FIELDCRAFT, expectedVersion: preview.version, expectedManifestSha256: preview.manifestSha256 });
  assert.equal(result.ok, false);
  assert.equal(result.field, "expectedManifestSha256");
});

test("a successful pin signs an ECDSA P-256 receipt that verifies, chains and bumps the version", async () => {
  const r = registry();
  const preview = await r.preview({ url: FIELDCRAFT });
  const pinned = await r.commit({ url: FIELDCRAFT, expectedVersion: preview.version, expectedManifestSha256: preview.manifestSha256 });
  assert.equal(pinned.ok, true, pinned.reason);
  assert.deepEqual([pinned.seq, pinned.version, pinned.manifestSha256], [1, 1, preview.manifestSha256]);
  const [receipt] = r.ledger.receipts;
  assert.equal(await verifyPayload(receipt.payload, receipt.signature, receipt.payload.ledgerPublicKeyJwk), true);
  assert.equal(receipt.payload.prevReceiptSha256, null);
  assert.equal(r.getState().trustedPeers[0].base, FIELDCRAFT);
  // Pinning the same digest again is refused; revoking adds a chained receipt.
  const again = await r.preview({ url: FIELDCRAFT });
  assert.match(again.reason, /Already pinned at this manifest digest/);
  const revoked = await r.revoke({ base: FIELDCRAFT });
  assert.equal(revoked.version, 2);
  assert.equal(r.ledger.receipts[1].payload.prevReceiptSha256, receipt.receiptSha256);
  assert.deepEqual(r.getState().trustedPeers, []);
  assert.equal((await r.ledger.verify()).ok, true);
});

test("editing a stored receipt breaks the ledger's verification", async () => {
  const r = registry();
  const preview = await r.preview({ url: FIELDCRAFT });
  await r.commit({ url: FIELDCRAFT, expectedVersion: 0, expectedManifestSha256: preview.manifestSha256 });
  r.ledger.receipts[0].payload.trustScore = 100;
  const verdict = await r.ledger.verify();
  assert.equal(verdict.ok, false);
  assert.equal(verdict.receipts[0].signatureOk, false);
  assert.equal(verdict.receipts[0].digestOk, false);
});

test("unreachable or tampered sites cannot be pinned", async () => {
  const r = registry(fakeFetch(undefined, { override: { "http://localhost:8083/links.json": '{"version":1,"networks":{"fieldcraft":{"evil":"x"}}}' } }));
  const tampered = await r.preview({ url: FIELDCRAFT });
  assert.equal(tampered.ok, false);
  assert.equal(tampered.tier, "tampered");
  const down = await r.preview({ url: "https://down.example/" });
  assert.equal(down.ok, false);
  assert.match(down.reason, /Cannot pin/);
});

test("probe_agent_site with source snapshot reads the dated facts with no network call", async () => {
  const fetch = fakeFetch();
  const r = registry(fetch);
  const entry = DIRECTORY.find((e) => e.snapshot.status === "reachable");
  const result = await r.probe({ url: entry.url, source: "snapshot" });
  assert.equal(result.ok, true);
  assert.equal(result.snapshot.manifestSha256, entry.snapshot.manifestSha256);
  assert.equal(fetch.requests.length, 0);
  assert.equal((await r.probe({ url: "https://not-listed.example/", source: "snapshot" })).ok, false);
});

test("every manifest agentTools name is registered by site-actions.js as local-only, through App.page", async () => {
  const manifest = await readJson("site/agent-manifest.json");
  const { App } = await import("../site/app.js");
  App.registry.configure({ fetch: fakeFetch(), bridgeProbe: fieldcraftBridge, callerOrigin: "http://127.0.0.1:8082" });
  App.registry.ledger = new TrustLedger({ store: new ReceiptStore("t", null), key: new LedgerKey(null) });
  const { registerActions } = await import("../site/site-actions.js");
  // Fieldcraft is another origin, so the visitor's consent is asked; here they allow it.
  const { agentGate } = await import("../site/agent-gate.js");
  agentGate.ask = async () => true;
  const reg = new ActionRegistry();
  const scope = { base: "http://127.0.0.1:8082", network: "beacongrid" };
  registerActions({ register: (d) => reg.register(scope, d) });
  const catalog = reg.catalog(scope);
  assert.deepEqual(catalog.map((c) => c.name), manifest.actions.agentTools);
  assert.ok(catalog.every((c) => c.availability === "local-only"));
  const ref = catalog.find((c) => c.name === "probe_agent_site").ref;
  const [receipt] = await reg.execute(reg.prepare({ kind: "action", action: ref, arguments: { url: FIELDCRAFT } }), async () => true, "t");
  assert.equal(receipt.status, "succeeded");
  assert.equal(receipt.result.score, 98);
});

test("the irreversible pin tool is hidden without a confirmation callback, and the clerk alone holds it", async () => {
  const config = await readJson("site/beacongrid.network.json");
  const manifest = await readJson("site/agent-manifest.json");
  const network = new AgentNetwork(config, "beacongrid");
  assert.deepEqual(validateNetwork(network).errors, []);
  const { registerActions } = await import("../site/site-actions.js");
  const reg = new ActionRegistry();
  const scope = { base: "http://127.0.0.1:8082", network: "beacongrid" };
  registerActions({ register: (d) => reg.register(scope, d) });
  const ctx = (confirm) => ({ network, manifest, actions: reg, baseOrigin: scope.base, displayOrigin: "127.0.0.1:8082", trace: new TraceBus(), isTop: true, frontMan: network.findFrontMan(), history: [], llm: null, confirmWebsiteActions: confirm });
  const tools = async (agent, confirm) => [...(await buildToolTable(ctx(confirm), network.getAgentSpec(agent), [], null)).toolByName.keys()];
  const front = await tools("beacongrid_desk", async () => true);
  assert.ok(front.includes("website_probe_agent_site"));
  assert.ok(!front.includes("website_commit_trust_pin"), "the front agent cannot pin by itself");
  assert.ok(front.includes("pin_clerk") && front.includes("fieldcraft"));
  assert.ok((await tools("pin_clerk", async () => true)).includes("website_commit_trust_pin"));
  assert.ok(!(await tools("pin_clerk", undefined)).includes("website_commit_trust_pin"), "hidden without a confirmation callback");
});

test("BeaconGrid's bridge shares exactly its two directory reads with every site, with the page's schemas", async () => {
  const { registerActions } = await import("../site/bridge/bridge-actions.js");
  const shared = [];
  registerActions({ register: (d) => shared.push(d) });
  assert.deepEqual(shared.map((d) => [d.name, d.effect, d.availability, d.callerOrigins]), [
    ["search_agent_directory", "read", "bridge", ["*"]],
    ["get_registry_state", "read", "bridge", ["*"]],
  ]);
  for (const d of shared) assert.deepEqual(d.inputSchema, SPECS[d.name].inputSchema);
  for (const spec of Object.values(SPECS)) assert.ok(!("availability" in spec) && !("callerOrigins" in spec), "the page's specs carry no sharing policy");
  const state = await shared[1].execute({});
  assert.match(state.trustedPeers, /Not shared/, "the visitor's ledger never leaves the page");
  assert.ok((await shared[0].execute({ capability: "estimate" })).total >= 1);
});

test("a static reader of bridge-actions.js sees each shared read declared with availability bridge and callerOrigins *", async () => {
  // Auditors such as oaw-audit's C06 read the bridge module and the modules it imports
  // without running them, so the policy must sit in each definition's own source.
  const bridge = await readFile(path.join(ROOT, "site/bridge/bridge-actions.js"), "utf8");
  const imports = [...bridge.matchAll(/from\s+"(\.{1,2}\/[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(imports.sort(), ["../injection-guard.js", "../registry-core.js", "../shared-reads.js"], "the bridge never imports the page-only specs");
  const source = await readFile(path.join(ROOT, "site/shared-reads.js"), "utf8");
  assert.match(source, /const EVERY_SITE = \["\*"\];/);
  const names = [...source.matchAll(/\bname:\s*"(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(names, ["search_agent_directory", "get_registry_state"]);
  const chunks = source.split(/\bname:\s*"/).slice(1);
  for (const chunk of chunks) {
    assert.match(chunk, /effect:\s*"read"/);
    assert.match(chunk, /availability:\s*"bridge"/);
    assert.match(chunk, /callerOrigins:\s*EVERY_SITE/);
  }
});

test("receipts are canonical JSON, so a reordered copy has the same digest", async () => {
  const r = registry();
  const preview = await r.preview({ url: FIELDCRAFT });
  await r.commit({ url: FIELDCRAFT, expectedVersion: 0, expectedManifestSha256: preview.manifestSha256 });
  const payload = r.ledger.receipts[0].payload;
  const reordered = Object.fromEntries(Object.entries(payload).reverse());
  assert.equal(canonicalJson(reordered), canonicalJson(payload));
});

test("appends made together take turns: one seq each, every receipt chained to the one before", async () => {
  const { ledger } = registry();
  const bases = ["https://a.example/", "https://b.example/", "https://c.example/", "https://d.example/"];
  const receipts = await Promise.all(bases.map((base) => ledger.append({ kind: "pin", base, manifestSha256: "0".repeat(64) })));
  assert.deepEqual(receipts.map((r) => [r.payload.seq, r.payload.base]), bases.map((base, i) => [i + 1, base]));
  assert.deepEqual(receipts.map((r) => r.payload.prevReceiptSha256), [null, ...receipts.slice(0, -1).map((r) => r.receiptSha256)]);
  assert.equal((await ledger.verify()).ok, true);
});

test("a failed write reaches its caller and does not wedge the ledger's queue", async () => {
  const real = new LedgerKey(null);
  let failures = 1;
  const ledger = new TrustLedger({ store: new ReceiptStore("t", null), key: { pair: () => (failures-- > 0 ? Promise.reject(new Error("no key")) : real.pair()) } });
  const [first, second] = await Promise.allSettled(["https://a.example/", "https://b.example/"].map((base) => ledger.append({ kind: "pin", base })));
  assert.match(first.reason.message, /no key/);
  assert.deepEqual([second.value.payload.seq, second.value.payload.base, ledger.version], [1, "https://b.example/", 1]);
  assert.equal((await ledger.verify()).ok, true);
});

test("two commits made together with one expectedVersion sign one receipt", async () => {
  const r = registry();
  const preview = await r.preview({ url: FIELDCRAFT });
  const args = { url: FIELDCRAFT, expectedVersion: preview.version, expectedManifestSha256: preview.manifestSha256 };
  // Each call probes the site again, so either one can reach the ledger first.
  const results = await Promise.all([r.commit(args), r.commit(args)]);
  const [signed, refused] = results[0].ok ? results : [...results].reverse();
  assert.deepEqual([signed.ok, signed.seq, refused.ok, refused.field], [true, 1, false, "expectedVersion"]);
  assert.match(refused.reason, /version 1, not 0/);
  assert.equal(r.ledger.receipts.length, 1);
  assert.equal((await r.ledger.verify()).ok, true);
});

test("a pin records no publisher key when the attestation does not name the site's origin", async () => {
  const files = {};
  for (const rel of ATTESTED(SITES[1])) files[rel] = await readFile(path.join(ROOT, "demo-shop", rel));
  const unbound = await signManifestAttestation({ files, ...(await generateSigningKeys()), origins: [] });
  const r = registry(fakeFetch(undefined, { override: { "http://localhost:8083/attestation.json": JSON.stringify(unbound) } }));
  const preview = await r.preview({ url: FIELDCRAFT });
  assert.deepEqual([preview.ok, preview.tier, preview.publisherKeyFingerprint], [true, "conformant", null]);
});
