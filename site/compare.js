// Side-by-side comparison of two live Trust Passports: the security posture of each site
// and the 11 checks row by row. No DOM and no network: page-ui.js probes both sites and
// renders this, and the Node tests check it.
import { CHECKS } from "./verifier.js";

/** The one-click comparisons: Fieldcraft Optical against a featured peer. */
export const PRESETS = Object.freeze([
  Object.freeze({ id: "portdesk", name: "PortDesk", url: "https://keyrook-labs.github.io/portdesk/" }),
  Object.freeze({ id: "harborquote", name: "HarborQuote", url: "https://harborquote-peer.pages.dev/" }),
]);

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
  if (writes.length) {
    const names = writes.map((w) => `${w.name} (${w.effect})`).join(", ");
    return p.origin === p.callerOrigin ? fact("Writes, same origin", names, "neutral") : fact("Shares writes", names, "bad");
  }
  if (!reads.length) return fact("Shares nothing", "Connected, with no actions for this origin.", "neutral");
  return fact("Read-only", `${plural(reads.length, "shared read")}, no writes`, "good", `Shared reads: ${reads.join(", ")}`);
}

function attestation(p) {
  if (!p.ok) return unread();
  const a = p.attestation || {};
  const check = p.checks.find((c) => c.id === "attestation");
  if (check?.status === "pass") return fact("Verified", `Key ${String(a.keyFingerprint).slice(0, 19)}… · ${a.subjects.length} files match`, "good", `ECDSA P-256 by ${a.publisher?.name || "the publisher"} · ${a.keyFingerprint}`);
  if (check?.status === "partial") return fact("Partly verified", check.detail, "neutral");
  if (check?.status === "fail") return a.present ? fact("Tampered", check.detail, "bad") : fact("Invalid file", check.detail, "bad");
  return fact("None published", "No attestation.json: nothing proves who published these files.", "bad");
}

const POSTURE = [
  ["transport", "Transport", transport],
  ["cors", "CORS", cors],
  ["peer_policy", "Closed peer policy", peerPolicy],
  ["bridge", "Bridge read-only scope", bridgeScope],
  ["attestation", "ECDSA attestation", attestation],
];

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
 * :return: {a, b, leader, scoreDelta, posture, checks, differingChecks, differingPosture,
 *   verdict}. posture and checks are rows of {id, label, a, b, differs, leader}; leader is
 *   "a", "b" or null.
 */
export function buildComparison(a, b) {
  const posture = POSTURE.map(([id, label, read]) => {
    const left = read(a);
    const right = read(b);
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
