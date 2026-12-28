// The 3-call bridge benchmark (site/bridge-bench.js): min / median / max, the schema parity
// count, payload bytes, the sequential calls over one bridge connection, and every failure.
import assert from "node:assert/strict";
import test from "node:test";
import { RUNS, benchmarkBridge, formatBytes, formatMs, jsonBytes, latencyStats, scaleEnd, shapeOf, sharedScale, summarizeBenchmark } from "../site/bridge-bench.js";

const call = (ms, value) => ({ ms, ok: true, value });
const quote = { ok: true, totalCents: 12500, days: [{ date: "2027-01-05", kind: "bench" }] };

/**
 * A bridge client on a fake clock. `answers` gives each execute call's result (or an Error)
 * and how long it takes.
 */
function fakeBridge(answers, { connectMs = 200, connectError = null } = {}) {
  let clock = 1000;
  let open = 0;
  const log = { connects: [], requests: [], disposed: 0, overlapped: false };
  const client = {
    async connect(popup) {
      log.connects.push(popup);
      clock += connectMs;
      if (connectError) throw new Error(connectError);
    },
    async request(type, payload) {
      log.requests.push({ type, ...payload });
      open += 1;
      log.overlapped ||= open > 1;
      const { ms, value, error, hang } = answers[log.requests.length - 1];
      if (hang) return new Promise(() => {});
      await new Promise((resolve) => setImmediate(resolve));
      clock += ms;
      open -= 1;
      if (error) throw new Error(error);
      return structuredClone(value);
    },
    dispose() { log.disposed += 1; },
  };
  return { log, options: { createClient: async (url) => { log.url = url; return client; }, now: () => clock } };
}

test("latencyStats: min, median and max of the times", () => {
  assert.deepEqual(latencyStats([3, 1, 2]), { min: 1, median: 2, max: 3 });
  assert.deepEqual(latencyStats([10, 0.4, 0.6, 2]), { min: 0.4, median: 1.3, max: 10 });
  assert.deepEqual(latencyStats([7.5]), { min: 7.5, median: 7.5, max: 7.5 });
  assert.deepEqual(latencyStats([100, 9, 20]), { min: 9, median: 20, max: 100 }, "numeric, not text, order");
  assert.deepEqual(latencyStats([NaN, 4, undefined]), { min: 4, median: 4, max: 4 });
  assert.equal(latencyStats([]), null);
});

test("shapeOf compares keys and value types, not values or key order", () => {
  assert.equal(shapeOf({ a: 1, b: ["x", "y"] }), shapeOf({ b: ["z"], a: 2 }));
  assert.notEqual(shapeOf({ a: 1 }), shapeOf({ a: "1" }));
  assert.notEqual(shapeOf({ a: 1 }), shapeOf({ a: 1, b: null }));
  assert.notEqual(shapeOf([{ a: 1 }]), shapeOf({ 0: { a: 1 } }));
  assert.equal(shapeOf(null), "null");
});

test("sizes, milliseconds and the scale's end are formatted for the readout", () => {
  assert.equal(jsonBytes({ d: "đá" }), 12, "UTF-8 bytes, not characters");
  assert.equal(formatBytes(2314), "2,314 B");
  assert.deepEqual([formatMs(0.84), formatMs(99.44), formatMs(214.6)], ["0.8", "99.4", "215"]);
  assert.deepEqual([formatMs(0), formatMs(0.04), formatMs(0.06)], ["<0.1", "<0.1", "0.1"], "below the timer's resolution");
  assert.deepEqual([0, 0.3, 1, 1.1, 4.9, 5.1, 61, 100, undefined].map(scaleEnd), [1, 0.5, 1, 2, 5, 10, 100, 100, 1]);
});

test("two peers share one scale, even when one has nothing to time", () => {
  const report = (max) => ({ stats: { min: 1, median: 1, max } });
  assert.equal(sharedScale([report(0.4), report(138)]), 200);
  const onlyB = [];
  onlyB[1] = report(138);
  assert.equal(sharedScale(onlyB), 200, "a hole for the peer with no shared read");
  assert.equal(sharedScale([{ stats: null }, report(3)]), 5);
  assert.equal(sharedScale([]), 1);
});

test("three identical answers: 3/3 OK, identical, with their size", () => {
  const report = summarizeBenchmark([call(3, quote), call(1, quote), call(2, quote)]);
  assert.deepEqual(report, { ok: true, runs: 3, passed: 3, stats: { min: 1, median: 2, max: 3 }, bytes: jsonBytes(quote), identical: true, reason: null });
});

test("same schema with other values passes; key order does not make answers differ", () => {
  const varied = summarizeBenchmark([call(1, quote), call(1, { ...quote, totalCents: 9 }), call(1, quote)]);
  assert.deepEqual([varied.passed, varied.ok, varied.identical], [3, true, false]);
  const reordered = summarizeBenchmark([call(1, { a: 1, b: 2 }), call(1, { b: 2, a: 1 }), call(1, { a: 1, b: 2 })]);
  assert.equal(reordered.identical, true);
});

