// Side-by-side comparison of two live Trust Passports: the security posture of each site
// and the 11 checks row by row. No DOM: page-ui.js probes both sites and renders this, and
// the Node tests check it. The one network read, a site's declared callerOrigins, takes an
// injectable fetch.
import { sha256Hex } from "./lib/agentify-dom.js";
import { CHECKS, fetchPublic } from "./verifier.js";

/** The one-click comparisons: official ecosystem & Keyrook Labs peers (Peer A) against Fieldcraft Optical (Peer B). */
export const PRESETS = Object.freeze([
  Object.freeze({ id: "portdesk", name: "PortDesk", url: "https://keyrook-labs.github.io/portdesk/", label: "Compare PortDesk vs Fieldcraft" }),
  Object.freeze({ id: "harborquote", name: "HarborQuote", url: "https://harborquote-peer.pages.dev/", label: "Compare HarborQuote vs Fieldcraft" }),
  Object.freeze({ id: "r7", name: "R7 Agentic Trust Mesh", url: "https://r7ai.xyz/agentic/", label: "Compare R7 Trust Mesh vs Fieldcraft" }),
  Object.freeze({ id: "landedgate", name: "LandedGate", url: "https://landedgate.pages.dev/", label: "Compare LandedGate vs Fieldcraft" }),
  Object.freeze({ id: "symbiomesh", name: "SymbioMesh (AndesPack)", url: "https://symbiomesh-plant.vercel.app/", label: "Compare SymbioMesh vs Fieldcraft" }),
  Object.freeze({ id: "verimesh", name: "VeriMesh Procurement Desk", url: "https://andrewyghub.github.io/verimesh-agentic-web/", label: "Compare VeriMesh vs Fieldcraft" }),
  Object.freeze({ id: "taught-elsewhere", name: "Taught Elsewhere", url: "https://taught-elsewhere.pages.dev/", label: "Compare Taught Elsewhere vs Fieldcraft" }),
  Object.freeze({ id: "fieldsense", name: "FieldSense Mesh Hub", url: "https://fieldsense-mesh-hub.pages.dev/", label: "Compare FieldSense vs Fieldcraft" }),
  Object.freeze({ id: "clearport", name: "ClearPort Customs Desk", url: "https://clearport-customs-desk.pinnaclefi-app.workers.dev/", label: "Compare ClearPort vs Fieldcraft" }),
  Object.freeze({ id: "landeddesk", name: "LandedDesk", url: "https://ccfuture-lhy.github.io/landed-desk/", label: "Compare LandedDesk vs Fieldcraft" }),
]);

/**
 * A preset's two addresses. Fieldcraft's depends on where this page runs: its hosted origin,
 * or the local peer in development (registry-core's localPeerBase).
 *
 * :return: {...preset, a, b} or null for an unknown id.
 */
export function presetPair(id, fieldcraft) {
  const preset = PRESETS.find((p) => p.id === id);
  return preset ? { ...preset, a: preset.url, b: fieldcraft } : null;
}

/** The id of the preset that compares these two addresses, or null. */
export const presetOf = (a, b, fieldcraft) => PRESETS.find((p) => p.url === a && b === fieldcraft)?.id ?? null;

/** The presets a directory entry is part of: Fieldcraft Optical is in all of them. */
export const presetsFor = (base, fieldcraft) => PRESETS.filter((p) => base === fieldcraft || base === p.url);

/** Short names for the checks, for the verdict sentence. */
const SHORT = {
  transport: "transport", manifest: "manifest CORS", manifest_shape: "manifest shape", network: "network file",
  peer_policy: "peer policy", secrets: "public secrets", bridge: "action bridge", caller_origins: "bridge write scope",
  discovery: "discovery files", links: "links.json", attestation: "attestation",
};
const RANK = { good: 2, neutral: 1, bad: 0 };
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** One posture cell: a category, a short detail, a tone and the full text for a tooltip. */
const fact = (summary, detail, tone, full = detail) => ({ summary, detail, tone, full });
const unread = () => fact("Not read", "The manifest could not be read.", "neutral");
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const listNames = (actions) => actions.map((a) => `${a.name} (${a.effect})`).join(", ");

