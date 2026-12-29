// Trust-on-first-use key continuity: a pin's publisher key and manifest against every later
// probe, the key-swap drill, the refusal to re-pin a changed key without an acknowledgement,
// and the verdict in the audit export. Real ECDSA P-256 keys sign Fieldcraft's real files.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { ATTESTED, SITES } from "../scripts/paths.mjs";
import { auditJson, auditMarkdown, auditReport } from "../site/audit-export.js";
import { journeySteps } from "../site/journey.js";
import { generateSigningKeys, keyFingerprint, publicJwk, signManifestAttestation } from "../site/lib/agentify-dom.js";
import { LedgerKey, ReceiptStore, TrustLedger, TrustRegistry } from "../site/registry-core.js";
import { ActionRegistry } from "../site/runtime/actions.js";
import { FIELDCRAFT, ROOT, fakeFetch, fieldcraftBridge } from "./helpers.mjs";

const at = (file) => `${FIELDCRAFT}${file}`;
const original = (file) => readFile(path.join(ROOT, "demo-shop", file), "utf8");

/** A publisher with its own key, serving Fieldcraft's files (with edits) and its attestation. */
async function publisher() {
  const keys = await generateSigningKeys();
  const fingerprint = await keyFingerprint(await publicJwk(keys.publicKey));
  const serve = async (override, edits = {}) => {
    const files = {};
    for (const file of ATTESTED(SITES[1])) files[file] = edits[file] ?? (await original(file));
    const attestation = await signManifestAttestation({ files, ...keys, publisher: SITES[1].publisher, origins: SITES[1].origins });
    for (const key of Object.keys(override)) delete override[key];
    for (const [file, text] of Object.entries(edits)) override[at(file)] = text;
    override[at("attestation.json")] = JSON.stringify(attestation);
  };
  return { fingerprint, serve };
}

/** A registry that reads Fieldcraft through a fetch whose files a test can replace. */
function setup() {
  const override = {};
  const fetch = fakeFetch(undefined, { override });
  const registry = new TrustRegistry({ fetch, bridgeProbe: fieldcraftBridge, callerOrigin: "http://127.0.0.1:8082", href: "http://127.0.0.1:8082/", ledger: new TrustLedger({ store: new ReceiptStore("t", null), key: new LedgerKey(null) }) });
  const live = async () => {
    await registry.probe({ url: FIELDCRAFT });
    return registry.passportFor(FIELDCRAFT);
  };
  const pin = async (extra = {}) => {
    const preview = await registry.preview({ url: FIELDCRAFT, ...extra });
    if (!preview.ok) return preview;
    return registry.commit({ url: FIELDCRAFT, expectedVersion: preview.version, expectedManifestSha256: preview.manifestSha256, expectedPublisherKeyFingerprint: preview.publisherKeyFingerprint, ...extra });
  };
  return { override, registry, live, pin };
}

const editedManifest = async () => (await original("agent-manifest.json")).replace("Fieldcraft Optical Bench", "Fieldcraft Optical Bench, spring release");

test("the pinned key and manifest still holding reads Pinned · Key & Manifest Match", async () => {
  const { registry, live, pin } = setup();
  assert.equal(registry.continuity(await live()).status, "unpinned");
  assert.equal((await pin()).ok, true);
  const passport = await live();
  const c = registry.continuity(passport);
  assert.deepEqual([c.status, c.label, c.tone, c.blocks, c.seq], ["match", "Pinned · Key & Manifest Match", "good", false, 1]);
  assert.equal(c.liveKey, c.pinnedKey);
  assert.equal(c.pinnedKey, passport.attestation.keyFingerprint);
  assert.equal(c.liveManifest, c.pinnedManifest);
  const compact = await registry.probe({ url: FIELDCRAFT });
  assert.deepEqual([compact.keyContinuity.status, compact.keyContinuity.verdict], ["match", "Pinned · Key & Manifest Match"]);
  const [trusted] = registry.getState().trustedPeers;
  assert.deepEqual([trusted.publisherKeyFingerprint, trusted.keyContinuity], [c.pinnedKey, "Pinned · Key & Manifest Match"]);
});

