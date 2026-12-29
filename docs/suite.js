// The 3-Origin Ecosystem Suite: BeaconGrid, Fieldcraft Optical and HarborQuote, each
// probed live, asked one shared read over its action bridge, and scored side by side. No
// DOM: page-ui.js runs and renders it, and the Node tests check it.
import { auditTarget, mdCode, mdScope, mdTable, mdText, mdUrl, redactDeep } from "./audit-export.js";
import { formatMs } from "./bridge-bench.js";
import { PRESETS } from "./compare.js";
import { PUBLIC_HOME, attestationStatus } from "./passport-share.js";
import { localPeerBase } from "./registry-core.js";
import { traceSummary } from "./wire-trace.js";

/** The suite's ?suite= value. */
export const SUITE_ID = "3origin";
export const SUITE_TYPE = "beacongrid/suite-audit/v1";
export const SUITE_FILENAME = "beacongrid-suite-audit-3origin.md";
export const SUITE_STATUS = Object.freeze({ verified: "Verified", review: "Review", failed: "Failed" });
/** The passport tiers the scorecard names. The single-site audit's "Verified" tier is not used here. */
const TIER_KEY = {
  Attested: "80 points or more, with a valid ECDSA P-256 publisher self-attestation that covers the manifest and network file and names the probed origin.",
  Conformant: "60 points or more, without an attestation that qualifies as Attested.",
  Partial: "Under 60 points.",
  Tampered: "The publisher attestation fails: a signed file changed or the signature is invalid. 20 points at most.",
  "CORS-blocked or Unreachable": "The manifest could not be read: 0 points.",
};

/**
 * The suite's three sites, as this page reaches them. BeaconGrid is this page's own folder.
 * Fieldcraft Optical comes from partner-config.js on the hosted site, and sits beside a
 * local page. HarborQuote has no copy in this repository, so it is always its hosted peer.
 *
 * :param href: This page's address.
 * :return: [{id, name, url}]
 */
export function suiteTargets(href = globalThis.location?.href) {
  return [
    { id: "beacongrid", name: "BeaconGrid", url: /^https?:/.test(href || "") ? new URL("./", href).href : PUBLIC_HOME },
    { id: "fieldcraft", name: "Fieldcraft Optical", url: localPeerBase(href) },
    { id: "harborquote", name: "HarborQuote", url: PRESETS.find((preset) => preset.id === "harborquote").url },
  ];
}

const originOf = (url) => { try { return new URL(url).origin; } catch { return String(url); } };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * One site's scorecard row. "failed" means it could not be read, its attestation fails or
 * its bridge did not answer. "review" means it answered but falls short of "verified":
 * Attested on this origin, a live read answered, and no write shared with another origin.
 *
 * :param target: One of suiteTargets.
 * :param passport: Its passport from probeSite, or null.
 * :param trace: The wire trace of the live read, or null when there was no read to call.
 * :param error: Why the probe or the call threw, or null.
 */
export function suiteRow(target, passport, trace = null, error = null, continuity = null) {
  const bridge = passport?.bridge;
  const actions = bridge?.status === "connected" ? bridge.actions : [];
  const reads = actions.filter((a) => a.effect === "read").map((a) => a.name);
  const changes = actions.filter((a) => a.effect !== "read").map(({ name, effect }) => ({ name, effect }));
  const attestation = passport?.attestation || {};
  const attested = passport ? attestationStatus(passport) : "unchecked";
  const call = trace?.calls[0] || null;
  const failures = [];
  const shortfalls = [];
  if (!passport?.ok) failures.push(error || passport?.reason || "The site could not be probed.");
  else {
    if (passport.tier === "tampered") failures.push("The publisher attestation fails.");
    if (continuity?.blocks) failures.push(`${continuity.label}: ${continuity.detail}`);
    if (bridge?.status === "unavailable") failures.push(`The action bridge did not answer: ${bridge.reason}`);
    if (reads.length && call?.status !== "ok") {
      const why = error || call?.error || trace?.error;
      failures.push(`The live read ${call?.action || reads[0]} got ${call?.status === "refused" ? "a refusal" : "no answer"}${why ? `: ${why}` : "."}`);
    }
    if (attested === "origin-mismatch") shortfalls.push(`The attestation names ${attestation.origins.join(", ") || "no origin"}, not ${passport.origin}.`);
    else if (attestation.omitted?.length) shortfalls.push(`The attestation does not cover ${attestation.omitted.join(" or ")}.`);
    else if (attested !== "verified" && passport.tier !== "tampered") shortfalls.push(`Publisher attestation: ${attested}.`);
    if (changes.length && passport.origin !== passport.callerOrigin) shortfalls.push(`Shares ${changes.map((c) => c.name).join(", ")} with this origin.`);
    if (!reads.length && bridge?.status !== "unavailable") shortfalls.push(bridge?.status === "connected" ? "Its bridge shares no read with this origin." : "No action bridge answered a read.");
    if (!shortfalls.length && !failures.length && passport.tier !== "attested") shortfalls.push(`Score ${passport.score}/100 is under 80.`);
  }
  const url = passport?.base || target.url;
  return {
    id: target.id,
    name: target.name,
    url,
    origin: originOf(url),
    score: passport?.score ?? null,
    tier: passport?.tier ?? null,
    tierLabel: passport?.tierLabel ?? null,
    attestation: {
      status: attested,
      publisher: attestation.publisher?.name || null,
      keyFingerprint: attestation.keyFingerprint || null,
      files: attestation.subjects?.length || 0,
      matching: attestation.subjects?.filter((s) => s.status === "match").length || 0,
    },
    reads,
    changes,
    call: call ? { action: call.action, params: call.params, roundTripMs: call.roundTripMs, status: call.status } : null,
    continuity: continuity ? { status: continuity.status, label: continuity.label, detail: continuity.detail, blocks: Boolean(continuity.blocks) } : null,
    status: failures.length ? "failed" : shortfalls.length ? "review" : "verified",
    reason: [...failures, ...shortfalls].join(" ") || "Attested on its own origin, live read answered, no writes shared.",
  };
}

