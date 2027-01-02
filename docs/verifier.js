// BeaconGrid's live prober. From the visitor's browser it reads an agentic website's public
// files (agent-manifest.json, the network file, links.json, discovery files, attestation.json),
// asks its action bridge which actions it shares with this origin, verifies an ECDSA P-256
// publisher attestation, and scores a Trust Passport from 0 to 100.
//
// Nothing here fakes a pass: a check that could not run is "unchecked" and earns no points.
// fetch and the bridge probe are injectable, so the Node tests run the same code.
//
// The attestation is origin-bound publisher self-attestation: a site signs its own files with
// its own key and names the origins it serves them from. No certificate authority vouches for
// the key, so a pass means "unchanged since this key signed them, for this origin". It does
// not say who holds the key. Trust on first use covers that gap from the second visit on: a
// pin records the key's fingerprint in the visitor's Trusted Peers Ledger, and
// registry-core.js's keyContinuity() compares every later probe with it.
import { generateSigningKeys, sha256Hex, signManifestAttestation, verifyManifestAttestation } from "./lib/agentify-dom.js";
import { inspectNetworkIntegrity } from "./partner-mesh.js";

/** The Trust Passport checks. Weights add up to 100. */
export const CHECKS = Object.freeze([
  { id: "transport", label: "HTTPS (or loopback for local checks)", weight: 5 },
  { id: "manifest", label: "agent-manifest.json readable from another origin", weight: 15 },
  { id: "manifest_shape", label: "Manifest names network, front agent, network file and router", weight: 10 },
  { id: "network", label: "Network definition readable, front agent present", weight: 15 },
  { id: "peer_policy", label: "Closed peer policy", weight: 10 },
  { id: "secrets", label: "No credentials in public files", weight: 5 },
  { id: "bridge", label: "Action bridge answers this origin", weight: 10 },
  { id: "caller_origins", label: "No write or irreversible action shared with an unrelated origin", weight: 10 },
  { id: "discovery", label: "Discovery files (agent-mcp.json, .well-known/nsdeploy.json)", weight: 5 },
  { id: "links", label: "links.json peer-link map", weight: 5 },
  { id: "attestation", label: "Publisher attestation (ECDSA P-256 over the agent files)", weight: 10 },
]);

/** Tiers, from the score and the findings. */
export const TIERS = Object.freeze({
  attested: "Attested",
  conformant: "Conformant",
  partial: "Partial",
  tampered: "Tampered",
  "cors-blocked": "CORS-blocked",
  unreachable: "Unreachable",
});

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** A value that looks like a credential: scored here, and redacted from audit exports. */
export const SECRET = /\b(sk-(?:or-v1-|ant-|proj-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|ghp_[A-Za-z0-9]{30,}|xox[bp]-[A-Za-z0-9-]{12,})|"(?:api_?key|secret|password|token)"\s*:\s*"[^"]{8,}"/i;
const TIMEOUT_MS = 8000;

/** SRI encodes the 32 digest bytes in standard, padded base64. */
export function hexToSri(hex) {
  if (typeof hex !== "string" || !/^[0-9a-f]{64}$/i.test(hex)) return null;
  let bytes = "";
  for (let i = 0; i < hex.length; i += 2) bytes += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  return `sha256-${btoa(bytes)}`;
}

/** A portable pin for the exact files read at probe time. */
export function buildSriPin(passport) {
  const { attestation } = passport;
  // The full verifier checks origin binding and file coverage in addition to signature validity.
  const verified = attestation?.verified ?? passport.checks?.some((c) => c.id === "attestation" && c.status === "pass");
  return {
    format: "beacongrid.sri-pin/v1",
    origin: passport.origin ?? null,
    base: passport.base ?? null,
    verifiedAt: passport.verifiedAt ?? passport.probedAt ?? null,
    score: passport.score,
    tier: passport.tierLabel,
    attested: Boolean(verified),
    publisherKeyFingerprint: attestation?.fingerprint || attestation?.keyFingerprint || null,
    integrity: {
      manifest: hexToSri(passport.manifestSha256),
      network: hexToSri(passport.networkSha256),
      links: hexToSri(passport.linksSha256 ?? passport.files?.links?.sha256),
    },
  };
}

