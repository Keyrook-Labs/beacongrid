// Build site/directory-data.js from the official list of agentic websites
// (docs/agentic_websites.md in cognizant-ai-labs/agentic-web), plus BeaconGrid's featured
// peers: the Keyrook Labs sites that are not on the official list yet.
//
// For each site it reads agent-manifest.json and bridge/agent-manifest.json once, from
// Node, and records what it found: HTTP status, the CORS header, the manifest's SHA-256,
// its network, front agent, declared actions and peer policy. These are snapshot facts
// with a date. BeaconGrid's "Probe live" re-checks any site from the visitor's browser.
// A featured peer's description is its own manifest's network description, read live.
//
// Usage: AGENTIC_WEB_REF=<agentic-web checkout> node scripts/snapshot-directory.mjs [--offline]
//        node scripts/snapshot-directory.mjs --featured
//   --offline   skip the network and record every site as "not probed".
//   --featured  probe only the featured peers again; keep the official entries and their
//               snapshot date as they are in site/directory-data.js.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { REF, ROOT } from "./paths.mjs";
import { normalizeTarget } from "../site/verifier.js";

const OUT = path.join(ROOT, "site", "directory-data.js");
const CONCURRENCY = 16;
const TIMEOUT_MS = 9000;
const OFFLINE = process.argv.includes("--offline");
const FEATURED_ONLY = process.argv.includes("--featured");

/**
 * BeaconGrid's featured peers: real, separately hosted agentic websites by the same team,
 * listed next to the official entries so visitors can probe them. Fieldcraft Optical ships
 * in this repository and is added by registry-core.js's localPeers() instead.
 */
const FEATURED_PEERS = [
  { name: "PortDesk", url: "https://keyrook-labs.github.io/portdesk/", team: "Keyrook Labs" },
  { name: "HarborQuote", url: "https://harborquote-peer.pages.dev/", team: "Keyrook Labs" },
];

/**
 * Category keywords. Each category scores one point per keyword found in the description
 * and three in the name; the highest score wins. Phrases every listing shares, such as
 * "callable by peers" or "consent card", are removed first so they do not decide.
 */
const CATEGORIES = [
  ["Trust & Safety", ["trust", "verif", "attest", "signature", "signs ", "audit", "scam", "fraud", "phish", "inject", "redact", "provenance", "security", "safety", "firewall", "threat", "spoof", "privacy", "identity", "passport", "tamper"]],
  ["Discovery & Directory", ["directory", "discover", "registry", "index", "marketplace", "crawler", "search engine", "find agent", "finds agentic"]],
  ["Developer Tools", ["developer", "conformance", "spec ", "sdk", "library", "linter", "scaffold", "repositor", "github", "code", "debug", "deploy", "test suite", "crash test", "migrat", "api ", "wordpress", "plugin", "builds a working agent", "agentify"]],
  ["Health & Care", ["health", "clinic", "medical", "patient", "hospital", "pharmac", "blood", "wellness", "nutrition", "mental", "doctor", "symptom", "fitness", "diet", "caregiver"]],
  ["Money & Commerce", ["shop", "store", "order", "pricing", "invoice", "payment", "budget", "financ", "bank", "tax", "commerce", "cart", "sell", "deal", "coupon", "grocer", "expense", "loan", "insurance", "receipt", "crypto", "ledger", "freight", "customs", "duties", "cargo"]],
  ["Travel & Local", ["travel", "trip", "hotel", "restaurant", "tour", "city", "booking", "transit", "weather", "flight", "guesthouse", "neighbo", "cafe", "pizza", "bakery", "parking"]],
  ["Learning & Research", ["learn", "study", "course", "tutor", "research", "paper", "citation", "educat", "school", "student", "quiz", "teach", "exam", "science", "academic", "language"]],
  ["Civic & Legal", ["legal", "law ", "contract", "civic", "government", "rights", "tenant", "visa", "immigra", "vote", "regulat", "complian", "public service", "court"]],
  ["Work & Productivity", ["schedul", "calendar", "deadline", "task", "project", "hiring", "job", "resume", "meeting", "productiv", "hackathon", "contest", "email", "career", "freelanc", "workflow"]],
  ["Media & Culture", ["music", "art ", "book", "film", "movie", "game", "story", "news", "podcast", "recipe", "culture", "writing", "poem", "photo", "video"]],
];
const SHARED_PHRASES = /callable by (any )?peers?|consent card|action bridge|bridge shares?|read actions?|open agentic web|agentic (web)?sites?|mcp (service|server)|own (ai )?key|byok|in (the|your) browser/gi;

