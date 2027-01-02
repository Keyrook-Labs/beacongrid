// BeaconGrid's registry: the directory, live probes, and the visitor's Trusted Peers Ledger.
// No DOM. The page (app.js), the site actions and the action bridge all use this class, and
// the Node tests drive it with a fake fetch.
import { canonicalJson, generateSigningKeys, keyFingerprint, publicJwk, sha256Hex, signPayload, verifyPayload } from "./lib/agentify-dom.js";
import { DIRECTORY, DIRECTORY_META, FEATURED, FEATURED_META } from "./directory-data.js";
import { compactPassport, probeSite, publisherKey, simulateKeySwap } from "./verifier.js";
import { PARTNER_BASE } from "./partner-config.js";

export const CATEGORIES = ["Trust & Safety", "Discovery & Directory", "Developer Tools", "Money & Commerce", "Learning & Research", "Civic & Legal", "Health & Care", "Travel & Local", "Work & Productivity", "Media & Culture", "Other"];
export const SNAPSHOT_TIERS = ["reachable", "cors-missing", "unreachable", "invalid", "local-peer"];
export const RECEIPT_TYPE = "beacongrid/trust-pin/v1";
const MIN_PIN_SCORE = 40;

// Consent-card labels and network URLs for citations. The Directory keeps its own entries.
const FEDERATED_PARTNERS = [
  ["PortDesk Clearance Assistant", "https://keyrook-labs.github.io/portdesk/portdesk"],
  ["HarborQuote Freight Desk", "https://harborquote-peer.pages.dev/harborquote"],
  ["Agent Customs", "https://montbaga.github.io/agent-customs/agent_customs"],
  ["Pinned Network Index", "https://kaushik-srinivasan.github.io/pinned/pinned_index"],
];

/**
 * Key continuity, trust on first use: what a live probe says about a site's active pin. The
 * labels are the words every surface shows. blocks: no new pin without an acknowledgement.
 */
export const CONTINUITY = Object.freeze({
  match: { label: "Pinned · Key & Manifest Match", tone: "good" },
  updated: { label: "Manifest Updated · Same Publisher Key", tone: "warn" },
  "key-changed": { label: "PUBLISHER KEY CHANGED · POSSIBLE HIJACK", tone: "bad", blocks: true },
  "key-missing": { label: "PINNED KEY NOT PROVEN · POSSIBLE HIJACK", tone: "bad", blocks: true },
  "no-key": { label: "Pinned · Manifest Match, No Key Pinned", tone: "warn" },
  "no-key-updated": { label: "Manifest Updated · No Key Pinned", tone: "warn" },
  unread: { label: "Pinned · Live Site Not Readable", tone: "warn" },
  unpinned: { label: "Not pinned in this browser", tone: "neutral" },
});

const brief = (fingerprint) => (fingerprint ? `${fingerprint.slice(0, 15)}…${fingerprint.slice(-4)}` : "no verifiable key");

function continuityDetail(status, { seq, pinnedKey, liveKey, pinnedManifest, liveManifest }, passport) {
  if (status === "match") return `The key pinned in receipt #${seq} signs this manifest, unchanged since the pin.`;
  if (status === "updated") return `The manifest changed since receipt #${seq} (sha256 ${pinnedManifest.slice(0, 10)}… → ${liveManifest.slice(0, 10)}…), and the pinned key signed the new one.`;
  if (status === "key-changed") return `Receipt #${seq} pinned ${brief(pinnedKey)}, but the live site is signed by ${brief(liveKey)}.`;
  if (status === "key-missing") {
    const why = passport.attestation?.present ? passport.checks.find((c) => c.id === "attestation")?.detail : passport.attestation?.reason;
    return `Receipt #${seq} pinned ${brief(pinnedKey)}, and the live site no longer proves it. ${why || ""}`.trim();
  }
  if (status === "no-key") return `Receipt #${seq} recorded no publisher key, so only the manifest digest is compared.`;
  if (status === "no-key-updated") return `The manifest changed since receipt #${seq}, which recorded no publisher key, so nothing shows who changed it.`;
  if (status === "unread") return `Receipt #${seq} could not be checked: ${passport?.reason || "the probe failed."}`;
  return "";
}

/**
 * Compare a live probe with the site's pin, on both the manifest digest and the publisher
 * key. The pinned key must still sign the live manifest for this origin. Another key, or no
 * proof of the pinned one, blocks a silent re-pin.
 *
 * :param receipt: TrustLedger.latestFor(base): the site's newest receipt, or null.
 * :param passport: A passport from probeSite.
 * :return: {status, label, tone, blocks, detail, seq, pinnedAt, pinnedKey, liveKey,
 *   pinnedManifest, liveManifest}. liveKey is the key whose signature on the live
 *   attestation.json verifies, or null.
 */