test("a new manifest signed by the pinned key is a same-publisher update, and re-pinning records it", async () => {
  const { override, registry, live, pin } = setup();
  const acme = await publisher();
  await acme.serve(override);
  assert.equal((await pin()).ok, true);
  await acme.serve(override, { "agent-manifest.json": await editedManifest() });
  const c = registry.continuity(await live());
  assert.deepEqual([c.status, c.label, c.tone, c.blocks], ["updated", "Manifest Updated · Same Publisher Key", "warn", false]);
  assert.equal(c.liveKey, acme.fingerprint);
  assert.notEqual(c.liveManifest, c.pinnedManifest);
  const preview = await registry.preview({ url: FIELDCRAFT });
  assert.equal(preview.ok, true, preview.reason);
  assert.equal(preview.rotation.previousSeq, 1);
  const repinned = await pin();
  assert.deepEqual([repinned.ok, repinned.seq], [true, 2]);
  assert.equal(registry.ledger.receipts[1].payload.publisherKeyFingerprint, acme.fingerprint);
  assert.equal("keyChangeAcknowledged" in registry.ledger.receipts[1].payload, false);
  assert.equal(registry.continuity(await live()).status, "match");
});

test("a different key over the same files passes self-attestation and is blocked by the pin", async () => {
  const { override, registry, live, pin } = setup();
  const [acme, rogue] = [await publisher(), await publisher()];
  await acme.serve(override);
  await pin();
  await rogue.serve(override);

  const passport = await live();
  assert.deepEqual([passport.tier, passport.score], ["attested", 98], "self-attestation alone accepts the rogue key");
  const c = registry.continuity(passport);
  assert.deepEqual([c.status, c.label, c.tone, c.blocks], ["key-changed", "PUBLISHER KEY CHANGED · POSSIBLE HIJACK", "bad", true]);
  assert.deepEqual([c.pinnedKey, c.liveKey, c.liveManifest === c.pinnedManifest], [acme.fingerprint, rogue.fingerprint, true]);

  const preview = await registry.preview({ url: FIELDCRAFT });
  assert.equal(preview.ok, false);
  assert.equal(preview.blockers.length, 1);
  assert.ok(preview.reason.includes(acme.fingerprint) && preview.reason.includes(rogue.fingerprint), preview.reason);
  assert.doesNotMatch(preview.reason, /Already pinned/);
  const silent = await registry.commit({ url: FIELDCRAFT, expectedVersion: preview.version, expectedManifestSha256: preview.manifestSha256 });
  assert.equal(silent.ok, false);
  const wrong = await registry.commit({ url: FIELDCRAFT, expectedVersion: preview.version, expectedManifestSha256: preview.manifestSha256, acknowledgeKeyChange: acme.fingerprint });
  assert.equal(wrong.ok, false, "the acknowledgement must name the live key");
  assert.equal(registry.ledger.receipts.length, 1);

  const acknowledged = await pin({ acknowledgeKeyChange: rogue.fingerprint });
  assert.equal(acknowledged.ok, true, acknowledged.reason);
  const { payload } = registry.ledger.receipts[1];
  assert.deepEqual([payload.publisherKeyFingerprint, payload.replacedPublisherKeyFingerprint, payload.keyChangeAcknowledged], [rogue.fingerprint, acme.fingerprint, true]);
  assert.equal((await registry.ledger.verify()).ok, true);
  assert.equal(registry.continuity(await live()).status, "match");
});

test("a new key with a new manifest is a key change, never a same-publisher update", async () => {
  const { override, registry, live, pin } = setup();
  const [acme, rogue] = [await publisher(), await publisher()];
  await acme.serve(override);
  await pin();
  await rogue.serve(override, { "agent-manifest.json": await editedManifest() });
  assert.equal(registry.continuity(await live()).status, "key-changed");
  assert.equal((await registry.preview({ url: FIELDCRAFT })).ok, false);
});