/**
 * Turn what a visitor pastes into the folder that should hold agent-manifest.json.
 *
 * Accepts a site URL, an agent-manifest.json URL, a <network>.network.json URL or a
 * network URL (the folder, then the network name). A missing scheme means https.
 *
 * :param input: The text.
 * :return: {ok: true, candidates: [base...], networkHint} or {ok: false, reason}.
 */
export function normalizeTarget(input) {
  const text = String(input || "").trim();
  if (!text) return { ok: false, reason: "Give a site URL, such as https://example.org/." };
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return { ok: false, reason: `"${text.slice(0, 80)}" is not a URL.` };
  }
  if (!["http:", "https:"].includes(url.protocol)) return { ok: false, reason: `Only http and https sites can be probed, not ${url.protocol}` };
  if (url.username || url.password) return { ok: false, reason: "URLs with a user name or password are refused." };
  url.hash = "";
  url.search = "";
  const parts = url.pathname.split("/");
  const last = parts[parts.length - 1];
  const folder = (u) => new URL("./", u).href;
  if (last === "agent-manifest.json") return { ok: true, candidates: [folder(url)], networkHint: null };
  if (last.endsWith(".network.json")) return { ok: true, candidates: [folder(url)], networkHint: last.slice(0, -".network.json".length) };
  if (last === "" ) return { ok: true, candidates: [url.href], networkHint: null };
  if (/\.[a-z0-9]{2,5}$/i.test(last)) return { ok: true, candidates: [folder(url)], networkHint: null };
  // A network URL (folder + network name) or a folder written without its slash.
  return { ok: true, candidates: [`${url.href}/`, folder(url)], networkHint: last };
}

/**
 * Fetch one public file without credentials, and say exactly why it failed when it does.
 *
 * :param options: {follow: false to refuse redirects, as agent probes do, so that only the
 *   approved origin is contacted}.
 * :return: {ok, url, status, kind, bytes, text, cors, error}. kind is "ok", "http",
 *   "cors-blocked", "unreachable" or "timeout".
 */
export async function fetchPublic(url, fetchImpl = globalThis.fetch, { follow = true } = {}) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, { credentials: "omit", cache: "no-store", redirect: follow ? "follow" : "error", signal: controller?.signal });
    const bytes = new Uint8Array(await response.arrayBuffer());
    const cors = response.headers?.get?.("access-control-allow-origin") ?? null;
    if (!response.ok) return { ok: false, url, status: response.status, kind: "http", cors, error: `HTTP ${response.status}` };
    return { ok: true, url: response.url || url, status: response.status, kind: "ok", bytes, text: new TextDecoder().decode(bytes), cors };
  } catch (error) {
    if (error?.name === "AbortError") return { ok: false, url, status: 0, kind: "timeout", error: `No answer within ${TIMEOUT_MS / 1000} s.` };
    // The no-cors request below follows redirects, so an agent probe does not send it.
    if (!follow) return { ok: false, url, status: 0, kind: "unreachable", error: "Could not read it: the host is down, sends no CORS header, or redirects. Agent probes follow no redirects; Probe live on the page tells which." };
    // A browser hides the reason for a failed cross-origin read. An opaque no-cors request
    // tells the two cases apart: it succeeds when the server answers but sends no CORS header.
    try {
      await fetchImpl(url, { mode: "no-cors", credentials: "omit", cache: "no-store" });
      return { ok: false, url, status: 0, kind: "cors-blocked", error: "The server answered, but without Access-Control-Allow-Origin, so other sites' browsers cannot read it." };
    } catch {
      return { ok: false, url, status: 0, kind: "unreachable", error: `Could not connect (${String(error?.message || error)}): the host is down, the name does not resolve, or TLS failed.` };
    }
  } finally {
    clearTimeout(timer);
  }
}

const parseJson = (file) => {
  if (!file?.ok) return null;
  try { return JSON.parse(file.text); } catch { return undefined; }
};
const tidy = (file) => file && ({ url: file.url, status: file.status, kind: file.kind, ok: file.ok, sha256: file.sha256 || null, bytes: file.bytes ? file.bytes.length : 0, cors: file.cors ?? null, error: file.error || null });

/**
 * Ask a site's action bridge which actions it shares with this page's origin. It loads the
 * bridge in a hidden, sandboxed frame with the runtime's own client, and never opens a popup.
 *
 * :param bridgeUrl: The bridge page's URL.
 * :return: {status: "connected", actions} or {status: "unavailable" | "unchecked", reason}.
 */
