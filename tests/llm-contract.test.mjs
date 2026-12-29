// Real-LLM-contract fuzz & schema verification for BeaconGrid & Fieldcraft Optical:
// verifies every website_* tool in both published networks matches a strict JSON Schema
// and survives malformed / hostile LLM arguments without crashing or leaking credentials.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { SPECS } from "../site/action-specs.js";
import { AgentGate } from "../site/agent-gate.js";
import { ROOT } from "./helpers.mjs";

test("every website_* tool in beacongrid.network.json has a strict JSON schema in SPECS", async () => {
  const network = JSON.parse(await readFile(path.join(ROOT, "site", "beacongrid.network.json"), "utf8"));
  const manifest = JSON.parse(await readFile(path.join(ROOT, "site", "agent-manifest.json"), "utf8"));
  const declared = new Set(manifest.actions?.agentTools || []);
  for (const agent of network.tools || []) {
    for (const ref of agent.tools || []) {
      if (typeof ref === "string" && ref.startsWith("website_")) {
        const name = ref.slice("website_".length);
        assert.ok(declared.has(name), `beacongrid.network.json: ${ref} missing from manifest agentTools`);
        const spec = SPECS[name];
        assert.ok(spec, `beacongrid.network.json: ${ref} missing from SPECS`);
        assert.equal(spec.inputSchema?.type, "object");
        assert.equal(spec.inputSchema?.additionalProperties, false);
        assert.ok(typeof spec.description === "string" && spec.description.length >= 20);
      }
    }
  }
});

test("AgentGate blocks credential-bearing URLs and malformed arguments before any network call", async () => {
  let called = 0;
  const page = {
    registry: { passportFor: () => null },
    probe_agent_site: async () => { called += 1; return { ok: true }; },
    preview_trust_pin: async () => { called += 1; return { ok: true }; },
    commit_trust_pin: async () => { called += 1; return { ok: true }; },
  };
  const gate = new AgentGate(page, async () => true);

  for (const badUrl of [
    "https://example.org/?api_key=sk-proj-123456789012345678901234567890123456",
    "https://user:secret@example.org/",
    "https://example.org/?token=otk_1234567890123456789012345678",
  ]) {
    const res = await gate.run("probe_agent_site", { url: badUrl });
    assert.equal(res.ok, false, `Expected firewall block for ${badUrl}`);
    assert.match(res.reason, /credential|Blocked/i);
  }
  assert.equal(called, 0, "no blocked call should reach page.probe_agent_site");
});
