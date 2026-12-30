// Pure census computation and Markdown export for BeaconGrid's Ecosystem Security Observatory.
import assert from "node:assert/strict";
import test from "node:test";
import { DIRECTORY, DIRECTORY_META } from "../site/directory-data.js";
import { ecosystemCensus, formatCensusMarkdown, localPeers } from "../site/registry-core.js";

test("ecosystemCensus counts reachability, bridge adoption, closed peer policy, and read-only providers across official sites", () => {
  const all = [...localPeers("http://127.0.0.1:8082/"), ...DIRECTORY];
  const census = ecosystemCensus(all, DIRECTORY_META);
  assert.equal(census.totalIndexed, all.length);
  assert.equal(census.officialCount, DIRECTORY.length);
  assert.equal(census.sampleCount, DIRECTORY.length);
  assert.equal(census.tiers.reachable, DIRECTORY_META.statusCounts.reachable);
  assert.ok(census.policies.closed > 0, "at least one official site declares peer_policy.mode: closed");
  assert.equal(
    census.policies.closed + census.policies.open + census.policies.custom + census.policies.undeclared,
    census.tiers.reachable,
    "policy counts partition all reachable official sites",
  );
  assert.ok(census.readOnlyProviders > 0, "identifies closed read-only service provider peers");
  assert.ok(census.topActions.length === 10);
  assert.equal(census.categories.reduce((sum, c) => sum + c.count, 0), DIRECTORY.length);
});

test("formatCensusMarkdown produces a self-contained reproducible Markdown report", () => {
  const census = ecosystemCensus(DIRECTORY, DIRECTORY_META);
  const md = formatCensusMarkdown(census);
  assert.match(md, /^# Open Agentic Web — Ecosystem Security Census/);
  assert.match(md, new RegExp(`Sample: \\*\\*${DIRECTORY.length}\\*\\* official listed sites`));
  assert.match(md, /## Reachability & Bridge Adoption/);
  assert.match(md, /## Peer Policy Hygiene \(Reachable Sites\)/);
  assert.match(md, /## Top 10 Declared Actions/);
  assert.match(md, /## Category Distribution/);
  assert.match(md, /`closed` \(least privilege\)/);
  assert.match(md, /Read-only service providers/);
});