export async function browserBridgeProbe(bridgeUrl, { timeoutMs = 7000 } = {}) {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { status: "unchecked", reason: "The bridge check loads the bridge page in a frame, so it needs a browser." };
  }
  const { ActionBridgeClient } = await import("./runtime/action-transport.js");
  const client = new ActionBridgeClient(bridgeUrl, "BeaconGrid probe");
  let timer;
  try {
    await Promise.race([client.connect(false), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`No answer within ${timeoutMs / 1000} s. The bridge may block framing, or not exist.`)), timeoutMs); })]);
    const catalog = await client.request("catalog");
    if (!Array.isArray(catalog)) return { status: "unavailable", reason: "The bridge answered with an invalid catalog." };
    return { status: "connected", actions: catalog.map((a) => ({ name: String(a.name), effect: String(a.effect), availability: String(a.availability || ""), description: String(a.description || "").slice(0, 200), inputSchema: a.inputSchema })) };
  } catch (error) {
    return { status: "unavailable", reason: String(error?.message || error) };
  } finally {
    clearTimeout(timer);
    client.dispose();
  }
}

/** The runtime's own bridge client, as a partner site's agent uses it. */
async function testCallClient(bridgeUrl) {
  const { ActionBridgeClient } = await import("./runtime/action-transport.js");
  return new ActionBridgeClient(bridgeUrl, "BeaconGrid test call");
}

/**
 * Run one shared read on a site's bridge, as a partner site's agent would, and return its
 * result. The bridge itself refuses anything but a read in a hidden frame.
 *
 * :param options: {timeoutMs: for the handshake and for the answer; createClient: such as
 *   wire-trace.js's tracedClient, which records the frames}.
 */
export async function browserBridgeCall(bridgeUrl, name, args = {}, { timeoutMs = 15000, createClient = testCallClient } = {}) {
  if (createClient === testCallClient && typeof window === "undefined") return { ok: false, reason: "Calling a bridge needs a browser." };
  let client = null;
  let timer;
  const within = (promise) => Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("The bridge did not answer.")), timeoutMs); })]).finally(() => clearTimeout(timer));
  try {
    client = await createClient(bridgeUrl);
    await within(client.connect(false));
    const value = await within(client.request("execute", { name, args, requestId: `beacongrid-${crypto.randomUUID()}`, slyData: {} }));
    return { ok: true, value };
  } catch (error) {
    return { ok: false, reason: String(error?.message || error) };
  } finally {
    client?.dispose();
  }
}

/**
 * Probe a site and build its Trust Passport.
 *
 * :param input: A site, manifest, network file or network URL.
 * :param options: {fetch, bridgeProbe, callerOrigin, now, approve}. approve is for agent
 *   probes (agent-gate.js): async (url) => boolean, asked before every file read and before
 *   the bridge frame loads. A refused address is never requested, and redirects fail.
 * :return: The passport: files, digests, bridge catalog, attestation, checks, score, tier.
 */
