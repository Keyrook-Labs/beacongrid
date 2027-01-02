// Sharing a Trust Passport: the ?probe=<url> permalink, the README badge and the JSON
// report. No DOM and no network: page-ui.js calls these, and the Node tests check them.
//
// The badge is a Shields.io static badge URL. BeaconGrid never loads it itself; only the
// README that embeds it does.

/** The hosted BeaconGrid, used for permalinks when the page names no other home. */
export const PUBLIC_HOME = "https://keyrook-labs.github.io/beacongrid/";
export const REPORT_TYPE = "beacongrid/trust-passport-report/v1";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const MAX_URL = 300;
const COLORS = { good: "10b981", fair: "f59e0b", bad: "ef4444", none: "9ca3af" };

/**
 * good, fair or bad, from a passport. A tampered or unreadable site is bad at any score.
 *
 * :param passport: A passport from probeSite, or null.
 * :return: "good", "fair", "bad" or "none".
 */
export function scoreTone(passport) {
  if (!passport) return "none";
  if (!passport.ok || ["tampered", "unreachable", "cors-blocked"].includes(passport.tier)) return "bad";
  return passport.score >= 80 ? "good" : passport.score >= 50 ? "fair" : "bad";
}

/**
 * Check the value of a ?probe= query parameter before the page probes it on its own.
 *
 * A link runs the probe without the visitor typing anything, so it is stricter than the
 * probe form: an absolute https:// URL, or http:// on a loopback host for local checks.
 * Every other scheme (javascript:, data:, file:, ftp:...) and any user name or password
 * is refused.
 *
 * :param value: The raw parameter value.
 * :return: {ok: true, url} or {ok: false, reason}.
 */
export function parseProbeParam(value) {
  const text = String(value ?? "").trim();
  if (!text) return { ok: false, reason: "?probe= is empty. Give a site address such as https://example.org/." };
  if (text.length > MAX_URL) return { ok: false, reason: `?probe= is longer than ${MAX_URL} characters.` };
  let url;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, reason: "?probe= needs an absolute URL that starts with https://." };
  }
  const local = url.protocol === "http:" && LOOPBACK.has(url.hostname);
  if (url.protocol !== "https:" && !local) {
    return { ok: false, reason: `?probe= accepts https:// URLs (http:// only on localhost), not ${url.protocol}` };
  }
  if (url.username || url.password) return { ok: false, reason: "?probe= URLs with a user name or password are refused." };
  url.hash = "";
  return { ok: true, url: url.href };
}

/**
 * The value of ?probe= for a site, readable and safe inside a Markdown link: ":" and "/"
 * stay as they are, everything else that needs it is percent-encoded, parentheses too.
 */