/** Like the passport, no credit for HTTPS on a site whose manifest could not be read. */
function transport(p) {
  if (!p.ok || !p.base) return unread();
  const url = new URL(p.base);
  if (url.protocol === "https:") return fact("HTTPS", "Served over TLS.", "good");
  if (LOOPBACK.has(url.hostname)) return fact("Loopback HTTP", "Local checks only; host it on HTTPS.", "neutral");
  return fact("Plain HTTP", "Anyone on the path can change its files.", "bad");
}

function cors(p) {
  const file = p.files?.manifest;
  if (!file) return unread();
  if (file.kind === "cors-blocked") return fact("Blocked", "No Access-Control-Allow-Origin header.", "bad");
  if (!file.ok) return fact("Not readable", file.error || "The manifest could not be read.", "bad");
  if (p.origin === p.callerOrigin) return fact("Same origin", "CORS is not needed here.", "good");
  return fact("Readable cross-origin", file.cors ? `Access-Control-Allow-Origin: ${file.cors}` : "Manifest read from another origin.", "good");
}

function peerPolicy(p) {
  if (!p.ok) return unread();
  if (p.peerPolicy === "closed") return fact("Closed", plural((p.allowedPeers || []).length, "allowed peer origin"), "good");
  if (p.peerPolicy) return fact(`Mode "${p.peerPolicy}"`, "Its network may contact any site.", "bad");
  return fact("Not declared", "The runtime's default applies.", "bad");
}

function bridgeScope(p) {
  if (!p.ok) return unread();
  const bridge = p.bridge || {};
  if (bridge.status === "none") return fact("No bridge", "Shares no actions with other sites.", "neutral");
  if (bridge.status === "unchecked") return fact("Not checked", bridge.reason, "neutral");
  if (bridge.status !== "connected") return fact("Bridge unavailable", bridge.reason, "bad");
  const writes = bridge.actions.filter((a) => a.effect !== "read");
  const reads = bridge.actions.filter((a) => a.effect === "read").map((a) => a.name);
  const shared = bridge.actions.map(({ name, effect }) => ({ name, effect }));
  if (writes.length) {
    const names = listNames(writes);
    return { ...(p.origin === p.callerOrigin ? fact("Writes, same origin", names, "neutral") : fact("Shares writes", names, "bad")), actions: shared };
  }
  if (!reads.length) return fact("Shares nothing", "Connected, with no actions for this origin.", "neutral");
  return { ...fact("Read-only", `${plural(reads.length, "shared read")}, no writes`, "good", `Shared reads: ${reads.join(", ")}`), actions: shared };
}

/**
 * The callerOrigins a bridge module declares, read from its source: string literals, inline
 * or in a const or static array in the same file.
 *
 * :return: The origins, or null when there is no mention or one cannot be resolved.
 */
