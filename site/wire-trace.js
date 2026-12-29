// The Live Wire Trace: the postMessage frames BeaconGrid exchanges with a peer's action
// bridge, recorded as the runtime's own client sends and receives them. No DOM: page-ui.js
// renders a trace, and the Node tests drive the runtime client against a fake frame.
//
// The protocol (runtime/action-transport.js, unchanged): the bridge page in a hidden frame
// announces {type: "ready"} to its parent; the client answers {type: "connect"} with a
// MessagePort; requests and responses then travel over that port. The target origin is the
// ready message's event.origin, which the browser sets and the peer cannot forge.
//
// A trace holds only redacted copies (audit-export.js); byte counts are of the real frames.
import { redact, redactDeep } from "./audit-export.js";
import { jsonBytes } from "./bridge-bench.js";

export const PROTOCOL = "nsdeploy-actions-v1";
/** The most of one frame that is shown. */
const FRAME_CHARS = 12000;

/**
 * An empty trace of one bridge session.
 *
 * :param options: {bridgeUrl, callerOrigin}.
 * :return: The trace tapClient fills. targetOrigin comes from the bridge URL until the
 *   bridge's ready message gives it (originSeen).
 */
export function createWireTrace({ bridgeUrl, callerOrigin = globalThis.location?.origin || "null" }) {
  const url = new URL(bridgeUrl);
  url.username = url.password = url.search = url.hash = "";
  return { bridgeUrl: url.href, callerOrigin, targetOrigin: url.origin, originSeen: false, connectMs: null, ready: null, calls: [], error: null };
}

const record = (data) => ({ bytes: jsonBytes(data), data: redactDeep(data) });
const message = (error) => redact(String(error?.message || error));

/**
 * Tap a runtime ActionBridgeClient before it connects: the bridge's ready announcement,
 * then each request and response frame on its port, land in `trace`. The client behaves
 * as before.
 *
 * :param client: An ActionBridgeClient: connect, request, and after connecting, port.
 * :param trace: From createWireTrace.
 * :param options: {events: the window that receives the ready message; now: a ms clock}.
 * :return: The same client.
 */
export function tapClient(client, trace, { events = globalThis.window, now = () => performance.now() } = {}) {
  const connect = client.connect.bind(client);
  const request = client.request.bind(client);
  const byId = new Map();
  // The call whose request() is posting right now: request() posts before it returns.
  let posting = null;

  const tapPort = (port) => {
    const post = port.postMessage;
    const handle = port.onmessage;
    port.postMessage = (data, ...rest) => {
      if (posting) {
        posting.request = record(data);
        byId.set(data.id, posting);
      }
      return post.call(port, data, ...rest);
    };
    port.onmessage = (event) => {
      const call = byId.get(event.data?.id);
      if (call) call.response = record(event.data);
      handle?.call(port, event);
    };
  };

  client.connect = async (...args) => {
    const started = now();
    const hear = (event) => {
      if (trace.ready || event.source !== client.frame?.contentWindow || event.data?.protocol !== PROTOCOL || event.data?.type !== "ready") return;
      trace.targetOrigin = event.origin;
      trace.originSeen = true;
      trace.ready = record(event.data);
    };
    events?.addEventListener("message", hear);
    try {
      await connect(...args);
      trace.connectMs = now() - started;
      tapPort(client.port);
    } catch (error) {
      trace.error = message(error);
      throw error;
    } finally {
      events?.removeEventListener("message", hear);
    }
  };

  client.request = async (type, payload = {}) => {
    const execute = type === "execute";
    const call = { type, action: execute ? redact(payload.name) : null, params: execute ? redactDeep(payload.args ?? {}) : null, request: null, response: null, roundTripMs: null, status: "no answer", error: null };
    trace.calls.push(call);
    const started = now();
    try {
      let answer;
      posting = call;
      try {
        answer = request(type, payload);
      } finally {
        posting = null;
      }
      const value = await answer;
      call.status = value?.ok === false ? "refused" : "ok";
      if (value?.ok === false) call.error = redact(value.reason ?? "The action refused.");
      return value;
    } catch (error) {
      // An answer that says no is a refusal; silence is not.
      if (call.response) call.status = "refused";
      call.error = message(error);
      throw error;
    } finally {
      call.roundTripMs = now() - started;
    }
  };
  return client;
}

/**
 * The runtime's own bridge client, tapped into `trace`: a createClient for
 * browserBridgeCall and benchmarkBridge.
 */
export function tracedClient(trace, { label = "BeaconGrid wire trace", load = () => import("./runtime/action-transport.js"), events, now } = {}) {
  return async (url) => {
    const { ActionBridgeClient } = await load();
    return tapClient(new ActionBridgeClient(url, label), trace, { events, now });
  };
}

/** A redacted frame as one line of JSON, cut when it is very long. */
export function frameText(frame) {
  const text = JSON.stringify(frame.data) ?? "";
  return text.length > FRAME_CHARS ? `${text.slice(0, FRAME_CHARS)}… (${(text.length - FRAME_CHARS).toLocaleString("en-US")} more characters)` : text;
}

/**
 * What a trace says at a glance.
 *
 * :return: {callerOrigin, targetOrigin, crossOrigin, actions, params, roundTripMs, ok,
 *   status, error}. roundTripMs has one time per call; params are the first call's.
 */
export function traceSummary(trace) {
  const { calls } = trace;
  const passed = calls.filter((call) => call.status === "ok").length;
  const failed = calls.find((call) => call.status !== "ok");
  const status = !calls.length ? (trace.error ? "no connection" : "no call")
    : calls.length === 1 ? calls[0].status
      : `${passed}/${calls.length} ok`;
  return {
    callerOrigin: trace.callerOrigin,
    targetOrigin: trace.targetOrigin,
    crossOrigin: trace.callerOrigin !== trace.targetOrigin,
    actions: [...new Set(calls.map((call) => call.action ?? call.type))],
    params: calls[0]?.params ?? null,
    roundTripMs: calls.map((call) => call.roundTripMs),
    ok: calls.length > 0 && passed === calls.length,
    status,
    error: trace.error || failed?.error || null,
  };
}
