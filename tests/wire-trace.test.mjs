// The Live Wire Trace (site/wire-trace.js): the runtime's own ActionBridgeClient, unchanged,
// against a fake cross-origin bridge frame with real MessagePorts. It checks the recorded
// origins, frames, timings and statuses, and that nothing secret is kept.
import assert from "node:assert/strict";
import test from "node:test";
import { redactDeep } from "../site/audit-export.js";
import { benchmarkBridge, jsonBytes } from "../site/bridge-bench.js";
import { browserBridgeCall } from "../site/verifier.js";
import { PROTOCOL, createWireTrace, frameText, traceSummary, tracedClient } from "../site/wire-trace.js";
import { fakeBrowser } from "./fake-bridge.mjs";

const CALLER = "https://keyrook-labs.github.io";
const PEER = "https://fieldcraft-optical.pages.dev";
const BRIDGE = `${PEER}/bridge/action-bridge.html`;

const call = async (trace, name, args, options = {}) => browserBridgeCall(BRIDGE, name, args, { createClient: tracedClient(trace), ...options });

test("a bridge call records caller and target origins, both frames and the round trip", async (t) => {
  const browser = fakeBrowser(t);
  const trace = createWireTrace({ bridgeUrl: `${BRIDGE}?v=1#x`, callerOrigin: CALLER });
  assert.deepEqual([trace.bridgeUrl, trace.targetOrigin, trace.originSeen], [BRIDGE, PEER, false]);
  const result = await call(trace, "estimate_turnaround", { serviceId: "af-calibration", quantity: 2 });
  assert.deepEqual(result, { ok: true, value: { ok: true, echo: { serviceId: "af-calibration", quantity: 2 } } });

  assert.deepEqual([trace.callerOrigin, trace.targetOrigin, trace.originSeen], [CALLER, PEER, true], "the target is the ready message's event.origin");
  assert.deepEqual(trace.ready.data, { protocol: PROTOCOL, type: "ready" });
  assert.deepEqual(browser.log.connects, [{ data: { protocol: PROTOCOL, type: "connect" }, targetOrigin: PEER }], "connect goes to that origin only");
  assert.equal(trace.calls.length, 1);
  const [made] = trace.calls;
  assert.deepEqual([made.action, made.status, made.error, made.params], ["estimate_turnaround", "ok", null, { serviceId: "af-calibration", quantity: 2 }]);
  assert.deepEqual(made.request.data, browser.log.requests[0], "the request frame is what crossed the port");
  assert.deepEqual([made.request.data.type, made.request.data.id, made.request.data.name, made.request.data.slyData], ["execute", 1, "estimate_turnaround", {}]);
  assert.match(made.request.data.requestId, /^beacongrid-[0-9a-f-]{36}$/);
  assert.deepEqual(made.response.data, { id: 1, ok: true, value: result.value });
  assert.equal(made.request.bytes, jsonBytes(browser.log.requests[0]));
  assert.ok(made.roundTripMs >= 0 && trace.connectMs >= 0);
  assert.equal(browser.listeners.size, 0, "no listener is left on the window");

  const summary = traceSummary(trace);
  assert.deepEqual([summary.callerOrigin, summary.targetOrigin, summary.crossOrigin, summary.actions, summary.status, summary.ok, summary.error], [CALLER, PEER, true, ["estimate_turnaround"], "ok", true, null]);
  assert.deepEqual(summary.roundTripMs, [made.roundTripMs]);
});

test("a ready message from another window is ignored; a same-origin bridge is not called cross-origin", async (t) => {
  fakeBrowser(t, { rogue: true });
  const trace = createWireTrace({ bridgeUrl: BRIDGE, callerOrigin: PEER });
  await call(trace, "list_calibration_services", {});
  assert.equal(trace.targetOrigin, PEER);
  assert.equal(traceSummary(trace).crossOrigin, false);
});

test("secrets in params, frames and answers are redacted; the page still gets the real answer", async (t) => {
  const secrets = {
    api_key: "live-key-4f9a2c7e81",
    Authorization: "Basic dXNlcjpodW50ZXIy",
    nested: { refreshToken: "r-9d8c7b6a", "set-cookie": "sid=abc123def", password: 424242, sessionId: ["s-1", "s-2"] },
    sly_data: { booking: "private-7731", deeper: { pin: "0000" } },
    jwk: { kty: "EC", crv: "P-256", x: "public-x", d: "private-d-value-000111222" },
    note: "Bearer abcdefghijklmnopqrstuvwxyz012345 and sk-proj-abcdefghijklmnopqrstuvwx",
    quoteToken: "HQ-20270105-7f3a",
    pageToken: "next-page-2",
    publisherKeyFingerprint: "sha256:abc",
    tokens: 1500,
  };
  fakeBrowser(t, { answer: () => ({ ok: true, value: { ok: true, ...secrets } }) });
  const trace = createWireTrace({ bridgeUrl: BRIDGE, callerOrigin: CALLER });
  const result = await call(trace, "quote_voyage", { origin: "VNCLI", apiKey: "live-key-args-5521", link: "https://user:hunter2@x.example/?access_token=qqqq1111" });
  assert.equal(result.value.api_key, secrets.api_key, "the caller's own answer is untouched");

  const stored = JSON.stringify(trace);
  for (const secret of ["live-key-4f9a2c7e81", "dXNlcjpodW50ZXIy", "r-9d8c7b6a", "abc123def", "424242", "s-1", "private-7731", "0000\"", "private-d-value", "abcdefghijklmnopqrstuvwxyz012345", "sk-proj-", "live-key-args-5521", "hunter2", "qqqq1111"]) {
    assert.ok(!stored.includes(secret), `${secret} must not be kept`);
  }
  const value = trace.calls[0].response.data.value;
  assert.deepEqual([value.api_key, value.Authorization, value.nested.refreshToken, value.nested.password, value.nested.sessionId, value.sly_data.booking, value.sly_data.deeper.pin, value.jwk.d], ["[redacted]", "[redacted]", "[redacted]", "[redacted]", ["[redacted]", "[redacted]"], "[redacted]", "[redacted]", "[redacted]"]);
  assert.deepEqual([value.jwk.x, value.quoteToken, value.pageToken, value.publisherKeyFingerprint, value.tokens], ["public-x", "HQ-20270105-7f3a", "next-page-2", "sha256:abc", 1500], "public values stay readable");
  assert.equal(trace.calls[0].params.apiKey, "[redacted]");
  assert.equal(trace.calls[0].request.data.args.apiKey, "[redacted]");
  assert.ok(trace.calls[0].response.bytes > JSON.stringify(trace.calls[0].response.data).length - 200, "bytes are counted on the real frame");
});