/** The scorecard's totals and one-sentence verdict. */
export function suiteSummary(rows) {
  const count = (test) => rows.filter(test).length;
  const totals = {
    sites: rows.length,
    origins: new Set(rows.map((row) => row.origin)).size,
    verified: count((row) => row.status === "verified"),
    review: count((row) => row.status === "review"),
    failed: count((row) => row.status === "failed"),
    attestationsVerified: count((row) => row.attestation.status === "verified"),
    readsAnswered: count((row) => row.call?.status === "ok"),
    sharedReads: rows.reduce((n, row) => n + row.reads.length, 0),
    sharedChanges: rows.reduce((n, row) => n + row.changes.length, 0),
  };
  const verdict = `${totals.verified} of ${plural(totals.sites, "site")} verified across ${plural(totals.origins, "origin")}: ${plural(totals.attestationsVerified, "ECDSA P-256 attestation")} ${totals.attestationsVerified === 1 ? "verifies" : "verify"} and ${plural(totals.readsAnswered, "live read")} answered.`;
  return { ...totals, verdict };
}

/**
 * Probe each target, call its first shared read over the bridge, and score it. The sites run
 * in parallel, and each result is reported as it arrives.
 *
 * :param targets: From suiteTargets.
 * :param options: {probe(url): a passport or null; call(bridgeUrl, read): the call's wire
 *   trace; onResult(result, index)}.
 * :return: [{target, passport, trace, row}] in the targets' order.
 */
export function runSuite(targets, { probe, call, continuity = null, onResult = () => {} }) {
  return Promise.all(targets.map(async (target, index) => {
    let passport = null;
    let trace = null;
    let error = null;
    try {
      passport = await probe(target.url);
      const read = passport?.bridge?.status === "connected" ? passport.bridge.actions.find((a) => a.effect === "read") : null;
      if (read) trace = await call(passport.bridge.url, read);
    } catch (failure) {
      error = String(failure?.message || failure);
    }
    const cont = passport && continuity ? continuity(passport) : null;
    const result = { target, passport, trace, continuity: cont, row: suiteRow(target, passport, trace, error, cont) };
    onResult(result, index);
    return result;
  }));
}

/**
 * The suite as one redacted record.
 *
 * :param options: {results: from runSuite; declared: each passport's readDeclaredScope
 *   answer; home: BeaconGrid's address for the permalink}.
 */
export function suiteReport({ results, declared = [], home = PUBLIC_HOME }) {
  const link = new URL(home);
  link.search = `?suite=${SUITE_ID}`;
  link.hash = "";
  return redactDeep({
    type: SUITE_TYPE,
    generator: "BeaconGrid",
    probedAt: results.map((r) => r.passport?.probedAt).filter(Boolean).sort().at(-1) || null,
    probedFrom: results.find((r) => r.passport)?.passport.callerOrigin || null,
    summary: suiteSummary(results.map((r) => r.row)),
    sites: results.map((r, i) => ({
      ...r.row,
      audit: r.passport ? auditTarget(r.passport, declared[i], null, home, r.continuity ?? null) : null,
      wire: r.trace ? traceSummary(r.trace) : null,
    })),
    permalink: link.href,
    tierKey: TIER_KEY,
  });
}

