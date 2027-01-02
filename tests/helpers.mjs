// Shared test helpers: a fake network that serves this repository's site folders, and a
// registry with an in-memory ledger.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const FIELDCRAFT = "http://localhost:8083/";
export const BEACONGRID = "http://127.0.0.1:8082/";

export const partnerLabels = (fieldcraftBase) => ({
  [`${fieldcraftBase}fieldcraft`]: "Fieldcraft Optical",
  "https://keyrook-labs.github.io/portdesk/portdesk": "PortDesk Clearance Assistant",
  "https://harborquote-peer.pages.dev/harborquote": "HarborQuote Freight Desk",
  "https://montbaga.github.io/agent-customs/agent_customs": "Agent Customs",
  "https://kaushik-srinivasan.github.io/pinned/pinned_index": "Pinned Network Index",
});

/**
 * A fetch that serves folders by origin, like scripts/serve.mjs (CORS on every file).
 *
 * :param sites: {origin: folder}
 * :param options: {override: {url: body | null}, cors: true, corsBlocked: Set<origin>}
 * :return: The fetch function, with .requests listing each URL asked for.
 */
export function fakeFetch(sites = { "http://localhost:8083": path.join(ROOT, "demo-shop"), "http://127.0.0.1:8082": path.join(ROOT, "site") }, { override = {}, corsBlocked = new Set(), down = new Set() } = {}) {
  const requests = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    requests.push({ url: u.href, mode: init.mode || "cors", credentials: init.credentials });
    if (down.has(u.origin) || !(u.origin in sites) && !corsBlocked.has(u.origin)) throw new TypeError("Failed to fetch");
    if (corsBlocked.has(u.origin)) {
      if (init.mode === "no-cors") return new Response(null, { status: 200 });
      throw new TypeError("Failed to fetch");
    }
    const headers = { "access-control-allow-origin": "*" };
    if (Object.hasOwn(override, u.href)) {
      const body = override[u.href];
      return body === null ? new Response("Not found", { status: 404, headers }) : new Response(body, { status: 200, headers });
    }
    try {
      const rel = decodeURIComponent(u.pathname.slice(1)) || "index.html";
      if (rel.includes("..")) throw new Error("outside");
      return new Response(await readFile(path.join(sites[u.origin], rel)), { status: 200, headers });
    } catch {
      return new Response("Not found", { status: 404, headers });
    }
  };
  fetch.requests = requests;
  return fetch;
}

/** A bridge probe that answers like Fieldcraft's real bridge: two shared reads. */
export const fieldcraftBridge = async () => ({ status: "connected", actions: [{ name: "list_calibration_services", effect: "read" }, { name: "estimate_turnaround", effect: "read" }] });

export const readText = (rel) => readFile(path.join(ROOT, rel), "utf8");
export const readJson = async (rel) => JSON.parse(await readText(rel));
