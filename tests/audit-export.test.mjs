// Enterprise Trust Audit export (.md and .json) for single-peer and side-by-side comparisons.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { AUDIT_TYPE, auditFilename, auditJson, auditMarkdown, auditReport, auditTier, mdText, redact } from "../site/audit-export.js";
import { readDeclaredScope } from "../site/compare.js";
import { probeSite } from "../site/verifier.js";
import { BEACONGRID, FIELDCRAFT, ROOT, fakeFetch, fieldcraftBridge, readText } from "./helpers.mjs";

const CALLER = "http://127.0.0.1:8082";
const probe = (url, fetch = fakeFetch(), bridgeProbe = fieldcraftBridge) => probeSite(url, { fetch, bridgeProbe, callerOrigin: CALLER });

const sampleBenchmark = (name, min, median, max) => ({
  name,
  measuredAt: "2026-12-28T20:00:00.000Z",
  runs: 3,
  passed: 3,
  stats: { min, median, max },
  connectMs: 12.4,
  bytes: 2048,
  identical: true,
});

test("single-peer audit report builds deterministic JSON and Markdown with benchmark metrics", async () => {
  const passport = await probe(FIELDCRAFT);
  const declared = await readDeclaredScope(passport, fakeFetch());
  const bench = sampleBenchmark("list_calibration_services", 14.2, 18.7, 29.4);
  const report = auditReport({ passports: [passport], declared: [declared], benchmarks: [bench] });

  assert.equal(report.type, AUDIT_TYPE);
  assert.equal(report.kind, "single");
  assert.equal(report.targets.length, 1);
  assert.equal(report.targets[0].tier, "Attested");
  assert.equal(report.targets[0].checks.length, 11);
  assert.equal(report.targets[0].latencyBenchmark.result, "3/3 OK");
  assert.equal(report.targets[0].latencyBenchmark.medianMs, 18.7);
  assert.match(report.targets[0].manifestSha256, /^[0-9a-f]{64}$/);
  assert.match(report.targets[0].attestation.publisherKeySha256, /^sha256:[0-9a-f]{64}$/);

  const json = auditJson(report);
  assert.equal(json, auditJson(auditReport({ passports: [passport], declared: [declared], benchmarks: [bench] })), "deterministic bytes");
  assert.equal(JSON.parse(json).type, AUDIT_TYPE);
  const [target] = JSON.parse(json).targets;
  assert.deepEqual([target.manifestSri, target.networkSri], [passport.manifestSri, passport.networkSri]);

  const md = auditMarkdown(report);
  assert.ok(md.includes(passport.manifestSri) && md.includes(passport.networkSri));
  assert.match(md, /^# BeaconGrid Trust Audit: Fieldcraft Optical Bench/m);
  assert.match(md, /## 11-check breakdown/);
  assert.match(md, /## Bridge latency benchmark \(3 calls\)/);
  assert.match(md, /`list_calibration_services`/);
  assert.match(md, /3\/3 OK/);
  assert.equal(auditFilename(report, "md"), "beacongrid-audit-localhost-8083.md");
  assert.equal(auditFilename(report, "json"), "beacongrid-audit-localhost-8083.json");
});

test("comparison audit report captures side-by-side scores, 3-origin preset permalink, and without-benchmark fallback", async () => {
  const a = await probe(FIELDCRAFT);
  const b = await probe(BEACONGRID);
  const report = auditReport({
    passports: [a, b],
    home: "https://keyrook-labs.github.io/beacongrid/",
    preset: "harborquote",
  });
  assert.equal(report.kind, "comparison");
  assert.equal(report.comparison.permalink, "https://keyrook-labs.github.io/beacongrid/?compare=harborquote");
  const md = auditMarkdown(report);
  assert.match(md, /\*\*Verdict:\*\*/);
  assert.match(md, /Not run for this probe\./);
  assert.match(md, /\?compare=harborquote/);
  assert.equal(auditFilename(report, "md"), "beacongrid-audit-localhost-8083-vs-127.0.0.1-8082.md");
});

test("redaction strips credentials and mdText neutralizes untrusted Markdown injection", async () => {
  const dirty = "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature AKIAIOSFODNN7EXAMPLE https://user:pass@evil.example/?api_key=supersecret123";
  const cleaned = redact(dirty);
  assert.doesNotMatch(cleaned, /AKIAIOSFODNN7EXAMPLE/);
  assert.doesNotMatch(cleaned, /supersecret123/);
  assert.doesNotMatch(cleaned, /user:pass/);
  assert.match(cleaned, /\[redacted\]/);

  const hostile = "Evil | `code` <script> [link](https://x) \u202e\nnewline";
  const safe = mdText(hostile);
  assert.doesNotMatch(safe, /[\n\u202e]/);
  assert.match(safe, /\\\|/);
  assert.match(safe, /\\`/);
  assert.match(safe, /\\<script\\>/);

  // Tampered passport maps to Tampered tier and caps score at 20.
  const manifest = JSON.parse(await readText("demo-shop/agent-manifest.json"));
  manifest.brand = "Tampered | <img src=x>";
  const fetch = fakeFetch(
    { "https://tampered.example": path.join(ROOT, "demo-shop") },
    { override: { "https://tampered.example/agent-manifest.json": JSON.stringify(manifest) } },
  );
  const tampered = await probeSite("https://tampered.example/", { fetch, bridgeProbe: fieldcraftBridge, callerOrigin: CALLER });
  assert.equal(auditTier(tampered), "Tampered");
  const md = auditMarkdown(auditReport({ passports: [tampered] }));
  assert.match(md, /Capped at 20: the attestation fails\./);
  assert.doesNotMatch(md, /<img src=x>/);
});
