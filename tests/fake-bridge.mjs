// A fake browser for the runtime's ActionBridgeClient in Node: one window that receives
// messages and hidden frames whose bridge page talks over real MessagePorts.
import { PROTOCOL } from "../site/wire-trace.js";

/**
 * Stand in for the browser: a window that receives messages, and iframes whose bridge page
 * says ready from `origin` (by default the frame's own), takes the client's port on connect,
 * and answers each request.
 *
 * :param options: {origin; answer(request, src): the response without its id, or null for none;
 *   silent: never say ready; rogue: first send a ready from another window}.
 */
export function fakeBrowser(t, { origin = null, answer = (r) => ({ ok: true, value: { ok: true, echo: r.args } }), silent = false, rogue = false } = {}) {
  const listeners = new Set();
  const log = { connects: [], requests: [] };
  const emit = (event) => { for (const listener of [...listeners]) listener(event); };
  const window = {
    addEventListener: (type, listener) => type === "message" && listeners.add(listener),
    removeEventListener: (type, listener) => type === "message" && listeners.delete(listener),
  };
  const document = {
    createElement() {
      let peer = null;
      const frame = { remove: () => peer?.close() };
      frame.contentWindow = {
        postMessage(data, targetOrigin, [port]) {
          log.connects.push({ data, targetOrigin });
          peer = port;
          port.onmessage = ({ data: request }) => {
            log.requests.push(request);
            const response = answer(request, frame.src);
            if (response) port.postMessage({ id: request.id, ...response });
          };
        },
      };
      return frame;
    },
    body: {
      append: (frame) => setImmediate(() => {
        if (rogue) emit({ source: {}, origin: "https://evil.example", data: { protocol: PROTOCOL, type: "ready" } });
        if (!silent) emit({ source: frame.contentWindow, origin: origin || new URL(frame.src).origin, data: { protocol: PROTOCOL, type: "ready" } });
      }),
    },
  };
  const before = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, { window, document });
  t.after(() => Object.assign(globalThis, before));
  return { log, listeners };
}
