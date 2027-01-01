// <beacongrid-passport>: Zero-dependency Shadow DOM Web Component for the Open Agentic Web.
// Drop two lines of HTML on any page to display a live browser-verified Trust Passport
// (HTTPS, manifest SHA-256, closed peer policy, and ECDSA P-256 publisher attestation via
// Web Crypto). Runs entirely in the visitor's browser; never phones home.
//
// Usage:
//   <script type="module" src="https://keyrook-labs.github.io/beacongrid/packages/beacongrid-passport/beacongrid-passport.js"></script>
//   <beacongrid-passport src="https://your-site.example/"></beacongrid-passport>
//
// MIT License · Keyrook Labs · https://keyrook-labs.github.io/beacongrid/

export const COMPONENT_VERSION = "1.2.1";
export const DEFAULT_HOME = "https://keyrook-labs.github.io/beacongrid/";
const ATTESTATION_TYPE = "agentify-dom/attestation/v1";
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const ECDSA = { name: "ECDSA", namedCurve: "P-256" };
const SIG = { name: "ECDSA", hash: "SHA-256" };
const MAX_PEERS = 8;
const PEER_TIMEOUT_MS = 3500;
export const FETCH_TIMEOUT_MS = 8000;
// Every read the card makes on the embedding page: no cookies, no Referer naming the host
// page, and no redirects, so a checked site can never bounce the visitor's browser elsewhere.
export const SAFE_READ = Object.freeze({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store" });
const NO_GRAPH = Object.freeze({ ok: false, agentCount: 0, frontManValid: false, duplicateAgents: [], modelName: null });
const SECRET_PATTERNS = [
  ["OpenAI key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/],
  ["OpenRouter key", /\bsk-or-v1-[a-f0-9]{40,}/],
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{32,}/],
  ["Otari key", /\botk_[A-Za-z0-9_]{24,}/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}/],
  ["AWS key", /\bAKIA[0-9A-Z]{16}\b/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}/],
];

const plain = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const toBytes = (d) => (typeof d === "string" ? new TextEncoder().encode(d) : d instanceof Uint8Array ? d : new Uint8Array(d));
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (plain(v)) {
    return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

async function sha256Hex(data) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", toBytes(data));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function jwkMembers(jwk) {
  return { crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y };
}

async function verifyAttestation(attestation, manifestBytes, origin) {
  if (!plain(attestation) || attestation.type !== ATTESTATION_TYPE || !plain(attestation.publicKeyJwk) || !Array.isArray(attestation.subjects)) {
    return { status: "invalid", ok: false, reason: "Invalid attestation format." };
  }
  const { signature, ...payload } = attestation;
  const members = jwkMembers(attestation.publicKeyJwk);
  const fp = `sha256:${await sha256Hex(canonicalJson(members))}`;
  const fingerprintValid = fp === attestation.keyFingerprint;
  let signatureValid = false;
  if (typeof signature === "string") {
    try {
      const key = await globalThis.crypto.subtle.importKey("jwk", { ...members, ext: true }, ECDSA, false, ["verify"]);
      signatureValid = await globalThis.crypto.subtle.verify(SIG, key, unb64url(signature), toBytes(canonicalJson(payload)));
    } catch {
      signatureValid = false;
    }
  }
  const manifestHash = await sha256Hex(manifestBytes);
  const manifestSubject = attestation.subjects.find((s) => s?.path === "agent-manifest.json");
  const manifestMatch = Boolean(manifestSubject && manifestSubject.sha256 === manifestHash);
  const originBound = Array.isArray(attestation.origins) && attestation.origins.includes(origin);
  if (!signatureValid) return { status: "tampered", ok: false, fingerprint: fp, publisher: attestation.publisher?.name || null, reason: "ECDSA P-256 signature failed." };
  if (!fingerprintValid) return { status: "tampered", ok: false, fingerprint: fp, publisher: attestation.publisher?.name || null, reason: "Key fingerprint mismatch." };
  if (!manifestMatch) return { status: "tampered", ok: false, fingerprint: fp, publisher: attestation.publisher?.name || null, reason: "agent-manifest.json digest differs from signed attestation." };
  if (!originBound) return { status: "origin-mismatch", ok: false, fingerprint: fp, publisher: attestation.publisher?.name || null, reason: `Origin ${origin} is not listed in attestation.origins.` };
  return {
    status: "verified",
    ok: true,
    fingerprint: fp,
    publisher: attestation.publisher?.name || null,
    issuedAt: attestation.issuedAt || null,
    reason: "ECDSA P-256 signature, origin binding, and manifest SHA-256 verified.",
  };
}