test("dropping attestation.json, or editing a file without re-signing, cannot read as a match", async () => {
  const { override, registry, live, pin } = setup();
  const acme = await publisher();
  await acme.serve(override);
  await pin();

  await acme.serve(override);
  override[at("attestation.json")] = null;
  const unsigned = registry.continuity(await live());
  assert.deepEqual([unsigned.status, unsigned.blocks, unsigned.liveKey], ["key-missing", true, null]);
  assert.match(unsigned.detail, /no longer proves it\. No attestation\.json next to the manifest\.$/);
  const preview = await registry.preview({ url: FIELDCRAFT });
  assert.equal(preview.ok, false);
  assert.match(preview.reason, /PINNED KEY NOT PROVEN/);

  await acme.serve(override);
  override[at("agent-manifest.json")] = await editedManifest();
  const passport = await live();
  assert.equal(passport.tier, "tampered");
  assert.equal(registry.continuity(passport).status, "key-missing", "the pinned key did not sign the new manifest");
  const tampered = await registry.preview({ url: FIELDCRAFT, acknowledgeKeyChange: acme.fingerprint });
  assert.equal(tampered.ok, false, "an acknowledgement does not lift the tamper blocker");
});

test("the key-swap drill: a rogue key passes self-attestation, the pin catches it, and nothing is written", async () => {
  const { registry, live, pin } = setup();
  await pin();
  const passport = await live();
  const diagnostics = registry.diagnostics.length;
  const drill = await registry.simulateKeySwap(passport);
  assert.equal(drill.ok, true, drill.reason);
  assert.equal(drill.realKeyFingerprint, passport.attestation.keyFingerprint);
  assert.notEqual(drill.rogueKeyFingerprint, drill.realKeyFingerprint);

  const forged = drill.passport;
  assert.deepEqual([forged.score, forged.tier, forged.attestation.signatureValid], [passport.score, "attested", true]);
  assert.equal(forged.attestation.keyFingerprint, drill.rogueKeyFingerprint);
  assert.ok(forged.attestation.subjects.every((s) => s.status === "match"));
  assert.deepEqual(forged.attestation.subjects.map((s) => s.actual), passport.attestation.subjects.map((s) => s.actual), "the exact same files");
  assert.deepEqual([forged.manifestSha256, forged.networkSha256], [passport.manifestSha256, passport.networkSha256]);

  const c = registry.continuity(forged);
  assert.deepEqual([c.status, c.pinnedKey, c.liveKey], ["key-changed", drill.realKeyFingerprint, drill.rogueKeyFingerprint]);
  assert.equal(registry.previewFrom(forged).ok, false);
  assert.equal(registry.passportFor(FIELDCRAFT), passport, "the real passport is kept");
  assert.deepEqual([registry.ledger.receipts.length, registry.diagnostics.length], [1, diagnostics]);
  assert.equal(registry.continuity(await live()).status, "match", "restoring the real key is a plain probe");
});

test("without a pin the drill admits a first visit would trust the rogue key; without an attestation it does not run", async () => {
  const { override, registry, live } = setup();
  const drill = await registry.simulateKeySwap(await live());
  assert.equal(registry.continuity(drill.passport).status, "unpinned");
  assert.equal(registry.previewFrom(drill.passport).ok, true);
  override[at("attestation.json")] = null;
  const refused = await registry.simulateKeySwap(await live());
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /attestation passes/);
});

test("a pin made without a publisher key says so, and can be upgraded once the site attests", async () => {
  const { override, registry, live, pin } = setup();
  override[at("attestation.json")] = null;
  assert.equal((await pin()).ok, true);
  assert.equal(registry.ledger.receipts[0].payload.publisherKeyFingerprint, null);
  assert.equal(registry.continuity(await live()).status, "no-key");
  assert.match((await registry.preview({ url: FIELDCRAFT })).reason, /Already pinned/);
  delete override[at("attestation.json")];
  assert.equal(registry.continuity(await live()).status, "no-key");
  const upgraded = await pin();
  assert.equal(upgraded.ok, true, upgraded.reason);
  assert.equal(registry.continuity(await live()).status, "match");
});