export function encodeProbeValue(url) {
  return encodeURIComponent(url)
    .replace(/%3A/gi, ":")
    .replace(/%2F/gi, "/")
    .replace(/[()']/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * The permalink that opens BeaconGrid's verifier on a site and probes it.
 *
 * :param target: The site to probe, usually the passport's base.
 * :param home: BeaconGrid's address; PUBLIC_HOME by default.
 * :return: home?probe=<target>
 */
export function probePermalink(target, home = PUBLIC_HOME) {
  const base = new URL(home);
  base.search = "";
  base.hash = "";
  return `${base.href}?probe=${encodeProbeValue(target)}`;
}

/** Text for a Shields.io path segment: "-" and "_" are doubled, the rest is URL-encoded. */
export function shieldsText(text) {
  return encodeURIComponent(String(text).replace(/-/g, "--").replace(/_/g, "__"));
}

/**
 * The Shields.io badge for a passport, such as BeaconGrid | 100/100 Attested.
 */
export function badgeUrl(passport) {
  const message = `${passport.score}/100 ${passport.tierLabel || passport.tier}`;
  return `https://img.shields.io/badge/${shieldsText("BeaconGrid")}-${shieldsText(message)}-${COLORS[scoreTone(passport)]}?style=flat-square`;
}

/**
 * The README badge: the Shields.io image, linked to the passport's permalink.
 *
 * :param passport: A passport from probeSite.
 * :param home: BeaconGrid's address for the permalink.
 * :return: One line of Markdown.
 */
export function badgeMarkdown(passport, home = PUBLIC_HOME) {
  return `[![BeaconGrid Trust](${badgeUrl(passport)})](${probePermalink(passport.base || passport.input, home)})`;
}

/** Escape HTML attribute values for generated embed snippets. */
function escapeAttr(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Two-line drop-in HTML snippet for the zero-dependency <beacongrid-passport> Web Component.
 *
 * :param passport: A passport from probeSite.
 * :param home: BeaconGrid's address where lib/beacongrid-passport.js is hosted.
 * :return: Two-line HTML snippet.
 */
export function embedSnippet(passport, home = PUBLIC_HOME, { verifyPeers = false, verifyNetwork = false } = {}) {
  const baseHome = new URL(home);
  baseHome.search = "";
  baseHome.hash = "";
  const scriptUrl = new URL("lib/beacongrid-passport.js", baseHome).href;
  const target = passport.base || passport.input;
  const checks = `${verifyPeers ? " verify-peers" : ""}${verifyNetwork ? " verify-network" : ""}`;
  return `<script type="module" src="${escapeAttr(scriptUrl)}"></script>\n<beacongrid-passport src="${escapeAttr(target)}"${checks}></beacongrid-passport>`;
}

/**
 * What the passport says about the publisher attestation, in one word.
 *
 * :return: verified, origin-mismatch, incomplete, tampered, invalid, absent or unchecked.
 */
export function attestationStatus(passport) {
  const a = passport.attestation;
  if (!a) return "unchecked";
  if (!a.present) return "absent";
  if (passport.tampered) return "tampered";
  const check = (passport.checks || []).find((c) => c.id === "attestation");
  if (check?.status === "pass") return "verified";
  if (check?.status === "partial") return a.originBound === false ? "origin-mismatch" : "incomplete";
  return "invalid";
}

/**
 * The passport as a report to download: always the same keys in the same order, so the
 * same probe gives the same file. probedAt is the probe's UTC time, not the download's.
 *
 * :param passport: A passport from probeSite.
 * :param home: BeaconGrid's address for the permalink.
 * :return: A plain object.
 */
export function passportReport(passport, home = PUBLIC_HOME) {
  const a = passport.attestation || {};
  const target = passport.base || passport.input;
  return {
    type: REPORT_TYPE,
    generator: "BeaconGrid",
    origin: passport.origin || null,
    base: passport.base || null,
    networkUrl: passport.networkUrl || null,
    brand: passport.brand || null,
    probedAt: passport.probedAt,
    probedFrom: passport.callerOrigin || null,
    manifestSha256: passport.manifestSha256 || null,
    networkSha256: passport.networkSha256 || null,
    manifestSri: passport.manifestSri || null,
    networkSri: passport.networkSri || null,
    attestation: {
      status: attestationStatus(passport),
      publisher: a.publisher?.name || null,
      keyFingerprint: a.keyFingerprint || null,
      issuedAt: a.issuedAt || null,
      origins: Array.isArray(a.origins) ? [...a.origins] : [],
    },
    score: `${passport.score}/100`,
    scoreValue: passport.score,
    tier: passport.tier,
    tierLabel: passport.tierLabel || passport.tier,
    checks: (passport.checks || []).map((c) => ({ id: c.id, label: c.label, status: c.status, points: c.points, weight: c.weight, detail: c.detail })),
    blockers: [...(passport.blockers || [])],
    permalink: probePermalink(target, home),
    badge: badgeUrl(passport),
  };
}

/** The report as file text: two-space JSON and a final newline. */
export function passportReportText(passport, home = PUBLIC_HOME) {
  return `${JSON.stringify(passportReport(passport, home), null, 2)}\n`;
}

/**
 * A site's address as a file-name part: the host, with the path's folders after it when
 * there are any, so two sites on one host get two names.
 */
export function siteSlug(address) {
  let label = "site";
  try {
    const url = new URL(address);
    label = `${url.host}${url.pathname}`;
  } catch {
    // Keep "site".
  }
  return label.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "site";
}

/** The report's file name: beacongrid-passport-<host and folders>.json. */
export function passportFilename(passport) {
  return `beacongrid-passport-${siteSlug(passport.base || passport.input)}.json`;
}
