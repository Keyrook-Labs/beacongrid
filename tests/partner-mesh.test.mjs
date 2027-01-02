// The spec checks walk the same public network the Verifier reads. Peer probes use
// injected public files, so the suite covers CORS and deadlines without remote hosts.
import assert from "node:assert/strict";
import test from "node:test";
import { generateSigningKeys, signManifestAttestation } from "../site/lib/agentify-dom.js";
import { formatMeshMarkdown, formatMeshSummary, inspectNetworkIntegrity, probePartnerMesh, renderMeshTopologySvg } from "../site/partner-mesh.js";
import { probeSite } from "../site/verifier.js";
import { HOSTED } from "../scripts/paths.mjs";
import { BEACONGRID, FIELDCRAFT, fakeFetch, fieldcraftBridge, partnerLabels, readJson } from "./helpers.mjs";

const ORIGIN = "https://origin.example";
const manifest = { networks: [{ front_man: "front" }], peer_policy: { mode: "closed" }, allowed_peers: [] };
const agent = (name, tools = []) => ({ name, tools });

test("PR #417 reports each duplicate agent or tool name once", () => {
  const network = { tools: [agent("front"), agent("worker"), agent("worker"), agent("worker")] };
  const checked = inspectNetworkIntegrity(manifest, network);
  assert.equal(checked.ok, false);
  assert.deepEqual(checked.duplicateAgents, ["worker"]);
  assert.equal(checked.frontManValid, true);
});

test("PR #419 requires a declared front agent and supports front_man at the root", () => {
  const network = { tools: [agent("front"), { name: "tool", toolbox: "tool" }] };
  for (const front_man of ["missing", "tool", ""]) {
    assert.equal(inspectNetworkIntegrity({ front_man }, network).frontManValid, false);
  }
  assert.equal(inspectNetworkIntegrity({ front_man: "front" }, network).ok, true);
  assert.equal(inspectNetworkIntegrity({}, { ...network, front_man: "front" }).ok, true);
  assert.equal(inspectNetworkIntegrity(manifest, null).ok, false);
});

test("PR #421 validates tool types, local identifiers and external schemes", () => {
  const invalid = ["javascript:alert(1)", "data:text/html,x", "http://evil.example", "https://", "https://user:pw@peer.example", "", "missing", 7, false, null, [], {}, { url: "http://evil.example/mcp" }];
  const network = { tools: [agent("front", ["worker", "http://localhost:8083/fieldcraft", { url: "https://mcp.example/rpc" }, "https://example.org/mcp", ...invalid]), agent("worker")] };
  assert.deepEqual(inspectNetworkIntegrity(manifest, network).invalidToolRefs, invalid.map((ref) => ({ agent: "front", ref })));
  assert.equal(inspectNetworkIntegrity(manifest, network).ok, false);
});

test("PR #487 follows multi-hop delegation in BFS order, guards cycles and checks closed policy", () => {
  const a = "https://direct.example/main";
  const b = "https://delegated.example/apps/desk";
  const c = "https://deep.example/front";
  const network = {
    tools: [agent("front", ["worker", a]), agent("worker", ["front", "deep", b]), agent("deep", ["worker", a, c]), agent("unused", ["https://unreachable.example/desk"])],
    link_labels: { [a]: "Direct", "https://delegated.example": "Delegated", [c]: " " },
  };
  const allowed = { ...manifest, allowed_peers: ["https://direct.example", "https://delegated.example/"] };
  const checked = inspectNetworkIntegrity(allowed, network);
  assert.deepEqual(checked.reachablePartners, [a, b, c]);
  assert.deepEqual(checked.unlabelledPartners, ["https://deep.example"]);
  assert.deepEqual(checked.unallowedPartners, ["https://deep.example"]);
  assert.equal(checked.ok, false);
  const open = inspectNetworkIntegrity({ ...allowed, peer_policy: { mode: "open" } }, { ...network, link_labels: { ...network.link_labels, [c]: "Deep" } });
  assert.deepEqual(open.unallowedPartners, []);
  assert.equal(open.ok, true);
});

