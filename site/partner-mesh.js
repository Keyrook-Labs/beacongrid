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

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shortHost(origin) {
  try {
    return new URL(origin).host;
  } catch {
    return String(origin || "unknown").replace(/^https?:\/\//i, "");
  }
}

/**
 * Render a deterministic, zero-dependency inline SVG directed federation graph
 * for a Partner Mesh result. All dynamic strings are XML-escaped.
 */
export function renderMeshTopologySvg(mesh) {
  const edges = list(mesh?.edges);
  const rootLabel = shortHost(mesh?.origin || "origin");
  const rootPolicy = String(mesh?.peerPolicy || "undeclared").toUpperCase();
  const rowGap = 54;
  const padY = 24;
  const rows = Math.max(1, edges.length);
  const height = Math.max(122, padY * 2 + rows * rowGap);
  const width = 640;
  const rootX = 16;
  const rootW = 208;
  const rootH = 62;
  const rootY = Math.round((height - rootH) / 2);
  const rootCx = rootX + rootW;
  const rootCy = rootY + Math.round(rootH / 2);
  const peerX = 398;
  const peerW = 226;
  const peerH = 44;

  const palette = {
    mutual: { stroke: "#047857", fill: "#ecfdf5", text: "#065f46", tag: "MUTUAL ↔", dash: "" },
    provider: { stroke: "#0f766e", fill: "#f0fdfa", text: "#115e59", tag: "PROVIDER →", dash: "" },
    "one-way": { stroke: "#b45309", fill: "#fffbeb", text: "#92400e", tag: "ONE-WAY →", dash: ' stroke-dasharray="5 3"' },
    cors: { stroke: "#b45309", fill: "#fffbeb", text: "#92400e", tag: "CORS BLOCK", dash: ' stroke-dasharray="3 3"' },
    bad: { stroke: "#b91c1c", fill: "#fef2f2", text: "#991b1b", tag: "UNREACHABLE", dash: ' stroke-dasharray="2 3"' },
  };

  const peerSvg = [];
  const edgeSvg = [];
  if (edges.length === 0) {
    const emptyY = Math.round((height - peerH) / 2);
    peerSvg.push(
      `<rect x="${peerX}" y="${emptyY}" width="${peerW}" height="${peerH}" rx="4" fill="#f8fafc" stroke="#cbd5e1" stroke-dasharray="4 3"/>`,
      `<text x="${peerX + 12}" y="${emptyY + 26}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11" fill="#64748b">No external HTTPS peers declared</text>`,
    );
  } else {
    const blockH = edges.length * rowGap - 10;
    const startY = Math.round((height - blockH) / 2);
    edges.forEach((edge, idx) => {
      const y = startY + idx * rowGap;
      const cy = y + Math.round(peerH / 2);
      const styleKey = edge.status === "unreachable" ? "bad"
        : edge.status === "cors-blocked" ? "cors"
          : edge.reciprocity === "mutual" ? "mutual"
            : edge.reciprocity === "provider" ? "provider" : "one-way";
      const st = palette[styleKey];
      const midX1 = rootCx + 68;
      const midX2 = peerX - 68;
      const markerStart = styleKey === "mutual" ? ' marker-start="url(#bg-arrow-rev)"' : "";
      const markerEnd = styleKey === "bad" ? "" : ` marker-end="url(#bg-arrow-${styleKey === "mutual" || styleKey === "provider" ? "ok" : "warn"})"`;
      edgeSvg.push(
        `<path d="M ${rootCx} ${rootCy} C ${midX1} ${rootCy}, ${midX2} ${cy}, ${peerX - 4} ${cy}" fill="none" stroke="${st.stroke}" stroke-width="1.75"${st.dash}${markerStart}${markerEnd}/>`,
        `<rect x="${rootCx + 42}" y="${Math.round((rootCy + cy) / 2) - 9}" width="92" height="17" rx="3" fill="${st.fill}" stroke="${st.stroke}" stroke-width="0.9"/>`,
        `<text x="${rootCx + 88}" y="${Math.round((rootCy + cy) / 2) + 3}" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="9" font-weight="700" fill="${st.text}">${escapeXml(st.tag)}</text>`,
      );
      const host = shortHost(edge.toOrigin || edge.toUrl);
      const badgeText = edge.attested ? "ECDSA P-256 ✓" : (edge.peerPolicy || "unknown");
      const sub = edge.manifestName ? `${badgeText} · ${edge.manifestName.slice(0, 26)}` : badgeText;
      peerSvg.push(
        `<g data-peer-origin="${escapeXml(edge.toOrigin || "")}">`,
        `<rect x="${peerX}" y="${y}" width="${peerW}" height="${peerH}" rx="4" fill="${st.fill}" stroke="${st.stroke}" stroke-width="1.2"/>`,
        `<text x="${peerX + 10}" y="${y + 18}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11" font-weight="700" fill="#0f172a">${escapeXml(host.slice(0, 30))}</text>`,
        `<text x="${peerX + 10}" y="${y + 34}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="10" fill="${st.text}">${escapeXml(sub)}</text>`,
        `</g>`,
      );
    });
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Directed partner mesh topology for ${escapeXml(rootLabel)}">`,
    `<title>Partner Mesh Topology · ${escapeXml(rootLabel)}</title>`,
    `<desc>${escapeXml(formatMeshSummary(mesh || { totalPeers: 0 }))}</desc>`,
    `<defs>`,
    `<marker id="bg-arrow-ok" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#047857"/></marker>`,
    `<marker id="bg-arrow-rev" viewBox="0 0 10 10" refX="2" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 10 1 L 0 5 L 10 9 z" fill="#047857"/></marker>`,
    `<marker id="bg-arrow-warn" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#b45309"/></marker>`,
    `</defs>`,
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="4" fill="#ffffff" stroke="#e2e8f0"/>`,
    ...edgeSvg,
    `<g data-root-origin="${escapeXml(mesh?.origin || "")}">`,
    `<rect x="${rootX}" y="${rootY}" width="${rootW}" height="${rootH}" rx="4" fill="#f8fafc" stroke="#1d4ed8" stroke-width="1.5"/>`,
    `<rect x="${rootX}" y="${rootY}" width="${rootW}" height="4" rx="2" fill="#1d4ed8"/>`,
    `<text x="${rootX + 12}" y="${rootY + 23}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="9" font-weight="700" fill="#1d4ed8">PROBED ORIGIN · ${escapeXml(rootPolicy)}</text>`,
    `<text x="${rootX + 12}" y="${rootY + 41}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11.5" font-weight="700" fill="#0f172a">${escapeXml(rootLabel.slice(0, 26))}</text>`,
    `<text x="${rootX + 12}" y="${rootY + 55}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="9.5" fill="#475569">${escapeXml(formatMeshSummary(mesh || { totalPeers: 0 }))}</text>`,
    `</g>`,
    ...peerSvg,
    `</svg>`,
  ].join("");
}

/** Markdown export for a BeaconGrid Partner Mesh Matrix. */
export function formatMeshMarkdown(mesh) {
  const safe = (v) => String(v ?? "").replace(/[\r\n]+/g, " ").replace(/\|/g, "\\|");
  const lines = [
    "# BeaconGrid Directed Partner Mesh",
    "",
    `- **Origin:** \`${safe(mesh?.origin || "unknown")}\``,
    `- **Peer policy:** ${safe(mesh?.peerPolicy || "undeclared")}`,
    `- **Summary:** ${safe(formatMeshSummary(mesh || { totalPeers: 0 }))} (\`${safe(mesh?.verdict || "unknown")}\`)`,
  ];
  const edges = list(mesh?.edges);
  if (!edges.length) {
    lines.push("", "No external HTTPS partner origins declared.");
  } else {
    lines.push("", "| Target Origin | Status | Peer Policy | Reciprocity | Attestation |", "| --- | --- | --- | --- | --- |");
    for (const edge of edges) {
      lines.push(`| ${safe(edge.toOrigin)} | ${safe(edge.status)} | ${safe(edge.peerPolicy || "—")} | ${safe(edge.reciprocity)} | ${edge.attested ? "Verified (ECDSA P-256)" : "—"} |`);
    }
  }
  return `${lines.join("\n")}\n`;
}