test("a commit refuses a publisher key other than the one previewed", async () => {
  const { override, registry } = setup();
  const [acme, rogue] = [await publisher(), await publisher()];
  await acme.serve(override);
  const preview = await registry.preview({ url: FIELDCRAFT });
  await rogue.serve(override);
  const result = await registry.commit({ url: FIELDCRAFT, expectedVersion: preview.version, expectedManifestSha256: preview.manifestSha256, expectedPublisherKeyFingerprint: preview.publisherKeyFingerprint });
  assert.deepEqual([result.ok, result.field], [false, "expectedPublisherKeyFingerprint"]);
  assert.equal(registry.ledger.receipts.length, 0);
});

test("the agent's pin actions cannot acknowledge a key change: the runtime rejects the argument", async () => {
  const { registerActions } = await import("../site/site-actions.js");
  const actions = new ActionRegistry();
  const scope = { base: "http://127.0.0.1:8082", network: "beacongrid" };
  registerActions({ register: (d) => actions.register(scope, d) });
  const catalog = actions.catalog(scope);
  const call = (name, args) => actions.prepare({ kind: "action", action: catalog.find((c) => c.name === name).ref, arguments: args });
  const acknowledgeKeyChange = `sha256:${"0".repeat(64)}`;
  assert.throws(() => call("preview_trust_pin", { url: FIELDCRAFT, acknowledgeKeyChange }), /Unexpected arguments\.acknowledgeKeyChange/);
  assert.throws(() => call("commit_trust_pin", { url: FIELDCRAFT, expectedVersion: 0, expectedManifestSha256: "0".repeat(64), acknowledgeKeyChange }), /Unexpected arguments\.acknowledgeKeyChange/);
});

test("Export Audit carries the key-continuity verdict in JSON and Markdown", async () => {
  const { override, registry, live, pin } = setup();
  const [acme, rogue] = [await publisher(), await publisher()];
  await acme.serve(override);
  await pin();
  const report = async () => {
    const passport = await live();
    return auditReport({ passports: [passport], continuity: [registry.continuity(passport)] });
  };

  const matched = await report();
  assert.deepEqual([matched.targets[0].keyContinuity.status, matched.targets[0].keyContinuity.blocker, matched.targets[0].keyContinuity.pinnedReceipt], ["match", false, 1]);
  assert.equal(JSON.parse(auditJson(matched)).targets[0].keyContinuity.verdict, "Pinned · Key & Manifest Match");
  assert.match(auditMarkdown(matched), /\| Key continuity \(TOFU\) \| Pinned · Key \\& Manifest Match \|/);

  await rogue.serve(override);
  const swapped = await report();
  const record = swapped.targets[0].keyContinuity;
  assert.deepEqual([record.status, record.blocker, record.pinnedPublisherKeySha256, record.livePublisherKeySha256], ["key-changed", true, acme.fingerprint, rogue.fingerprint]);
  assert.match(swapped.targets[0].blockers.join(" "), /PUBLISHER KEY CHANGED · POSSIBLE HIJACK/);
  const md = auditMarkdown(swapped);
  assert.match(md, /\*\*PUBLISHER KEY CHANGED · POSSIBLE HIJACK\*\*/);
  assert.ok(md.includes(`\`${acme.fingerprint}\` (receipt 1)`) && md.includes(`\`${rogue.fingerprint}\``));

  const unchecked = auditReport({ passports: [registry.passportFor(FIELDCRAFT)] });
  assert.equal(unchecked.targets[0].keyContinuity.status, "not-checked");
});