/**
 * Validate a target URL for live inspection: https:// only, or http:// on loopback.
 */
export function validateSrc(raw) {
  const text = String(raw ?? "").trim();
  if (!text || text.length > 300) return { ok: false, reason: "src must be a non-empty https:// URL (max 300 chars)." };
  let url;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, reason: "src must be a valid absolute URL." };
  }
  const local = url.protocol === "http:" && LOOPBACK.has(url.hostname);
  if (url.protocol !== "https:" && !local) {
    return { ok: false, reason: `Refused scheme ${url.protocol} (https:// required).` };
  }
  if (url.username || url.password) return { ok: false, reason: "Credentials in URL are refused." };
  url.hash = "";
  url.search = "";
  const base = /\.(json|html?)$/.test(url.pathname) ? new URL("./", url).href : (url.href.endsWith("/") ? url.href : `${url.href}/`);
  return { ok: true, base, origin: url.origin, https: url.protocol === "https:" };
}

/**
 * Read one public file with SAFE_READ, bounded in time, body included.
 *
 * :param options: {signal: cancels the read, as a newer check or disconnect does; timeoutMs}.
 * :return: {ok, status, bytes} or {ok: false, status: 0, timedOut, error}. Never throws.
 */
async function readPublic(fetchImpl, url, { signal, timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const stop = () => controller.abort();
  const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
  if (signal?.aborted) stop();
  else signal?.addEventListener("abort", stop, { once: true });
  // A fetch that ignores its signal still loses the race, so nothing waits on a hung host.
  const aborted = new Promise((_, reject) => controller.signal.addEventListener("abort", () => reject(new DOMException(timedOut ? "Timed out" : "Cancelled", "AbortError")), { once: true }));
  aborted.catch(() => {});
  try {
    const response = await Promise.race([fetchImpl(url, { ...SAFE_READ, signal: controller.signal }), aborted]);
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, status: response.status, bytes: new Uint8Array(await Promise.race([response.arrayBuffer(), aborted])) };
  } catch (error) {
    return { ok: false, status: 0, timedOut, error };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

const parse = (file) => {
  try { return JSON.parse(new TextDecoder().decode(file.bytes)); } catch { return undefined; }
};

/** Count readable peer manifests without loading their networks or bridges. */
async function inspectPeers(allowed, origin, fetchImpl, timeoutMs = PEER_TIMEOUT_MS, signal = undefined) {
  const peers = new Map();
  for (const value of allowed) {
    if (typeof value !== "string") continue;
    const target = validateSrc(value);
    if (target.ok && target.origin !== origin && !peers.has(target.origin)) peers.set(target.origin, target.base);
    if (peers.size === MAX_PEERS) break;
  }
  const checks = await Promise.all([...peers.values()].map(async (base) => {
    const file = await readPublic(fetchImpl, new URL("agent-manifest.json", base), { signal, timeoutMs });
    return file.ok && plain(parse(file));
  }));
  return { total: checks.length, reachable: checks.filter(Boolean).length };
}

/** Check client-direct BYOK router safety and absence of hardcoded API keys in agent-manifest.json. */
export function checkKeyHygiene(manifest, manifestText, origin) {
  const issues = [];
  for (const [label, re] of SECRET_PATTERNS) {
    if (re.test(manifestText)) issues.push(`Manifest exposes what looks like a ${label}.`);
  }
  const router = plain(manifest?.llm_router) ? manifest.llm_router : null;
  if (router?.mock === true) issues.push("llm_router.mock is true.");
  const byokRaw = typeof router?.byok_router === "string" ? router.byok_router.trim() : "";
  let byokOrigin = null;
  if (!byokRaw) {
    issues.push("No BYOK router URL declared.");
  } else {
    const parsed = validateSrc(byokRaw);
    if (!parsed.ok) {
      issues.push(`Unsafe byok_router (${parsed.reason})`);
    } else {
      byokOrigin = parsed.origin;
      let siteHost = "";
      try { siteHost = new URL(origin).hostname; } catch {}
      if (byokOrigin === origin && !LOOPBACK.has(siteHost)) {
        issues.push("byok_router points to this site's own origin (visitor API keys must go directly to the LLM provider/router).");
      }
    }
  }
  return { ok: issues.length === 0, byokOrigin, issues };
}

/**
 * Optional lightweight network graph integrity probe (front_man, unique agents, model_name).
 * networks[0].hocon is written by the checked site, so it is read only on that site's own
 * origin: a manifest cannot point the embedding page's visitors at any other server,
 * including the embedding site itself.
 */
async function inspectNetworkGraph(manifest, base, read) {
  const net = Array.isArray(manifest?.networks) ? manifest.networks[0] : null;
  if (!net || typeof net.hocon !== "string") return { ...NO_GRAPH };
  let url;
  try {
    url = new URL(net.hocon.replace(/^\.\//, ""), base);
  } catch {
    return { ...NO_GRAPH, reason: "networks[0].hocon is not a valid path." };
  }
  if (url.origin !== new URL(base).origin) return { ...NO_GRAPH, reason: `Refused: networks[0].hocon points off-origin (${url.origin}).` };
  try {
    const file = await read(url);
    if (!file.ok) return { ...NO_GRAPH, reason: file.timedOut ? "The network file timed out." : "The network file could not be read." };
    const doc = parse(file);
    const tools = Array.isArray(doc?.tools) ? doc.tools : [];
    const seen = new Set();
    const dupes = new Set();
    for (const tool of tools) {
      if (typeof tool?.name !== "string" || !tool.name) continue;
      if (seen.has(tool.name)) dupes.add(tool.name);
      else seen.add(tool.name);
    }
    const frontManValid = Boolean(net.front_man && seen.has(net.front_man));
    const modelName = typeof doc?.llm_config?.model_name === "string" && doc.llm_config.model_name.trim() ? doc.llm_config.model_name.trim() : null;
    return { ok: frontManValid && dupes.size === 0 && Boolean(modelName), agentCount: seen.size, frontManValid, duplicateAgents: [...dupes], modelName };
  } catch {
    return { ...NO_GRAPH };
  }
}

/**
 * Inspect an Open Agentic Website directly from the browser (or Node 22+ in tests).
 *
 * :param src: Site folder URL (or manifest URL).
 * :param options: {fetch, verifyPeers, verifyNetwork, peerTimeoutMs, timeoutMs, signal}.
 *   Every read uses SAFE_READ and ends within timeoutMs; signal cancels them all.
 * :return: Plain passport summary object. It never throws: a failure is a tier.
 */
export async function inspectPassport(src, options = {}) {
  const checked = validateSrc(src);
  if (!checked.ok) {
    return { ok: false, tier: "invalid", label: "Invalid URL", tone: "bad", reason: checked.reason, src: String(src ?? "") };
  }
  const where = { base: checked.base, origin: checked.origin };
  // Web Crypto exists only in secure contexts: an http:// host page would otherwise hang.
  if (!globalThis.crypto?.subtle) {
    return { ok: false, ...where, tier: "unsupported", label: "Needs HTTPS", tone: "bad", reason: "Web Crypto is unavailable: serve the page that embeds this passport over HTTPS." };
  }
  const fetchImpl = options.fetch || globalThis.fetch.bind(globalThis);
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;
  const read = (url) => readPublic(fetchImpl, url, { signal: options.signal, timeoutMs });
  const manifestFile = await read(new URL("agent-manifest.json", checked.base));
  if (!manifestFile.ok && !manifestFile.status) {
    return manifestFile.timedOut
      ? { ok: false, ...where, tier: "timeout", label: "Timed Out", tone: "bad", reason: `agent-manifest.json did not answer within ${timeoutMs / 1000} s.` }
      : { ok: false, ...where, tier: "blocked", label: "CORS / Unreachable", tone: "bad", reason: `${manifestFile.error?.message || "Network failure"}: the host is down, sends no CORS header, or redirects (the passport follows none).` };
  }
  if (!manifestFile.ok) {
    return { ok: false, ...where, tier: "unreachable", label: `HTTP ${manifestFile.status}`, tone: "bad", reason: `agent-manifest.json returned HTTP ${manifestFile.status}.` };
  }
  const manifestBytes = manifestFile.bytes;
  const manifestSha256 = await sha256Hex(manifestBytes);
  const manifestText = new TextDecoder().decode(manifestBytes);
  let manifest;
  try {
    manifest = JSON.parse(manifestText);
    if (!plain(manifest)) throw new TypeError("Expected a manifest object.");
  } catch {
    return { ok: false, base: checked.base, origin: checked.origin, manifestSha256, tier: "invalid", label: "Invalid Manifest", tone: "bad", reason: "agent-manifest.json is not valid JSON." };
  }
  const net = Array.isArray(manifest.networks) ? manifest.networks[0] || {} : {};
  const peerPolicy = manifest.peer_policy?.mode || "undeclared";
  const allowed = Array.isArray(manifest.allowed_peers) ? manifest.allowed_peers : [];
  const peerProbe = options.verifyPeers ? inspectPeers(allowed, checked.origin, fetchImpl, options.peerTimeoutMs, options.signal) : null;
  const networkProbe = options.verifyNetwork ? inspectNetworkGraph(manifest, checked.base, read) : null;
  const keyHygiene = checkKeyHygiene(manifest, manifestText, checked.origin);
  const hasBridge = Boolean(manifest.actions?.bridge);
  const byok = Boolean(manifest.llm_router?.byok_router);
  const brand = manifest.brand || net.name || new URL(checked.base).host;

  let attestation = { status: "absent", ok: false, publisher: null, fingerprint: null, reason: "No attestation.json published." };
  try {
    const attFile = await read(new URL("attestation.json", checked.base));
    const attJson = attFile.ok ? parse(attFile) : undefined;
    if (attJson !== undefined) attestation = await verifyAttestation(attJson, manifestBytes, checked.origin);
  } catch {
    // Absence or unreadable attestation leaves status as absent.
  }

  let tier = "conformant";
  let label = "Conformant";
  let tone = "fair";
  if (attestation.status === "tampered" || attestation.status === "invalid") {
    tier = "tampered";
    label = "Tampered";
    tone = "bad";
  } else if (attestation.status === "origin-mismatch") {
    tier = "origin-mismatch";
    label = "Origin Mismatch";
    tone = "bad";
  } else if (!keyHygiene.ok && keyHygiene.issues.some((i) => /exposes|own origin/.test(i))) {
    tier = "unsafe-key";
    label = "BYOK Key Risk";
    tone = "bad";
  } else if (attestation.ok && peerPolicy === "closed" && (checked.https || LOOPBACK.has(new URL(checked.base).hostname))) {
    tier = "attested";
    label = "Attested";
    tone = "good";
  } else if (peerPolicy === "closed") {
    tier = "conformant";
    label = "Conformant";
    tone = "fair";
  }

  return {
    ok: tier !== "tampered" && tier !== "origin-mismatch" && tier !== "unsafe-key",
    base: checked.base,
    origin: checked.origin,
    brand,
    network: net.name || null,
    frontAgent: net.front_man || null,
    peerPolicy,
    allowedPeers: allowed.length,
    peerReachability: await peerProbe,
    networkGraph: await networkProbe,
    keyHygiene,
    hasBridge,
    byok,
    https: checked.https,
    manifestSha256,
    attestation,
    tier,
    label,
    tone,
    verifiedAt: new Date().toISOString(),
  };
}

const STYLE = `
:host { display: block; font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #111827; max-width: 540px; }
.card { border: 1px solid #d1d5db; border-top: 3px solid var(--accent, #047857); background: #ffffff; padding: 12px 14px; font-size: 12.5px; line-height: 1.45; }
.card.tone-good { --accent: #047857; --pill-bg: #ecfdf5; --pill-fg: #065f46; --pill-bd: #a7f3d0; }
.card.tone-fair { --accent: #b45309; --pill-bg: #fffbeb; --pill-fg: #92400e; --pill-bd: #fde68a; }
.card.tone-bad  { --accent: #b91c1c; --pill-bg: #fef2f2; --pill-fg: #991b1b; --pill-bd: #fecaca; }
.card.tone-wait { --accent: #4b5563; --pill-bg: #f3f4f6; --pill-fg: #374151; --pill-bd: #d1d5db; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
.brand-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mark { width: 16px; height: 16px; flex-shrink: 0; }
.title { font-weight: 700; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pill { font: 700 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.04em; text-transform: uppercase; padding: 4px 8px; border: 1px solid var(--pill-bd); background: var(--pill-bg); color: var(--pill-fg); white-space: nowrap; }
.mesh-pill { display: inline-block; border: 1px solid #d1d5db; background: #f3f4f6; padding: 2px 5px; white-space: normal; overflow-wrap: anywhere; }
.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 14px; padding: 8px 0; border-top: 1px solid #e5e7eb; border-bottom: 1px solid #e5e7eb; }
.k { display: block; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: #6b7280; }
.v { display: block; font: 600 11.5px/1.35 ui-monospace, SFMono-Regular, Menlo, monospace; color: #111827; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 8px; font-size: 11px; color: #4b5563; }
.foot a { color: #047857; font-weight: 600; text-decoration: none; white-space: nowrap; }
.foot a:hover { text-decoration: underline; }
.more { margin-top: 8px; border-top: 1px dashed #e5e7eb; padding-top: 6px; font-size: 11px; color: #374151; }
.more summary { cursor: pointer; font-weight: 600; color: #1d4ed8; list-style: none; }
.more summary::-webkit-details-marker { display: none; }
.more dl { display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; margin: 6px 0 0; }
.more dt { color: #6b7280; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; }
.more dd { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; overflow-wrap: anywhere; }
.err { color: #991b1b; margin: 4px 0 0; font-size: 12px; }
`;

function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    node.setAttribute(k, String(v));
  }
  for (const kid of kids.flat()) {
    if (kid !== null && kid !== undefined && kid !== false) {
      node.append(typeof kid === "string" ? document.createTextNode(kid) : kid);
    }
  }
  return node;
}

if (typeof HTMLElement !== "undefined" && typeof customElements !== "undefined") {
  class BeaconGridPassportElement extends HTMLElement {
    static get observedAttributes() {
      return ["src", "home", "verify-peers", "verify-network"];
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._ticket = 0;
      this._data = null;
      this._queued = false;
      this._run = null;
    }

    connectedCallback() {
      this._schedule();
    }

    disconnectedCallback() {
      this._ticket++;
      this._run?.abort();
      this._run = null;
    }

    attributeChangedCallback(name, before, after) {
      if (before === after) return;
      if (name === "src") this._data = null;
      if (this.isConnected) this._schedule();
    }

    // An upgrade calls attributeChangedCallback once per attribute and then
    // connectedCallback, all in one turn: one check for the lot, not one each.
    _schedule() {
      if (this._queued) return;
      this._queued = true;
      queueMicrotask(() => {
        this._queued = false;
        if (this.isConnected) this.refresh();
      });
    }

    /** Hydrate immediately from an existing BeaconGrid passport object (optional). */
    setPassport(passport) {
      if (!passport) return;
      const att = passport.attestation || {};
      const allowed = Array.isArray(passport.allowedPeers) ? passport.allowedPeers : [];
      const status = att.present ? (passport.tampered ? "tampered" : att.signatureValid && att.originBound !== false ? "verified" : "invalid") : "absent";
      const tone = !passport.ok || passport.tier === "tampered" ? "bad" : passport.score >= 80 ? "good" : "fair";
      this._data = {
        ok: Boolean(passport.ok),
        base: passport.base || passport.input,
        origin: passport.origin,
        brand: passport.brand || passport.networkName || passport.origin || "Open Agentic Site",
        peerPolicy: passport.peerPolicy || "undeclared",
        allowedPeers: allowed.length,
        allowed,
        hasBridge: passport.bridge?.status === "connected" || Boolean(passport.actions?.bridge),
        manifestSha256: passport.manifestSha256 || "—",
        attestation: {
          status,
          ok: status === "verified",
          publisher: att.publisher?.name || null,
          fingerprint: att.keyFingerprint || null,
        },
        label: passport.score !== undefined ? `${passport.score}/100 ${passport.tierLabel || passport.tier}` : (passport.tierLabel || "Verified"),
        tone,
      };
      this._render(this._data);
      this._schedule();
    }

    /** Check again now. A newer check, or removing the card, cancels this one's reads. */
    async refresh() {
      const ticket = ++this._ticket;
      this._run?.abort();
      const run = new AbortController();
      this._run = run;
      const { signal } = run;
      const verifyPeers = this.hasAttribute("verify-peers");
      const verifyNetwork = this.hasAttribute("verify-network");
      try {
        if (this._data) {
          const data = this._data;
          this._render(data);
          if (this.isConnected && verifyPeers) {
            const peerReachability = await inspectPeers(data.allowed, data.origin, globalThis.fetch.bind(globalThis), PEER_TIMEOUT_MS, signal);
            if (ticket === this._ticket) this._render({ ...data, peerReachability });
          }
          return;
        }
        const src = this.getAttribute("src");
        if (!src) {
          this._renderLoading("Set src=\"https://your-site.example/\" to verify live.");
          return;
        }
        this._renderLoading(`Verifying ${src}…`);
        const data = await inspectPassport(src, { verifyPeers, verifyNetwork, signal });
        if (ticket === this._ticket) this._render(data);
      } catch (error) {
        // Never leave the card spinning on "VERIFYING".
        if (ticket === this._ticket) this._render({ ok: false, tier: "error", label: "Check Failed", tone: "bad", reason: `The check could not finish: ${error?.message || error}` });
      } finally {
        if (this._run === run) this._run = null;
      }
    }

    _home() {
      const raw = this.getAttribute("home") || DEFAULT_HOME;
      try {
        const u = new URL(raw);
        if (u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK.has(u.hostname))) return u.href;
      } catch {}
      return DEFAULT_HOME;
    }

    _probeHref(target) {
      const home = new URL(this._home());
      home.search = "";
      home.hash = "";
      return `${home.href}?probe=${encodeURIComponent(target).replace(/%3A/gi, ":").replace(/%2F/gi, "/")}`;
    }

    _renderLoading(message) {
      this.shadowRoot.replaceChildren(
        el("style", {}, STYLE),
        el("div", { class: "card tone-wait", role: "status" },
          el("div", { class: "head" },
            el("span", { class: "title" }, "BeaconGrid Trust Passport"),
            el("span", { class: "pill" }, "VERIFYING")),
          el("div", { class: "foot" }, el("span", {}, message))),
      );
    }

    _render(d) {
      const target = d.base || this.getAttribute("src") || "";
      const sha = d.manifestSha256 ? `${d.manifestSha256.slice(0, 16)}…` : "—";
      const sig = d.attestation?.ok
        ? `ECDSA P-256 · ${d.attestation.publisher || "Verified"}`
        : d.attestation?.status === "absent"
          ? "No publisher attestation"
          : (d.attestation?.reason || d.attestation?.status || "Unverified");
      const kv = (k, v) => el("div", {}, el("span", { class: "k" }, k), el("span", { class: "v", title: v }, v));
      const policy = String(d.peerPolicy || "undeclared");
      const peers = d.allowedPeers || 0;
      const reach = d.peerReachability;
      const mesh = `${policy[0].toUpperCase()}${policy.slice(1)} · ${peers} ${peers === 1 ? "peer" : "peers"}${reach?.total ? ` · ${reach.reachable}/${reach.total} reachable` : ""}`;
      const mark = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      mark.setAttribute("viewBox", "0 0 24 24");
      mark.setAttribute("class", "mark");
      mark.setAttribute("aria-hidden", "true");
      mark.innerHTML = '<rect x="1" y="1" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M1 8.3h22M1 15.7h22M8.3 1v22M15.7 1v22" stroke="currentColor" stroke-width="0.75"/><rect x="8.3" y="8.3" width="7.4" height="7.4" fill="#047857"/>';

      const detailRows = [];
      if (d.keyHygiene) detailRows.push(["BYOK Hygiene", d.keyHygiene.ok ? `Clean · ${d.keyHygiene.byokOrigin || "direct"}` : d.keyHygiene.issues[0]]);
      if (d.networkGraph) detailRows.push(["Network Graph", d.networkGraph.ok ? `${d.networkGraph.agentCount} agents · ${d.networkGraph.modelName}` : (d.networkGraph.reason || "Integrity issue")]);
      if (d.frontAgent) detailRows.push(["Front Agent", d.frontAgent]);
      if (d.attestation?.fingerprint) detailRows.push(["Key Fingerprint", `${d.attestation.fingerprint.slice(0, 24)}…`]);
      const details = detailRows.length
        ? el("details", { class: "more" },
          el("summary", {}, "Inspect trust details ▾"),
          el("dl", {}, ...detailRows.flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)])))
        : null;

      const card = el("div", { class: `card tone-${d.tone || "wait"}`, role: "region", "aria-label": `BeaconGrid Trust Passport for ${d.brand || target}` },
        el("div", { class: "head" },
          el("div", { class: "brand-wrap" }, mark, el("span", { class: "title" }, d.brand || target)),
          el("span", { class: "pill" }, d.label || d.tier || "Checked")),
        d.ok || d.manifestSha256
          ? el("div", { class: "grid" },
            kv("Manifest SHA-256", sha),
            kv("Publisher Signature", sig),
            el("div", {}, el("span", { class: "k" }, "Peer Mesh"), el("span", { class: "v mesh-pill" }, mesh)),
            kv("Action Bridge", d.hasBridge ? "Declared" : "None"))
          : el("p", { class: "err" }, d.reason || "Could not verify site."),
        details,
        el("div", { class: "foot" },
          el("span", {}, `Verified client-side · v${COMPONENT_VERSION}`),
          target ? el("a", { href: this._probeHref(target), target: "_blank", rel: "noopener noreferrer" }, "Full Trust Passport →") : null),
      );
      this.shadowRoot.replaceChildren(el("style", {}, STYLE), card);
    }
  }

  if (!customElements.get("beacongrid-passport")) {
    customElements.define("beacongrid-passport", BeaconGridPassportElement);
  }
}
