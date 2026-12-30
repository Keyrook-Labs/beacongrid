import assert from "node:assert/strict";
import test from "node:test";
import { canonicalJson, sha256Hex } from "../site/lib/agentify-dom.js";
import { LedgerKey, ReceiptStore, TrustLedger } from "../site/registry-core.js";

const STORAGE_KEY = "beacongrid.ledger.v1";
const BASE = "https://peer.example/";

function browserLedger() {
  const entries = new Map();
  let writes = 0;
  const storage = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => { writes++; entries.set(key, value); },
  };
  const store = new ReceiptStore(STORAGE_KEY, storage);
  return { storage, store, ledger: new TrustLedger({ store, key: new LedgerKey(null) }), writes: () => writes };
}

async function pin(ledger, name, fields = {}) {
  return ledger.append({
    kind: "pin", base: new URL(name, BASE).href, networkName: name, origin: BASE,
    manifestSha256: await sha256Hex(name), at: "2026-12-30T00:00:00.000Z", ...fields,
  });
}

// Capture the actual inputs to the standard verifier while still running its Web Crypto checks.
function captureVerification(ledger) {
  const snapshots = [];
  const verify = ledger.verify.bind(ledger);
  ledger.verify = (receipts) => {
    snapshots.push(structuredClone(receipts));
    return verify(receipts);
  };
  return snapshots;
}

function assertOneByteChange([clean, tampered], { field, original, changed }) {
  assert.deepEqual(tampered.slice(0, -1), clean.slice(0, -1));
  const before = clean.at(-1);
  const after = tampered.at(-1);
  const bytes = (payload) => Buffer.from(canonicalJson(payload), "utf8");
  const from = bytes(before.payload);
  const to = bytes(after.payload);
  assert.equal(to.length, from.length);
  const differences = [...from.keys()].filter((index) => from[index] !== to[index]);
  assert.equal(differences.length, 1);
  const [index] = differences;
  assert.deepEqual([from[index], to[index]], [original.charCodeAt(0), changed.charCodeAt(0)]);
  assert.equal(before.payload[field][0], original);
  assert.deepEqual(after, { ...before, payload: { ...before.payload, [field]: changed + before.payload[field].slice(1) } });
}

test("a clean two-receipt ledger passes all three checks before and after the drill", async () => {
  const { ledger, storage, store, writes } = browserLedger();
  const first = await pin(ledger, "one");
  const second = await pin(ledger, "two");
  assert.equal(second.payload.prevReceiptSha256, first.receiptSha256);
  const stored = storage.getItem(STORAGE_KEY);
  const before = await ledger.verify();
  assert.equal(before.ok, true);
  assert.deepEqual(before.receipts.map(({ signatureOk, digestOk, chainOk }) => [signatureOk, digestOk, chainOk]), [[true, true, true], [true, true, true]]);

  const snapshots = captureVerification(ledger);
  const drill = await ledger.simulateTamper();
  assert.equal(drill.demo, false);
  assert.deepEqual(drill.clean, before);
  assert.equal(drill.change.field, "prevReceiptSha256");
  assertOneByteChange(snapshots, drill.change);
  assert.equal(drill.tampered.ok, false);
  assert.deepEqual(drill.tampered.receipts, [before.receipts[0], {
    seq: 2, base: second.payload.base, ok: false, digestOk: false, signatureOk: false, chainOk: false,
  }]);

  assert.deepEqual(ledger.receipts, JSON.parse(stored));
  assert.equal(storage.getItem(STORAGE_KEY), stored);
  assert.equal(writes(), 2);
  const reloaded = new TrustLedger({ store, key: { pair: () => assert.fail("Verification requires only the receipt's public key") } });
  assert.deepEqual(await reloaded.verify(), before);
});

test("the empty-ledger drill signs an ephemeral P-256 receipt and rejects its one-byte manifest edit", async () => {
  const { storage, store, writes } = browserLedger();
  const ledger = new TrustLedger({ store, key: { pair: () => assert.fail("The drill must use its own ephemeral key") } });
  const snapshots = captureVerification(ledger);
  const drill = await ledger.simulateTamper();
  assert.equal(drill.demo, true);
  assert.equal(drill.clean.ok, true);
  assert.equal(drill.clean.receipts.length, 1);
  assert.equal(snapshots[0][0].payload.ledgerPublicKeyJwk.crv, "P-256");
  assert.equal(drill.change.field, "manifestSha256");
  assertOneByteChange(snapshots, drill.change);
  assert.equal(drill.tampered.ok, false);
  assert.deepEqual(drill.tampered.receipts[0], { ...drill.clean.receipts[0], ok: false, digestOk: false, signatureOk: false });
  assert.equal(drill.tampered.receipts[0].chainOk, true);
  assert.equal(storage.getItem(STORAGE_KEY), null);
  assert.equal(writes(), 0);
  assert.deepEqual(ledger.receipts, []);
});