test("redactDeep keeps the shape and leaves flags, nulls and empty strings alone", () => {
  assert.deepEqual(redactDeep({ slyData: {}, token: "", secret: null, hasPassword: false, list: [1, "a"] }), { slyData: {}, token: "", secret: null, hasPassword: false, list: [1, "a"] });
  assert.deepEqual(redactDeep({ d: "a day", k: 3 }), { d: "a day", k: 3 }, "d and k are private only in a JWK");
  assert.equal(redactDeep("x ghp_abcdefghijklmnopqrstuvwxyz0123456789 y"), "x [redacted] y");
});

test("a refusal from the bridge and from the action are both recorded as refused", async (t) => {
  let n = 0;
  fakeBrowser(t, { answer: () => (n++ ? { ok: true, value: { ok: false, reason: "No such service." } } : { ok: false, error: "Action is not exposed to this caller." }) });
  const first = createWireTrace({ bridgeUrl: BRIDGE, callerOrigin: CALLER });
  assert.deepEqual(await call(first, "reserve_job_ticket", {}), { ok: false, reason: "Action is not exposed to this caller." });
  assert.deepEqual([first.calls[0].status, first.calls[0].error, first.calls[0].response.data.ok], ["refused", "Action is not exposed to this caller.", false]);
  const second = createWireTrace({ bridgeUrl: BRIDGE, callerOrigin: CALLER });
  assert.equal((await call(second, "estimate_turnaround", { serviceId: "x" })).ok, true);
  assert.deepEqual([second.calls[0].status, second.calls[0].error], ["refused", "No such service."]);
  assert.equal(traceSummary(second).ok, false);
});

test("no answer and no handshake are both reported, with what did cross the wire", async (t) => {
  fakeBrowser(t, { answer: () => null });
  const unanswered = createWireTrace({ bridgeUrl: BRIDGE, callerOrigin: CALLER });
  assert.deepEqual(await call(unanswered, "estimate_turnaround", {}, { timeoutMs: 40 }), { ok: false, reason: "The bridge did not answer." });
  const [made] = unanswered.calls;
  assert.deepEqual([made.status, made.response, traceSummary(unanswered).status], ["no answer", null, "no answer"]);
  assert.ok(made.request && made.roundTripMs >= 30);

  const browser = fakeBrowser(t, { silent: true });
  const silent = createWireTrace({ bridgeUrl: BRIDGE, callerOrigin: CALLER });
  assert.equal((await call(silent, "estimate_turnaround", {}, { timeoutMs: 40 })).ok, false);
  const summary = traceSummary(silent);
  assert.deepEqual([silent.originSeen, silent.ready, silent.calls.length, summary.status, summary.ok], [false, null, 0, "no connection", false]);
  assert.match(summary.error, /Action bridge closed/);
  assert.equal(browser.listeners.size, 0);
});

test("the 3-call benchmark traces all three calls over one handshake", async (t) => {
  const browser = fakeBrowser(t);
  const trace = createWireTrace({ bridgeUrl: BRIDGE, callerOrigin: CALLER });
  const result = await benchmarkBridge(BRIDGE, "list_calibration_services", {}, { createClient: tracedClient(trace) });
  assert.deepEqual([result.ok, result.passed, result.identical], [true, 3, true]);
  assert.equal(browser.log.connects.length, 1);
  assert.deepEqual(trace.calls.map((c) => [c.request.data.id, c.response.data.id, c.status]), [[1, 1, "ok"], [2, 2, "ok"], [3, 3, "ok"]]);
  assert.equal(new Set(trace.calls.map((c) => c.request.data.requestId)).size, 3);
  const summary = traceSummary(trace);
  assert.deepEqual([summary.status, summary.actions, summary.roundTripMs.length], ["3/3 ok", ["list_calibration_services"], 3]);
});

test("a long frame is shown cut, with the count of what is left out", () => {
  const short = frameText({ data: { id: 1, ok: true } });
  assert.equal(short, '{"id":1,"ok":true}');
  const long = frameText({ data: { value: "x".repeat(20000) } });
  assert.ok(long.length < 12100);
  assert.match(long, /… \(8,012 more characters\)$/);
});
