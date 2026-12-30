// The Verifier's side-by-side comparison: the 11-check diff, the security posture (transport,
// CORS, peer policy, shared actions, callerOrigins scope, attestation), the verdict, the
// preset addresses in development and on the hosted site, and the declared callerOrigins.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { PRESETS, buildComparison, comparisonToMarkdown, declaredCallerOrigins, presetOf, presetPair, presetsFor, readDeclaredScope, siteName } from "../site/compare.js";
import { DIRECTORY, FEATURED } from "../site/directory-data.js";
import { localPeerBase } from "../site/registry-core.js";
import { CHECKS, probeSite } from "../site/verifier.js";
import { siteServer } from "../scripts/serve.mjs";
import { BEACONGRID, FIELDCRAFT, ROOT, fakeFetch, fieldcraftBridge, readText } from "./helpers.mjs";

const CALLER = "http://127.0.0.1:8082";
const WEAK = "https://weak.example/";
const probe = (url, fetch = fakeFetch(), bridgeProbe = fieldcraftBridge) => probeSite(url, { fetch, bridgeProbe, callerOrigin: CALLER });

/** Fieldcraft's files on another origin, with an open peer policy and no attestation. */
async function weakPeer() {
  const manifest = JSON.parse(await readText("demo-shop/agent-manifest.json"));
  manifest.brand = "Weak Peer";
  manifest.peer_policy.mode = "open";
  const fetch = fakeFetch(
    { "https://weak.example": path.join(ROOT, "demo-shop") },
    { override: { [`${WEAK}agent-manifest.json`]: JSON.stringify(manifest), [`${WEAK}attestation.json`]: null } },
  );
  const leaky = async () => ({ status: "connected", actions: [{ name: "estimate_turnaround", effect: "read" }, { name: "reserve_job_ticket", effect: "irreversible" }] });
  return probe(WEAK, fetch, leaky);
}

const fact = (comparison, id) => comparison.posture.find((row) => row.id === id);

test("the diff has all 11 checks in order, and equal results lead nowhere", async () => {
  const cmp = buildComparison(await probe(FIELDCRAFT), await probe(BEACONGRID));
  assert.deepEqual(cmp.checks.map((row) => row.id), CHECKS.map((c) => c.id));
  assert.deepEqual([cmp.a.score, cmp.b.score, cmp.scoreDelta, cmp.leader, cmp.differingChecks], [98, 98, 0, null, []]);
  assert.ok(cmp.checks.every((row) => !row.differs && row.leader === null));
  assert.equal(cmp.verdict, "Both score 98/100. Same result on all 11 checks.");
  assert.deepEqual([fact(cmp, "cors").a.summary, fact(cmp, "cors").b.summary], ["Readable cross-origin", "Same origin"]);
  assert.equal(fact(cmp, "cors").leader, null, "a same-origin read is no worse");
});

test("security differences: peer policy, bridge scope and attestation, each with a leader", async () => {
  const strong = await probe(FIELDCRAFT);
  const weak = await weakPeer();
  const cmp = buildComparison(strong, weak);
  assert.equal(cmp.leader, "a");
  assert.equal(cmp.scoreDelta, strong.score - weak.score);
  assert.deepEqual(cmp.differingPosture, ["transport", "peer_policy", "bridge", "caller_origins", "attestation"]);
  assert.deepEqual([fact(cmp, "peer_policy").a.summary, fact(cmp, "peer_policy").b.summary, fact(cmp, "peer_policy").leader], ["Closed", 'Mode "open"', "a"]);
  assert.deepEqual([fact(cmp, "bridge").a.summary, fact(cmp, "bridge").b.summary, fact(cmp, "bridge").b.tone], ["Read-only", "Shares writes", "bad"]);
  assert.deepEqual([fact(cmp, "bridge").a.detail, fact(cmp, "bridge").a.full], ["2 shared reads, no writes", "Shared reads: list_calibration_services, estimate_turnaround"]);
  assert.match(fact(cmp, "bridge").b.detail, /reserve_job_ticket \(irreversible\)/);
  assert.deepEqual([fact(cmp, "attestation").a.summary, fact(cmp, "attestation").b.summary], ["Verified", "None published"]);
  assert.match(fact(cmp, "attestation").a.detail, /^Key sha256:[0-9a-f]{12}… · 7 files match$/);
  assert.match(fact(cmp, "attestation").a.full, /^ECDSA P-256 by Fieldcraft Optical · sha256:[0-9a-f]{64}$/);
  assert.equal(fact(cmp, "transport").leader, "b", "HTTPS beats loopback HTTP");
  assert.deepEqual(cmp.differingChecks, ["transport", "peer_policy", "caller_origins", "attestation"]);
  assert.match(cmp.verdict, /^Fieldcraft Optical Bench leads by \d+ points\. 4 of 11 checks differ: transport, peer policy, bridge write scope, attestation\.$/);
  const reversed = buildComparison(weak, strong);
  assert.deepEqual([reversed.leader, reversed.scoreDelta], ["b", -cmp.scoreDelta]);
});

