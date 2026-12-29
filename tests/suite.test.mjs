// The 3-Origin Ecosystem Suite (site/suite.js): the addresses on a local and a hosted page,
// each row's verdict, the totals, and the redacted Markdown export.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { readDeclaredScope } from "../site/compare.js";
import { SUITE_FILENAME, SUITE_ID, SUITE_TYPE, runSuite, suiteMarkdown, suiteReport, suiteRow, suiteSummary, suiteTargets } from "../site/suite.js";
import { browserBridgeCall, probeSite } from "../site/verifier.js";
import { createWireTrace, tracedClient } from "../site/wire-trace.js";
import { fakeBrowser } from "./fake-bridge.mjs";
import { ROOT, fakeFetch, fieldcraftBridge, readText } from "./helpers.mjs";

const CALLER = "http://127.0.0.1:8082";
const HARBOR = "https://harborquote-peer.pages.dev";

const read = (name) => ({ name, effect: "read", inputSchema: { type: "object", properties: {} } });
const catalogs = {
  "http://127.0.0.1:8082": [read("search_agent_directory"), read("get_registry_state")],
  "http://localhost:8083": [read("list_calibration_services"), read("estimate_turnaround")],
  [HARBOR]: [read("get_carrier_lanes"), read("quote_voyage")],
};
/** BeaconGrid and Fieldcraft as they are, plus Fieldcraft's files standing in for HarborQuote. */
const ecosystem = (override = {}) => fakeFetch(
  { "http://127.0.0.1:8082": path.join(ROOT, "site"), "http://localhost:8083": path.join(ROOT, "demo-shop"), [HARBOR]: path.join(ROOT, "demo-shop") },
  { override },
);

/** The page's probe and traced call, with the runtime's own client on a fake browser. */
function live(t, { fetch = ecosystem(), catalog = (origin) => catalogs[origin], value = () => ({ ok: true, rows: 3 }) } = {}) {
  fakeBrowser(t, { answer: (request, src) => ({ ok: true, value: request.type === "catalog" ? catalog(new URL(src).origin) : value(request, new URL(src).origin) }) });
  return {
    probe: (url) => probeSite(url, { fetch, callerOrigin: CALLER }),
    call: async (bridgeUrl, action) => {
      const trace = createWireTrace({ bridgeUrl, callerOrigin: CALLER });
      await browserBridgeCall(bridgeUrl, action.name, {}, { createClient: tracedClient(trace) });
      return trace;
    },
  };
}

test("on a local page the suite reaches BeaconGrid, the local Fieldcraft and the hosted HarborQuote", () => {
  const dev = suiteTargets("http://127.0.0.1:8082/?suite=3origin#verifier");
  assert.deepEqual(dev.map((t) => [t.id, t.name, t.url]), [
    ["beacongrid", "BeaconGrid", "http://127.0.0.1:8082/"],
    ["fieldcraft", "Fieldcraft Optical", "http://localhost:8083/"],
    ["harborquote", "HarborQuote", "https://harborquote-peer.pages.dev/"],
  ]);
  assert.equal(new Set(dev.map((t) => new URL(t.url).origin)).size, 3);
  assert.equal(suiteTargets("http://localhost:5000/bg/index.html?x=1")[1].url, "http://localhost:5000/bg/demo-shop/", "a plain static server: the copy beside the page");
  assert.equal(suiteTargets("file:///tmp/site/index.html")[0].url, "https://keyrook-labs.github.io/beacongrid/", "no web address: the public BeaconGrid");
  assert.equal(SUITE_ID, "3origin");
});

const hostedPartner = (await readText("docs/partner-config.js").catch(() => "")).match(/PARTNER_BASE\s*=\s*"([^"]+)"/)?.[1];

test("on the hosted build the suite reaches github.io, fieldcraft-optical.pages.dev and harborquote-peer.pages.dev", { skip: !hostedPartner && "docs/ was built without PARTNER_URL" }, async () => {
  const hosted = await import("../docs/suite.js");
  const targets = hosted.suiteTargets("https://keyrook-labs.github.io/beacongrid/?suite=3origin");
  assert.deepEqual(targets.map((t) => t.url), [
    "https://keyrook-labs.github.io/beacongrid/",
    "https://fieldcraft-optical.pages.dev/",
    "https://harborquote-peer.pages.dev/",
  ]);
  assert.equal(hosted.suiteTargets("http://127.0.0.1:18403/")[1].url, "https://fieldcraft-optical.pages.dev/", "partner-config.js decides, wherever docs/ is served");
});