test("mesh probes merge three declarations, prefer network paths, and distinguish reciprocal edges", async () => {
  const mutual = "https://mutual.example/apps/desk";
  const oneWay = "https://one-way.example";
  const linkBase = "https://linked.example/folder/";
  const linked = `${linkBase}desk`;
  const passport = {
    origin: ORIGIN,
    manifest: { ...manifest, allowed_peers: [new URL(mutual).origin] },
    network: { tools: [agent("front", [mutual])], link_labels: { [mutual]: "Mutual" } },
    allowedPeers: [ORIGIN, new URL(mutual).origin, oneWay, "http://evil.example"],
    links: { version: 1, networks: { mesh: { linked, mutual } } },
  };
  const signedManifest = JSON.stringify({ brand: "Mutual", allowed_peers: [ORIGIN], peer_policy: { mode: "closed" } });
  const signed = await signManifestAttestation({ ...(await generateSigningKeys(false)), origins: [new URL(mutual).origin], files: { "agent-manifest.json": signedManifest } });
  const seen = [];
  const fetch = async (url, options) => {
    seen.push(url);
    assert.equal(options.credentials, "omit");
    if (url === "https://mutual.example/apps/agent-manifest.json") return new Response(signedManifest);
    if (url === "https://mutual.example/apps/attestation.json") return Response.json(signed);
    if (url === `${linkBase}agent-manifest.json`) return Response.json({ networks: [{ name: "Linked" }] });
    if (url === `${linkBase}links.json`) return Response.json({ networks: { linked: { back: `${ORIGIN}/desk` } } });
    if (url === `${oneWay}/agent-manifest.json`) return Response.json({ peer_policy: { mode: "open" } });
    if (url === `${oneWay}/attestation.json`) return Response.json({ ...signed, origins: [oneWay] });
    return new Response(null, { status: 404 });
  };

  const mesh = await probePartnerMesh(passport, { fetch });
  assert.equal(mesh.integrity.ok, true);
  assert.equal(mesh.peerPolicy, "closed");
  assert.deepEqual([mesh.totalPeers, mesh.reachableCount, mesh.mutualCount, mesh.verdict], [3, 3, 2, "reachable"]);
  assert.deepEqual(mesh.edges.map((edge) => [edge.fromOrigin, edge.toUrl, edge.status, edge.peerPolicy, edge.reciprocity, edge.attested, edge.manifestName]), [
    [ORIGIN, mutual, "reachable", "closed", "mutual", true, "Mutual"],
    [ORIGIN, linked, "reachable", "undeclared", "mutual", false, "Linked"],
    [ORIGIN, `${oneWay}/`, "reachable", "open", "one-way", false, null],
  ]);
  assert.equal(seen.length, 9);
  assert.equal(formatMeshSummary(mesh), "3/3 reachable · 2 mutual");
});

test("hosted BeaconGrid counts all five sites and verifies PortDesk's same-origin network backlink", async () => {
  const origin = new URL(HOSTED.pages).origin;
  const portdesk = `${origin}/portdesk/`;
  const passport = {
    origin, base: HOSTED.pages,
    manifest: await readJson("docs/agent-manifest.json"),
    network: await readJson("docs/beacongrid.network.json"),
    links: [`${portdesk}portdesk?duplicate#fragment`, portdesk, `${HOSTED.pages}beacongrid`],
  };
  const seen = [];
  const fetch = async (url) => {
    seen.push(url);
    if (url === `${portdesk}agent-manifest.json`) return Response.json({
      ...manifest, allowed_peers: [origin], networks: [{ front_man: "desk", hocon: "./portdesk.network.json" }],
    });
    if (url === `${portdesk}portdesk.network.json`) return Response.json({ tools: [agent("desk", [`${HOSTED.pages}beacongrid`])] });
    if (url.endsWith("/agent-manifest.json")) return Response.json({ ...manifest, actions: { bridge: "./bridge/action-bridge.html" } });
    return new Response(null, { status: 404 });
  };
  const mesh = await probePartnerMesh(passport, { fetch });
  const labels = partnerLabels(HOSTED.partner);
  assert.deepEqual(mesh.edges.map((edge) => edge.toUrl), Object.keys(labels));
  assert.deepEqual(mesh.edges.map((edge) => edge.label), Object.values(labels));
  assert.equal(seen.filter((url) => url.endsWith("/agent-manifest.json")).length, 5);
  assert.equal(formatMeshSummary(mesh), "5/5 reachable · 1 mutual · 4 providers");
  const peer = mesh.edges.find((edge) => edge.toBase === portdesk);
  assert.equal(peer.reciprocity, "mutual");
  assert.equal(peer.fromOrigin, peer.toOrigin);
  assert.ok(formatMeshMarkdown(mesh).includes(`| ${portdesk} | reachable | closed | mutual |`));
  const svg = renderMeshTopologySvg(mesh);
  assert.match(svg, />keyrook-labs\.github\.io\/beacongrid<\/text>/);
  assert.match(svg, />keyrook-labs\.github\.io\/portdesk<\/text>/);
  assert.match(svg, />MUTUAL ↔<\/text>/);
});