test("a changed schema, a refusal or an error is not counted, and says why", () => {
  const changed = summarizeBenchmark([call(1, quote), call(2, { ok: true }), call(3, quote)]);
  assert.deepEqual([changed.ok, changed.passed, changed.runs, changed.identical], [false, 2, 3, false]);
  assert.match(changed.reason, /schema differs/);
  assert.deepEqual(changed.stats, { min: 1, median: 2, max: 3 }, "latency of the passing calls only");
  const refused = summarizeBenchmark([call(1, { ok: false, reason: "No such service." }), call(1, quote), call(1, quote)]);
  assert.deepEqual([refused.passed, refused.reason], [2, "No such service."]);
  const failed = summarizeBenchmark([{ ms: 5, ok: false, reason: "Action is not exposed to this caller." }, { ms: 5, ok: false, reason: "x" }, { ms: 5, ok: false, reason: "y" }]);
  assert.deepEqual([failed.passed, failed.stats, failed.bytes, failed.reason], [0, null, null, "Action is not exposed to this caller."]);
  assert.equal(summarizeBenchmark([]).ok, false, "nothing ran is not a pass");
});

test("benchmarkBridge connects once, runs 3 calls one at a time and times each", async () => {
  const bridge = fakeBridge([{ ms: 3, value: quote }, { ms: 1, value: quote }, { ms: 2, value: quote }]);
  const result = await benchmarkBridge("https://peer.example/bridge/action-bridge.html", "estimate_turnaround", { serviceId: "af" }, bridge.options);
  assert.deepEqual(result, { name: "estimate_turnaround", args: { serviceId: "af" }, connectMs: 200, ok: true, runs: 3, passed: 3, stats: { min: 1, median: 2, max: 3 }, bytes: jsonBytes(quote), identical: true, reason: null });
  assert.equal(bridge.log.url, "https://peer.example/bridge/action-bridge.html");
  assert.deepEqual(bridge.log.connects, [false], "a hidden frame, never a popup");
  assert.equal(RUNS, 3);
  assert.deepEqual(bridge.log.requests.map((r) => [r.type, r.name, r.args]), Array(3).fill(["execute", "estimate_turnaround", { serviceId: "af" }]));
  assert.equal(new Set(bridge.log.requests.map((r) => r.requestId)).size, 3, "the bridge refuses a repeated request id");
  assert.equal(bridge.log.overlapped, false, "the bridge refuses concurrent calls");
  assert.equal(bridge.log.disposed, 1);
});

test("a call that fails keeps the others timed: 2/3 OK", async () => {
  const bridge = fakeBridge([{ ms: 4, value: quote }, { ms: 50, error: "Invalid or concurrent action request." }, { ms: 6, value: quote }]);
  const result = await benchmarkBridge("https://peer.example/b", "read", {}, bridge.options);
  assert.deepEqual([result.ok, result.passed, result.stats, result.reason], [false, 2, { min: 4, median: 5, max: 6 }, "Invalid or concurrent action request."]);
});

test("a call with no answer times out instead of waiting", async () => {
  const bridge = fakeBridge([{ hang: true }, { hang: true }, { hang: true }]);
  const result = await benchmarkBridge("https://peer.example/b", "read", {}, { ...bridge.options, timeoutMs: 20 });
  assert.deepEqual([result.passed, result.stats, result.reason], [0, null, "No answer within 0.02 s."]);
  assert.equal(bridge.log.disposed, 1);
});

test("a bridge that does not connect reports the reason and runs nothing", async () => {
  const bridge = fakeBridge([], { connectError: "Action bridge unavailable." });
  const result = await benchmarkBridge("https://peer.example/b", "read", {}, bridge.options);
  assert.deepEqual([result.ok, result.passed, result.runs, result.stats, result.connectMs, result.reason], [false, 0, 3, null, null, "Action bridge unavailable."]);
  assert.deepEqual([bridge.log.requests.length, bridge.log.disposed], [0, 1]);
  const broken = await benchmarkBridge("https://peer.example/b", "read", {}, { createClient: async () => { throw new Error("no client"); } });
  assert.deepEqual([broken.ok, broken.reason], [false, "no client"]);
});

test("Fieldcraft's own shared reads give 3/3 identical answers", async () => {
  const { registerActions } = await import("../demo-shop/bridge/bridge-actions.js");
  const shared = new Map();
  registerActions({ register: (d) => shared.set(d.name, d) });
  const createClient = async () => ({ connect: async () => {}, request: (_, { name, args }) => shared.get(name).execute(args), dispose: () => {} });
  for (const [name, args] of [["list_calibration_services", {}], ["estimate_turnaround", { serviceId: "af-calibration", quantity: 1 }]]) {
    const result = await benchmarkBridge("http://localhost:8083/bridge/action-bridge.html", name, args, { createClient });
    assert.deepEqual([result.ok, result.passed, result.identical, result.reason], [true, 3, true, null], name);
    assert.ok(result.bytes > 100 && result.stats.min >= 0 && result.stats.max >= result.stats.median, name);
  }
});
