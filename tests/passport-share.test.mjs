// Sharing a Trust Passport: ?probe= permalink validation, the README badge's Markdown and
// Shields.io escaping, and the shape of the exported JSON report.
import assert from "node:assert/strict";
import test from "node:test";
import { CHECKS, probeSite } from "../site/verifier.js";
import { PUBLIC_HOME, REPORT_TYPE, attestationStatus, badgeMarkdown, badgeUrl, encodeProbeValue, parseProbeParam, passportFilename, passportReport, passportReportText, probePermalink, shieldsText } from "../site/passport-share.js";
import { FIELDCRAFT, fakeFetch, fieldcraftBridge } from "./helpers.mjs";

const probe = (url, fetch = fakeFetch()) => probeSite(url, { fetch, bridgeProbe: fieldcraftBridge, callerOrigin: "http://127.0.0.1:8082", now: () => new Date("2027-01-05T08:30:00.000Z") });

/** A hosted, fully attested passport, as a probe of the live Fieldcraft Optical gives. */
const attested = () => ({
  ok: true,
  input: "https://fieldcraft-optical.pages.dev/",
  base: "https://fieldcraft-optical.pages.dev/",
  origin: "https://fieldcraft-optical.pages.dev",
  callerOrigin: "https://keyrook-labs.github.io",
  probedAt: "2027-01-05T08:30:00.000Z",
  manifestSha256: "a".repeat(64),
  score: 100,
  tier: "attested",
  tierLabel: "Attested",
  blockers: [],
  attestation: { present: true, ok: true, originBound: true, keyFingerprint: "sha256:abc", publisher: { name: "Fieldcraft Optical" }, issuedAt: "2027-01-01T00:00:00.000Z", origins: ["https://fieldcraft-optical.pages.dev"] },
  checks: CHECKS.map((c) => ({ id: c.id, label: c.label, weight: c.weight, status: "pass", points: c.weight, detail: "ok" })),
});

test("?probe= accepts https:// URLs and http:// on loopback only", () => {
  assert.deepEqual(parseProbeParam("https://fieldcraft-optical.pages.dev/"), { ok: true, url: "https://fieldcraft-optical.pages.dev/" });
  assert.deepEqual(parseProbeParam("  https://keyrook-labs.github.io/portdesk/#top "), { ok: true, url: "https://keyrook-labs.github.io/portdesk/" });
  assert.equal(parseProbeParam("http://localhost:8083/").ok, true);
  assert.equal(parseProbeParam("http://127.0.0.1:8082/agent-manifest.json").ok, true);
});

test("?probe= refuses javascript:, data:, other schemes, plain http, credentials and junk", () => {
  for (const value of [
    "javascript:alert(1)",
    "JavaScript:alert(document.cookie)",
    " javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "data:application/json,{}",
    "file:///etc/passwd",
    "ftp://example.org/",
    "blob:https://example.org/x",
    "http://example.org/",
    "https://user:pw@example.org/",
    "example.org",
    "//example.org/",
    "",
    null,
    `https://example.org/${"a".repeat(300)}`,
  ]) {
    const result = parseProbeParam(value);
    assert.equal(result.ok, false, `refuses ${String(value).slice(0, 40)}`);
    assert.equal(typeof result.reason, "string");
    assert.equal(result.url, undefined);
  }
});

