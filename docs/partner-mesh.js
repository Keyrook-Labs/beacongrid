// Inspect the published agent graph, then probe its declared partners on demand.
// No DOM or agent calls: the matrix reads only public JSON, with injectable fetch.
import { verifyManifestAttestation } from "./lib/agentify-dom.js";
import { is_mcp_ref } from "./runtime/generated/graph.gen.mjs";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const MAX_PEERS = 8;
const TIMEOUT_MS = 4000;
const list = (value) => Array.isArray(value) ? value : [];
const record = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const identifier = (value) => typeof value === "string" && /^[A-Za-z_][\w-]*$/.test(value);

function peerUrl(value) {
  if (typeof value !== "string" || !/^https?:\/\/[^/]/i.test(value) || /[\s\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    return url.protocol === "https:" || LOOPBACK.has(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

/** Check all declared tools and walk only the agents reachable from the front man. */
export function inspectNetworkIntegrity(manifest, network) {
  const networkReadable = Array.isArray(network?.tools);
  const tools = list(network?.tools);
  const byName = new Map();
  const duplicates = new Set();
  for (const tool of tools) {
    if (typeof tool?.name !== "string" || !tool.name.trim()) continue;
    if (byName.has(tool.name)) duplicates.add(tool.name);
    else byName.set(tool.name, tool);
  }
  const duplicateAgents = [...duplicates];
  const frontMan = manifest?.networks?.[0]?.front_man ?? manifest?.front_man ?? network?.front_man;
  const front = byName.get(frontMan);
  const frontManValid = Boolean(front && !front.class && !front.toolbox);
  const invalidToolRefs = [];
  for (const tool of tools) {
    for (const ref of list(tool?.tools)) {
      const local = identifier(ref) && (byName.has(ref) || Object.hasOwn(network?.link_slots || {}, ref));
      const external = peerUrl(record(ref) ? ref.url : ref);
      if (!local && !external) invalidToolRefs.push({ agent: tool?.name ?? null, ref });
    }
  }

  const visited = new Set(frontManValid ? [frontMan] : []);
  const queue = [...visited];
  const partners = new Map();
  for (let i = 0; i < queue.length; i++) {
    for (const ref of list(byName.get(queue[i])?.tools)) {
      if (identifier(ref) && byName.has(ref) && !visited.has(ref)) {
        visited.add(ref);
        queue.push(ref);
      }
      const url = peerUrl(ref);
      if (url?.protocol === "https:" && !is_mcp_ref(url.href)) partners.set(ref, url);
    }
  }
  const reachablePartners = [...partners.keys()];
  const labels = network?.link_labels || {};
  const labelled = (key) => Object.hasOwn(labels, key) && typeof labels[key] === "string" && Boolean(labels[key].trim());
  const allowed = new Set(list(manifest?.allowed_peers).map((value) => peerUrl(value)?.origin));
  const closed = manifest?.peer_policy?.mode === "closed";
  const unlabelled = new Set();
  const unallowed = new Set();
  for (const [ref, url] of partners) {
    if (!labelled(ref) && !labelled(url.origin) && !labelled(`${url.origin}/`)) unlabelled.add(url.origin);
    if (closed && !allowed.has(url.origin)) unallowed.add(url.origin);
  }

  const ok = networkReadable && frontManValid && !duplicateAgents.length && !invalidToolRefs.length && !unlabelled.size && !unallowed.size;
  return { ok, networkReadable, frontManValid, duplicateAgents, invalidToolRefs, reachablePartners, unlabelledPartners: [...unlabelled], unallowedPartners: [...unallowed] };
}

// The published links.json map groups bindings under networks[networkName].
// Also accept a flat map or list from a caller that has already unpacked it.
function linkTargets(links) {
  const groups = record(links?.networks) ? Object.values(links.networks) : [links];
  return groups.flatMap((group) => record(group) || Array.isArray(group) ? Object.values(group) : [])
    .map((link) => record(link) ? link.url ?? link.target ?? link.origin : link);
}

async function fetchJson(url, fetchImpl, timeoutMs, mode = "cors") {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => {
      resolve({ kind: "timeout", reason: `No answer within ${timeoutMs / 1000} s.` });
      controller.abort();
    }, timeoutMs);
  });
  const request = async () => {
    try {
      const response = await fetchImpl(url.href, { mode, credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal: controller.signal });
      if (response.url && new URL(response.url).origin !== url.origin) return { kind: "redirect", reason: "Redirected to another origin." };
      if (response.type === "opaque") return { kind: "opaque" };
      if (!response.ok) return { kind: "http", status: response.status, reason: `HTTP ${response.status}.` };
      if (mode === "no-cors") return { kind: "response" };
      const bytes = new Uint8Array(await response.arrayBuffer());
      try {
        const value = JSON.parse(new TextDecoder().decode(bytes));
        if (record(value)) return { kind: "ok", value, bytes };
      } catch {}
      return { kind: "invalid", reason: "Expected a JSON object." };
    } catch {
      return { kind: "network", reason: "Could not read the public file." };
    }
  };
  try {
    return await Promise.race([request(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function probeEdge(origin, { url, kind }, fetchImpl, timeoutMs) {
  const edge = { fromOrigin: origin, toUrl: url.href, toOrigin: url.origin, status: "unreachable", peerPolicy: null, reciprocity: "unknown", attested: false, manifestName: null, reason: null };
  const folder = new URL("./", url);
  const site = url.pathname.endsWith("/") ? url : new URL(`${url.pathname}/`, url);
  // A network URL ends in the network name. A link can also point to a site folder.
  const namedFile = /\.(?:json|html?)$/i.test(url.pathname);
  const bases = kind === "network" || namedFile || site.href === folder.href ? [folder]
    : kind === "link" ? [folder, site] : [site, folder];
  let base, file;
  for (const candidate of bases) {
    base = candidate;
    const manifestUrl = new URL("agent-manifest.json", base);
    file = await fetchJson(manifestUrl, fetchImpl, timeoutMs);
    if (file.kind === "network") {
      const fallback = await fetchJson(manifestUrl, fetchImpl, timeoutMs, "no-cors");
      if (fallback.kind === "opaque" || fallback.kind === "response") return { ...edge, status: "cors-blocked", reason: "The host answered, but its manifest could not be read cross-origin." };
    }
    if (file.status !== 404 && file.kind !== "invalid") break;
  }
  if (file.kind !== "ok") return { ...edge, reason: `agent-manifest.json: ${file.reason || "Unreadable response."}` };

  const manifest = file.value;
  const [links, signed] = await Promise.all(["links.json", "attestation.json"].map((path) => fetchJson(new URL(path, base), fetchImpl, timeoutMs)));
  const reverse = [...list(manifest.allowed_peers), ...linkTargets(links.value)].some((value) => peerUrl(value)?.origin === origin);
  const peerPolicy = typeof manifest.peer_policy?.mode === "string" ? manifest.peer_policy.mode : "undeclared";
  const isClosedProvider = !reverse && peerPolicy === "closed" && list(manifest.allowed_peers).length === 0 && typeof manifest.actions?.bridge === "string" && Boolean(manifest.actions.bridge.trim());
  const reciprocity = reverse ? "mutual" : isClosedProvider ? "provider" : links.kind === "ok" || links.status === 404 || links.status === 410 ? "one-way" : "unknown";
  let attested = false;
  if (list(signed.value?.origins).includes(url.origin)) {
    try {
      const proof = await verifyManifestAttestation(signed.value, { "agent-manifest.json": file.bytes, "links.json": links.bytes });
      attested = proof.signatureValid && proof.fingerprintValid && proof.subjects.some((s) => s.path === "agent-manifest.json" && s.status === "match") && proof.subjects.every((s) => s.status !== "mismatch");
    } catch {}
  }
  const name = manifest.brand || manifest.networks?.[0]?.name || manifest.name;
  const reason = isClosedProvider ? "Closed read-only service peer (allowed_peers: [], action bridge declared)." : "Read agent-manifest.json.";
  return { ...edge, status: "reachable", peerPolicy, reciprocity, attested, manifestName: typeof name === "string" ? name.slice(0, 80) : null, reason };
}

/** Probe up to eight declared peer origins, preferring specific network URLs. */
export async function probePartnerMesh(passport, { fetch: fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const origin = peerUrl(passport.origin || passport.base)?.origin ?? null;
  const peerPolicy = passport.peerPolicy ?? passport.manifest?.peer_policy?.mode ?? null;
  const integrity = passport.integrity ?? inspectNetworkIntegrity(passport.manifest ?? passport, passport.network);
  const targets = new Map();
  const add = (values, kind) => {
    for (const value of values) {
      const url = peerUrl(value);
      if (!url || url.origin === origin || targets.has(url.origin)) continue;
      url.search = "";
      url.hash = "";
      targets.set(url.origin, { url, kind });
    }
  };
  add(list(integrity.reachablePartners), "network");
  add(linkTargets(passport.links), "link");
  add(list(passport.allowedPeers ?? passport.manifest?.allowed_peers), "allowlist");
  const edges = await Promise.all([...targets.values()].slice(0, MAX_PEERS).map((target) => probeEdge(origin, target, fetchImpl, timeoutMs)));
  const totalPeers = edges.length;
  const reachableCount = edges.filter((edge) => edge.status === "reachable").length;
  const mutualCount = edges.filter((edge) => edge.reciprocity === "mutual").length;
  const providerCount = edges.filter((edge) => edge.reciprocity === "provider").length;
  const verdict = !totalPeers ? "no-peers" : !reachableCount ? "unreachable" : reachableCount < totalPeers ? "partial" : mutualCount === totalPeers ? "mutual" : (mutualCount + providerCount) === totalPeers ? "verified" : "reachable";
  return { origin, peerPolicy, integrity, totalPeers, reachableCount, mutualCount, providerCount, edges, verdict };
}

/** The matrix's badge text. A readable manifest, mutual links and closed read-only providers are reported separately. */
export function formatMeshSummary(mesh) {
  if (!mesh.totalPeers) return "No declared partners";
  const providers = mesh.providerCount || 0;
  if (providers > 0) {
    return mesh.mutualCount > 0
      ? `${mesh.reachableCount}/${mesh.totalPeers} reachable · ${mesh.mutualCount} mutual · ${providers} provider`
      : `${mesh.reachableCount}/${mesh.totalPeers} reachable · ${providers} read-only provider${providers === 1 ? "" : "s"}`;
  }
  return `${mesh.reachableCount}/${mesh.totalPeers} reachable · ${mesh.mutualCount} mutual`;
}