export async function probeSite(input, { fetch: fetchImpl = globalThis.fetch, bridgeProbe = browserBridgeProbe, callerOrigin = globalThis.location?.origin || "null", now = () => new Date(), approve = null } = {}) {
  const target = normalizeTarget(input);
  const passport = { input: String(input || ""), probedAt: now().toISOString(), callerOrigin, files: {}, manifestSri: null, networkSri: null, checks: [], score: 0, tier: "unreachable", blockers: [] };
  if (!target.ok) return { ...passport, ok: false, reason: target.reason, checks: CHECKS.map((c) => ({ ...c, status: "fail", points: 0, detail: target.reason })), tierLabel: TIERS.unreachable, blockers: [target.reason] };

  const fetchFile = async (url) => {
    if (approve && !(await approve(url))) return { ok: false, url, status: 0, kind: "declined", error: `Not requested: the visitor did not allow contacting ${new URL(url).origin}.` };
    const file = await fetchPublic(url, fetchImpl, { follow: !approve });
    if (file.ok) file.sha256 = await sha256Hex(file.bytes);
    return file;
  };

  // 1. The manifest, at the first candidate folder that holds one.
  let manifestFile = null;
  let base = target.candidates[0];
  for (const candidate of target.candidates) {
    const file = await fetchFile(new URL("agent-manifest.json", candidate).href);
    if (!manifestFile || file.ok) { manifestFile = file; base = candidate; }
    if (file.ok) break;
  }
  const origin = new URL(base).origin;
  Object.assign(passport, { base, origin });
  passport.files.manifest = tidy(manifestFile);
  const manifest = parseJson(manifestFile);
  const sameOrigin = origin === callerOrigin;

  const checks = new Map();
  const put = (id, status, detail, pointsOverride) => {
    const spec = CHECKS.find((c) => c.id === id);
    const points = pointsOverride ?? (status === "pass" ? spec.weight : status === "partial" ? Math.floor(spec.weight / 2) : 0);
    checks.set(id, { id, label: spec.label, weight: spec.weight, status, points, detail });
  };

  const host = new URL(base).hostname;
  if (new URL(base).protocol === "https:") put("transport", "pass", "Served over HTTPS.");
  else if (LOOPBACK.has(host) || host === "::1") put("transport", "partial", "Loopback HTTP: fine for local checks, use HTTPS when hosted.", 3);
  else put("transport", "fail", "Plain HTTP on a public host. The spec requires HTTPS in production.");

  if (!manifestFile.ok || !manifest) {
    const kind = manifestFile.kind;
    const reason = manifest === undefined ? "agent-manifest.json is not valid JSON." : `agent-manifest.json: ${manifestFile.error}`;
    // Nothing could be verified, so nothing earns points, transport included.
    const transport = checks.get("transport");
    for (const spec of CHECKS) put(spec.id, spec.id === "manifest" ? "fail" : "unchecked", spec.id === "manifest" ? reason : spec.id === "transport" ? `${transport.detail} No points without a readable manifest.` : "Not checked: the manifest could not be read.", 0);
    passport.checks = CHECKS.map((c) => checks.get(c.id));
    passport.score = 0;
    passport.tier = kind === "cors-blocked" ? "cors-blocked" : "unreachable";
    passport.tierLabel = TIERS[passport.tier];
    passport.blockers = [reason];
    passport.ok = false;
    passport.reason = reason;
    return passport;
  }

  passport.manifestSha256 = manifestFile.sha256;
  passport.manifestSri = hexToSri(passport.manifestSha256);
  put("manifest", "pass", sameOrigin ? "Read from this origin (no CORS needed here)." : `Read cross-origin${manifestFile.cors ? ` (Access-Control-Allow-Origin: ${manifestFile.cors})` : ""}.`);

  // 2. Manifest shape.
  const net = Array.isArray(manifest.networks) ? manifest.networks[0] : manifest;
  const frontMan = net?.front_man ?? manifest.front_man;
  const networkPath = typeof net?.hocon === "string" ? net.hocon.replace(/^\.\//, "") : null;
  const core = typeof net?.name === "string" && typeof frontMan === "string" && Boolean(networkPath);
  const extras = [manifest.llm_router?.base_url && "router", manifest.peer_policy && "peer policy", manifest.deployment?.mode === "static" && "static deployment"].filter(Boolean);
  if (core && extras.length === 3) put("manifest_shape", "pass", `Network ${net.name}, front agent ${frontMan}, router, peer policy, static deployment.`);
  else if (core) put("manifest_shape", "partial", `Network ${net.name} and front agent ${frontMan}; missing ${["router", "peer policy", "static deployment"].filter((x) => !extras.includes(x)).join(", ")}.`);
  else put("manifest_shape", "fail", "networks[0] needs name, front_man and hocon.");
  Object.assign(passport, { brand: typeof manifest.brand === "string" ? manifest.brand.slice(0, 80) : null, networkName: net?.name || target.networkHint, frontMan: frontMan || null, description: typeof net?.description === "string" ? net.description.slice(0, 240) : null });
  passport.networkUrl = net?.name ? new URL(net.name, base).href : null;

  // 3. The network file and the other public files, in parallel.
  const rel = (path) => new URL(path, base).href;
  const httpUrl = (ref) => {
    if (typeof ref !== "string" || !ref.trim()) return null;
    try {
      const resolved = new URL(ref, base);
      if (resolved.protocol !== "https:" && resolved.protocol !== "http:") return null;
      if (resolved.username || resolved.password) return null;
      return resolved.href;
    } catch {
      return null;
    }
  };
  const networkHref = networkPath ? httpUrl(net.hocon) : null;
  const invalidNetworkUrl = Boolean(networkPath && !networkHref);
  const nandaDecl = manifest.nanda && typeof manifest.nanda === "object" && !Array.isArray(manifest.nanda) ? manifest.nanda : null;
  const sameSiteRel = (raw, fallback) => {
    if (typeof raw !== "string" || !raw.trim()) return { href: rel(fallback), rel: fallback, declared: false };
    const resolved = httpUrl(raw);
    if (!resolved || new URL(resolved).origin !== origin) return { href: null, rel: raw.trim(), declared: true };
    return { href: resolved, rel: raw.trim().replace(/^\.\//, ""), declared: true };
  };
  const cardTarget = sameSiteRel(nandaDecl?.agent_card, ".well-known/agent-card.json");
  const factsTarget = sameSiteRel(nandaDecl?.agent_facts, ".well-known/agentfacts.json");
  const [networkFile, linksFile, mcpFile, wellKnownFile, attestationFile, agentCardFile, agentFactsFile] = await Promise.all([
    networkHref ? fetchFile(networkHref) : Promise.resolve(null),
    fetchFile(rel("links.json")),
    fetchFile(rel("agent-mcp.json")),
    fetchFile(rel(".well-known/nsdeploy.json")),
    fetchFile(rel("attestation.json")),
    cardTarget.href ? fetchFile(cardTarget.href) : Promise.resolve(null),
    factsTarget.href ? fetchFile(factsTarget.href) : Promise.resolve(null),
  ]);
  Object.assign(passport.files, {
    network: tidy(networkFile),
    links: tidy(linksFile),
    agentMcp: tidy(mcpFile),
    wellKnown: tidy(wellKnownFile),
    attestation: tidy(attestationFile),
    agentCard: tidy(agentCardFile),
    agentFacts: tidy(agentFactsFile),
  });

  const network = parseJson(networkFile);
  passport.integrity = inspectNetworkIntegrity(manifest, network);
  if (invalidNetworkUrl) {
    put("network", "fail", `${net.hocon}: refused non-HTTP(S) or credentialed network URL.`);
    passport.blockers.push("Manifest points networks[0].hocon to a disallowed URL scheme.");
  } else if (network && Array.isArray(network.tools)) {
    passport.networkSha256 = networkFile.sha256;
    passport.networkSri = hexToSri(passport.networkSha256);
    const agents = network.tools.filter((t) => t && typeof t.name === "string");
    const front = agents.find((t) => t.name === frontMan);
    passport.agents = agents.filter((t) => !t.toolbox).map((t) => t.name).slice(0, 20);
    passport.agentCount = passport.agents.length;
    if (front) put("network", "pass", `${passport.agentCount} agent${passport.agentCount === 1 ? "" : "s"}; front agent ${front.name} found.`);
    else put("network", "partial", frontMan ? `The network file has no agent named ${frontMan}.` : "The manifest does not name a front agent.");
    if (network.demo_mode) put("network", "partial", "The network sets demo_mode: its agents may invent answers.");
  } else if (networkFile) put("network", "fail", networkFile.ok ? "The network file is not a network definition." : `${net.hocon}: ${networkFile.error}`);
  else put("network", "fail", "The manifest names no network file.");

  const mode = manifest.peer_policy?.mode;
  const peers = Array.isArray(manifest.allowed_peers) ? manifest.allowed_peers : [];
  passport.allowedPeers = peers;
  passport.peerPolicy = typeof mode === "string" ? mode.slice(0, 20) : null;
  if (mode === "closed") put("peer_policy", "pass", `Closed; ${peers.length} allowed peer origin${peers.length === 1 ? "" : "s"}.`);
  else put("peer_policy", "warn", mode ? `peer_policy.mode is "${mode}": the network may contact any site.` : "No peer_policy: the runtime's default applies.");

  const leaked = [manifestFile, networkFile].filter((f) => f?.ok && SECRET.test(f.text));
  if (leaked.length) {
    put("secrets", "fail", "A value that looks like an API key or password is published in a public file.");
    passport.blockers.push("A credential-like value is published in a public agent file.");
  } else put("secrets", "pass", "No API keys, tokens or passwords found in the manifest or network.");

  const hasLinks = parseJson(linksFile);
  passport.links = hasLinks || null;
  if (hasLinks && typeof hasLinks === "object" && "networks" in hasLinks) put("links", "pass", `links.json version ${hasLinks.version ?? "?"}.`);
  else put("links", "warn", linksFile.ok ? "links.json is not a peer-link map." : `links.json: ${linksFile.error}`);

  const discovery = [parseJson(mcpFile) && "agent-mcp.json", parseJson(wellKnownFile) && ".well-known/nsdeploy.json"].filter(Boolean);
  const parsedCard = parseJson(agentCardFile);
  const parsedFacts = parseJson(agentFactsFile);
  const hasA2a = Boolean(parsedCard && typeof parsedCard.name === "string" && Array.isArray(parsedCard.skills) && parsedCard.skills.length > 0);
  const hasNanda = Boolean(parsedFacts && typeof parsedFacts.id === "string" && typeof parsedFacts.agent_name === "string" && parsedFacts.endpoints && typeof parsedFacts.endpoints === "object");
  const brokenInterop = [];
  if (cardTarget.declared && !hasA2a) brokenInterop.push(cardTarget.rel);
  if (factsTarget.declared && !hasNanda) brokenInterop.push(factsTarget.rel);
  passport.interop = {
    a2a: hasA2a,
    a2aSkills: hasA2a ? parsedCard.skills.length : 0,
    nanda: hasNanda,
    declaredNanda: Boolean(cardTarget.declared || factsTarget.declared),
    brokenDeclared: brokenInterop,
  };
  const interopLabels = [hasA2a && "A2A agent-card.json", hasNanda && "NANDA agentfacts.json"].filter(Boolean);
  const interopNote = interopLabels.length
    ? ` · ${interopLabels.join(" + ")} verified`
    : brokenInterop.length
      ? ` · declared manifest.nanda link missing/invalid: ${brokenInterop.join(", ")}`
      : "";
  if (discovery.length) put("discovery", "pass", `Publishes ${discovery.join(" and ")}${interopNote}.`);
  else if (interopLabels.length) put("discovery", "pass", `Publishes ${interopLabels.join(" and ")}.`);
  else put("discovery", "warn", `No agent-mcp.json or .well-known/nsdeploy.json (optional in the spec)${interopNote}.`);

  // 4. The action bridge: which actions does it share with this origin?
  passport.declaredActions = Array.isArray(manifest.actions?.agentTools) ? manifest.actions.agentTools.slice(0, 40).map(String) : [];
  if (manifest.actions?.bridge) {
    const bridgeUrl = httpUrl(manifest.actions.bridge);
    if (!bridgeUrl) {
      const reason = "Refused non-HTTP(S) or credentialed action bridge URL.";
      passport.bridge = { url: null, status: "unavailable", reason };
      put("bridge", "fail", `${manifest.actions.bridge}: ${reason}`);
      put("caller_origins", "unchecked", "Not checked: the declared bridge URL is disallowed.");
      passport.blockers.push("Manifest points actions.bridge to a disallowed URL scheme.");
    } else {
      const bridge = approve && !(await approve(bridgeUrl)) ? { status: "unchecked", reason: `Not loaded: the visitor did not allow contacting ${new URL(bridgeUrl).origin}.` } : await bridgeProbe(bridgeUrl);
      passport.bridge = { url: bridgeUrl, ...bridge };
      if (bridge.status === "connected") {
        const writes = bridge.actions.filter((a) => a.effect !== "read");
        const reads = bridge.actions.length - writes.length;
        put("bridge", "pass", `Connected. Shares ${reads} read${reads === 1 ? "" : "s"} and ${writes.length} change${writes.length === 1 ? "" : "s"} with ${callerOrigin}.`);
        if (writes.length && !sameOrigin) {
          put("caller_origins", "fail", `${writes.map((w) => `${w.name} (${w.effect})`).join(", ")} ${writes.length === 1 ? "is" : "are"} shared with ${callerOrigin}, a directory that is not a partner: its callerOrigins include "*" or this origin. Writes should list exact partner origins.`);
          passport.blockers.push(`Shares ${writes.map((w) => w.name).join(", ")} with unrelated sites.`);
        } else put("caller_origins", "pass", writes.length ? "Writes are shared only with this same origin." : "Only reads are shared with an unrelated origin.");
      } else {
        put("bridge", bridge.status === "unchecked" ? "unchecked" : "fail", `${manifest.actions.bridge}: ${bridge.reason}`);
        put("caller_origins", "unchecked", "Not checked: the bridge did not answer, so its shared actions are unknown.");
      }
    }
  } else {
    passport.bridge = { status: "none", reason: "The manifest declares no action bridge." };
    put("bridge", manifest.actions ? "fail" : "warn", manifest.actions ? "actions has no bridge: callers wait 10 s, then ask for a popup." : "No site actions: callers get no site tools.");
    put("caller_origins", "pass", "No bridge, so no actions are shared with other sites.");
  }

  // 5. Publisher attestation.
  const attestation = parseJson(attestationFile);
  if (attestation) {
    const networkSameOrigin = Boolean(networkHref && new URL(networkHref).origin === origin);
    const cache = { "agent-manifest.json": manifestFile, ...(networkSameOrigin && networkPath ? { [networkPath]: networkFile } : {}), "links.json": linksFile, "agent-mcp.json": mcpFile };
    const read = async (path) => {
      if (typeof path !== "string" || path.includes("..") || /^[a-z]+:/i.test(path)) return null;
      // "//host/x", with slashes or backslashes, would name another origin: signed files are the site's own.
      if (!cache[path] && new URL(rel(path)).origin !== origin) return null;
      const file = cache[path] || (await fetchFile(rel(path)));
      return file?.ok ? file.bytes : null;
    };
    const verdict = await verifyManifestAttestation(attestation, read);
    const origins = Array.isArray(attestation.origins) ? attestation.origins : [];
    const originBound = origins.includes(origin);
    // A signature that skips the manifest or the network file leaves what an agent loads unsigned.
    const listed = new Set(verdict.subjects.map((s) => s.path));
    const omitted = listed.size ? ["agent-manifest.json", networkPath].filter((path) => path && !listed.has(path)) : [];
    passport.attestation = { present: true, ok: verdict.ok, signatureValid: verdict.signatureValid, fingerprintValid: verdict.fingerprintValid, keyFingerprint: verdict.keyFingerprint, publisher: attestation.publisher || null, issuedAt: attestation.issuedAt || null, origins, originBound, omitted, reason: verdict.reason, subjects: verdict.subjects };
    const mismatched = verdict.subjects.filter((s) => s.status === "mismatch");
    const gaps = [omitted.length && `does not cover ${omitted.join(" or ")}`, !originBound && `names ${origins.join(", ") || "no origin"}, not ${origin}`].filter(Boolean);
    if (!verdict.signatureValid || !verdict.fingerprintValid || mismatched.length) {
      put("attestation", "fail", `Tampered or mis-signed: ${verdict.reason}`);
      passport.blockers.push(`Publisher attestation fails: ${verdict.reason}`);
      passport.tampered = true;
    } else if (!listed.size) put("attestation", "fail", verdict.reason); // no files, or a bad list of them
    else if (!verdict.ok) put("attestation", "partial", `Signature verifies, but some files could not be read to compare: ${verdict.reason}`);
    else if (gaps.length) put("attestation", "partial", `Signature and digests verify, but the attestation ${gaps.join(" and ")}.`);
    else put("attestation", "pass", `Self-attested by ${attestation.publisher?.name || "the publisher"} for this origin with key ${verdict.keyFingerprint.slice(0, 23)}…; ${verdict.subjects.length} files match. No certificate authority vouches for the key.`);
  } else {
    passport.attestation = { present: false, reason: attestationFile.ok ? "attestation.json is not JSON." : "No attestation.json next to the manifest." };
    put("attestation", attestationFile.ok ? "fail" : "warn", attestationFile.ok ? "attestation.json is not valid JSON." : "No publisher attestation. Optional: agentify-dom's signManifestAttestation() adds one.");
  }

  passport.checks = CHECKS.map((c) => checks.get(c.id));
  passport.score = passport.checks.reduce((sum, c) => sum + c.points, 0);
  if (passport.tampered) {
    passport.score = Math.min(passport.score, 20);
    passport.tier = "tampered";
  } else if (checks.get("attestation").status === "pass" && passport.score >= 80) passport.tier = "attested";
  else if (passport.score >= 60) passport.tier = "conformant";
  else passport.tier = "partial";
  passport.tierLabel = TIERS[passport.tier];
  passport.ok = true;
  return passport;
}

/**
 * The publisher keys behind a passport, as fingerprints or null.
 *
 * :return: {signer, proven}. signer is the key whose signature on attestation.json verifies.
 *   proven is that key only when the attestation check passes, so it signs this manifest and
 *   network file for this origin.
 */
export function publisherKey(passport) {
  const attestation = passport?.attestation;
  const signer = attestation?.signatureValid ? attestation.keyFingerprint : null;
  const passes = passport?.checks?.some((c) => c.id === "attestation" && c.status === "pass");
  return { signer, proven: passes ? signer : null };
}

/**
 * The key-swap drill: what a hijacked host could publish. The signed files stay byte for
 * byte the same, a freshly generated ECDSA P-256 key signs them in place of
 * attestation.json for the same publisher name and origins, and probeSite scores that copy
 * as it would any site. The rogue attestation exists only in this function's fetch: no file
 * or server changes, and the private key is discarded.
 *
 * :param passport: A passport whose attestation check passes.
 * :param options: {fetch, now}, as for probeSite.
 * :return: {ok: true, passport: the copy's passport, realKeyFingerprint,
 *   rogueKeyFingerprint} or {ok: false, reason}.
 */
export async function simulateKeySwap(passport, { fetch: fetchImpl = globalThis.fetch, now = () => new Date() } = {}) {
  const { proven } = publisherKey(passport);
  if (!proven) return { ok: false, reason: "The drill needs a site whose publisher attestation passes." };
  const { base, attestation } = passport;
  const copies = new Map();
  const files = {};
  const baseOrigin = new URL(base).origin;
  for (const { path } of attestation.subjects) {
    const parsed = new URL(path, base);
    if (parsed.origin !== baseOrigin) return { ok: false, reason: `Refused off-origin subject ${path}.` };
    const url = parsed.href;
    const file = await fetchPublic(url, fetchImpl);
    if (!file.ok) return { ok: false, reason: `Could not copy ${path}: ${file.error}` };
    copies.set(url, file);
    files[path] = file.bytes;
  }
  const keys = await generateSigningKeys();
  const rogue = await signManifestAttestation({ files, ...keys, publisher: attestation.publisher, origins: attestation.origins, issuedAt: now().toISOString() });
  copies.set(new URL("attestation.json", base).href, { bytes: new TextEncoder().encode(JSON.stringify(rogue)), cors: "*" });
  const replay = async (url, init) => {
    const copy = copies.get(url);
    if (!copy) return fetchImpl(url, init);
    return new Response(copy.bytes, { status: 200, headers: copy.cors === null ? {} : { "access-control-allow-origin": copy.cors } });
  };
  // The bridge serves the same files either way, so its answer is reused.
  const forged = await probeSite(base, { fetch: replay, bridgeProbe: async () => passport.bridge, callerOrigin: passport.callerOrigin, now });
  return { ok: true, passport: forged, realKeyFingerprint: proven, rogueKeyFingerprint: rogue.keyFingerprint };
}

/**
 * The parts of a passport the model needs, small enough for a tool result.
 */
export function compactPassport(p) {
  const signed = p.checks.find((c) => c.id === "attestation");
  return {
    ok: p.ok,
    base: p.base || null,
    networkUrl: p.networkUrl || null,
    brand: p.brand || null,
    description: p.description || null,
    score: p.score,
    tier: p.tier,
    tierLabel: p.tierLabel,
    manifestSha256: p.manifestSha256 || null,
    networkSha256: p.networkSha256 || null,
    manifestSri: p.manifestSri,
    networkSri: p.networkSri,
    probedAt: p.probedAt,
    checks: p.checks.map((c) => ({ id: c.id, status: c.status, points: c.points, of: c.weight, detail: c.detail })),
    sharedActions: p.bridge?.actions?.map((a) => ({ name: a.name, effect: a.effect })) || [],
    declaredActions: p.declaredActions || [],
    attestation: p.attestation ? { present: p.attestation.present, ok: signed?.status === "pass", keyFingerprint: p.attestation.keyFingerprint || null, publisher: p.attestation.publisher?.name || null, reason: signed?.detail || p.attestation.reason } : null,
    blockers: p.blockers,
    reason: p.reason,
  };
}