test("the trust workflow's pin step fails while the pinned key does not hold", async () => {
  const { override, registry, live, pin } = setup();
  const [acme, rogue] = [await publisher(), await publisher()];
  await acme.serve(override);
  await pin();
  const step = async () => {
    const passport = await live();
    return journeySteps({ listed: 361, name: "Fieldcraft", passport, receipt: registry.ledger.latestFor(FIELDCRAFT).payload, continuity: registry.continuity(passport) })[3];
  };
  assert.deepEqual([(await step()).status, (await step()).note], ["done", "Receipt #1 in your ledger"]);
  await rogue.serve(override);
  assert.deepEqual([(await step()).status, (await step()).note], ["failed", "Publisher key changed"]);
});

test("v2.0.1: agent commit without explicit key still refuses a first-pin publisher key swap", async () => {
  const { override, registry } = setup();
  const [acme, rogue] = [await publisher(), await publisher()];
  await acme.serve(override);
  const preview = await registry.preview({ url: FIELDCRAFT });
  assert.equal(preview.ok, true);
  await rogue.serve(override);
  // Agent schema passes url, expectedVersion, expectedManifestSha256 only.
  const result = await registry.commit({ url: FIELDCRAFT, expectedVersion: preview.version, expectedManifestSha256: preview.manifestSha256 });
  assert.deepEqual([result.ok, result.field], [false, "expectedPublisherKeyFingerprint"]);
  assert.equal(registry.ledger.receipts.length, 0);
});

test("v2.0.1: cross-tab ledger write prevents a stale tab from overwriting a newer pin", async () => {
  const shared = {
    data: [],
    load() { return structuredClone(this.data); },
    save(rows) { this.data = structuredClone(rows); },
  };
  const { TrustLedger, LedgerKey } = await import("../site/registry-core.js");
  const key = new LedgerKey({ persist: false });
  const tabA = new TrustLedger({ store: shared, key });
  const tabB = new TrustLedger({ store: shared, key });
  const r1 = await tabB.append({ kind: "pin", base: FIELDCRAFT, origin: "http://127.0.0.1:8083", manifestSha256: "a".repeat(64), publisherKeyFingerprint: "sha256:" + "1".repeat(64), at: "2026-12-29T00:00:00.000Z" }, 0);
  assert.equal(r1.payload.seq, 1);
  // Tab A still thought version was 0 — must sync, refuse, and keep Tab B's receipt intact.
  const stale = await tabA.append({ kind: "pin", base: "https://other.example/", origin: "https://other.example", manifestSha256: "b".repeat(64), publisherKeyFingerprint: null, at: "2026-12-29T00:00:01.000Z" }, 0);
  assert.equal(stale, null);
  assert.equal(shared.data.length, 1);
  assert.equal(shared.data[0].payload.base, FIELDCRAFT);
  assert.equal(tabA.version, 1);
});

test("v2.0.1: Suite row, summary and Markdown audit fail when a pinned site swaps its publisher key", async () => {
  const { suiteRow, suiteSummary, suiteReport, suiteMarkdown } = await import("../site/suite.js");
  const { override, registry, live, pin } = setup();
  const [acme, rogue] = [await publisher(), await publisher()];
  await acme.serve(override);
  await pin();
  await rogue.serve(override);
  const passport = await live();
  const cont = registry.continuity(passport);
  const trace = { targetOrigin: passport.origin, callerOrigin: passport.callerOrigin, calls: [{ action: "list_calibration_services", params: {}, roundTripMs: 4, status: "ok" }] };
  const row = suiteRow({ id: "fieldcraft", name: "Fieldcraft Optical", url: FIELDCRAFT }, passport, trace, null, cont);
  assert.equal(row.status, "failed");
  assert.match(row.reason, /PUBLISHER KEY CHANGED/);
  assert.equal(suiteSummary([row]).verified, 0);
  assert.equal(suiteSummary([row]).failed, 1);
  const report = suiteReport({ results: [{ target: { id: "fieldcraft", name: "Fieldcraft Optical", url: FIELDCRAFT }, passport, trace, continuity: cont, row }] });
  const md = suiteMarkdown(report);
  assert.match(md, /\*\*Failed\*\*.*PUBLISHER KEY CHANGED/);
  assert.match(md, /Key continuity \(TOFU\).*PUBLISHER KEY CHANGED/);
});