function categorize(name, description) {
  const n = ` ${name.toLowerCase()} `;
  const d = ` ${description.toLowerCase().replace(SHARED_PHRASES, " ")} `;
  let best = ["Other", 0];
  for (const [category, words] of CATEGORIES) {
    let score = 0;
    for (const word of words) score += (n.includes(word) ? 3 : 0) + (d.includes(word) ? 1 : 0);
    if (score > best[1]) best = [category, score];
  }
  return best[0];
}

/** Strip Markdown links and code marks from a table cell. */
const clean = (cell) => cell.replace(/\[([^\]]*)\]\(([^)]*)\)/g, "$1").replace(/`/g, "").replace(/\s+/g, " ").trim();
const linkTarget = (cell) => (cell.match(/\]\((https?:[^)\s]+)\)/) || cell.match(/(https?:\/\/\S+)/) || [])[1] || null;

function parseRows(markdown) {
  const rows = [];
  for (const line of markdown.split("\n")) {
    if (!/^\|\s*https?:\/\//.test(line)) continue;
    const cells = line.replace(/^\|/, "").replace(/\|\s*$/, "").split("|");
    if (cells.length < 5) continue;
    const agentCell = cells[cells.length - 1];
    const [urlCell, nameCell, ...rest] = cells.slice(0, cells.length - 1);
    const team = rest.pop();
    rows.push({ url: clean(urlCell), name: clean(nameCell), description: clean(rest.join("|")), team: clean(team || "-"), agentUrl: linkTarget(agentCell) });
  }
  return rows;
}

async function get(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: "follow", headers: { "User-Agent": "BeaconGrid-snapshot/0.3 (+https://github.com/cognizant-ai-labs/agentic-web)" } });
    const bytes = Buffer.from(await response.arrayBuffer());
    return { status: response.status, ok: response.ok, cors: response.headers.get("access-control-allow-origin"), bytes };
  } catch (error) {
    return { status: 0, ok: false, error: error.name === "AbortError" ? "timeout" : String(error.cause?.code || error.message) };
  } finally {
    clearTimeout(timer);
  }
}

async function snapshot(row) {
  const target = normalizeTarget(row.agentUrl || row.url);
  const candidates = target.ok ? target.candidates : [];
  const result = { status: "not-probed" };
  if (OFFLINE || !candidates.length) return { base: candidates[0] || row.url, ...result };
  let file = null;
  let base = candidates[0];
  for (const candidate of candidates) {
    const got = await get(new URL("agent-manifest.json", candidate).href);
    if (!file || got.ok) { file = got; base = candidate; }
    if (got.ok) break;
  }
  if (!file.ok) return { base, status: file.status ? `http-${file.status}` : "unreachable", error: file.error || null };
  let manifest;
  try { manifest = JSON.parse(file.bytes.toString("utf8")); } catch { return { base, status: "invalid-json" }; }
  const net = Array.isArray(manifest.networks) ? manifest.networks[0] || {} : {};
  let bridgeShares = null;
  if (manifest.actions?.bridge) {
    const bridgeManifest = await get(new URL("bridge/agent-manifest.json", base).href);
    if (bridgeManifest.ok) {
      try { bridgeShares = !!JSON.parse(bridgeManifest.bytes.toString("utf8")).actions?.module; } catch { bridgeShares = null; }
    }
  }
  return {
    base,
    description: typeof net.description === "string" ? net.description : null,
    status: file.cors ? "reachable" : "cors-missing",
    cors: file.cors || null,
    manifestSha256: createHash("sha256").update(file.bytes).digest("hex"),
    network: typeof net.name === "string" ? net.name : null,
    frontMan: typeof net.front_man === "string" ? net.front_man : null,
    brand: typeof manifest.brand === "string" ? manifest.brand.slice(0, 80) : null,
    agentTools: Array.isArray(manifest.actions?.agentTools) ? manifest.actions.agentTools.slice(0, 16).map(String) : [],
    bridge: !!manifest.actions?.bridge,
    bridgeShares,
    peerPolicy: manifest.peer_policy?.mode || null,
    allowedPeers: Array.isArray(manifest.allowed_peers) ? manifest.allowed_peers.length : 0,
  };
}

async function pool(items, worker) {
  const out = new Array(items.length);
  let next = 0;
  let done = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await worker(items[index]);
      done++;
      if (done % 40 === 0) console.log(`  ${done}/${items.length}`);
    }
  }));
  return out;
}

const slug = (text) => text.toLowerCase().replace(/^https?:\/\//, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);

function statusCounts(entries) {
  const counts = {};
  for (const e of entries) counts[e.snapshot.status] = (counts[e.snapshot.status] || 0) + 1;
  return counts;
}

const shorten = (text) => (text.length > 180 ? `${text.slice(0, 177).replace(/\s+\S*$/, "")}…` : text);

/** Probe the official list and build its entries and metadata. */
async function officialEntries() {
  if (!REF) throw new Error("Set AGENTIC_WEB_REF to a checkout of cognizant-ai-labs/agentic-web, or use --featured.");
  const source = path.join(REF, "docs", "agentic_websites.md");
  const rows = parseRows(await readFile(source, "utf8"));
  console.log(`Parsed ${rows.length} sites from ${path.relative(REF, source)}.`);
  const snaps = await pool(rows, snapshot);
  const seen = new Set();
  const entries = rows.map((row, i) => {
    const { description: _ignored, ...snap } = snaps[i];
    let id = slug(row.url.replace(/\/(index\.html)?$/, ""));
    while (seen.has(id)) id += "-x";
    seen.add(id);
    return {
      id,
      name: row.name.slice(0, 80),
      url: row.url,
      team: row.team === "-" ? null : row.team.slice(0, 60),
      description: shorten(row.description),
      category: categorize(row.name, row.description),
      base: snap.base,
      snapshot: { ...snap, base: undefined },
    };
  });
  const meta = {
    source: "https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md",
    snapshotAt: new Date().toISOString(),
    probed: !OFFLINE,
    count: entries.length,
    statusCounts: statusCounts(entries),
  };
  return { entries, meta };
}

/**
 * Probe the featured peers that the official list does not already hold.
 *
 * :param official: The official entries, to skip a peer once it is listed there.
 * :return: {entries, meta}
 */
async function featuredEntries(official) {
  const listed = new Set(official.flatMap((e) => [e.url, e.base]));
  const peers = FEATURED_PEERS.filter((p) => !listed.has(p.url));
  const snaps = await pool(peers, snapshot);
  const entries = peers.map((peer, i) => {
    const { description, ...snap } = snaps[i];
    const text = description || `${peer.name}: its agent-manifest.json could not be read at the snapshot.`;
    return {
      id: slug(peer.url.replace(/\/(index\.html)?$/, "")),
      name: peer.name,
      url: peer.url,
      team: peer.team,
      description: shorten(text),
      category: categorize(peer.name, text),
      base: snap.base,
      featured: true,
      snapshot: { ...snap, base: undefined },
    };
  });
  const meta = {
    note: "Featured peers by the BeaconGrid team, not on the official list. Probed from Node like the official entries.",
    snapshotAt: new Date().toISOString(),
    probed: !OFFLINE,
    count: entries.length,
    statusCounts: statusCounts(entries),
  };
  for (const e of entries) console.log(`  featured ${e.name}: ${e.snapshot.status}${e.snapshot.manifestSha256 ? ` sha256 ${e.snapshot.manifestSha256.slice(0, 16)}…` : ""}`);
  return { entries, meta };
}

const official = FEATURED_ONLY
  ? await import(`${pathToFileURL(OUT).href}?t=${Date.now()}`).then((m) => ({ entries: m.DIRECTORY, meta: m.DIRECTORY_META }))
  : await officialEntries();
const featured = await featuredEntries(official.entries);

const text = `// Generated by scripts/snapshot-directory.mjs. Do not edit by hand.
// Source: ${official.meta.source}
// Snapshot facts were read once from Node at snapshotAt; "Probe live" re-checks a site
// from the visitor's browser. Descriptions are the listing's own, shortened; a featured
// peer's is its own manifest's network description.
export const DIRECTORY_META = ${JSON.stringify(official.meta, null, 2)};

export const DIRECTORY = ${JSON.stringify(official.entries)};

export const FEATURED_META = ${JSON.stringify(featured.meta, null, 2)};

export const FEATURED = ${JSON.stringify(featured.entries)};
`;
await writeFile(OUT, text);
console.log(`Wrote ${path.relative(ROOT, OUT)}: ${official.entries.length} official sites (${JSON.stringify(official.meta.statusCounts)}) and ${featured.entries.length} featured peers.`);