test("a run probes all three, calls one shared read each, and scores them in order", async (t) => {
  const arrived = [];
  const targets = suiteTargets(`${CALLER}/`);
  const results = await runSuite(targets, { ...live(t), onResult: (result, i) => arrived.push([i, result.target.id]) });
  assert.deepEqual(results.map((r) => r.target.id), ["beacongrid", "fieldcraft", "harborquote"]);
  assert.deepEqual(arrived.sort(), [[0, "beacongrid"], [1, "fieldcraft"], [2, "harborquote"]]);
  const rows = results.map((r) => r.row);
  assert.deepEqual(rows.map((r) => [r.origin, r.score, r.tier, r.status]), [
    [CALLER, 98, "attested", "verified"],
    ["http://localhost:8083", 98, "attested", "verified"],
    [HARBOR, 95, "conformant", "review"],
  ]);
  assert.deepEqual(rows.map((r) => r.call.action), ["search_agent_directory", "list_calibration_services", "get_carrier_lanes"]);
  assert.ok(rows.every((r) => r.call.status === "ok" && r.call.roundTripMs >= 0));
  assert.deepEqual(rows[1].reads, ["list_calibration_services", "estimate_turnaround"]);
  assert.deepEqual([rows[1].attestation.status, rows[1].attestation.files, rows[1].attestation.matching], ["verified", 7, 7]);
  assert.equal(rows[2].reason, `The attestation names http://localhost:8083, http://127.0.0.1:8083, not ${HARBOR}.`);
  assert.deepEqual(results.map((r) => [r.trace.targetOrigin, r.trace.originSeen, r.trace.callerOrigin === r.trace.targetOrigin]), [
    [CALLER, true, true],
    ["http://localhost:8083", true, false],
    [HARBOR, true, false],
  ]);

  const summary = suiteSummary(rows);
  assert.deepEqual([summary.sites, summary.origins, summary.verified, summary.review, summary.failed, summary.attestationsVerified, summary.readsAnswered, summary.sharedReads, summary.sharedChanges], [3, 3, 2, 1, 0, 2, 3, 6, 0]);
  assert.equal(summary.verdict, "2 of 3 sites verified across 3 origins: 2 ECDSA P-256 attestations verify and 3 live reads answered.");
  assert.equal(suiteSummary([rows[0]]).verdict, "1 of 1 site verified across 1 origin: 1 ECDSA P-256 attestation verifies and 1 live read answered.");
});

test("unreachable, tampered, silent and refusing sites fail; missing pieces need review", async () => {
  const target = { id: "fieldcraft", name: "Fieldcraft Optical", url: "http://localhost:8083/" };
  const probe = (fetch, bridgeProbe = fieldcraftBridge, url = target.url) => probeSite(url, { fetch, bridgeProbe, callerOrigin: CALLER });
  const answered = { calls: [{ action: "list_calibration_services", params: {}, roundTripMs: 4, status: "ok", error: null }] };

  const down = suiteRow(target, await probe(fakeFetch(), fieldcraftBridge, "https://down.example/"));
  assert.deepEqual([down.status, down.score, down.call], ["failed", 0, null]);
  assert.match(down.reason, /agent-manifest\.json: Could not connect/);
  const threw = suiteRow(target, null, null, "The probe crashed.");
  assert.deepEqual([threw.status, threw.reason, threw.origin, threw.attestation.status, threw.score], ["failed", "The probe crashed.", "http://localhost:8083", "unchecked", null]);

  const manifest = JSON.parse(await readText("demo-shop/agent-manifest.json"));
  manifest.brand = "Edited";
  const tampered = suiteRow(target, await probe(fakeFetch(undefined, { override: { "http://localhost:8083/agent-manifest.json": JSON.stringify(manifest) } })), answered);
  assert.deepEqual([tampered.status, tampered.tier, tampered.attestation.status, tampered.reason], ["failed", "tampered", "tampered", "The publisher attestation fails."]);

  const silent = suiteRow(target, await probe(fakeFetch(), async () => ({ status: "unavailable", reason: "No answer within 7 s." })));
  assert.deepEqual([silent.status, silent.reason], ["failed", "The action bridge did not answer: No answer within 7 s."]);

  const passport = await probe(fakeFetch());
  const refused = suiteRow(target, passport, { calls: [{ ...answered.calls[0], status: "refused", error: "Action is not exposed to this caller." }] });
  assert.deepEqual([refused.status, refused.reason], ["failed", "The live read list_calibration_services got a refusal: Action is not exposed to this caller."]);
  const noHandshake = suiteRow(target, passport, { calls: [], error: "Action bridge unavailable." });
  assert.deepEqual([noHandshake.status, noHandshake.reason], ["failed", "The live read list_calibration_services got no answer: Action bridge unavailable."]);

  const writes = suiteRow(target, await probe(fakeFetch(), async () => ({ status: "connected", actions: [read("list_calibration_services"), { name: "reserve_job_ticket", effect: "irreversible" }] })), answered);
  assert.equal(writes.status, "review");
  assert.deepEqual(writes.changes, [{ name: "reserve_job_ticket", effect: "irreversible" }]);
  assert.match(writes.reason, /Shares reserve_job_ticket with this origin\./);

  const unsigned = suiteRow(target, await probe(fakeFetch(undefined, { override: { "http://localhost:8083/attestation.json": null } })), answered);
  assert.deepEqual([unsigned.status, unsigned.reason], ["review", "Publisher attestation: absent."]);
  const closed = suiteRow(target, await probe(fakeFetch(), async () => ({ status: "connected", actions: [] })));
  assert.deepEqual([closed.status, closed.reason], ["review", "Its bridge shares no read with this origin."]);
});