export function declaredCallerOrigins(source) {
  // Drop comments, keeping strings whole: "image/*" or "https://" must not start one.
  const code = source.replace(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_, string) => string ?? "");
  const arrays = new Map([...code.matchAll(/\b(?:const|static)\s+([A-Za-z_$][\w$]*)\s*=\s*\[([^\]]*)\]/g)].map((m) => [m[1], m[2]]));
  const mentions = [...code.matchAll(/\bcallerOrigins\s*:\s*(\[[^\]]*\]|[A-Za-z_$][\w$.]*)/g)].map((m) => m[1]);
  const origins = new Set();
  for (const value of mentions) {
    const list = value.startsWith("[") ? value.slice(1, -1) : arrays.get(value.split(".").pop());
    if (list === undefined) return null;
    for (const item of list.split(",").map((s) => s.trim()).filter(Boolean)) {
      const literal = item.match(/^(["'`])([^"'`$]*)\1$/);
      if (!literal) return null;
      origins.add(literal[2]);
    }
  }
  return mentions.length ? [...origins] : null;
}

/**
 * Read the callerOrigins that a probed site's bridge module declares. Only a module on the
 * site's own origin is read, as its bridge would load it; none of it runs here.
 *
 * :param passport: A passport from probeSite whose bridge connected.
 * :return: {origins, path, signed} or null when there is no module to read. origins is null
 *   when the file does not state them; signed means the publisher attestation covers
 *   exactly these bytes.
 */
export async function readDeclaredScope(passport, fetchImpl = globalThis.fetch) {
  if (passport.bridge?.status !== "connected" || !passport.bridge.url) return null;
  try {
    const folder = new URL("./", passport.bridge.url);
    if (folder.origin !== passport.origin) return null;
    const manifest = await fetchPublic(new URL("agent-manifest.json", folder).href, fetchImpl);
    const entry = JSON.parse(manifest.text).actions?.module;
    if (typeof entry !== "string") return null;
    const module = new URL(entry, folder);
    if (module.origin !== passport.origin) return null;
    const file = await fetchPublic(module.href, fetchImpl);
    if (!file.ok) return null;
    const path = module.href.startsWith(passport.base) ? module.href.slice(passport.base.length) : module.pathname;
    const subject = passport.attestation?.ok ? passport.attestation.subjects.find((s) => s.path === path) : null;
    return { origins: declaredCallerOrigins(file.text), path, signed: !!subject && subject.expected === (await sha256Hex(file.bytes)) };
  } catch {
    return null;
  }
}

/**
 * Who the bridge answers, as seen from this origin, plus what its module declares. From the
 * site's own origin a stranger's view cannot be tested, and the cell says so.
 */
function callerScope(p, declared) {
  if (!p.ok) return unread();
  const bridge = p.bridge || {};
  if (bridge.status === "none") return fact("No bridge", "No action is offered to any site.", "neutral");
  if (bridge.status !== "connected") return fact("Not checked", bridge.reason || "The bridge did not answer.", "neutral");
  const stated = !declared ? "" : declared.origins ? ` Declares ${JSON.stringify(declared.origins)}${declared.signed ? " in signed code" : ""}.` : ` Not stated in ${declared.path}.`;
  const from = declared ? `Read from ${declared.path}${declared.signed ? ", covered by the publisher attestation" : ""}.` : "";
  if (p.origin === p.callerOrigin) return fact("Same origin", `A stranger's view is not tested.${stated}`, "neutral", `This page shares ${p.origin}. ${from}`.trim());
  const writes = bridge.actions.filter((a) => a.effect !== "read");
  if (writes.length) return fact("Writes open to strangers", `${listNames(writes)} ${writes.length === 1 ? "answers" : "answer"} this origin.${stated}`, "bad", `Offered to ${p.callerOrigin}. ${from}`.trim());
  if (!bridge.actions.length) return fact("Closed to this site", `Offers this origin no action.${stated}`, "good", `Asked from ${p.callerOrigin}. ${from}`.trim());
  const count = bridge.actions.length;
  return fact(declared?.origins?.includes("*") ? 'Any site ["*"]' : "Open to this site", `${plural(count, "read")} ${count === 1 ? "answers" : "answer"} this origin.${stated}`, "good", `Offered to ${p.callerOrigin}: ${bridge.actions.map((a) => a.name).join(", ")}. ${from}`.trim());
}

function attestation(p) {
  if (!p.ok) return unread();
  const a = p.attestation || {};
  const check = p.checks.find((c) => c.id === "attestation");
  if (check?.status === "pass") return fact("Verified", `Key ${String(a.keyFingerprint).slice(0, 19)}… · ${a.subjects.length} files match`, "good", `ECDSA P-256 by ${a.publisher?.name || "the publisher"} · ${a.keyFingerprint}`);
  if (check?.status === "partial") return fact("Partly verified", check.detail, "neutral");
  if (check?.status === "fail") return fact(p.tampered ? "Tampered" : a.present ? "Invalid" : "Invalid file", check.detail, "bad");
  return fact("None published", "No attestation.json: these files are not signed.", "bad");
}

const POSTURE = [
  ["transport", "Transport", transport],
  ["cors", "CORS", cors],
  ["peer_policy", "Closed peer policy", peerPolicy],
  ["bridge", "Shared bridge actions", bridgeScope],
  ["caller_origins", "callerOrigins scope", callerScope],
  ["attestation", "ECDSA P-256 attestation", attestation],
];

/** One passport's security posture, by row id: {summary, detail, tone, full} each. */
export const postureOf = (p, declared) => Object.fromEntries(POSTURE.map(([id, , read]) => [id, read(p, declared)]));

/** The name a comparison shows for a passport. */
export function siteName(p) {
  if (p.brand || p.networkName) return p.brand || p.networkName;
  try { return new URL(p.base || p.input).host; } catch { return String(p.input); }
}

const side = (p) => ({ name: siteName(p), base: p.base || null, input: p.input, score: p.score, tier: p.tier, tierLabel: p.tierLabel, probedAt: p.probedAt });
const lead = (a, b) => (a > b ? "a" : b > a ? "b" : null);

/**
 * Compare two passports from probeSite.
 *
 * :param a: The first passport.
 * :param b: The second passport.
 * :param options: {declared: [a's, b's]} from readDeclaredScope.
 * :return: {a, b, leader, scoreDelta, posture, checks, differingChecks, differingPosture,
 *   verdict}. posture and checks are rows of {id, label, a, b, differs, leader}; leader is
 *   "a", "b" or null. The bridge row's cells also list the shared actions.
 */
export function buildComparison(a, b, { declared = [] } = {}) {
  const posture = POSTURE.map(([id, label, read]) => {
    const left = read(a, declared[0]);
    const right = read(b, declared[1]);
    return { id, label, a: left, b: right, differs: left.summary !== right.summary, leader: lead(RANK[left.tone], RANK[right.tone]) };
  });
  const pick = (p, spec) => {
    const c = p.checks.find((x) => x.id === spec.id);
    return { status: c?.status || "unchecked", points: c?.points || 0, detail: c?.detail || "Not checked." };
  };
  const checks = CHECKS.map((spec) => {
    const left = pick(a, spec);
    const right = pick(b, spec);
    return { id: spec.id, label: spec.label, weight: spec.weight, a: left, b: right, differs: left.status !== right.status || left.points !== right.points, leader: lead(left.points, right.points) };
  });
  const sides = { a: side(a), b: side(b) };
  const scoreDelta = a.score - b.score;
  const leader = lead(a.score, b.score);
  const differingChecks = checks.filter((row) => row.differs).map((row) => row.id);
  const head = leader ? `${sides[leader].name} leads by ${plural(Math.abs(scoreDelta), "point")}.` : `Both score ${a.score}/100.`;
  const tail = differingChecks.length
    ? `${differingChecks.length} of ${checks.length} checks ${differingChecks.length === 1 ? "differs" : "differ"}: ${differingChecks.map((id) => SHORT[id]).join(", ")}.`
    : `Same result on all ${checks.length} checks.`;
  return { ...sides, leader, scoreDelta, posture, checks, differingChecks, differingPosture: posture.filter((row) => row.differs).map((row) => row.id), verdict: `${head} ${tail}` };
}

/**
 * Format a live two-site Trust Passport comparison as concise Markdown for GitHub PRs or Devpost.
 */
export function comparisonToMarkdown(cmp) {
  const lines = [
    `### BeaconGrid Trust Comparison: ${cmp.a.name} (${cmp.a.score}/100) vs ${cmp.b.name} (${cmp.b.score}/100)`,
    "",
    `> ${cmp.verdict}`,
    "",
    `| Check | Weight | ${cmp.a.name} | ${cmp.b.name} |`,
    "| --- | ---: | --- | --- |",
    ...cmp.checks.map((row) =>
      `| ${row.label}${row.differs ? " *" : ""} | ${row.weight} | ${row.a.status.toUpperCase()} (${row.a.points}/${row.weight}) | ${row.b.status.toUpperCase()} (${row.b.points}/${row.weight}) |`
    ),
    "",
    `_Generated live by BeaconGrid · ${cmp.a.probedAt}_`,
  ];
  return lines.join("\n") + "\n";
}