test("the permalink keeps : and / readable and encodes what would break a Markdown link", () => {
  assert.equal(probePermalink("https://fieldcraft-optical.pages.dev/"), `${PUBLIC_HOME}?probe=https://fieldcraft-optical.pages.dev/`);
  assert.equal(probePermalink("https://a.example/x/", "https://keyrook-labs.github.io/beacongrid/?tab=ledger#ledger"), "https://keyrook-labs.github.io/beacongrid/?probe=https://a.example/x/");
  const odd = encodeProbeValue("https://a.example/p(1)?q=a&b=c d#x");
  assert.doesNotMatch(odd, /[()&# ]/);
  assert.equal(decodeURIComponent(odd), "https://a.example/p(1)?q=a&b=c d#x");
  const round = new URL(probePermalink("https://a.example/p(1)?q=a&b=c")).searchParams.get("probe");
  assert.equal(round, "https://a.example/p(1)?q=a&b=c");
});

test("the README badge is a Shields.io image linked to the permalink", () => {
  assert.equal(badgeMarkdown(attested()), "[![BeaconGrid Trust](https://img.shields.io/badge/BeaconGrid-100%2F100%20Attested-10b981?style=flat-square)](https://keyrook-labs.github.io/beacongrid/?probe=https://fieldcraft-optical.pages.dev/)");
  assert.equal(shieldsText("CORS-blocked_x"), "CORS--blocked__x");
  const fair = { ...attested(), score: 62, tier: "conformant", tierLabel: "Conformant" };
  assert.equal(badgeUrl(fair), "https://img.shields.io/badge/BeaconGrid-62%2F100%20Conformant-f59e0b?style=flat-square");
  const tampered = { ...attested(), score: 20, tier: "tampered", tierLabel: "Tampered" };
  assert.match(badgeUrl(tampered), /-ef4444\?style=flat-square$/);
  const blocked = { ok: false, input: "https://b.example/", base: "https://b.example/", score: 0, tier: "cors-blocked", tierLabel: "CORS-blocked" };
  assert.match(badgeMarkdown(blocked), /BeaconGrid-0%2F100%20CORS--blocked-ef4444/);
});

test("the passport report has a fixed shape: origin, UTC time, digest, attestation, X/100, all 11 checks", () => {
  const report = passportReport(attested());
  assert.deepEqual(Object.keys(report), ["type", "generator", "origin", "base", "networkUrl", "brand", "probedAt", "probedFrom", "manifestSha256", "networkSha256", "manifestSri", "networkSri", "attestation", "score", "scoreValue", "tier", "tierLabel", "checks", "blockers", "permalink", "badge"]);
  assert.equal(report.type, REPORT_TYPE);
  assert.equal(report.origin, "https://fieldcraft-optical.pages.dev");
  assert.equal(report.probedAt, "2027-01-05T08:30:00.000Z");
  assert.equal(report.manifestSha256, "a".repeat(64));
  assert.deepEqual(report.attestation, { status: "verified", publisher: "Fieldcraft Optical", keyFingerprint: "sha256:abc", issuedAt: "2027-01-01T00:00:00.000Z", origins: ["https://fieldcraft-optical.pages.dev"] });
  assert.equal(report.score, "100/100");
  assert.equal(report.checks.length, 11);
  assert.deepEqual(report.checks.map((c) => c.id), CHECKS.map((c) => c.id));
  assert.deepEqual(Object.keys(report.checks[0]), ["id", "label", "status", "points", "weight", "detail"]);
  assert.equal(report.permalink, "https://keyrook-labs.github.io/beacongrid/?probe=https://fieldcraft-optical.pages.dev/");
  assert.equal(passportReportText(attested()), passportReportText(attested()), "the same passport gives the same bytes");
  assert.ok(passportReportText(attested()).endsWith("}\n"));
  assert.equal(passportFilename(attested()), "beacongrid-passport-fieldcraft-optical.pages.dev.json");
  assert.equal(passportFilename({ base: "https://keyrook-labs.github.io/portdesk/" }), "beacongrid-passport-keyrook-labs.github.io-portdesk.json");
  assert.equal(passportFilename({ base: "http://localhost:8083/" }), "beacongrid-passport-localhost-8083.json");
});

test("a real probe's report matches its passport, and attestation states are named", async () => {
  const p = await probe(FIELDCRAFT);
  const report = JSON.parse(passportReportText(p, "http://127.0.0.1:8082/"));
  assert.equal(report.score, `${p.score}/100`);
  assert.equal(report.manifestSha256, p.manifestSha256);
  assert.deepEqual([report.manifestSri, report.networkSri], [p.manifestSri, p.networkSri]);
  assert.equal(report.attestation.status, "verified");
  assert.equal(report.probedAt, "2027-01-05T08:30:00.000Z");
  assert.equal(report.permalink, "http://127.0.0.1:8082/?probe=http://localhost:8083/");
  assert.deepEqual(report.checks.map((c) => [c.id, c.points]), p.checks.map((c) => [c.id, c.points]));
  assert.equal(attestationStatus({ attestation: { present: false } }), "absent");
  assert.equal(attestationStatus({ attestation: { present: true }, tampered: true }), "tampered");
  assert.equal(attestationStatus({ attestation: { present: true, originBound: false }, checks: [{ id: "attestation", status: "partial" }] }), "origin-mismatch");
  assert.equal(attestationStatus({}), "unchecked");
});