test("the suite audit is a deterministic, escaped and redacted summary of all three sites", async (t) => {
  const manifest = JSON.parse(await readText("demo-shop/agent-manifest.json"));
  // The passport keeps 80 characters of a brand: the fake key must fit whole.
  manifest.brand = "Evil|`b` <img src=x>[x](javascript:1)\n# heading \u202e sk-proj-abcdefghijklmnopqrst";
  assert.ok(manifest.brand.length <= 80);
  const fetch = ecosystem({ [`${HARBOR}/agent-manifest.json`]: JSON.stringify(manifest) });
  const catalog = (origin) => (origin === HARBOR ? [read("bad|name`<b>"), read("token_ghp_abcdefghijklmnopqrstuvwxyz0123456789")] : catalogs[origin]);
  const page = live(t, { fetch, catalog });
  const results = await runSuite(suiteTargets(`${CALLER}/`), {
    probe: page.probe,
    call: async (bridgeUrl, action) => {
      const trace = createWireTrace({ bridgeUrl, callerOrigin: CALLER });
      const args = new URL(bridgeUrl).origin === HARBOR ? { api_key: "harbor-secret-123456", link: "https://me:pw-9911@x.example/?token=tttt2222" } : {};
      await browserBridgeCall(bridgeUrl, action.name, args, { createClient: tracedClient(trace) });
      return trace;
    },
  });
  const declared = await Promise.all(results.map((r) => readDeclaredScope(r.passport, fetch)));
  const options = { results, declared, home: "https://keyrook-labs.github.io/beacongrid/" };
  const report = suiteReport(options);
  const md = suiteMarkdown(report);

  assert.equal(report.type, SUITE_TYPE);
  assert.equal(report.probedFrom, CALLER);
  assert.equal(report.permalink, "https://keyrook-labs.github.io/beacongrid/?suite=3origin");
  assert.equal(md, suiteMarkdown(suiteReport(options)), "the same run gives the same bytes");
  assert.equal(SUITE_FILENAME, "beacongrid-suite-audit-3origin.md");
  for (const heading of ["# BeaconGrid 3-Origin Ecosystem Audit: BeaconGrid Discovery Agent, Fieldcraft Optical Bench, Evil", "**Verdict:** 2 of 3 sites verified across 3 origins", "## Scorecard", "## Live bridge calls (postMessage)", "## Per-origin detail", "### 3. Evil", "## Reading this report", "Re-run live: <https://keyrook-labs.github.io/beacongrid/?suite=3origin>"]) {
    assert.ok(md.includes(heading), heading);
  }
  assert.match(md, /\| `http:\/\/127\.0\.0\.1:8082` \| `http:\/\/localhost:8083` \| yes \| `list_calibration_services` \| `\{\}` \|/);
  assert.match(md, /\| `http:\/\/127\.0\.0\.1:8082` \| `http:\/\/127\.0\.0\.1:8082` \| no \(same origin\) \|/);
  assert.match(md, /\*\*98\/100\*\* Attested/);
  assert.match(md, /\*\*Failed\*\*: The publisher attestation fails\./);
  assert.match(md, /- \*\*Conformant:\*\* 60 points or more/);
  assert.equal(md.match(/- \*\*Verified:\*\*/g).length, 1, "one meaning of Verified: the suite status");

  for (const secret of ["sk-proj-", "harbor-secret", "pw-9911", "tttt2222", "ghp_abc"]) {
    assert.ok(!md.includes(secret) && !JSON.stringify(report).includes(secret), `${secret} must not be exported`);
  }
  assert.match(md, /\[redacted\]/);
  // Hostile text stays inert, on one line: no HTML, no link, no new heading, no hidden characters.
  assert.doesNotMatch(md, /(?<!\\)<img/);
  assert.doesNotMatch(md, /(?<!\\)\]\(javascript:/);
  assert.doesNotMatch(md, /^# heading/m);
  assert.doesNotMatch(md, /\u202e/);
  // Every table row keeps its column count: no value split a cell.
  const rows = md.split("\n").filter((line) => line.startsWith("| "));
  let columns = 0;
  for (const [i, line] of rows.entries()) {
    const cells = line.split(/(?<!\\)\|/).length - 2;
    if (rows[i + 1]?.startsWith("| ---")) columns = cells;
    assert.equal(cells, columns, line);
  }
});

test("a site that was never probed still gets its row in the export", () => {
  const target = { id: "harborquote", name: "HarborQuote", url: `${HARBOR}/` };
  const results = [{ target, passport: null, trace: null, row: suiteRow(target, null, null, "Offline.") }];
  const md = suiteMarkdown(suiteReport({ results }));
  assert.match(md, /not scored/);
  assert.match(md, /no live call/);
  assert.match(md, /\*\*Failed\*\*: Offline\./);
});
