// <beacongrid-passport> as an element: what one embed costs the pages that host it. A stub
// DOM just large enough for the component runs it in Node. The upgrade below follows the
// HTML spec: an element already in the page when customElements.define runs (the normal case
// for a type="module" embed) gets attributeChangedCallback once per observed attribute, then
// connectedCallback, all while isConnected is true.
import assert from "node:assert/strict";
import test from "node:test";

class FakeNode {
  constructor(tag) { this.tag = tag; this.attrs = new Map(); this.children = []; }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  append(...nodes) { this.children.push(...nodes); }
  get textContent() { return this.children.map((c) => c.textContent ?? "").join(""); }
}
class FakeElement {
  constructor() { this._attrs = new Map(); this.isConnected = false; }
  attachShadow() {
    const root = { children: [], replaceChildren: (...nodes) => { root.children = nodes; } };
    this.shadowRoot = root;
    return root;
  }
  getAttribute(name) { return this._attrs.has(name) ? this._attrs.get(name) : null; }
  hasAttribute(name) { return this._attrs.has(name); }
}
let Passport = null;
globalThis.HTMLElement = FakeElement;
globalThis.customElements = { get: () => undefined, define: (_, cls) => { Passport = cls; } };
globalThis.document = {
  createElement: (tag) => new FakeNode(tag),
  createElementNS: (_, tag) => new FakeNode(tag),
  createTextNode: (text) => ({ textContent: text }),
};
await import("../packages/beacongrid-passport/beacongrid-passport.js?element");

const SITE = "https://atlas.example/";
const MANIFEST = { brand: "Atlas", peer_policy: { mode: "closed" }, allowed_peers: ["https://peer-a.example", "https://peer-b.example"], networks: [{ name: "atlas", front_man: "desk", hocon: "./atlas.network.json" }] };

/** Stub fetch: records every request; `hang` keeps answers pending until aborted. */
function network({ hang = false } = {}) {
  const calls = [];
  globalThis.fetch = (url, init) => {
    calls.push({ url: String(url), init });
    if (hang) return new Promise(() => {});
    const path = new URL(url).pathname;
    if (path.endsWith("agent-manifest.json")) return Promise.resolve(Response.json(new URL(url).origin === new URL(SITE).origin ? MANIFEST : {}));
    if (path.endsWith("atlas.network.json")) return Promise.resolve(Response.json({ llm_config: { model_name: "m" }, tools: [{ name: "desk" }] }));
    return Promise.resolve(new Response("Not found", { status: 404 }));
  };
  return calls;
}

function upgrade(attrs) {
  const element = new Passport();
  for (const [name, value] of Object.entries(attrs)) element._attrs.set(name, value);
  element.isConnected = true;
  for (const [name, value] of Object.entries(attrs)) if (Passport.observedAttributes.includes(name)) element.attributeChangedCallback(name, null, value);
  element.connectedCallback();
  return element;
}

const find = (node, cls) => (node?.attrs?.get("class")?.split(" ").includes(cls) ? node : (node?.children || []).map((c) => find(c, cls)).find(Boolean));
const pill = (element) => find({ children: element.shadowRoot.children }, "pill")?.textContent;
async function settle(element) {
  for (let i = 0; i < 200 && (!element.shadowRoot.children.length || pill(element) === "VERIFYING"); i++) await new Promise((r) => setTimeout(r, 5));
}
const count = (calls, suffix) => calls.filter((c) => c.url.endsWith(suffix)).length;

test("an upgraded embed with src, verify-peers and verify-network checks once, not once per attribute", async () => {
  const calls = network();
  const element = upgrade({ src: SITE, "verify-peers": "", "verify-network": "" });
  await settle(element);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(pill(element), "Conformant");
  // Before v1.2.1 this page view sent each of these four times.
  assert.equal(count(calls, "atlas.example/agent-manifest.json"), 1);
  assert.equal(count(calls, "attestation.json"), 1);
  assert.equal(count(calls, "atlas.network.json"), 1);
  assert.equal(count(calls, "peer-a.example/agent-manifest.json"), 1);
  assert.equal(calls.length, 5);
  for (const { url, init } of calls) assert.deepEqual([init.credentials, init.redirect, init.referrerPolicy], ["omit", "error", "no-referrer"], url);
});

test("a newer check, or removing the card, cancels the reads still in flight", async () => {
  const calls = network({ hang: true });
  const element = upgrade({ src: SITE });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls.length, 1);
  element.refresh(); // "Re-check live"
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.signal.aborted, true, "the superseded read is cancelled");
  assert.equal(calls[1].init.signal.aborted, false);
  element.isConnected = false;
  element.disconnectedCallback();
  assert.equal(calls[1].init.signal.aborted, true, "a removed card stops reading");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(pill(element), "VERIFYING", "a cancelled check renders nothing over the card");
});

test("a check that throws shows a failed card instead of spinning on VERIFYING", async () => {
  globalThis.fetch = undefined; // as on a page that stubs fetch out
  const element = upgrade({ src: SITE });
  await settle(element);
  assert.equal(pill(element), "Check Failed");
  assert.match(find({ children: element.shadowRoot.children }, "err").textContent, /could not finish/);
});

test("setPassport renders at once and, when connected, rechecks peers once", async () => {
  const calls = network();
  const element = upgrade({ "verify-peers": "" });
  element.setPassport({ ok: true, base: SITE, origin: "https://atlas.example", brand: "Atlas", score: 90, tierLabel: "Attested", allowedPeers: MANIFEST.allowed_peers, attestation: {} });
  assert.equal(pill(element), "90/100 Attested");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(count(calls, "peer-a.example/agent-manifest.json"), 1);
  assert.equal(count(calls, "atlas.example/agent-manifest.json"), 0, "a hydrated card does not re-read the site");
});
