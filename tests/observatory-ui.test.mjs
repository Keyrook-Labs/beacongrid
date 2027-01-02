import assert from "node:assert/strict";
import test from "node:test";
import { BEACONGRID, FIELDCRAFT, fakeFetch, fieldcraftBridge } from "./helpers.mjs";
import { TrustRegistry, localPeers } from "../site/registry-core.js";
import { buildSriPin, probeSite } from "../site/verifier.js";

class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.attributes = new Map();
    this.events = new Map();
    this.dataset = {};
    this.isConnected = false;
  }
  get textContent() { return this.text ?? this.children.map((child) => child.textContent).join(""); }
  set textContent(text) { this.text = text; }
  get all() { return [this, ...this.children.flatMap((child) => child.all)]; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  addEventListener(name, listener) { this.events.set(name, listener); }
  attachShadow() { return (this.shadowRoot = new Element("shadow-root")); }
}

const elements = new Map();
const components = new Map();
const find = (root, name) => root.all.find((node) => (node.className || node.getAttribute("class"))?.split(" ").includes(name));
const root = (selector) => {
  if (!elements.has(selector)) elements.set(selector, new Element(selector));
  return elements.get(selector);
};

// Supply the browser primitives used by the production renderers and custom element.
globalThis.Node = Element;
globalThis.HTMLElement = Element;
globalThis.customElements = {
  define: (tag, constructor) => components.set(tag, constructor),
  get: (tag) => components.get(tag),
};
globalThis.document = {
  createElement: (tag) => components.has(tag) ? new (components.get(tag))() : new Element(tag),
  createElementNS: (_ns, tag) => new Element(tag),
  createTextNode: (text) => Object.assign(new Element("#text"), { text }),
  querySelector: (selector) => selector.startsWith("meta") ? null : root(selector),
  querySelectorAll: (selector) => selector === "#dir-tiers input" ? root("#dir-tiers").children : [],
};

const { BeaconUI } = await import("../site/page-ui.js");

test("all four KPIs have SVG rings and Issues matches the legend, bar and tier filters", (t) => {
  const entry = (name, status, bridgeShares = false) => ({ id: name, name, snapshot: { status, bridgeShares } });
  BeaconUI.registry = new TrustRegistry();
  BeaconUI.registry.entries = [
    ...localPeers(BEACONGRID),
    entry("bridge", "reachable", true), entry("readable", "reachable"),
    entry("CORS with bridge", "cors-missing", true), entry("HTTP", "http-403"),
    entry("offline", "unreachable"), entry("broken", "invalid-json"),
  ];
  const checks = ["reachable", "local-peer", "cors-missing", "unreachable", "invalid"].map((value) => Object.assign(new Element("input"), { value }));
  root("#dir-tiers").replaceChildren(...checks);
  t.mock.method(BeaconUI, "renderList", () => {});
  BeaconUI.renderHealth(BeaconUI.registry.summary());
  const health = root("#dir-health");
  const kpis = find(health, "kpis").children;
  assert.deepEqual(kpis.map((kpi) => find(kpi, "kpi-label").textContent), ["Reachable", "Bridge", "Closed policy", "Issues"]);
  assert.ok(kpis.every((kpi) => kpi.children[0].tag === "svg"));
  const issues = kpis.at(-1);
  assert.equal(find(issues, "kpi-n").textContent, "4");
  assert.equal(issues.getAttribute("title"), "1 No CORS · 2 Blocked · 1 Invalid JSON");
  const dash = issues.children[0].children[1].getAttribute("stroke-dasharray").split(" ").map(Number);
  assert.ok(Math.abs(dash[0] / dash[1] - 4 / 7) < 0.002);
  const legend = find(health, "seg-legend").children;
  assert.deepEqual(legend.map((item) => item.children.slice(1).map((node) => node.textContent)), [
    ["Bridge declared", "2"], ["Reachable only", "1"], ["No CORS", "1"], ["Blocked", "2"], ["Invalid JSON", "1"],
  ]);
  assert.equal(find(kpis[1], "kpi-n").textContent, legend[0].children[2].textContent);
  assert.deepEqual(find(health, "seg-bar").children.map((node) => node.getAttribute("style")), ["flex-grow:2", "flex-grow:1", "flex-grow:1", "flex-grow:2", "flex-grow:1"]);
  const matches = [["fieldcraft-optical", "bridge"], ["readable"], ["CORS with bridge"], ["HTTP", "offline"], ["broken"]];
  legend.forEach((item, i) => {
    item.events.get("click")();
    assert.deepEqual(BeaconUI.filterAll().map((entry) => entry.id), matches[i]);
  });
  assert.deepEqual(checks.filter((box) => box.checked).map((box) => box.value), ["invalid"]);
});

test("the playground mounts the live passport and copies matching two-line HTML for either peer", async (t) => {
  t.mock.property(globalThis, "fetch", fakeFetch());
  globalThis.location = new URL(`${BEACONGRID}?tab=playground`);
  const clipboard = [];
  Object.defineProperty(globalThis.navigator, "clipboard", { value: { writeText: async (text) => clipboard.push(text) } });
  const card = root("#passport-embed");
  for (const target of [FIELDCRAFT, BEACONGRID]) {
    BeaconUI.embedPeer = target === FIELDCRAFT ? null : target;
    BeaconUI.showPassportEmbed();
    const widget = card.all.find((node) => node instanceof customElements.get("beacongrid-passport"));
    assert.equal(widget.getAttribute("src"), target);
    assert.ok(widget.hasAttribute("verify-network") && widget.hasAttribute("verify-peers"));
    const recheck = card.all.find((node) => node.tag === "button" && node.textContent === "Re-check live");
    await recheck.events.get("click")();
    assert.equal(find(widget.shadowRoot, "pill").textContent, "Attested");
    assert.match(widget.shadowRoot.textContent, /BYOK HygieneClean.*Network Graph\d+ agents/);
    if (target === BEACONGRID) assert.match(widget.shadowRoot.textContent, /Closed · 5 peers · 1\/5 reachable/);
    const copy = card.all.find((node) => node.getAttribute("id") === "passport-embed-copy");
    await copy.events.get("click")();
    assert.equal(clipboard.at(-1), find(card, "embed-code").textContent);
    assert.deepEqual(clipboard.at(-1).split("\n"), [
      `<script type="module" src="${BEACONGRID}lib/beacongrid-passport.js"></script>`,
      `<beacongrid-passport src="${target}" verify-peers verify-network></beacongrid-passport>`,
    ]);
    assert.ok(card.all.some((node) => node.getAttribute("role") === "status" && node.textContent === "Embed HTML copied."));
  }
});

test("Verifier copies the displayed passport's SRI pin and reports clipboard success or failure", async (t) => {
  const passport = await probeSite(FIELDCRAFT, { fetch: fakeFetch(), bridgeProbe: fieldcraftBridge });
  t.mock.method(BeaconUI, "home", () => BEACONGRID);
  const copy = t.mock.method(BeaconUI, "copyText", async () => true);
  const bar = BeaconUI.shareBar(passport);
  const button = bar.all.find((node) => node.textContent === "Copy SRI Pin");
  await button.events.get("click")();
  assert.equal(copy.mock.calls[0].arguments[0], JSON.stringify(buildSriPin(passport), null, 2));
  assert.match(find(bar, "share-status").textContent, /SRI pin copied/);
  copy.mock.mockImplementation(async () => false);
  await button.events.get("click")();
  assert.match(find(bar, "share-status").textContent, /clipboard/i);
  clearTimeout(button.flashTimer);
});