test("a single stored receipt uses the manifest byte or falls back to the base URL", async () => {
  for (const fields of [{}, { manifestSha256: null }]) {
    const { ledger, writes } = browserLedger();
    await pin(ledger, "only", fields);
    const snapshots = captureVerification(ledger);
    const drill = await ledger.simulateTamper();
    assert.equal(drill.demo, false);
    assert.equal(drill.clean.ok, true);
    assert.equal(drill.change.field, Object.hasOwn(fields, "manifestSha256") ? "base" : "manifestSha256");
    assertOneByteChange(snapshots, drill.change);
    assert.deepEqual(drill.tampered.receipts.map(({ signatureOk, digestOk, chainOk }) => [signatureOk, digestOk, chainOk]), [[false, false, true]]);
    assert.equal(writes(), 1);
  }
});

test("the verifier checks a link against the previous payload's computed digest", async () => {
  const { ledger } = browserLedger();
  await pin(ledger, "one");
  await pin(ledger, "two");
  const copy = structuredClone(ledger.receipts);
  const digest = copy[0].payload.manifestSha256;
  copy[0].payload.manifestSha256 = (digest[0] === "0" ? "1" : "0") + digest.slice(1);
  const result = await ledger.verify(copy);
  assert.equal(result.ok, false);
  assert.deepEqual(result.receipts.map(({ signatureOk, digestOk, chainOk }) => [signatureOk, digestOk, chainOk]), [[false, false, true], [true, true, false]]);
  assert.equal((await ledger.verify()).ok, true);
});

test("an already-broken ledger is reported as a failed baseline", async () => {
  const { ledger, store, writes } = browserLedger();
  await pin(ledger, "one");
  const broken = store.load();
  broken[0].signature = "invalid";
  store.save(broken);
  const reloaded = new TrustLedger({ store });
  const drill = await reloaded.simulateTamper();
  assert.equal(drill.demo, false);
  assert.equal(drill.clean.ok, false);
  assert.equal(drill.clean.receipts[0].signatureOk, false);
  assert.equal(drill.tampered, undefined);
  assert.equal(writes(), 2);
});

test("verifyExportedJson independently verifies clean exported ECDSA P-256 receipts and catches 1-byte edits or malformed JSON", async () => {
  const { ledger } = browserLedger();
  await pin(ledger, "alpha");
  await pin(ledger, "beta");
  const exported = JSON.stringify(ledger.receipts, null, 2);

  const ok = await TrustLedger.verifyExportedJson(exported);
  assert.equal(ok.ok, true);
  assert.equal(ok.error, null);
  assert.equal(ok.receipts.length, 2);
  assert.deepEqual(ok.receipts.map((r) => [r.ok, r.signatureOk, r.digestOk, r.chainOk]), [
    [true, true, true, true],
    [true, true, true, true],
  ]);

  // Flip 1 byte in the exported JSON file (simulating a user editing the downloaded JSON in a text editor).
  const edited = JSON.parse(exported);
  edited[1].payload.networkName = "Tampered Beta";
  const caught = await TrustLedger.verifyExportedJson(JSON.stringify(edited));
  assert.equal(caught.ok, false);
  assert.equal(caught.receipts[1].signatureOk, false);
  assert.equal(caught.receipts[1].digestOk, false);

  // Single receipt object (e.g. from Download Clean JSON on an empty ledger) is also supported.
  const drill = await browserLedger().ledger.simulateTamper();
  assert.equal(drill.cleanReceipts.length, 1);
  const single = await TrustLedger.verifyExportedJson(JSON.stringify(drill.cleanReceipts[0]));
  assert.equal(single.ok, true);

  // Malformed JSON and empty arrays fail cleanly without throwing.
  const badJson = await TrustLedger.verifyExportedJson("{not valid json");
  assert.equal(badJson.ok, false);
  assert.match(badJson.error, /Invalid JSON/i);
  const empty = await TrustLedger.verifyExportedJson("[]");
  assert.equal(empty.ok, false);
  assert.match(empty.error, /non-empty JSON array/i);
});
