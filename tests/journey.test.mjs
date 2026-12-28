// The trust workflow ribbon: which of select, probe, test-call and pin are done, and which
// one is next, from a real passport and ledger receipts.
import assert from "node:assert/strict";
import test from "node:test";
import { STEPS, journeySteps } from "../site/journey.js";
import { probeSite } from "../site/verifier.js";
import { FIELDCRAFT, fakeFetch, fieldcraftBridge } from "./helpers.mjs";

const probe = (bridgeProbe = fieldcraftBridge) => probeSite(FIELDCRAFT, { fetch: fakeFetch(), bridgeProbe, callerOrigin: "http://127.0.0.1:8082" });
const status = (steps) => steps.map((s) => s.status);
const facts = { listed: 361, name: "Fieldcraft Optical" };

test("a selected peer waits for its probe; then the test call, then the pin", async () => {
  const fresh = journeySteps(facts);
  assert.deepEqual(fresh.map((s) => [s.n, s.id]), STEPS.map((s, i) => [i + 1, s.id]));
  assert.deepEqual(status(fresh), ["done", "current", "todo", "todo"]);
  assert.equal(fresh[0].note, "Fieldcraft Optical · 361 listed");

  const passport = await probe();
  const probed = journeySteps({ ...facts, passport });
  assert.deepEqual(status(probed), ["done", "done", "current", "todo"]);
  assert.deepEqual([probed[1].note, probed[2].note], ["98/100 Attested", "2 shared reads ready"]);

  const called = journeySteps({ ...facts, passport, call: { name: "estimate_turnaround", ok: true } });
  assert.deepEqual(status(called), ["done", "done", "done", "current"]);

  const pinned = journeySteps({ ...facts, passport, call: { name: "estimate_turnaround", ok: true }, receipt: { kind: "pin", seq: 1 } });
  assert.deepEqual(status(pinned), ["done", "done", "done", "done"]);
});

test("a refused test call leaves step 3 current, and a revoked pin is no pin", async () => {
  const steps = journeySteps({ ...facts, passport: await probe(), call: { name: "estimate_turnaround", ok: false }, receipt: { kind: "revoke", seq: 2 } });
  assert.deepEqual(status(steps), ["done", "done", "current", "todo"]);
  assert.equal(steps[3].note, "Pin revoked");
});

test("a bridge with nothing to call skips step 3; an unreadable site holds at the probe", async () => {
  const quiet = await probe(async () => ({ status: "connected", actions: [] }));
  assert.deepEqual(status(journeySteps({ ...facts, passport: quiet })), ["done", "done", "skipped", "current"]);
  const failed = journeySteps({ ...facts, passport: { ok: false, tierLabel: "Unreachable" } });
  assert.deepEqual(status(failed), ["done", "failed", "todo", "todo"]);
  assert.deepEqual(status(journeySteps({ listed: 361 })), ["current", "todo", "todo", "todo"]);
});