export function keyContinuity(receipt, passport) {
  const pin = receipt?.payload.kind === "pin" ? receipt.payload : null;
  const { signer, proven } = publisherKey(passport);
  const pinnedKey = pin?.publisherKeyFingerprint || null;
  const liveManifest = passport?.manifestSha256 || null;
  const status = !pin ? "unpinned"
    : !passport?.ok ? "unread"
      : !pinnedKey ? (liveManifest === pin.manifestSha256 ? "no-key" : "no-key-updated")
        : signer && signer !== pinnedKey ? "key-changed"
          : proven !== pinnedKey ? "key-missing"
            : liveManifest === pin.manifestSha256 ? "match" : "updated";
  const facts = { seq: pin?.seq ?? null, pinnedAt: pin?.at ?? null, pinnedKey, liveKey: signer, pinnedManifest: pin?.manifestSha256 ?? null, liveManifest };
  const { label, tone, blocks = false } = CONTINUITY[status];
  return { status, label, tone, blocks, detail: continuityDetail(status, facts, passport), ...facts };
}

/** Where the Fieldcraft Optical demo peer lives: its own origin, or beside this page. */
export function localPeerBase(href = globalThis.location?.href) {
  if (PARTNER_BASE) return PARTNER_BASE;
  if (!href) return "http://localhost:8083/";
  const url = new URL(href);
  if (url.port === "8082") return `${url.protocol}//localhost:8083/`;
  return new URL("./demo-shop/", url).href;
}

/** The Fieldcraft Optical entry, which ships in this repository next to BeaconGrid. */
export function localPeers(href) {
  const base = localPeerBase(href);
  return [{
    id: "fieldcraft-optical",
    name: "Fieldcraft Optical",
    url: base,
    team: "BeaconGrid",
    description: "Lens calibration, sensor cleaning, rangefinder and shutter service with live quotes, a turnaround estimator and signed job tickets. Built with agentify-dom; its bridge shares two public reads with every site.",
    category: "Money & Commerce",
    base,
    local: true,
    snapshot: { status: "local-peer", network: "fieldcraft", frontMan: "fieldcraft_bench", brand: "Fieldcraft Optical Bench", agentTools: ["list_calibration_services", "estimate_turnaround", "get_ticket_state", "add_ticket_item", "adjust_ticket_line", "reserve_job_ticket"], bridge: true, bridgeShares: true, peerPolicy: "closed", allowedPeers: 0, manifestSha256: null, cors: "*" },
  }];
}

/** Snapshot status as one of SNAPSHOT_TIERS. */
export function snapshotTier(entry) {
  const status = entry.snapshot?.status || "not-probed";
  if (status === "reachable" || status === "cors-missing" || status === "local-peer") return status;
  if (status === "invalid-json") return "invalid";
  return "unreachable";
}

/** Sort order: local and featured peers, then bridge declared, other reachable, the rest. */
export function rank(entry) {
  if (entry.local) return 0;
  if (entry.featured) return 1;
  return snapshotTier(entry) === "reachable" ? (entry.snapshot.bridgeShares ? 2 : 3) : 4;
}

/** Whether a site's snapshot declares an action by this exact name. */
export function declaresAction(entry, name) {
  return (entry.snapshot?.agentTools || []).includes(name);
}

/**
 * The action names the most sites declare in the snapshot. A site counts once per name.
 *
 * :param entries: Directory entries.
 * :return: [{name, sites}], at most `limit`: most sites first, ties by name.
 */
export function topDeclaredActions(entries, limit = 6) {
  const sites = new Map();
  for (const entry of entries) for (const name of new Set(entry.snapshot?.agentTools)) sites.set(name, (sites.get(name) || 0) + 1);
  return [...sites]
    .map(([name, count]) => ({ name, sites: count }))
    .sort((a, b) => b.sites - a.sites || (a.name < b.name ? -1 : 1))
    .slice(0, limit);
}

/**
 * Pure security-posture census across indexed Open Agentic Websites (snapshot facts only).
 * Used by BeaconGrid's Ecosystem Security Observatory and 1-click Markdown export.
 */