const actionCells = (site) => [...site.reads.map(mdCode), ...site.changes.map((c) => `${mdCode(c.name)} (${mdText(c.effect)})`)].join(", ") || "none";

function wireCells(site) {
  const w = site.wire;
  if (!w) return [mdCode(site.origin), "—", "—", "no live call", "—", "—", "—"];
  return [mdCode(w.callerOrigin), mdCode(w.targetOrigin), w.crossOrigin ? "yes" : "no (same origin)", w.actions.map(mdCode).join(", ") || "none", mdCode(JSON.stringify(w.params)), w.roundTripMs.map((ms) => (ms === null ? "—" : formatMs(ms))).join(", ") || "—", mdText(w.status)];
}

function siteDetail(site) {
  const t = site.audit;
  if (!t) return mdText(site.reason);
  const short = t.checks.filter((c) => c.points < c.maxPoints);
  return mdTable(["Field", "Value"], [
    ["URL", mdUrl(t.url)],
    ["Manifest SHA-256 pin", t.manifestSha256 ? mdCode(t.manifestSha256) : "not read"],
    ["Publisher key SHA-256 (ECDSA P-256)", t.attestation.publisherKeySha256 ? mdCode(t.attestation.publisherKeySha256) : "none"],
    ...(t.keyContinuity ? [["Key continuity (TOFU)", t.keyContinuity.blocker ? `**${mdText(t.keyContinuity.verdict)}**` : mdText(t.keyContinuity.verdict)]] : []),
    ["Attested files", `${t.attestation.attestedFiles} (${t.attestation.matchingFiles} match)`],
    ["callerOrigins scope", `${mdScope(t.bridge.callerOrigins.scope)}. ${mdScope(t.bridge.callerOrigins.detail)}`],
    ["Checks below full marks", short.length ? short.map((c) => `${mdText(c.label)} (${c.points}/${c.maxPoints}): ${mdText(c.detail)}`).join(" ") : `none of ${t.checks.length}`],
    ["Blockers", t.blockers.length ? t.blockers.map(mdText).join(" ") : "none"],
  ]);
}

/** The suite record as Markdown file text. Everything from a probed site is escaped. */
export function suiteMarkdown(report) {
  const { sites, summary } = report;
  const name = (site) => mdText(site.audit?.name || site.name);
  const out = [
    `# BeaconGrid 3-Origin Ecosystem Audit: ${sites.map(name).join(", ")}`,
    `Probed live from ${mdText(report.probedFrom || "an unnamed origin")}. Latest probe: ${mdText(report.probedAt || "none")} (UTC).`,
    `**Verdict:** ${mdText(summary.verdict)}`,
    "## Scorecard",
    mdTable(["Origin", "Site", "Trust score", "ECDSA P-256 attestation", "Shared bridge actions", "Status"], sites.map((s) => [
      mdCode(s.origin),
      name(s),
      s.score === null ? "not scored" : `**${s.score}/100** ${mdText(s.tierLabel)}`,
      `${mdText(s.attestation.status)}${s.attestation.publisher ? ` (${mdText(s.attestation.publisher)})` : ""}`,
      actionCells(s),
      `**${SUITE_STATUS[s.status]}**: ${mdText(s.reason)}`,
    ])),
    "## Live bridge calls (postMessage)",
    mdTable(["Caller origin", "Target origin", "Cross-origin", "Action", "params", "roundTripMs", "Status"], sites.map(wireCells)),
    "## Per-origin detail",
    ...sites.flatMap((site, i) => [`### ${i + 1}. ${name(site)}`, siteDetail(site)]),
    "## Reading this report",
    [
      "- **Verified:** Attested on its own origin, its bridge answered a live read, and no write is shared with another origin.",
      "- **Review:** read and scored, with something from Verified missing.",
      "- **Failed:** the site could not be read, its attestation fails, or its bridge did not answer the live read.",
      ...Object.entries(report.tierKey).map(([tier, meaning]) => `- **${tier}:** ${meaning}`),
      "- Files were read without credentials. Latency depends on the auditor's network.",
      "- A Trust Passport checks published files and shared actions. It cannot tell whether an agent's instructions are honest.",
    ].join("\n"),
    `Generated by BeaconGrid (\`${report.type}\`). Re-run live: ${mdUrl(report.permalink)}`,
  ];
  return `${out.join("\n\n")}\n`;
}
