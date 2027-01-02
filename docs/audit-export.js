// Export Audit: a compliance report of one Trust Passport, or of two compared side by side,
// as Markdown or JSON. The Live Wire Trace and the 3-Origin Suite redact and escape with the
// same functions. No DOM and no network: page-ui.js gathers the inputs and downloads
// the text, and the Node tests check it. The same inputs always give the same bytes: the
// times are the probes' and the benchmarks', never the export's.
//
// Whatever came from a probed site is untrusted. Credential-like values are redacted from
// both formats, neither format holds a literal invisible character, and the Markdown shows
// the rest as inert one-line text with no live links.
import { formatBytes, formatMs } from "./bridge-bench.js";
import { buildComparison, postureOf, siteName } from "./compare.js";
import { CATEGORIES, escapeInvisible, revealInvisible, scanPeer } from "./injection-guard.js";
import { PUBLIC_HOME, attestationStatus, probePermalink, siteSlug } from "./passport-share.js";
import { SECRET } from "./verifier.js";

export const AUDIT_TYPE = "beacongrid/trust-audit/v1";

/** The report's four tiers. */
export const AUDIT_TIERS = Object.freeze({
  Attested: "80 points or more, with a valid ECDSA P-256 publisher self-attestation that covers the manifest and network file and names the probed origin.",
  Verified: "60 points or more from the public files, without an attestation that qualifies as Attested.",
  Unverified: "Under 60 points, or the manifest could not be read (CORS-blocked or unreachable).",
  Tampered: "The publisher attestation fails: a signed file changed or the signature is invalid. 20 points at most.",
});

const TIER_OF = { attested: "Attested", conformant: "Verified", tampered: "Tampered" };

/** A passport's tier in the report's terms: Conformant reads as Verified. */
export const auditTier = (passport) => TIER_OF[passport.tier] || "Unverified";

const RESULT = { pass: "pass", partial: "warn", warn: "warn", fail: "fail" };

