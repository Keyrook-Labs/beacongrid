// The 3-call bridge benchmark: one hidden frame on the peer's origin, then sequential
// calls of one shared read over it, each timed from send to answer. It reports the minimum,
// median and maximum round trip, the result's size in bytes, and whether every answer had
// the same schema (keys and value types). No DOM here: page-ui.js renders the report and
// the Node tests drive benchmarkBridge with a fake bridge client.
import { canonicalJson } from "./lib/agentify-dom.js";

export const RUNS = 3;
const CALL_TIMEOUT_MS = 15000;

/** The minimum, median and maximum of the times, or null when there are none. */
export function latencyStats(times) {
  const sorted = times.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return { min: sorted[0], median: sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2, max: sorted[sorted.length - 1] };
}

/** A value's schema: its keys and value types, not its values. */
export function shapeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return `[${[...new Set(value.map(shapeOf))].sort().join("|")}]`;
  if (typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${shapeOf(value[key])}`).join(",")}}`;
  return typeof value;
}

/** The size of a result as UTF-8 JSON. */
export const jsonBytes = (value) => new TextEncoder().encode(JSON.stringify(value) ?? "").length;

/** Milliseconds: one decimal under 100 ms, whole above; "<0.1" rather than a false 0.0. */
export const formatMs = (ms) => (ms < 0.05 ? "<0.1" : ms < 100 ? ms.toFixed(1) : String(Math.round(ms)));

export const formatBytes = (n) => `${n.toLocaleString("en-US")} B`;

/** The first 1, 2 or 5 × 10^k at or above ms: the end of a latency scale. */
export function scaleEnd(ms) {
  if (!(ms > 0)) return 1;
  const base = 10 ** Math.floor(Math.log10(ms));
  return [1, 2, 5, 10].map((step) => step * base).find((end) => end >= ms);
}

/** One scale end for several reports, so their bars compare. Missing reports are skipped. */
export const sharedScale = (reports) => scaleEnd(Math.max(0, ...reports.filter(Boolean).map((report) => report.stats?.max ?? 0)));

/**
 * Turn timed calls into the report. A call passes when the bridge answered, the action did
 * not refuse ({ok: false}), and the result has the first passing answer's schema.
 *
 * :param calls: [{ms, ok, value, reason}], in the order they ran.
 * :return: {ok, runs, passed, stats, bytes, identical, reason}. ok is true when every call
 *   passed; stats and bytes describe the passing calls.
 */
export function summarizeBenchmark(calls) {
  const answered = calls.filter((call) => call.ok && call.value?.ok !== false);
  const shape = answered.length ? shapeOf(answered[0].value) : null;
  const good = answered.filter((call) => shapeOf(call.value) === shape);
  const failed = calls.find((call) => !good.includes(call));
  const ok = calls.length > 0 && good.length === calls.length;
  return {
    ok,
    runs: calls.length,
    passed: good.length,
    stats: latencyStats(good.map((call) => call.ms)),
    bytes: good.length ? jsonBytes(good[0].value) : null,
    identical: ok && new Set(good.map((call) => canonicalJson(call.value))).size === 1,
    reason: failed ? failed.reason || failed.value?.reason || "An answer's schema differs from the first one's." : null,
  };
}

/** The runtime's own bridge client, as a partner site's agent uses it. */
async function browserClient(url) {
  const { ActionBridgeClient } = await import("./runtime/action-transport.js");
  return new ActionBridgeClient(url, "BeaconGrid benchmark");
}

/**
 * Time `runs` sequential calls of one shared read on a site's bridge. The bridge refuses
 * anything but a read in a hidden frame, and refuses concurrent calls.
 *
 * :param bridgeUrl: The bridge page's URL.
 * :param name: A read the bridge shares with this origin.
 * :param args: Its arguments, the same for every call.
 * :return: {name, args, connectMs, ...summarizeBenchmark()}. connectMs is the one-time cost
 *   of loading the frame and the handshake. A bridge that does not connect gives
 *   {ok: false, passed: 0, stats: null, reason}.
 */
export async function benchmarkBridge(bridgeUrl, name, args = {}, { runs = RUNS, createClient = browserClient, now = () => performance.now(), timeoutMs = CALL_TIMEOUT_MS } = {}) {
  const within = (promise) => {
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`No answer within ${timeoutMs / 1000} s.`)), timeoutMs); });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
  };
  let client = null;
  try {
    client = await createClient(bridgeUrl);
    const started = now();
    await within(client.connect(false));
    const connectMs = now() - started;
    const calls = [];
    for (let i = 0; i < runs; i++) {
      const sent = now();
      try {
        const value = await within(client.request("execute", { name, args, requestId: `beacongrid-bench-${crypto.randomUUID()}`, slyData: {} }));
        calls.push({ ms: now() - sent, ok: true, value });
      } catch (error) {
        calls.push({ ms: now() - sent, ok: false, reason: String(error?.message || error) });
      }
    }
    return { name, args, connectMs, ...summarizeBenchmark(calls) };
  } catch (error) {
    return { name, args, connectMs: null, ...summarizeBenchmark([]), runs, reason: String(error?.message || error) };
  } finally {
    client?.dispose();
  }
}