test("same-host siblings stay distinct and a shared allowlist origin or an unrelated backlink is not mutual", async () => {
  const base = `${ORIGIN}/registry/`;
  const a = `${ORIGIN}/a/`;
  const b = `${ORIGIN}/b/`;
  const fetch = async (url) => {
    if (url.endsWith("/agent-manifest.json")) return Response.json({ ...manifest, allowed_peers: [ORIGIN] });
    if (url === `${a}links.json`) return Response.json({ back: `${base}main?x=1#ignored` });
    if (url === `${b}links.json`) return Response.json({ back: `${a}main` });
    return new Response(null, { status: 404 });
  };
  const mesh = await probePartnerMesh({
    origin: ORIGIN, base: `${ORIGIN}/registry?x#y`,
    integrity: { reachablePartners: [`${base}main`, `${a}main`, `${a}other`, `${b}main`] },
    links: [a, `${b}agent-manifest.json`], allowedPeers: [ORIGIN, base, b],
  }, { fetch });
  assert.equal(mesh.base, base);
  assert.deepEqual(mesh.edges.map((edge) => [edge.toBase, edge.reciprocity]), [[a, "mutual"], [b, "one-way"]]);
});

test("mesh distinguishes CORS-blocked responses, connection failures and invalid manifests", async () => {
  const cors = "https://cors.example";
  const down = "https://down.example";
  const html = "https://html.example";
  const links = "https://links.example";
  const fetch = async (url, options) => {
    if (url.startsWith(html)) return new Response("<html>");
    if (url === `${links}/agent-manifest.json`) return Response.json({ name: "Links" });
    if (url.startsWith(cors) && options.mode === "no-cors") return { type: "opaque" };
    throw new TypeError("Failed to fetch");
  };
  const mesh = await probePartnerMesh({ origin: ORIGIN, allowedPeers: [cors, down, html, links] }, { fetch });
  assert.deepEqual(mesh.edges.map((edge) => [edge.status, edge.reciprocity]), [
    ["cors-blocked", "unknown"], ["unreachable", "unknown"], ["unreachable", "unknown"], ["reachable", "unknown"],
  ]);
  assert.match(mesh.edges[0].reason, /cross-origin/);
  assert.match(mesh.edges[2].reason, /JSON object/);
  assert.equal(mesh.verdict, "partial");
});

test("mesh caps requests at eight peers and times out even when fetch or the response body stalls", async () => {
  const requested = [];
  const allowedPeers = Array.from({ length: 12 }, (_, i) => `https://peer-${i}.example`);
  const fetch = async (url, options) => {
    requested.push([url, options.signal]);
    if (url.includes("peer-0")) return new Promise(() => {});
    return { ok: true, arrayBuffer: () => new Promise(() => {}) };
  };
  const mesh = await probePartnerMesh({ origin: ORIGIN, allowedPeers }, { fetch, timeoutMs: 15 });
  assert.equal(mesh.totalPeers, 8);
  assert.equal(mesh.reachableCount, 0);
  assert.ok(mesh.edges.every((edge) => edge.status === "unreachable" && edge.reason.includes("No answer")));
  assert.equal(requested.length, 8);
  assert.ok(requested.every(([, signal]) => signal.aborted));
  assert.equal(formatMeshSummary(mesh), "0/8 reachable · 0 mutual");
  assert.equal(formatMeshSummary(await probePartnerMesh({ origin: ORIGIN, allowedPeers: [ORIGIN] }, { fetch })), "No declared partners");
});

test("the live Verifier passport carries the graph check and classifies closed read-only Fieldcraft Optical as a verified service provider", async () => {
  const fetch = fakeFetch();
  const passport = await probeSite(BEACONGRID, { fetch, bridgeProbe: fieldcraftBridge });
  assert.equal(passport.integrity.ok, true);
  assert.deepEqual(passport.links.networks, { beacongrid: {} });
  // The offline fetch serves only the two local sites. The HTTPS peers have no fixtures.
  const external = Object.keys(partnerLabels(FIELDCRAFT)).filter((url) => url.startsWith("https:"));
  assert.deepEqual(passport.integrity.reachablePartners, external);
  const mesh = await probePartnerMesh(passport, { fetch });
  assert.equal(mesh.providerCount, 1);
  assert.equal(mesh.mutualCount, 0);
  assert.equal(mesh.verdict, "partial");
  assert.equal(formatMeshSummary(mesh), "1/5 reachable · 1 read-only provider");
  assert.deepEqual(mesh.edges.filter((edge) => edge.status === "unreachable").map((edge) => edge.toUrl), external);
  const provider = mesh.edges.find((edge) => edge.toOrigin === new URL(FIELDCRAFT).origin);
  assert.deepEqual([provider.status, provider.reciprocity, provider.attested], ["reachable", "provider", true]);
});