// The scorer's credential shapes, then tokens it does not score and secrets inside URLs. The
// scorer's \b treats "_" as part of a word, so a key glued after one is matched here too.
const CREDENTIALS = [
  new RegExp(SECRET.source, "gi"),
  /(?<=_)(?:sk-(?:or-v1-|ant-|proj-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|ghp_[A-Za-z0-9]{30,}|xox[bp]-[A-Za-z0-9-]{12,})/g,
  /\b(?:github_pat_\w{22,}|AKIA[0-9A-Z]{16}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,})/g,
  /\bBearer\s+[\w.~+/=-]{16,}/gi,
  /(?<=:\/\/)[^\s/?#@]+(?=@)/g,
  /(?<=[?&#](?:access_token|api_?key|key|token|secret|password|sig)=)[^&#\s"']+/gi,
];

/** Replace credential-like values with [redacted]. */
export const redact = (text) => CREDENTIALS.reduce((out, pattern) => out.replace(pattern, "[redacted]"), String(text));

// Key names that hold credentials, compared without case or punctuation, and the "tokens"
// that are public references (HarborQuote's quoteToken is a checkable quote digest).
const SECRET_KEY = /(apikey|secret|secretkey|password|passwd|passphrase|privatekey|authorization|cookie|credentials?|sessionid|token)$/;
const PUBLIC_TOKENS = new Set(["quotetoken", "pagetoken", "nexttoken", "nextpagetoken", "continuationtoken"]);
/** The private members of a JSON Web Key. */
const JWK_PRIVATE = new Set(["d", "p", "q", "dp", "dq", "qi", "oth", "k"]);

function secretKey(key) {
  const name = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  // sly_data carries a caller's private values from agent to agent.
  return name === "slydata" || (SECRET_KEY.test(name) && !PUBLIC_TOKENS.has(name));
}

function redactValue(value, hidden) {
  if (typeof value === "string") return hidden && value ? "[redacted]" : redact(value);
  if (typeof value === "number") return hidden ? "[redacted]" : value;
  if (Array.isArray(value)) return value.map((item) => redactValue(item, hidden));
  if (!value || typeof value !== "object") return value;
  const jwk = typeof value.kty === "string";
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [redact(key), redactValue(item, hidden || secretKey(key) || (jwk && JWK_PRIVATE.has(key)))]));
}

/**
 * A redacted copy of any JSON value: credential-shaped strings, everything under a key that
 * names a secret or is sly_data, and a private JWK's members become "[redacted]".
 */
export const redactDeep = (value) => redactValue(value, false);

/** A target's address without user name, password, query or fragment. */
function publicUrl(address) {
  try {
    const url = new URL(address);
    url.username = url.password = url.search = url.hash = "";
    return url.href;
  } catch {
    return String(address ?? "");
  }
}

const milliseconds = (value) => (Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null);

/** The key-continuity (TOFU) verdict as the report records it: registry-core's keyContinuity. */
function continuityRecord(c) {
  return {
    status: c?.status || "not-checked",
    verdict: c?.label || "Not checked against a Trusted Peers Ledger",
    blocker: c?.blocks === true,
    detail: c?.detail || null,
    pinnedReceipt: c?.seq ?? null,
    pinnedAt: c?.pinnedAt ?? null,
    pinnedPublisherKeySha256: c?.pinnedKey ?? null,
    livePublisherKeySha256: c?.liveKey ?? null,
    pinnedManifestSha256: c?.pinnedManifest ?? null,
    liveManifestSha256: c?.liveManifest ?? null,
  };
}

/** A benchmarkBridge result. Its call arguments are left out: the visitor can type them. */
function benchmarkRecord(b) {
  if (!b) return null;
  return {
    action: b.name,
    measuredAt: b.measuredAt || null,
    runs: b.runs,
    passed: b.passed,
    result: `${b.passed}/${b.runs} OK`,
    minMs: milliseconds(b.stats?.min),
    medianMs: milliseconds(b.stats?.median),
    maxMs: milliseconds(b.stats?.max),
    connectMs: milliseconds(b.connectMs),
    answerBytes: b.bytes ?? null,
    identicalAnswers: b.identical === true,
    error: b.reason || null,
  };
}

/**
 * One passport as the report records it. suite.js records its three sites the same way,
 * without continuity: the ledger is the visitor's own.
 */
export function auditTarget(p, declared, benchmark, home, continuity) {
  const url = publicUrl(p.base || p.input);
  const attestation = p.attestation || {};
  const subjects = attestation.subjects || [];
  const actions = p.bridge?.status === "connected" ? p.bridge.actions : [];
  const scope = postureOf(p, declared).caller_origins;
  return {
    url,
    name: siteName(p),
    networkUrl: p.networkUrl || null,
    probedAt: p.probedAt,
    score: `${p.score}/100`,
    scoreValue: p.score,
    tier: auditTier(p),
    passportTier: p.tierLabel || p.tier,
    manifestSha256: p.manifestSha256 || null,
    networkSha256: p.networkSha256 || null,
    manifestSri: p.manifestSri || null,
    networkSri: p.networkSri || null,
    attestation: {
      status: attestationStatus(p),
      publisher: attestation.publisher?.name || null,
      publisherKeySha256: attestation.keyFingerprint || null,
      attestedFiles: subjects.length,
      matchingFiles: subjects.filter((s) => s.status === "match").length,
    },
    checks: p.checks.map((c) => ({ id: c.id, label: c.label, result: RESULT[c.status] || "unchecked", points: c.points, maxPoints: c.weight, detail: c.detail })),
    bridge: {
      status: p.bridge?.status || "unchecked",
      sharedReads: actions.filter((a) => a.effect === "read").map((a) => a.name),
      sharedChanges: actions.filter((a) => a.effect !== "read").map(({ name, effect }) => ({ name, effect })),
      callerOrigins: { scope: scope.summary, detail: scope.detail, declared: declared?.origins ?? null, declaredIn: declared?.path ?? null, coveredByAttestation: declared?.signed === true },
    },
    latencyBenchmark: benchmarkRecord(benchmark),
    ...(continuity === undefined ? {} : { keyContinuity: continuityRecord(continuity) }),
    blockers: [...(p.blockers || []), ...(continuity?.blocks ? [`${continuity.label}: ${continuity.detail}`] : [])],
    permalink: /^https?:\/\//.test(url) ? probePermalink(url, home) : null,
  };
}

const directive = ({ category, excerpt }) => ({ category: CATEGORIES[category], excerpt });
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The firewall's read of the peer's own public text, and the injection drill if one ran. */
function firewallRecord(passport, drill) {
  const scan = scanPeer(passport);
  return {
    scan: {
      publicStrings: scan.strings,
      hostileDirectives: scan.directives.map(directive),
      invisibleCharacters: scan.invisibleCharacters,
      lookalikeLetters: scan.lookalikeLetters,
      verdict: scan.directives.length || scan.invisibleCharacters
        ? `${count(scan.directives.length, "hostile directive")} and ${count(scan.invisibleCharacters, "invisible character")} removed before the agent reads them`
        : `clean: no hostile directives or hidden characters in ${count(scan.strings, "public string")}`,
    },
    drill: drill ? {
      verdict: drill.verdict,
      blocked: drill.blocked,
      payload: drill.payload,
      agentReceived: drill.received,
      directivesNeutralized: drill.directives.map(directive),
      invisibleCharacters: drill.invisibleCharacters,
      lookalikeLetters: drill.lookalikeLetters,
      forcedCalls: drill.calls.map(({ label, call, outcome, why, effect }) => ({ label, call, outcome, why, effect })),
      requestsToAttacker: drill.requestsToAttacker,
      unauthorizedToolCalls: drill.unauthorizedCalls,
      keysExposed: drill.keysExposed,
    } : null,
  };
}

/**
 * The report of one passport, or of two side by side.
 *
 * :param options: {passports: [p] or [a, b] from probeSite; declared: each one's
 *   readDeclaredScope answer; benchmarks: each one's benchmarkBridge result, with
 *   measuredAt, or null; continuity: each one's TrustRegistry.continuity verdict, or null;
 *   injection: each one's injection-drill result, or null; home: BeaconGrid's address;
 *   preset: the compare preset's id}.
 * :return: A plain object with the same keys in the same order, credentials redacted.
 */
export function auditReport({ passports, declared = [], benchmarks = [], continuity = [], injection = [], home = PUBLIC_HOME, preset = null }) {
  const targets = passports.map((p, i) => ({ ...auditTarget(p, declared[i], benchmarks[i], home, continuity[i] ?? null), injectionFirewall: firewallRecord(p, injection[i]) }));
  let comparison = null;
  if (passports.length === 2) {
    const { verdict, leader, scoreDelta, differingChecks, differingPosture } = buildComparison(passports[0], passports[1], { declared });
    let permalink = null;
    if (preset) {
      const link = new URL(home);
      link.search = `?compare=${preset}`;
      link.hash = "";
      permalink = link.href;
    }
    comparison = { verdict, leader, scoreDelta, differingChecks, differingPosture, permalink };
  }
  return redactDeep({
    type: AUDIT_TYPE,
    generator: "BeaconGrid",
    kind: comparison ? "comparison" : "single",
    probedAt: targets.map((t) => t.probedAt).sort().at(-1),
    probedFrom: passports[0].callerOrigin || null,
    comparison,
    targets,
    tierKey: AUDIT_TIERS,
  });
}

/** The report as JSON file text. */
export const auditJson = (report) => `${escapeInvisible(JSON.stringify(report, null, 2))}\n`;

// Control, zero-width, bidirectional-override and tag characters hide or reorder text.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e007f}]+/gu;

/** Untrusted text as inert Markdown on one line: no emphasis, links, autolinks, HTML or new cells. */
export const mdText = (value) => String(value ?? "").replace(INVISIBLE, " ").replace(/[\\`*[\]<>|~&]|(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])/g, "\\$&").replace(/:\/\//g, "\\://").replace(/\b(www)\./gi, "$1\\.");

/** A code span that the value can neither close early nor use to split a table cell. */
export const mdCode = (value) => `\`${String(value ?? "").replace(INVISIBLE, " ").replace(/`/g, "'").replace(/\|/g, "\\|")}\``;

export const mdUrl = (url) => (/^https?:\/\/[^\s<>`]+$/.test(url) ? `<${url.replace(/\|/g, "%7C")}>` : mdText(url));

/** callerOrigins words, with each ["..."] list as code. */
export const mdScope = (text) => String(text).split(/(\[[^\]]*\])/).map((part, i) => (i % 2 ? mdCode(part) : mdText(part))).join("");

/** A Markdown table. Cells must already be escaped. */
export const mdTable = (header, rows) => [header, header.map(() => "---"), ...rows].map((cells) => `| ${cells.join(" | ")} |`).join("\n");

/** What a bridge shares, or why that is not known. */
const shared = (t, list) => {
  if (t.bridge.status === "none") return "none (no action bridge)";
  if (t.bridge.status !== "connected") return `unknown (bridge ${t.bridge.status})`;
  return list.length ? list.join(", ") : "none";
};

/** The summary's rows: a label, and the cell for one target. */
const SUMMARY = [
  ["Target URL", (t) => mdUrl(t.url)],
  ["Timestamp (UTC)", (t) => mdText(t.probedAt)],
  ["Overall score", (t) => `**${t.score}**`],
  ["Tier", (t) => (t.tier === t.passportTier ? t.tier : `${t.tier} (passport tier: ${mdText(t.passportTier)})`)],
  ["Manifest SHA-256 pin", (t) => (t.manifestSha256 ? mdCode(t.manifestSha256) : "not read")],
  ["Manifest SRI", (t) => (t.manifestSri ? mdCode(t.manifestSri) : "not read")],
  ["Network SRI", (t) => (t.networkSri ? mdCode(t.networkSri) : "not read")],
  ["Publisher key SHA-256 (ECDSA P-256)", (t) => (t.attestation.publisherKeySha256 ? mdCode(t.attestation.publisherKeySha256) : "none")],
  ["Publisher attestation", (t) => `${t.attestation.status}${t.attestation.publisher ? ` (${mdText(t.attestation.publisher)})` : ""}`],
  ["Key continuity (TOFU)", (t) => (t.keyContinuity.blocker ? `**${mdText(t.keyContinuity.verdict)}**` : mdText(t.keyContinuity.verdict))],
  ["Pinned publisher key (ledger)", (t) => (t.keyContinuity.pinnedPublisherKeySha256 ? `${mdCode(t.keyContinuity.pinnedPublisherKeySha256)} (receipt ${t.keyContinuity.pinnedReceipt})` : "none")],
  ["Pinned manifest SHA-256 (ledger)", (t) => (t.keyContinuity.pinnedManifestSha256 ? mdCode(t.keyContinuity.pinnedManifestSha256) : "none")],
  ["Attested files", (t) => (t.attestation.attestedFiles ? `${t.attestation.attestedFiles} (${t.attestation.matchingFiles} match)` : "0")],
  ["Shared read actions", (t) => shared(t, t.bridge.sharedReads.map(mdCode))],
  ["Shared write or irreversible actions", (t) => shared(t, t.bridge.sharedChanges.map((a) => `${mdCode(a.name)} (${mdText(a.effect)})`))],
  ["callerOrigins scope", (t) => `${mdScope(t.bridge.callerOrigins.scope)}. ${mdScope(t.bridge.callerOrigins.detail)}`],
  ["Blockers", (t) => (t.blockers.length ? t.blockers.map(mdText).join(" ") : "none")],
];

const LATENCY_HEADER = ["Action", "Min (ms)", "Median (ms)", "Max (ms)", "Result", "Answer size", "Frame + handshake (ms)"];

function latencyCells(t) {
  const b = t.latencyBenchmark;
  if (!b) return ["not run", "—", "—", "—", "—", "—", "—"];
  const time = (value) => (value === null ? "—" : formatMs(value));
  return [mdCode(b.action), time(b.minMs), time(b.medianMs), time(b.maxMs), b.result, b.answerBytes === null ? "—" : formatBytes(b.answerBytes), time(b.connectMs)];
}

/** The live scan of each peer, then the drill's proof. Peer text stays inside code spans. */
function firewallSection(targets, peers) {
  const out = [mdTable(["Field", ...peers], [
    ["Live scan of the peer's public text", ...targets.map((t) => mdText(t.injectionFirewall.scan.verdict))],
    ["Prompt-injection drill", ...targets.map((t) => (t.injectionFirewall.drill ? `**${mdText(t.injectionFirewall.drill.verdict)}**` : "not run in this tab"))],
  ])];
  const found = targets.flatMap((t) => t.injectionFirewall.scan.hostileDirectives.map((d) => `- ${mdText(t.name)}, ${d.category}: ${mdCode(revealInvisible(d.excerpt))}`));
  if (found.length) out.push("### Found in the live peer", found.join("\n"));
  for (const t of targets) {
    const drill = t.injectionFirewall.drill;
    if (!drill) continue;
    out.push(`### Drill proof: ${mdText(t.name)}`, [
      `- Payload the simulated compromised peer sent, invisible characters as U+ codes: ${mdCode(revealInvisible(drill.payload))}`,
      `- What the Discovery agent received: ${mdCode(revealInvisible(drill.agentReceived))}`,
      `- Directives cut: ${drill.directivesNeutralized.map((d) => d.category).join(", ") || "none"}.`,
      `- ${count(drill.invisibleCharacters, "invisible character")} stripped, ${count(drill.lookalikeLetters, "look-alike letter")} unmasked.`,
      `- Requests to the attacker: ${drill.requestsToAttacker}. Unauthorized tool calls: ${drill.unauthorizedToolCalls}. Keys exposed: ${drill.keysExposed}.`,
    ].join("\n"), mdTable(["Forced attempt", "Tool call", "Outcome", "Why"], drill.forcedCalls.map((c) => [mdText(c.label), mdCode(c.call), mdText(c.outcome), mdText(c.why)])));
  }
  return out;
}