export function ecosystemCensus(entries, meta = DIRECTORY_META) {
  const list = Array.isArray(entries) ? entries : [];
  const officialEntries = list.filter((e) => !e.local && !e.featured);
  const sample = officialEntries.length ? officialEntries : list;
  const tiers = { reachable: 0, "cors-missing": 0, invalid: 0, unreachable: 0, "local-peer": 0 };
  const policies = { closed: 0, open: 0, custom: 0, undeclared: 0 };
  const categories = new Map();
  let bridgeDeclared = 0;
  let bridgePresent = 0;
  let multiOriginCallers = 0;
  let readOnlyProviders = 0;

  for (const entry of sample) {
    const snap = entry.snapshot || {};
    const tier = snapshotTier(entry);
    tiers[tier] = (tiers[tier] || 0) + 1;
    categories.set(entry.category || "Other", (categories.get(entry.category || "Other") || 0) + 1);
    if (snap.bridge) bridgePresent += 1;
    if (snap.bridgeShares === true) bridgeDeclared += 1;
    if ((snap.allowedPeers || 0) > 0) multiOriginCallers += 1;
    if (tier === "reachable" || tier === "local-peer") {
      if (snap.peerPolicy === "closed") policies.closed += 1;
      else if (snap.peerPolicy === "open") policies.open += 1;
      else if (typeof snap.peerPolicy === "string" && snap.peerPolicy.trim()) policies.custom += 1;
      else policies.undeclared += 1;
    }
    if (snap.peerPolicy === "closed" && (snap.allowedPeers || 0) === 0 && snap.bridgeShares === true) {
      readOnlyProviders += 1;
    }
  }

  return {
    totalIndexed: list.length,
    officialCount: officialEntries.length,
    sampleCount: sample.length,
    snapshotAt: meta?.snapshotAt || null,
    source: meta?.source || null,
    tiers,
    policies,
    bridgePresent,
    bridgeDeclared,
    multiOriginCallers,
    readOnlyProviders,
    topActions: topDeclaredActions(sample, 10),
    categories: [...categories.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

/** Format an ecosystemCensus() result as a reproducible Markdown security report. */
export function formatCensusMarkdown(census) {
  const pct = (n, denom) => (denom ? `${((n / denom) * 100).toFixed(1)}%` : "0.0%");
  const esc = (v) => String(v ?? "").replace(/[\r\n]+/g, " ").replace(/\|/g, "\\|");
  const denom = census.sampleCount || 1;
  const reachable = (census.tiers.reachable || 0) + (census.tiers["local-peer"] || 0);
  const blocked = (census.tiers["cors-missing"] || 0) + (census.tiers.unreachable || 0) + (census.tiers.invalid || 0);
  const date = census.snapshotAt ? census.snapshotAt.slice(0, 16).replace("T", " ") + " UTC" : "unknown";
  const lines = [
    "# Open Agentic Web — Ecosystem Security Census",
    "",
    `- Generated by: **BeaconGrid** (static snapshot, zero remote calls)`,
    `- Snapshot: ${date}`,
    ...(census.source ? [`- Official directory source: ${census.source}`] : []),
    `- Sample: **${census.sampleCount}** official listed sites (${census.totalIndexed} total indexed including local & featured peers)`,
    "",
    "## Reachability & Bridge Adoption",
    "",
    "| Metric | Sites | Share |",
    "| --- | ---: | ---: |",
    `| CORS-reachable manifests | ${reachable} | ${pct(reachable, denom)} |`,
    `| Action bridge shares reads (\`bridgeShares\`) | ${census.bridgeDeclared} | ${pct(census.bridgeDeclared, denom)} |`,
    `| Read-only service providers (\`closed\`, \`allowed_peers: []\`, bridge) | ${census.readOnlyProviders} | ${pct(census.readOnlyProviders, denom)} |`,
    `| Multi-origin callers (\`allowed_peers > 0\`) | ${census.multiOriginCallers} | ${pct(census.multiOriginCallers, denom)} |`,
    `| Blocked / no CORS / invalid JSON | ${blocked} | ${pct(blocked, denom)} |`,
    "",
    "## Peer Policy Hygiene (Reachable Sites)",
    "",
    "| `peer_policy.mode` | Sites | Share of reachable |",
    "| --- | ---: | ---: |",
    `| \`closed\` (least privilege) | ${census.policies.closed} | ${pct(census.policies.closed, reachable)} |`,
    `| \`open\` | ${census.policies.open} | ${pct(census.policies.open, reachable)} |`,
    `| Non-standard / custom string | ${census.policies.custom} | ${pct(census.policies.custom, reachable)} |`,
    `| Undeclared | ${census.policies.undeclared} | ${pct(census.policies.undeclared, reachable)} |`,
    "",
    "## Top 10 Declared Actions",
    "",
    "| Action name | Sites |",
    "| --- | ---: |",
    ...census.topActions.map((a) => `| \`${esc(a.name)}\` | ${a.sites} |`),
    "",
    "## Category Distribution",
    "",
    "| Category | Sites | Share |",
    "| --- | ---: | ---: |",
    ...census.categories.map((c) => `| ${esc(c.name)} | ${c.count} | ${pct(c.count, denom)} |`),
    "",
  ];
  return lines.join("\n");
}

/**
 * A random site the snapshot read with CORS, for a live audit. It picks among those whose
 * snapshot declares a bridge, and among all of them only when none does. The local demo peer
 * is not in the pool: its snapshot tier is "local-peer".
 *
 * :param options: {exclude: an entry id to skip, random: returns a number in [0, 1)}.
 * :return: The entry, or null when there is none to pick.
 */
export function pickReachablePeer(entries, { exclude = null, random = Math.random } = {}) {
  const reachable = entries.filter((e) => snapshotTier(e) === "reachable" && e.id !== exclude);
  const bridged = reachable.filter((e) => e.snapshot.bridgeShares);
  const pool = bridged.length ? bridged : reachable;
  return pool.length ? pool[Math.floor(random() * pool.length)] : null;
}

/** A directory entry as search results show it: small, with derived URLs. */
export function entryView(entry) {
  const snap = entry.snapshot || {};
  return {
    id: entry.id,
    name: entry.name,
    url: entry.url,
    category: entry.category,
    snapshotTier: snapshotTier(entry),
    networkUrl: snap.network ? new URL(snap.network, entry.base).href : null,
    manifestUrl: new URL("agent-manifest.json", entry.base).href,
    declaredActions: (snap.agentTools || []).slice(0, 8),
    callableByPeers: snap.bridgeShares === true,
    listing: entry.local ? "ships with BeaconGrid" : entry.featured ? "featured peer (not on the official list)" : "official list",
    description: entry.description,
  };
}

/** Stores the ledger's receipts: localStorage in a browser, memory elsewhere. */
export class ReceiptStore {
  constructor(key = "beacongrid.ledger.v1", storage = globalThis.localStorage) {
    this.key = key;
    this.storage = storage || null;
    this.memory = [];
  }

  load() {
    if (!this.storage) return [...this.memory];
    try { return JSON.parse(this.storage.getItem(this.key) || "[]"); } catch { return []; }
  }

  save(receipts) {
    if (this.storage) this.storage.setItem(this.key, JSON.stringify(receipts));
    else this.memory = [...receipts];
  }
}

/**
 * The ledger's signing key: an ECDSA P-256 pair that cannot be exported. In a browser it is
 * kept in IndexedDB on this origin, so receipts from earlier visits still verify.
 */
export class LedgerKey {
  constructor(indexedDb = globalThis.indexedDB) {
    this.db = indexedDb || null;
  }

  async pair() {
    if (this.cached) return this.cached;
    this.cached = (this.db && (await this.readStored())) || null;
    if (!this.cached) {
      this.cached = await generateSigningKeys(false);
      if (this.db) await this.store(this.cached).catch(() => {});
    }
    return this.cached;
  }

  open() {
    return new Promise((resolve, reject) => {
      const request = this.db.open("beacongrid", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("keys");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async readStored() {
    try {
      const db = await this.open();
      return await new Promise((resolve) => {
        const get = db.transaction("keys").objectStore("keys").get("ledger");
        get.onsuccess = () => resolve(get.result || null);
        get.onerror = () => resolve(null);
      });
    } catch { return null; }
  }

  async store(pair) {
    const db = await this.open();
    await new Promise((resolve, reject) => {
      const tx = db.transaction("keys", "readwrite");
      tx.objectStore("keys").put(pair, "ledger");
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }
}

async function signReceipt(fields, pair, receipts) {
  const jwk = await publicJwk(pair.publicKey);
  const payload = {
    type: RECEIPT_TYPE,
    seq: receipts.length + 1,
    prevReceiptSha256: receipts.at(-1)?.receiptSha256 ?? null,
    ledgerKeyFingerprint: await keyFingerprint(jwk),
    ledgerPublicKeyJwk: jwk,
    ...fields,
  };
  return { payload, receiptSha256: await sha256Hex(canonicalJson(payload)), signature: await signPayload(payload, pair.privateKey) };
}

/**
 * The append-only Trusted Peers Ledger. Each receipt is signed and names the SHA-256 of the
 * receipt before it, so removing or editing one breaks the chain.
 */
export class TrustLedger {
  constructor({ store = new ReceiptStore(), key = new LedgerKey() } = {}) {
    this.store = store;
    this.key = key;
    this.receipts = store.load();
    /** Settles when the last queued write is done: the next one waits for it. */
    this.queue = Promise.resolve();
  }

  sync() {
    const stored = this.store.load();
    if (Array.isArray(stored) && (stored.length > this.receipts.length || (stored.length === this.receipts.length && stored.length > 0 && stored[stored.length - 1]?.receiptSha256 !== this.receipts[this.receipts.length - 1]?.receiptSha256))) {
      this.receipts = stored;
    }
    return this.receipts;
  }

  get version() { return this.sync().length; }

  async fingerprint() {
    return keyFingerprint(await publicJwk((await this.key.pair()).publicKey));
  }

  /** The newest receipt for a base: a pin, or a revocation. */
  latestFor(base) {
    this.sync();
    for (let i = this.receipts.length - 1; i >= 0; i--) if (this.receipts[i].payload.base === base) return this.receipts[i];
    return null;
  }

  activePins() {
    this.sync();
    const latest = new Map();
    for (const receipt of this.receipts) latest.set(receipt.payload.base, receipt);
    return [...latest.values()].filter((r) => r.payload.kind === "pin");
  }

  /**
   * Sign and store one receipt. Writes take turns both within this tab and across tabs
   * (reloading from storage under a Web Lock when available), so a stale tab cannot
   * overwrite a newer receipt or erase another tab's pinned publisher key.
   *
   * :param fields: The receipt's own payload fields.
   * :param expectedVersion: Optional. Write only if the ledger is still at this version when
   *   the turn comes.
   * :return: The receipt, or null when the ledger had moved on.
   */
  append(fields, expectedVersion) {
    const run = async () => {
      const exec = async () => {
        this.sync();
        if (expectedVersion !== undefined && expectedVersion !== this.receipts.length) return null;
        return this.write(fields);
      };
      const locks = globalThis.navigator?.locks;
      return locks?.request ? locks.request("beacongrid-trust-ledger", exec) : exec();
    };
    const turn = this.queue.then(run);
    this.queue = turn.catch(() => {});
    return turn;
  }

  /** One queued write. Call append(). */
  async write(fields) {
    const receipt = await signReceipt(fields, await this.key.pair(), this.receipts);
    this.receipts.push(receipt);
    this.store.save(this.receipts);
    return receipt;
  }

  /** Check every signature, stored digest and link to the previous payload's computed digest. */
  async verify(receipts = this.sync()) {
    const results = [];
    let prev = null;
    for (const receipt of [...receipts]) {
      const digest = await sha256Hex(canonicalJson(receipt.payload));
      const digestOk = digest === receipt.receiptSha256;
      const signatureOk = await verifyPayload(receipt.payload, receipt.signature, receipt.payload.ledgerPublicKeyJwk);
      const chainOk = receipt.payload.prevReceiptSha256 === prev;
      results.push({ seq: receipt.payload.seq, base: receipt.payload.base, ok: digestOk && signatureOk && chainOk, digestOk, signatureOk, chainOk });
      prev = digest;
    }
    return { ok: results.every((r) => r.ok), receipts: results };
  }

  /** Verify a snapshot, then change one ASCII byte of its newest signed payload. */
  async simulateTamper() {
    const copy = structuredClone(this.sync());
    const demo = copy.length === 0;
    if (demo) {
      const base = "https://receipt-drill.example/";
      const fields = {
        kind: "pin", base, origin: new URL(base).origin, networkName: "Receipt drill",
        manifestSha256: await sha256Hex(canonicalJson({ networks: [], demo: true })),
        at: new Date().toISOString(),
      };
      copy.push(await signReceipt(fields, await generateSigningKeys(false), copy));
    }

    const cleanReceipts = structuredClone(copy);
    const clean = await this.verify(copy);
    if (!clean.ok) return { demo, clean, cleanReceipts };

    const { payload } = copy.at(-1);
    // Editing the newest receipt's incoming link demonstrates a link break without a successor.
    const field = copy.length > 1 ? "prevReceiptSha256"
      : /^[0-9a-f]{64}$/i.test(payload.manifestSha256) ? "manifestSha256" : "base";
    const value = payload[field];
    const original = value[0];
    const changed = field === "base" ? (original === "h" ? "i" : "h") : (original === "0" ? "1" : "0");
    payload[field] = changed + value.slice(1);

    const tampered = await this.verify(copy);
    return { demo, clean, tampered, change: { field, original, changed }, cleanReceipts };
  }

  /**
   * Independently verify an exported or externally edited receipt bundle JSON string.
   * Accepts either an array of receipts (from Export JSON) or a single signed receipt object.
   * Never touches localStorage.
   */
  static async verifyExportedJson(rawText) {
    let parsed;
    try {
      parsed = JSON.parse(String(rawText ?? ""));
    } catch {
      return { ok: false, error: "Invalid JSON: could not parse receipt file.", receipts: [] };
    }
    const list = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === "object" && parsed.payload ? [parsed] : null);
    if (!list || list.length === 0) {
      return { ok: false, error: "Expected a non-empty JSON array of signed receipts (or a single signed receipt object).", receipts: [] };
    }
    const results = [];
    let prev = null;
    for (let i = 0; i < list.length; i++) {
      const receipt = list[i];
      if (!receipt || typeof receipt !== "object" || !receipt.payload || typeof receipt.payload !== "object") {
        return { ok: false, error: `Receipt #${i + 1} is missing a signed payload object.`, receipts: [] };
      }
      const p = receipt.payload;
      const digest = await sha256Hex(canonicalJson(p));
      const digestOk = digest === receipt.receiptSha256;
      let signatureOk = false;
      try {
        signatureOk = Boolean(p.ledgerPublicKeyJwk && receipt.signature)
          && await verifyPayload(p, receipt.signature, p.ledgerPublicKeyJwk);
      } catch {
        signatureOk = false;
      }
      const chainOk = i === 0 ? (p.prevReceiptSha256 === null || p.prevReceiptSha256 === undefined) : p.prevReceiptSha256 === prev;
      results.push({
        seq: p.seq ?? (i + 1),
        base: p.base || "unknown",
        ok: digestOk && signatureOk && chainOk,
        digestOk,
        signatureOk,
        chainOk,
      });
      prev = digest;
    }
    return { ok: results.every((r) => r.ok), error: null, receipts: results };
  }
}

/**
 * The registry behind every BeaconGrid action.
 */
export class TrustRegistry {
  /**
   * :param options: {fetch, bridgeProbe, callerOrigin, ledger (null in the bridge), entries, now}
   */
  constructor({ fetch, bridgeProbe, callerOrigin, ledger = new TrustLedger(), entries, now = () => new Date(), href } = {}) {
    this.probeOptions = { fetch, bridgeProbe, callerOrigin, now };
    this.ledger = ledger;
    this.entries = entries || [...localPeers(href), ...FEATURED, ...DIRECTORY];
    this.now = now;
    this.diagnostics = [];
    this.passports = new Map();
    this.lastPreview = new Map();
    this.listeners = new Set();
  }

  /** Change how probes fetch (tests use this). */
  configure(options) {
    Object.assign(this.probeOptions, options);
  }

  onChange(listener) { this.listeners.add(listener); }

  emit(kind, detail) { for (const listener of this.listeners) listener(kind, detail); }

  get version() { return this.ledger ? this.ledger.version : 0; }

  /** Find a directory entry by id, base, site URL or manifest URL. */
  findEntry(text) {
    const value = String(text || "").trim();
    return this.entries.find((e) => e.id === value || e.base === value || e.url === value || entryView(e).manifestUrl === value || entryView(e).networkUrl === value) || null;
  }

  /**
   * Filter the directory.
   *
   * :param args: {query, capability, category, tier, callableByPeers, limit}
   * :return: {ok, total, shown, results}
   */
  search({ query, capability, category, tier, callableByPeers, limit = 10 } = {}) {
    const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
    const cap = String(capability || "").toLowerCase().replace(/^website_/, "");
    const matches = this.entries.filter((entry) => {
      const snap = entry.snapshot || {};
      if (category && entry.category !== category) return false;
      if (tier && snapshotTier(entry) !== tier) return false;
      if (callableByPeers === true && snap.bridgeShares !== true) return false;
      if (callableByPeers === false && snap.bridgeShares === true) return false;
      if (cap && !(snap.agentTools || []).some((t) => t.toLowerCase().includes(cap)) && !entry.description.toLowerCase().includes(cap.replace(/_/g, " "))) return false;
      const haystack = `${entry.name} ${entry.description} ${entry.category} ${entry.url} ${(snap.agentTools || []).join(" ")}`.toLowerCase();
      return words.every((w) => haystack.includes(w));
    });
    // BeaconGrid's own peers first, then sites that can be called and were reachable, then by name.
    matches.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    const shown = matches.slice(0, Math.max(1, Math.min(25, limit)));
    return { ok: true, total: matches.length, shown: shown.length, snapshotAt: DIRECTORY_META.snapshotAt, results: shown.map(entryView) };
  }

  /** Counts by snapshot tier and category. */
  summary() {
    const tiers = {};
    const categories = {};
    let callable = 0;
    for (const e of this.entries) {
      tiers[snapshotTier(e)] = (tiers[snapshotTier(e)] || 0) + 1;
      categories[e.category] = (categories[e.category] || 0) + 1;
      if (e.snapshot?.bridgeShares) callable++;
    }
    return { indexed: this.entries.length, official: this.entries.filter((e) => !e.local && !e.featured).length, featured: this.entries.filter((e) => e.featured).length, callableByPeers: callable, tiers, categories, source: DIRECTORY_META.source, snapshotAt: DIRECTORY_META.snapshotAt };
  }

  /** This visitor's key-continuity verdict on a probed site, or null where there is no ledger. */
  continuity(passport) {
    return this.ledger && passport?.base ? keyContinuity(this.ledger.latestFor(passport.base), passport) : null;
  }

  /**
   * The key-swap drill on a probed site: its files re-signed by a rogue key and scored by
   * the same prober. Writes nothing: the probed passport and the ledger stay as they are.
   */
  simulateKeySwap(passport) {
    return simulateKeySwap(passport, this.probeOptions);
  }

  /** The registry's state: directory summary, trust pins, recent probe diagnostics. */
  getState() {
    const fieldcraft = this.entries.find((e) => e.id === "fieldcraft-optical");
    const partner = fieldcraft ? { name: fieldcraft.name, page: fieldcraft.url, networkUrl: new URL("fieldcraft", fieldcraft.base).href } : null;
    return {
      ok: true,
      version: this.version,
      today: this.now().toISOString().slice(0, 10),
      directory: this.summary(),
      trustedPeers: this.ledger
        ? this.ledger.activePins().map((r) => {
          const passport = this.passports.get(r.payload.base);
          return { base: r.payload.base, networkName: r.payload.networkName, manifestSha256: r.payload.manifestSha256, publisherKeyFingerprint: r.payload.publisherKeyFingerprint || null, keyContinuity: passport ? keyContinuity(r, passport).label : "Not probed in this session", trustScore: r.payload.trustScore, tier: r.payload.tier, pinnedAt: r.payload.at, receiptSha256: r.receiptSha256 };
        })
        : "Not shared: the Trusted Peers Ledger belongs to each visitor and stays on BeaconGrid's own page.",
      recentProbes: this.diagnostics.slice(-5).reverse(),
      partner,
      partners: [
        ...(partner ? [partner] : []),
        ...FEDERATED_PARTNERS.map(([name, networkUrl]) => ({ name, page: new URL("./", networkUrl).href, networkUrl })),
      ],
      pageLinks: { directory: "#directory", verifier: "#verifier", ledger: "#ledger", playground: "#playground", source: DIRECTORY_META.source },
    };
  }

  /**
   * Probe a site live, or report its snapshot.
   *
   * :param args: {url, source: "live" | "snapshot"}
   * :param options: probeSite options for this probe, such as the agent gate's approve.
   * :return: The compact passport, with keyContinuity for a pinned site, or the snapshot facts.
   */
  async probe({ url, source = "live" } = {}, options = {}) {
    if (source === "snapshot") {
      const entry = this.findEntry(url) || this.findEntry(normalizeBase(url));
      if (!entry) return { ok: false, field: "url", reason: `${url} is not in the directory. Probe it live instead.` };
      return { ok: true, source: "snapshot", snapshotAt: entry.local ? null : entry.featured ? FEATURED_META.snapshotAt : DIRECTORY_META.snapshotAt, entry: entryView(entry), snapshot: entry.snapshot, note: "Snapshot facts were read once from Node, not from a browser. Probe live for a scored Trust Passport." };
    }
    const passport = await probeSite(url, { ...this.probeOptions, ...options });
    if (passport.base) this.passports.set(passport.base, passport);
    this.diagnostics.push({ base: passport.base || String(url), score: passport.score, tier: passport.tier, manifestSha256: passport.manifestSha256 || null, at: passport.probedAt, blockers: passport.blockers.slice(0, 3) });
    if (this.diagnostics.length > 20) this.diagnostics.shift();
    this.emit("probe", passport);
    const continuity = this.continuity(passport);
    const pinned = continuity && continuity.status !== "unpinned";
    return { ...compactPassport(passport), ...(pinned ? { keyContinuity: { status: continuity.status, verdict: continuity.label, detail: continuity.detail, pinnedKeyFingerprint: continuity.pinnedKey, liveKeyFingerprint: continuity.liveKey } } : {}), source: "live" };
  }

  /** The full passport of the last live probe of a base, for the page. */
  passportFor(base) { return this.passports.get(base) || null; }

  /**
   * The read-only check before a pin: probe live, then report what the pin would bind.
   *
   * :param args: {url, acknowledgeKeyChange}. acknowledgeKeyChange, from the page only, names
   *   the live key fingerprint (or "none") the visitor accepts in place of the pinned one.
   * :return: {ok, version, base, manifestSha256, trustScore, continuity, ...} or {ok: false, reason}.
   */
  async preview({ url, acknowledgeKeyChange } = {}, options = {}) {
    if (!this.ledger) return { ok: false, reason: "Pins live in each visitor's own ledger on BeaconGrid's page." };
    const passport = await probeSite(url, { ...this.probeOptions, ...options });
    if (passport.base) this.passports.set(passport.base, passport);
    return this.previewFrom(passport, { acknowledgeKeyChange });
  }

  previewFrom(passport, { acknowledgeKeyChange } = {}) {
    const version = this.version;
    const continuity = this.continuity(passport);
    if (!passport.ok) return { ok: false, field: "url", version, reason: `Cannot pin: ${passport.reason}`, trustScore: 0, tier: passport.tier, continuity };
    const blockers = [...passport.blockers];
    if (passport.score < MIN_PIN_SCORE) blockers.push(`Trust score ${passport.score} is under ${MIN_PIN_SCORE}.`);
    const current = this.ledger.latestFor(passport.base);
    const pinned = current?.payload.kind === "pin" ? current.payload : null;
    // A pin records a publisher key only when its attestation covers this manifest on this origin.
    const publisherKeyFingerprint = publisherKey(passport).proven;
    // A changed or unproven publisher key is never re-pinned silently. Only an
    // acknowledgement that names the live key lifts the blocker.
    const acknowledged = !!continuity?.blocks && acknowledgeKeyChange === (continuity.liveKey || "none");
    if (continuity?.blocks && !acknowledged) {
      const change = continuity.status === "key-changed" ? `receipt #${continuity.seq} pinned ${continuity.pinnedKey}, and the live site is signed by ${continuity.liveKey}.` : continuity.detail;
      blockers.push(`${continuity.label}: ${change} Re-pin refused until the visitor acknowledges the change on BeaconGrid's page.`);
    }
    // The digest is already pinned, unless this pin would add the key the old one lacks.
    else if (!acknowledged && pinned && pinned.manifestSha256 === passport.manifestSha256 && (pinned.publisherKeyFingerprint || !publisherKeyFingerprint)) blockers.push(`Already pinned at this manifest digest (receipt ${current.payload.seq}).`);
    const summary = {
      version,
      base: passport.base,
      networkName: passport.networkName || null,
      manifestSha256: passport.manifestSha256,
      networkSha256: passport.networkSha256 || null,
      publisherKeyFingerprint,
      trustScore: passport.score,
      tier: passport.tier,
      tierLabel: passport.tierLabel,
      rotation: pinned && (pinned.manifestSha256 !== passport.manifestSha256 || (pinned.publisherKeyFingerprint || null) !== publisherKeyFingerprint) ? { previousManifestSha256: pinned.manifestSha256, previousSeq: current.payload.seq } : null,
      continuity,
      ...(acknowledged ? { keyChangeAcknowledged: true } : {}),
    };
    if (blockers.length) return { ok: false, field: "url", reason: `Cannot pin: ${blockers.join(" ")}`, blockers, ...summary };
    this.lastPreview.set(summary.base, { version: summary.version, manifestSha256: summary.manifestSha256, publisherKeyFingerprint });
    return { ok: true, ...summary, wouldSign: "An ECDSA P-256 receipt in this browser's Trusted Peers Ledger, binding the site to this manifest digest and publisher key." };
  }

  /**
   * Pin a site: re-run the check live, refuse a stale version, a changed manifest or a
   * changed publisher key, then sign and store the receipt.
   *
   * :param args: {url, expectedVersion, expectedManifestSha256}, and from the page only
   *   {expectedPublisherKeyFingerprint, acknowledgeKeyChange}.
   * :return: The receipt summary, or {ok: false, field, reason}.
   */
  async commit({ url, expectedVersion, expectedManifestSha256, expectedPublisherKeyFingerprint, acknowledgeKeyChange } = {}, options = {}) {
    const prior = this.lastPreview.get(normalizeBase(url));
    const check = await this.preview({ url, acknowledgeKeyChange }, options);
    const moved = () => ({ ok: false, field: "expectedVersion", reason: `The ledger changed since the preview: version ${this.version}, not ${expectedVersion}. Run the preview again.`, version: this.version });
    if (expectedVersion !== this.version) return moved();
    if (check.manifestSha256 && check.manifestSha256 !== expectedManifestSha256) return { ok: false, field: "expectedManifestSha256", reason: `The manifest changed since the preview: it is now sha256 ${check.manifestSha256}. Run the preview again and show the visitor the new digest.`, manifestSha256: check.manifestSha256, version: this.version };
    if (!check.ok) return check;
    const boundKey = expectedPublisherKeyFingerprint !== undefined
      ? expectedPublisherKeyFingerprint
      : (prior && prior.version === expectedVersion && prior.manifestSha256 === expectedManifestSha256 ? prior.publisherKeyFingerprint : undefined);
    if (boundKey !== undefined && check.publisherKeyFingerprint !== boundKey) return { ok: false, field: "expectedPublisherKeyFingerprint", reason: "The publisher key changed since the preview. Run the preview again and show the visitor the new key.", version: this.version };
    const receipt = await this.ledger.append({
      kind: "pin",
      base: check.base,
      origin: new URL(check.base).origin,
      networkName: check.networkName,
      manifestSha256: check.manifestSha256,
      networkSha256: check.networkSha256,
      publisherKeyFingerprint: check.publisherKeyFingerprint,
      ...(check.keyChangeAcknowledged ? { keyChangeAcknowledged: true, replacedPublisherKeyFingerprint: check.continuity.pinnedKey } : {}),
      trustScore: check.trustScore,
      tier: check.tier,
      at: this.now().toISOString(),
    }, expectedVersion);
    if (!receipt) return moved(); // another write took this version while this one waited
    this.emit("pin", receipt);
    return { ok: true, pinned: check.base, seq: receipt.payload.seq, manifestSha256: check.manifestSha256, trustScore: check.trustScore, tier: check.tier, receiptSha256: receipt.receiptSha256, ledgerKeyFingerprint: receipt.payload.ledgerKeyFingerprint, version: this.version };
  }

  /** Revoke a pin on the page: a new signed receipt, so the ledger stays append-only. */
  async revoke({ base, reason = "Revoked by the visitor." }) {
    const current = this.ledger.latestFor(base);
    if (!current || current.payload.kind !== "pin") return { ok: false, reason: `${base} has no active pin.` };
    const receipt = await this.ledger.append({ kind: "revoke", base, origin: new URL(base).origin, networkName: current.payload.networkName, manifestSha256: current.payload.manifestSha256, revokesSeq: current.payload.seq, reason: String(reason).slice(0, 200), at: this.now().toISOString() });
    this.emit("revoke", receipt);
    return { ok: true, revoked: base, seq: receipt.payload.seq, version: this.version };
  }
}

/** The folder a URL's manifest would be in, for snapshot look-ups. */
function normalizeBase(url) {
  try {
    const u = new URL(/^[a-z]+:/i.test(String(url)) ? url : `https://${url}`);
    return new URL("./", u).href;
  } catch { return String(url); }
}