test("a site that cannot be read says so instead of passing anything", async () => {
  const cmp = buildComparison(await probe(FIELDCRAFT), await probe("https://down.example/"));
  assert.deepEqual([cmp.b.score, cmp.b.tier, cmp.leader], [0, "unreachable", "a"]);
  assert.deepEqual([fact(cmp, "transport").b.summary, fact(cmp, "cors").b.summary, fact(cmp, "peer_policy").b.summary, fact(cmp, "bridge").b.summary, fact(cmp, "attestation").b.summary], ["Not read", "Not readable", "Not read", "Not read", "Not read"]);
  assert.ok(cmp.checks.every((row) => row.b.points === 0));
  assert.equal(cmp.b.name, "down.example");
});

test("names fall back from brand to host, and compare presets have the expected URLs and labels", () => {
  assert.equal(siteName({ brand: null, networkName: null, base: "https://a.example:8443/x/" }), "a.example:8443");
  assert.equal(siteName({ brand: "Brand", base: "https://a.example/" }), "Brand");
  const urls = new Set([...DIRECTORY, ...FEATURED].map((e) => e.url));
  for (const preset of PRESETS.filter(({ id }) => !["symbiomesh", "verimesh", "taught-elsewhere", "fieldsense", "clearport"].includes(id))) assert.ok(urls.has(preset.url), `${preset.url} is indexed`);
  assert.deepEqual(PRESETS.slice(0, 2).map((p) => p.label), ["Compare PortDesk vs Fieldcraft", "Compare HarborQuote vs Fieldcraft"]);
  assert.deepEqual(PRESETS.map((p) => p.id), ["portdesk", "harborquote", "r7", "landedgate", "symbiomesh", "verimesh", "taught-elsewhere", "fieldsense", "clearport"]);
  assert.deepEqual(PRESETS.at(-1), { id: "clearport", name: "ClearPort Customs Desk", url: "https://clearport-customs-desk.pinnaclefi-app.workers.dev/", label: "Compare ClearPort vs Fieldcraft" });
});

test("a preset puts the featured peer first and the local Fieldcraft second in development", () => {
  const local = localPeerBase("http://127.0.0.1:8082/");
  const { a, b, label } = presetPair("portdesk", local);
  assert.deepEqual([a, b, label], ["https://keyrook-labs.github.io/portdesk/", "http://localhost:8083/", "Compare PortDesk vs Fieldcraft"]);
  assert.deepEqual([presetPair("harborquote", local).a, presetPair("harborquote", local).b], ["https://harborquote-peer.pages.dev/", "http://localhost:8083/"]);
  assert.equal(presetPair("nandaseal", local), null);
  assert.equal(presetPair("javascript:alert(1)", local), null, "?compare= takes preset ids only");
  assert.equal(presetOf(a, b, local), "portdesk");
  assert.equal(presetOf(b, a, local), null, "swapped peers are not the preset");
  assert.deepEqual(presetsFor(local, local).map((p) => p.id), ["portdesk", "harborquote", "r7", "landedgate", "symbiomesh", "verimesh", "taught-elsewhere", "fieldsense", "clearport"]);
  assert.equal(presetOf(presetPair("symbiomesh", local).a, local, local), "symbiomesh");
  assert.equal(presetOf(presetPair("clearport", local).a, local, local), "clearport");
  assert.deepEqual(presetsFor("https://harborquote-peer.pages.dev/", local).map((p) => p.id), ["harborquote"]);
  assert.deepEqual(presetsFor("https://other.example/", local), []);
});