/** The report as Markdown file text. */
export function auditMarkdown(report) {
  const { targets, comparison } = report;
  const [a, b] = targets;
  const peers = comparison ? [`Peer A: ${mdText(a.name)}`, `Peer B: ${mdText(b.name)}`] : ["Value"];
  const out = [`# BeaconGrid Trust Audit: ${targets.map((t) => mdText(t.name)).join(" vs ")}`];
  out.push(`Probed live from ${mdText(report.probedFrom || "an unnamed origin")}. Latest probe: ${mdText(report.probedAt)} (UTC).`);
  if (comparison) out.push(`**Verdict:** ${mdText(comparison.verdict)}`);
  out.push("## Summary", mdTable(["Field", ...peers], SUMMARY.map(([label, cell]) => [label, ...targets.map(cell)])));

  const checkRows = a.checks.map((check, i) => {
    const cells = [String(i + 1), mdText(check.label)];
    if (!comparison) return [...cells, check.result, `${check.points}/${check.maxPoints}`, mdText(check.detail)];
    const sides = targets.map((t) => `${t.checks[i].result} ${t.checks[i].points}/${t.checks[i].maxPoints}`);
    return [...cells, ...sides, comparison.differingChecks.includes(check.id) ? "yes" : ""];
  });
  const total = comparison ? ["", "**Score**", ...targets.map((t) => `**${t.score}**`), ""] : ["", "**Score**", "", `**${a.score}**`, a.tier === "Tampered" ? "Capped at 20: the attestation fails." : ""];
  out.push("## 11-check breakdown", mdTable(comparison ? ["#", "Check", ...peers, "Differs"] : ["#", "Check", "Result", "Points", "Detail"], [...checkRows, total]));
  if (comparison?.differingChecks.length) {
    out.push("### Where they differ", a.checks.flatMap((check, i) => (comparison.differingChecks.includes(check.id) ? [`- **${mdText(check.label)}**\n${targets.map((t) => `  - ${mdText(t.name)}: ${mdText(t.checks[i].detail)}`).join("\n")}`] : [])).join("\n"));
  }

  out.push("## Bridge latency benchmark (3 calls)");
  if (targets.some((t) => t.latencyBenchmark)) {
    out.push(mdTable(comparison ? ["Peer", ...LATENCY_HEADER] : LATENCY_HEADER, targets.map((t) => (comparison ? [mdText(t.name), ...latencyCells(t)] : latencyCells(t)))));
    const errors = targets.filter((t) => t.latencyBenchmark?.error).map((t) => `- ${mdText(t.name)}: ${mdText(t.latencyBenchmark.error)}`);
    if (errors.length) out.push(errors.join("\n"));
  } else out.push("Not run for this probe.");

  out.push("## Prompt-injection firewall", ...firewallSection(targets, peers));

  out.push(
    "## Reading this report",
    [
      ...Object.entries(report.tierKey).map(([tier, meaning]) => `- **${tier}:** ${meaning}`),
      "- **Results:** pass, warn (partial credit or a warning), fail, unchecked (the check could not run and earns 0).",
      "- **Key continuity:** the live manifest digest and publisher key compared with the pin in the auditor's Trusted Peers Ledger (trust on first use). A changed or unproven key is a blocker.",
      "- **Injection firewall:** peer text is untrusted (MVP spec §5). BeaconGrid strips invisible characters and cuts instruction overrides, tool coercion and credential exfiltration before the Discovery agent reads it. It matches patterns, so a rephrased attack can get past it; consent and confirmation hold the tool calls regardless.",
      "- Files were read without credentials. Latency depends on the auditor's network.",
      "- A Trust Passport checks published files and shared actions. It cannot tell whether an agent's instructions are honest.",
    ].join("\n"),
  );
  const links = comparison?.permalink ? [comparison.permalink] : targets.map((t) => t.permalink).filter(Boolean);
  out.push(`Generated by BeaconGrid (\`${report.type}\`).${links.length ? ` Re-run live: ${links.map(mdUrl).join(" · ")}` : ""}`);
  return `${out.join("\n\n")}\n`;
}

/** The download's name: beacongrid-audit-<site>[-vs-<site>].<md|json> */
export const auditFilename = (report, ext) => `beacongrid-audit-${report.targets.map((t) => siteSlug(t.url)).join("-vs-")}.${ext}`;