test("mesh combines mutual peers and closed read-only providers into a verified summary", async () => {
  const mutual = "https://mutual.example";
  const provider = "https://provider.example";
  const fetch = async (url) => {
    if (url === `${mutual}/agent-manifest.json`) return Response.json({ brand: "Mutual Peer", peer_policy: { mode: "closed" }, allowed_peers: [ORIGIN] });
    if (url === `${provider}/agent-manifest.json`) return Response.json({ brand: "Provider Peer", peer_policy: { mode: "closed" }, allowed_peers: [], actions: { bridge: "./bridge/action-bridge.html" } });
    return new Response(null, { status: 404 });
  };
  const mesh = await probePartnerMesh({ origin: ORIGIN, allowedPeers: [mutual, provider] }, { fetch });
  assert.equal(mesh.mutualCount, 1);
  assert.equal(mesh.providerCount, 1);
  assert.equal(mesh.verdict, "verified");
  assert.equal(formatMeshSummary(mesh), "2/2 reachable · 1 mutual · 1 provider");
});

test("SVG node labels preserve Fieldcraft, ellipsize long names and reserve space inside both borders", () => {
  const host = "very-long-subdomain-".repeat(3) + "example.com";
  const svg = renderMeshTopologySvg({
    origin: `https://${host}`, peerPolicy: "open".repeat(20),
    totalPeers: 2, reachableCount: 2, mutualCount: 1, providerCount: 1,
    edges: [
      { toOrigin: "https://fieldcraft-optical.pages.dev", manifestName: "Fieldcraft Optical", attested: true },
      { toOrigin: `https://${host}`, manifestName: "Wide & <unsafe> " + "界".repeat(70) },
    ],
  });
  assert.match(svg, />fieldcraft-optical\.pages\.dev<\/text>/);
  assert.ok(svg.includes(`<title>${host} · unknown · Wide &amp; &lt;unsafe&gt;`));
  assert.equal(svg.match(/…<\/text>/g)?.length, 4);
  const groups = [...svg.matchAll(/<g data-(?:root|peer)-origin="[^"]*">([\s\S]*?)<\/g>/g)];
  assert.equal(groups.length, 3);
  for (const [, group] of groups) {
    const [, left, width] = group.match(/<rect x="([\d.]+)"[^>]* width="([\d.]+)"/);
    const lines = [...group.matchAll(/<text x="([\d.]+)"[^>]* textLength="([\d.]+)" lengthAdjust="spacingAndGlyphs">/g)];
    assert.equal(lines.length, group.includes("PROBED ORIGIN") ? 3 : 2);
    for (const [, x, length] of lines) {
      assert.ok(Number(x) >= Number(left) + 10);
      assert.ok(Number(x) + Number(length) <= Number(left) + Number(width) - 10);
    }
  }
});

test("renderMeshTopologySvg and formatMeshMarkdown render escaped directed SVG and Markdown", () => {
  const mesh = {
    origin: "https://keyrook-labs.github.io",
    peerPolicy: "closed",
    totalPeers: 2,
    reachableCount: 2,
    mutualCount: 1,
    providerCount: 1,
    verdict: "verified",
    edges: [
      { toOrigin: "https://fieldcraft-optical.pages.dev", status: "reachable", peerPolicy: "closed", reciprocity: "provider", attested: true, manifestName: "Fieldcraft <script>alert(1)</script>" },
      { toOrigin: "https://peer.example", status: "reachable", peerPolicy: "closed", reciprocity: "mutual", attested: false, manifestName: "Peer Mutual" },
    ],
  };
  const svg = renderMeshTopologySvg(mesh);
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.includes("PROBED ORIGIN · CLOSED"));
  assert.ok(svg.includes("PROVIDER →"));
  assert.ok(svg.includes("MUTUAL ↔"));
  assert.ok(svg.includes("ECDSA P-256 ✓"));
  assert.ok(!svg.includes("<script>"), "XML escaping must prevent script injection");
  assert.ok(svg.includes("&lt;script&gt;"));

  const md = formatMeshMarkdown(mesh);
  assert.match(md, /# BeaconGrid Directed Partner Mesh/);
  assert.match(md, /fieldcraft-optical\.pages\.dev \| reachable \| closed \| provider \| Verified \(ECDSA P-256\)/);
  assert.match(md, /peer\.example \| reachable \| closed \| mutual \| —/);
});