test("on other ports the dev server serves partner-config.js naming local Fieldcraft", async () => {
  const served = async (options) => {
    const server = siteServer(path.join(ROOT, "site"), options);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      return await (await fetch(`http://127.0.0.1:${server.address().port}/partner-config.js`)).text();
    } finally {
      server.closeAllConnections();
      server.close();
    }
  };
  const custom = await served({ partnerUrl: "http://localhost:18113/" });
  assert.match(custom, /export const PARTNER_BASE = "http:\/\/localhost:18113\/";/);
  const fallback = await served();
  assert.match(fallback, /export const PARTNER_BASE = null;/, "the default ports keep PARTNER_BASE = null");
  assert.equal(presetPair("portdesk", "http://localhost:18113/").b, "http://localhost:18113/");
  assert.equal(presetPair("harborquote", "http://localhost:18113/").b, "http://localhost:18113/");
});

const hostedPartnerModule = await readText("docs/partner-config.js").catch(() => "");
const hostedPartner = hostedPartnerModule.match(/PARTNER_BASE\s*=\s*"([^"]+)"/)?.[1] || null;

test("on the hosted site, directory, presets, and bridge all resolve Fieldcraft to pages.dev (never /demo-shop/)", { skip: !hostedPartner && "docs/ was built without PARTNER_URL" }, async () => {
  assert.equal(hostedPartner, "https://fieldcraft-optical.pages.dev/");
  const hostedCore = await import(`../docs/registry-core.js?v=${Date.now()}`);
  const fieldcraft = hostedCore.localPeerBase("https://keyrook-labs.github.io/beacongrid/bridge/action-bridge.html");
  assert.equal(fieldcraft, "https://fieldcraft-optical.pages.dev/");
  assert.doesNotMatch(fieldcraft, /\/demo-shop\//);
  assert.deepEqual([presetPair("portdesk", fieldcraft).a, presetPair("portdesk", fieldcraft).b], ["https://keyrook-labs.github.io/portdesk/", "https://fieldcraft-optical.pages.dev/"]);
  assert.deepEqual([presetPair("harborquote", fieldcraft).a, presetPair("harborquote", fieldcraft).b], ["https://harborquote-peer.pages.dev/", "https://fieldcraft-optical.pages.dev/"]);
  const reg = new hostedCore.TrustRegistry({ href: "https://keyrook-labs.github.io/beacongrid/bridge/action-bridge.html" });
  const hit = reg.search({ query: "Fieldcraft" }).results.find((s) => s.id === "fieldcraft-optical");
  assert.equal(hit?.url, "https://fieldcraft-optical.pages.dev/");
});

test("declaredCallerOrigins reads inline, const and static arrays, and gives up on anything else", () => {
  assert.deepEqual(declaredCallerOrigins('register({ callerOrigins: ["*"] })'), ["*"]);
  assert.deepEqual(declaredCallerOrigins("const PARTNERS = ['https://a.example', 'https://b.example'];\nregister({ callerOrigins: PARTNERS })"), ["https://a.example", "https://b.example"]);
  assert.deepEqual(declaredCallerOrigins('class B { static EVERY_SITE = ["*"]; go() { return { callerOrigins: B.EVERY_SITE }; } }'), ["*"]);
  assert.deepEqual(declaredCallerOrigins('// callerOrigins: ["https://comment.example"]\n/* callerOrigins: X */\nf({ callerOrigins: [] })'), []);
  assert.equal(declaredCallerOrigins("import { EVERY } from './x.js';\nf({ callerOrigins: EVERY })"), null, "defined elsewhere");
  assert.equal(declaredCallerOrigins("f({ callerOrigins: [location.origin] })"), null, "not a literal");
  assert.equal(declaredCallerOrigins('const A = ["*"];\nf({ callerOrigins: A });\ng({ callerOrigins: other })'), null, "one unresolved mention");
  assert.equal(declaredCallerOrigins("export const nothing = 1;"), null);
  const tricky = 'const ACCEPT = "image/*"; // the site\'s list: callerOrigins: ["https://comment.example"]\nf({ callerOrigins: ["*"] }); /* */';
  assert.deepEqual(declaredCallerOrigins(tricky), ["*"], "a comment opener inside a string opens nothing");
});

test("the declared scope is read from the peer's own bridge module, and marked signed only when attested", async () => {
  const fieldcraft = await readDeclaredScope(await probe(FIELDCRAFT), fakeFetch());
  assert.deepEqual(fieldcraft, { origins: ["*"], path: "bridge/bridge-actions.js", signed: true });
  const beacongrid = await readDeclaredScope(await probe(BEACONGRID), fakeFetch());
  assert.deepEqual(beacongrid, { origins: null, path: "bridge/bridge-actions.js", signed: true }, "BeaconGrid declares them in shared-reads.js");
  const weak = await readDeclaredScope(await weakPeer(), fakeFetch({ "https://weak.example": path.join(ROOT, "demo-shop") }));
  assert.deepEqual(weak, { origins: ["*"], path: "bridge/bridge-actions.js", signed: false }, "no attestation");
  const elsewhere = fakeFetch(undefined, { override: { "http://localhost:8083/bridge/agent-manifest.json": '{"actions":{"module":"https://evil.example/x.js"}}' } });
  assert.equal(await readDeclaredScope(await probe(FIELDCRAFT), elsewhere), null, "a module on another origin is not read");
  assert.equal(elsewhere.requests.some((r) => r.url.startsWith("https://evil.example")), false);
  assert.equal(await readDeclaredScope(await probe("https://down.example/"), fakeFetch()), null);
  const bare = fakeFetch(undefined, { override: { "http://localhost:8083/bridge/agent-manifest.json": '{"networks":[{"name":"fieldcraft"}]}' } });
  assert.equal(await readDeclaredScope(await probe(FIELDCRAFT), bare), null, "a bridge that shares nothing names no module");
  assert.equal(bare.requests.length, 1, "and nothing else is requested");
});

test("the callerOrigins row says who the bridge answers, and admits what it cannot test", async () => {
  const fieldcraft = await probe(FIELDCRAFT);
  const beacongrid = await probe(BEACONGRID);
  const declared = [await readDeclaredScope(fieldcraft, fakeFetch()), await readDeclaredScope(beacongrid, fakeFetch())];
  const row = fact(buildComparison(fieldcraft, beacongrid, { declared }), "caller_origins");
  assert.deepEqual([row.a.summary, row.a.detail, row.a.tone], ['Any site ["*"]', '2 reads answer this origin. Declares ["*"] in signed code.', "good"]);
  assert.match(row.a.full, /^Offered to http:\/\/127\.0\.0\.1:8082: list_calibration_services, estimate_turnaround\. Read from bridge\/bridge-actions\.js/);
  assert.deepEqual([row.b.summary, row.b.detail, row.b.tone], ["Same origin", "A stranger's view is not tested. Not stated in bridge/bridge-actions.js.", "neutral"]);
  const bare = fact(buildComparison(fieldcraft, await weakPeer()), "caller_origins");
  assert.deepEqual([bare.a.summary, bare.a.detail], ["Open to this site", "2 reads answer this origin."], "no claim of * without the declaration");
  assert.deepEqual([bare.b.summary, bare.b.tone, bare.leader], ["Writes open to strangers", "bad", "a"]);
  assert.match(bare.b.detail, /^reserve_job_ticket \(irreversible\) answers this origin\./);
});

test("the shared-actions row lists each action the bridge offers", async () => {
  const cmp = buildComparison(await probe(FIELDCRAFT), await weakPeer());
  assert.equal(fact(cmp, "bridge").label, "Shared bridge actions");
  assert.deepEqual(fact(cmp, "bridge").a.actions, [{ name: "list_calibration_services", effect: "read" }, { name: "estimate_turnaround", effect: "read" }]);
  assert.deepEqual(fact(cmp, "bridge").b.actions.map((a) => [a.name, a.effect]), [["estimate_turnaround", "read"], ["reserve_job_ticket", "irreversible"]]);
});

test("comparisonToMarkdown outputs a concise weighted diff table flagging differing checks", async () => {
  const cmp = buildComparison(await probe(FIELDCRAFT), await weakPeer());
  const md = comparisonToMarkdown(cmp);
  assert.match(md, /^### BeaconGrid Trust Comparison:/);
  assert.match(md, /\| Check \| Weight \|/);
  assert.match(md, /\* \|/);
});
