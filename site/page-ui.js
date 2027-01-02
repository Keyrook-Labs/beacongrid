// BeaconGrid's page UI: the directory, the verifier report, the ledger, the agentify-dom
// playground and the walkthrough. Every value read from another site goes into the page
// through textContent, never as HTML.
import { CATEGORIES, SNAPSHOT_TIERS, TrustLedger, declaresAction, ecosystemCensus, entryView, formatCensusMarkdown, localPeerBase, pickReachablePeer, rank, snapshotTier, topDeclaredActions } from "./registry-core.js";
import { DIRECTORY_META, FEATURED_META } from "./directory-data.js";
import { CHECKS, browserBridgeCall, buildSriPin, publisherKey } from "./verifier.js";
import { STEPS, journeySteps } from "./journey.js";
import { PRESETS, buildComparison, comparisonToMarkdown, presetOf, presetPair, presetsFor, readDeclaredScope, siteName } from "./compare.js";
import { RUNS, benchmarkBridge, formatBytes, formatMs, sharedScale } from "./bridge-bench.js";
import { PUBLIC_HOME, badgeMarkdown, embedSnippet, parseProbeParam, passportFilename, passportReportText, probePermalink, scoreTone } from "./passport-share.js";
import { auditFilename, auditJson, auditMarkdown, auditReport, redactDeep } from "./audit-export.js";
import { createWireTrace, frameText, traceSummary, tracedClient } from "./wire-trace.js";
import { SUITE_FILENAME, SUITE_ID, SUITE_STATUS, runSuite, suiteMarkdown, suiteReport, suiteSummary, suiteTargets } from "./suite.js";
import { CATEGORIES as DIRECTIVES, revealSegments, scanPeer } from "./injection-guard.js";
import { simulateInjection } from "./injection-drill.js";
import { formatMeshMarkdown, formatMeshSummary, probePartnerMesh, renderMeshTopologySvg } from "./partner-mesh.js";
import "./lib/beacongrid-passport.js";

export { scoreTone };

/** Visible labels for the compare pills; each button's aria-label keeps the full preset label. */
const COMPARE_SHORT = {
  portdesk: "PortDesk",
  harborquote: "HarborQuote",
  r7: "R7 Mesh",
  landedgate: "LandedGate",
  symbiomesh: "SymbioMesh",
  verimesh: "VeriMesh",
  "taught-elsewhere": "Taught Else",
  fieldsense: "FieldSense",
  clearport: "ClearPort",
  landeddesk: "LandedDesk",
};

/** The idle Verifier's four pillars: every check in verifier.js once, weights read from there. */
const PILLARS = [
  ["Transport & CORS", ["transport", "manifest"]],
  ["Manifest & Network Integrity", ["manifest_shape", "network"]],
  ["Bridge & Peer Scope", ["peer_policy", "bridge", "caller_origins"]],
  ["Discovery & ECDSA P-256 Attestation", ["secrets", "discovery", "links", "attestation"]],
];

/** Make an element: h("td", {class: "mono", title: "..."}, "text", child). */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "on") for (const [event, fn] of Object.entries(value)) node.addEventListener(event, fn);
    else if (key in node && typeof value !== "string") node[key] = value;
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const $ = (selector) => document.querySelector(selector);
const short = (hex, n = 12) => (hex ? `${hex.slice(0, n)}…${hex.slice(-4)}` : "—");
const hostOf = (url) => { try { const u = new URL(url); return `${u.host}${u.pathname === "/" ? "" : u.pathname}`; } catch { return String(url); } };

export const TIER_LABEL = { reachable: "Reachable", "cors-missing": "No CORS", unreachable: "Unreachable", invalid: "Invalid JSON", "local-peer": "Local peer" };
const READABLE_TIERS = ["reachable", "local-peer"];
const ISSUE_SEGMENTS = [
  { key: "cors", tier: "cors-missing", label: "No CORS", hint: "The manifest lacks a CORS header" },
  { key: "blocked", tier: "unreachable", label: "Blocked", hint: "The manifest could not be reached" },
  { key: "invalid", tier: "invalid", label: "Invalid JSON", hint: "The manifest is not valid JSON" },
];
const MARK = { pass: "✓", partial: "◐", warn: "!", fail: "✕", unchecked: "–", info: "i" };
/** One-line check names for the inspector's card and the comparison; the full report shows each full label. */
const CARD_LABEL = {
  transport: "HTTPS transport", manifest: "Manifest readable cross-origin", manifest_shape: "Manifest names network and router",
  network: "Network file with its front agent", peer_policy: "Closed peer policy", secrets: "No credentials in public files",
  bridge: "Action bridge answers", caller_origins: "No writes shared with strangers", discovery: "Discovery files",
  links: "links.json peer map", attestation: "ECDSA P-256 attestation",
};
/** Checks whose differences the comparison's posture table already puts in words. */
const IN_POSTURE = new Set(["transport", "manifest", "peer_policy", "bridge", "caller_origins", "attestation"]);
/** The scorecard's words and tone for each attestationStatus(). */
const ATTESTATION_LABEL = {
  verified: ["Verified", "good"], "origin-mismatch": ["Origin mismatch", "warn"], incomplete: ["Partly verified", "warn"],
  absent: ["None published", "bad"], tampered: ["Tampered", "bad"], invalid: ["Invalid", "bad"], unchecked: ["Not checked", "warn"],
};
const SUITE_BADGE = { verified: "ok", review: "tier-partial", failed: "bad" };
/** The badge class for each keyContinuity tone. */
const CONTINUITY_BADGE = { good: "ok", warn: "tier-partial", bad: "bad", neutral: "muted" };
/** What the snapshot's "Bridge declared" means: a manifest was read, no bridge was called. */
const BRIDGE_DECLARED = "Snapshot check of the manifest's bridge declaration: the site declares an action bridge and the bridge's manifest names an actions module. No bridge was called. Probe live or Verify 3-Origin Suite calls it live";
const STEP_MARK = { done: "✓", failed: "!", skipped: "–" };
const STEP_STATE = { done: "done", current: "current step", todo: "to do", failed: "failed", skipped: "not available" };
/** Where each journey step happens, in the directory's inspector and in a full report. */
const INSPECTOR_TARGETS = { probe: "#insp-probe", call: "#insp-call", pin: "#insp-pin" };
const REPORT_TARGETS = { probe: "#report .report-head h2", call: "#report .bridge-action button:not(:disabled)", pin: "#pin-box button" };

/** A small status badge, colored by class. */
export function badge(kind, text) {
  return h("span", { class: `badge ${kind}` }, text);
}

const SVG_NS = "http://www.w3.org/2000/svg";
function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  node.append(...children);
  return node;
}

/** A radial gauge ring with the score over 100 in the middle. */
function gauge(passport, size = 76) {
  const r = 30;
  const circumference = 2 * Math.PI * r;
  const score = passport ? Math.max(0, Math.min(100, Number(passport.score) || 0)) : 0;
  const ring = svg("svg", { viewBox: "0 0 72 72", width: size, height: size, "aria-hidden": "true" },
    svg("circle", { class: "gauge-track", cx: 36, cy: 36, r, fill: "none", "stroke-width": 6 }));
  if (score > 0) ring.append(svg("circle", { class: "gauge-value", cx: 36, cy: 36, r, fill: "none", "stroke-width": 6, "stroke-linecap": "round", "stroke-dasharray": `${(circumference * score / 100).toFixed(2)} ${circumference.toFixed(2)}`, transform: "rotate(-90 36 36)" }));
  return h("div", { class: `gauge tone-${scoreTone(passport)}`, style: `width:${size}px;height:${size}px`, role: "img", "aria-label": passport ? `Trust score ${passport.score} of 100` : "Not scored yet" },
    ring,
    h("span", { class: "gauge-num mono" }, passport ? String(passport.score) : "—", h("small", {}, "/100")),
  );
}

/** A caliper scale from 0 to `end` ms: the calls' range as a bar, the median as a mark. */
function latencyScale(stats, end) {
  const x = (ms) => Math.min(100, (ms / end) * 100);
  const ticks = Array.from({ length: 21 }, (_, i) => svg("line", { class: "tick", x1: i * 5, x2: i * 5, y1: i % 10 === 0 ? 2 : i % 2 === 0 ? 5.5 : 7.5, y2: 10 }));
  return h("div", { class: "bench-scale", role: "img", "aria-label": `Round trips from ${formatMs(stats.min)} to ${formatMs(stats.max)} ms on a scale of 0 to ${end} ms` },
    h("span", { class: "mono" }, "0"),
    svg("svg", { viewBox: "0 0 100 12", preserveAspectRatio: "none", width: "100%", height: 12, "aria-hidden": "true" },
      svg("line", { class: "tick", x1: 0, x2: 100, y1: 10, y2: 10 }), ...ticks,
      svg("rect", { class: "range", x: x(stats.min), width: Math.max(0.8, x(stats.max) - x(stats.min)), y: 4.5, height: 4 }),
      svg("line", { class: "median", x1: x(stats.median), x2: x(stats.median), y1: 0, y2: 12 })),
    h("span", { class: "mono" }, `${end} ms`));
}

/** The gauge, the tier and a caption. */
function scoreBlock(passport, large = false) {
  return h("div", { class: `score ${large ? "large" : ""}` },
    gauge(passport, large ? 92 : 76),
    h("div", { class: "score-meta" },
      h("span", { class: "score-title" }, "Trust passport"),
      badge(`tier-${passport.tier}`, passport.tierLabel || passport.tier),
    ),
  );
}

/** Deterministic architectural SVG monogram avatar for directory entries. */
const CAT_PALETTE = [
  ["#eae6dc", "#14161a", "#9b9486"],
  ["#e1e4e2", "#2e3b3a", "#a3aca8"],
  ["#efe6d4", "#574424", "#c4b28e"],
  ["#14161a", "#fcfbf8", "#14161a"],
  ["#fcfbf8", "#14161a", "#14161a"],
  ["#ecdfd6", "#5a392c", "#c6ab9d"],
  ["#dfe1e5", "#333a45", "#a6acb5"],
];
function siteMonogram(entry, size = 28) {
  const key = String(entry.category || entry.name || "site");
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  const [bg, fg, bd] = CAT_PALETTE[hash % CAT_PALETTE.length];
  const words = String(entry.name || "?").replace(/[^A-Za-z0-9\s-]/g, "").trim().split(/[\s-]+/).filter(Boolean);
  const letters = (words.length >= 2 ? words[0][0] + words[1][0] : (words[0] || "?").slice(0, 2)).toUpperCase();
  const hasBridge = Boolean(entry.snapshot?.bridgeShares);
  const badgeSvg = svg("svg", { class: "site-mono", viewBox: "0 0 28 28", width: size, height: size, "aria-hidden": "true" },
    svg("rect", { x: 0.75, y: 0.75, width: 26.5, height: 26.5, rx: 1.5, fill: bg, stroke: bd, "stroke-width": 1.2 }),
    svg("text", { x: 14, y: 17.5, "text-anchor": "middle", fill: fg, "font-family": "var(--mono)", "font-size": 10.5, "font-weight": 700, "letter-spacing": "0.02em" }, letters));
  if (hasBridge) {
    badgeSvg.append(svg("rect", { x: 20, y: 1.5, width: 6.5, height: 6.5, fill: "#14161a", stroke: "#fcfbf8", "stroke-width": 1.4 }));
  }
  return badgeSvg;
}

/** Mini radial donut ring for observatory KPI metrics. */
function miniDonut(ratio, stroke) {
  const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
  const r = 9;
  const c = 2 * Math.PI * r;
  const ring = svg("svg", { class: "kpi-donut", viewBox: "0 0 24 24", width: 22, height: 22, "aria-hidden": "true" },
    svg("circle", { cx: 12, cy: 12, r, fill: "none", stroke: "#cfc9bc", "stroke-width": 3 }));
  if (clamped > 0) ring.append(svg("circle", { cx: 12, cy: 12, r, fill: "none", stroke, "stroke-width": 3, "stroke-linecap": "round", "stroke-dasharray": `${(c * clamped).toFixed(1)} ${c.toFixed(1)}`, transform: "rotate(-90 12 12)" }));
  return ring;
}

/** Compact visual 11-segment check posture bar for the inspector card. */
function checkStrip(passport) {
  return h("div", { class: "check-strip", role: "img", "aria-label": `${passport.checks.filter((c) => c.status === "pass").length} of ${passport.checks.length} checks passed` },
    passport.checks.map((c) => h("span", { class: `check-seg ${c.status}`, title: `${CARD_LABEL[c.id] || c.label}: ${c.points}/${c.weight} (${c.status})` })),
  );
}

/** The passport's checks as a checklist: mark, label, optional detail, points. */
function checkList(passport, withDetail = true) {
  return h("ul", { class: `checklist ${withDetail ? "full" : "compact-grid"}` }, passport.checks.map((c) => h("li", { class: `check ${c.status}`, title: withDetail ? null : `${c.label}: ${c.detail}` },
    h("span", { class: `mark-dot ${c.status}`, title: c.status, "aria-label": c.status }, MARK[c.status] || "?"),
    h("span", { class: "check-text" }, h("span", { class: "check-label" }, withDetail ? c.label : CARD_LABEL[c.id] || c.label), withDetail ? h("span", { class: "check-detail" }, c.detail) : null),
    h("span", { class: "check-pts mono" }, `${c.points}/${c.weight}`),
  )));
}

/** A call and its redacted answer, as the code card shows them. */
function answerText(result, limit) {
  return JSON.stringify(redactDeep(result.ok ? result.value : { error: result.reason }), null, 2).slice(0, limit);
}

/** Example arguments for a shared read, from its schema: enum[0], minimum, false. */
export function sampleArgs(schema) {
  const args = {};
  for (const key of schema?.required || []) {
    const s = schema.properties[key] || {};
    if (s.enum) args[key] = s.enum[0];
    else if (s.type === "integer" || s.type === "number") args[key] = s.minimum ?? 1;
    else if (s.type === "boolean") args[key] = false;
    else args[key] = "";
  }
  return args;
}

export class BeaconUI {
  /** `action` is an exact declared-action name, set by a capability chip. */
  static filters = { query: "", capability: "", action: "", tiers: new Set(), category: "", callable: null, closedPolicy: false };
  static selectedId = null;
  static reportBase = null;
  static embedPeer = null;
  static previews = new Map();
  /** The peer the trust workflow ribbon follows: the last one selected or probed. */
  static journeyBase = null;
  /** The last bridge test call of each peer in this session: base → {name, ok}. */
  static testCalls = new Map();
  static compareRun = 0;
  static suiteRun = 0;
  /** Each passport's latest bridge benchmark, and its declared callerOrigins, for the audit export. */
  static benchmarks = new WeakMap();
  static scopes = new WeakMap();
  /** The key-swap drill running on a passport. A new probe makes a new passport, so it ends. */
  static drills = new WeakMap();
  /** The prompt-injection drill shown on a passport, and its last result, kept for the audit. */
  static injections = new WeakMap();
  static injectionProofs = new WeakMap();

  static start(App) {
    BeaconUI.App = App;
    BeaconUI.registry = App.registry;
    BeaconUI.page = App.page;
    $("#origin-note").textContent = `origin ${location.origin}`;
    BeaconUI.setupTabs();
    BeaconUI.setupJourney();
    BeaconUI.setupDirectory();
    BeaconUI.setupVerifier();
    BeaconUI.setupCompare();
    BeaconUI.setupLedger();
    BeaconUI.registry.onChange(BeaconUI.onRegistryChange);
    BeaconUI.renderMeta();
    import("./playground.js").then((m) => m.Playground.mount()).catch((error) => console.error("Playground failed", error));
    import("./walkthrough.js").then((m) => m.Walkthrough.mount(App)).catch((error) => console.error("Walkthrough failed", error));
    BeaconUI.applyDeepLink();
  }

  /**
   * ?probe=<https://...> opens the verifier and probes the site at once: the permalink that
   * README badges link to. ?compare=<preset id> runs a side-by-side preset. ?suite=3origin
   * runs the 3-Origin Ecosystem Suite. ?tab=ledger&drill=tamper runs the receipt drill.
   * ?tab=<name> and
   * ?select=<id> pick another tab and a directory entry; ?probe=fieldcraft names the partner
   * that ships with BeaconGrid.
   */
  static applyDeepLink() {
    const params = new URLSearchParams(location.search);
    const hash = location.hash.replace("#", "");
    const probe = params.get("probe");
    const compare = params.get("compare");
    const suite = params.get("suite");
    const drill = params.get("drill");
    const tab = params.get("tab") || (["directory", "verifier", "ledger", "playground", "agent"].includes(hash) ? hash : probe !== null || compare !== null || suite !== null ? "verifier" : "directory");
    BeaconUI.selectTab(tab, false);
    const select = params.get("select");
    if (select) BeaconUI.select(select);
    if (tab === "ledger" && drill === "tamper") {
      BeaconUI.simulateLedgerTamper();
      return;
    }
    if (suite !== null) {
      if (suite === SUITE_ID) BeaconUI.runSuite();
      else $("#report").replaceChildren(h("p", { class: "diag" }, `Not run: ?suite= takes ${SUITE_ID}.`));
      return;
    }
    if (compare !== null) {
      if (presetPair(compare, localPeerBase(location.href))) BeaconUI.runPreset(compare);
      else $("#report").replaceChildren(h("p", { class: "diag" }, `Not compared: ?compare= takes ${PRESETS.map((x) => x.id).join(" or ")}.`));
      return;
    }
    if (probe === null) return;
    const checked = probe === "fieldcraft" ? { ok: true, url: localPeerBase(location.href) } : parseProbeParam(probe);
    if (!checked.ok) {
      BeaconUI.selectTab("verifier", false);
      $("#report").replaceChildren(h("p", { class: "diag" }, `Not probed: ${checked.reason}`));
      return;
    }
    if (tab === "verifier") BeaconUI.runReport(checked.url, { autoDrill: drill === "injection" });
    else BeaconUI.probeSelected(checked.url);
  }

  /** BeaconGrid's own address for permalinks: the hosted one in a Pages build, else this page. */
  static home() {
    const named = document.querySelector('meta[name="beacongrid-public-url"]')?.getAttribute("content");
    if (named) return named;
    return /^https?:$/.test(location.protocol) ? new URL("./", location.href).href : PUBLIC_HOME;
  }

  static onRegistryChange(kind, passport) {
    if (kind === "probe" && passport?.manifestSha256) {
      BeaconUI.embedPeer = passport.base;
      if (document.body.dataset.tab === "playground") BeaconUI.showPassportEmbed();
    }
    BeaconUI.renderMeta();
    BeaconUI.renderLedger();
    if (BeaconUI.selectedId) BeaconUI.renderInspector();
    BeaconUI.refreshTofu();
    // A pin or revocation also changes the open report's pin line.
    const box = $("#pin-box");
    const open = kind !== "probe" && box ? BeaconUI.registry.passportFor(BeaconUI.reportBase) : null;
    if (open?.ok) box.replaceChildren(...BeaconUI.pinBox(open));
    BeaconUI.renderJourney();
  }

  static renderMeta() {
    const summary = BeaconUI.registry.summary();
    const pins = BeaconUI.registry.ledger.activePins().length;
    const readable = BeaconUI.registry.entries.filter((e) => READABLE_TIERS.includes(snapshotTier(e)));
    const bridges = readable.filter((e) => e.snapshot?.bridgeShares).length;
    const items = [
      ["Listed", summary.indexed],
      ["Reachable", readable.length],
      ["Bridge declared", bridges, `${BRIDGE_DECLARED}.`],
      ["Snapshot", DIRECTORY_META.snapshotAt.slice(0, 10)],
      ["Ledger", `v${BeaconUI.registry.version}`],
    ];
    $("#registry-meta").replaceChildren(...items.map(([k, v, title]) => h("div", { title }, h("dt", {}, k), h("dd", { class: "mono" }, String(v)))));
    $("#ledger-count").textContent = String(pins);
  }

  // ---- Tabs ----
  static setupTabs() {
    // The main tab bar only: the playground's generated file tabs are tabs too.
    for (const tab of document.querySelectorAll(".tabs [role=tab]")) {
      tab.addEventListener("click", () => BeaconUI.selectTab(tab.dataset.tab));
      tab.addEventListener("keydown", (event) => {
        const tabs = [...document.querySelectorAll(".tabs [role=tab]")];
        const i = tabs.indexOf(tab);
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
          const next = tabs[(i + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
          next.focus();
          BeaconUI.selectTab(next.dataset.tab);
        }
      });
    }
    window.addEventListener("hashchange", () => {
      const name = location.hash.replace("#", "");
      if (document.querySelector(`[data-tab="${name}"]`)) BeaconUI.selectTab(name, false);
    });
  }

  static selectTab(name, updateHash = true) {
    document.body.dataset.tab = name;
    for (const tab of document.querySelectorAll(".tabs [role=tab]")) {
      const on = tab.dataset.tab === name;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !on;
    }
    if (name === "playground") BeaconUI.showPassportEmbed();
    if (updateHash && location.hash !== `#${name}`) history.replaceState(null, "", `${location.pathname}${location.search}#${name}`);
  }

  /** Show the real embed, and keep the copied HTML pointed at the same peer. */
  static showPassportEmbed() {
    const slot = $("#passport-embed");
    const base = BeaconUI.embedPeer || localPeerBase(location.href);
    if (slot.dataset.peer === base) return;
    slot.dataset.peer = base;
    const home = BeaconUI.home();
    const snippet = embedSnippet({ base }, home, { verifyPeers: true, verifyNetwork: true });
    const widget = h("beacongrid-passport", { src: base, home, "verify-peers": "", "verify-network": "" });
    const status = h("span", { class: "muted small", role: "status" });
    const copy = h("button", { type: "button", id: "passport-embed-copy", class: "small", on: { click: async () => {
      status.textContent = await BeaconUI.copyText(snippet) ? "Embed HTML copied." : "Clipboard unavailable. Select and copy the HTML below.";
    } } }, "Copy Embed HTML");
    slot.replaceChildren(
      h("div", { class: "embed-tool-head" },
        h("div", {}, h("h2", { id: "passport-embed-title" }, "Embeddable Trust Passport"),
          h("p", { class: "muted" }, "Add live OAW trust checks to any site with two lines of HTML.")),
        h("ul", { class: "embed-capabilities", "aria-label": "Passport capabilities" },
          ["Web Crypto ECDSA P-256", "BYOK Zero-Proxy Check", "Network + Peer Mesh", "0 Deps · Shadow DOM"].map((label) => h("li", {}, label)))),
      h("div", { class: "embed-tool-grid" },
        h("div", { class: "embed-live" },
          h("div", { class: "embed-pane-head" }, h("h3", {}, "Live preview"),
            h("button", { type: "button", class: "secondary small", on: { click: () => widget.refresh() } }, "Re-check live")),
          widget),
        h("div", { class: "embed-snippet" },
          h("div", { class: "embed-pane-head" }, h("h3", { id: "passport-snippet-title" }, "Embed HTML"), copy),
          h("pre", { class: "code embed-code", tabindex: "0", "aria-labelledby": "passport-snippet-title" }, h("code", {}, snippet)),
          status)),
    );
  }

  // ---- Directory ----
  static setupDirectory() {
    const summary = BeaconUI.registry.summary();
    const tiers = $("#dir-tiers");
    for (const tier of SNAPSHOT_TIERS) {
      if (!summary.tiers[tier]) continue;
      const box = h("input", { type: "checkbox", value: tier, on: { change: () => { box.checked ? BeaconUI.filters.tiers.add(tier) : BeaconUI.filters.tiers.delete(tier); BeaconUI.renderList(); } } });
      tiers.append(h("label", { class: "option" }, box, h("span", {}, TIER_LABEL[tier]), h("span", { class: "n mono" }, String(summary.tiers[tier]))));
    }
    const cats = $("#dir-categories");
    const all = h("button", { type: "button", class: "option-button on", "data-category": "", on: { click: () => BeaconUI.setCategory("") } }, h("span", {}, "All"), h("span", { class: "n mono" }, String(summary.indexed)));
    cats.append(all);
    const maxCat = Math.max(1, ...CATEGORIES.map((c) => summary.categories[c] || 0));
    for (const category of CATEGORIES) {
      const count = summary.categories[category];
      if (!count) continue;
      const pctW = ((count / maxCat) * 100).toFixed(1);
      cats.append(h("button", { type: "button", class: "option-button has-bar", "data-category": category, on: { click: () => BeaconUI.setCategory(category) } },
        h("span", { class: "cat-bar", style: `width:${pctW}%`, "aria-hidden": "true" }),
        h("span", { class: "cat-label" }, category),
        h("span", { class: "n mono" }, String(count))));
    }
    let timer;
    const typed = () => { clearTimeout(timer); timer = setTimeout(() => {
      const f = BeaconUI.filters;
      f.query = $("#dir-query").value;
      f.capability = $("#dir-capability").value;
      // Editing the field turns a chip's exact match back into a substring search.
      if (f.action !== f.capability) f.action = "";
      BeaconUI.renderList();
    }, 120); };
    $("#dir-query").addEventListener("input", typed);
    $("#dir-compare").addEventListener("click", () => BeaconUI.runPreset(PRESETS[0].id));
    $("#dir-capability").addEventListener("input", typed);
    $("#dir-callable").addEventListener("change", (event) => { BeaconUI.filters.callable = event.target.checked ? true : null; BeaconUI.renderList(); });
    $("#dir-closed").addEventListener("change", (event) => { BeaconUI.filters.closedPolicy = event.target.checked; BeaconUI.renderList(); });
    $("#dir-source").replaceChildren("Source: ", h("a", { href: DIRECTORY_META.source }, "cognizant-ai-labs/agentic-web · agentic_websites.md"), ` · snapshot read from Node on ${DIRECTORY_META.snapshotAt.slice(0, 16).replace("T", " ")} UTC · Probe live re-checks from your browser.`);
    BeaconUI.renderHealth(summary);
    BeaconUI.renderList();
    BeaconUI.select("fieldcraft-optical");
  }

  /**
   * The ecosystem health strip: every listed site in one proportional bar. Segments do not
   * overlap: readable bridge sites, other readable sites, No CORS, blocked and invalid
   * manifests. These are snapshot facts, and each legend item filters the
   * list. Beside the bar, the 3-Origin Suite (the primary action, which calls bridges live) and
   * a live audit of a random site; below, the most-declared actions, each a filter.
   */
  static renderHealth(summary) {
    const entries = BeaconUI.registry.entries;
    const readable = entries.filter((entry) => READABLE_TIERS.includes(snapshotTier(entry)));
    const bridges = readable.filter((entry) => entry.snapshot?.bridgeShares).length;
    const issues = ISSUE_SEGMENTS.map(({ tier, ...segment }) => ({
      ...segment,
      n: summary.tiers[tier] || 0,
      apply: () => BeaconUI.setHealthFilter({ tiers: [tier] }),
    }));
    const segments = [
      { key: "callable", label: "Bridge declared", n: bridges, hint: "Readable sites that declare a bridge with an actions module", apply: () => BeaconUI.setHealthFilter({ tiers: READABLE_TIERS, callable: true }) },
      { key: "reachable", label: "Reachable only", n: readable.length - bridges, hint: "Readable sites without a bridge with an actions module", apply: () => BeaconUI.setHealthFilter({ tiers: READABLE_TIERS, callable: false }) },
      ...issues,
    ];
    const total = entries.length || 1;
    const reachable = readable.length;
    const auditable = readable.filter((e) => !e.local && e.snapshot?.bridgeShares).length;
    const issueCount = issues.reduce((sum, issue) => sum + issue.n, 0);
    const issueBreakdown = issues.map((issue) => `${issue.n} ${issue.label}`).join(" · ");
    const census = ecosystemCensus(entries);
    const closedTotal = entries.filter((e) => e.snapshot?.peerPolicy === "closed").length;
    const pct = (n) => `${((n / total) * 100).toFixed(1)}%`;
    const stat = (n, label, tone, title, color) => h("div", { class: `kpi ${tone}`, title },
      miniDonut(n / total, color),
      h("span", { class: "kpi-stack" }, h("span", { class: "kpi-n mono" }, String(n)), h("span", { class: "kpi-label" }, label)));
    const top = topDeclaredActions(entries);
    const exportCensus = () => {
      const date = (DIRECTORY_META.snapshotAt || "").slice(0, 10) || "snapshot";
      BeaconUI.download(`beacongrid-oaw-census-${date}.md`, formatCensusMarkdown(census), "text/markdown;charset=utf-8");
    };
    $("#dir-health").replaceChildren(
      h("div", { class: "kpis" },
        stat(reachable, "Reachable", "tone-reach", `${pct(reachable)} CORS-reachable`, "#0a6b4b"),
        stat(bridges, "Bridge", "tone-good", "Readable sites that declare a bridge with an actions module", "#14161a"),
        h("button", {
          type: "button",
          class: "kpi kpi-btn tone-policy",
          id: "kpi-closed-policy",
          "aria-pressed": "false",
          title: `${closedTotal} indexed sites (${census.policies.closed} of ${census.tiers.reachable} official reachable) declare peer_policy.mode: "closed". Click to filter.`,
          on: { click: () => BeaconUI.setHealthFilter({ closedPolicy: true }) },
        }, miniDonut(closedTotal / total, "#14161a"), h("span", { class: "kpi-stack" }, h("span", { class: "kpi-n mono" }, String(closedTotal)), h("span", { class: "kpi-label" }, "Closed policy"))),
        stat(issueCount, "Issues", "tone-bad", issueBreakdown, "#b42318"),
      ),
      h("div", { class: "bar-row" },
        h("div", { class: "seg-bar", role: "img", "aria-label": segments.map((s) => `${s.n} ${s.label}`).join(", ") },
          segments.filter((s) => s.n).map((s) => h("span", { class: `seg seg-${s.key}`, style: `flex-grow:${s.n}`, title: `${s.n} ${s.label} (${pct(s.n)})` }))),
        h("button", { type: "button", class: "secondary small", id: "audit-random", title: `Pick one of the ${auditable} CORS-reachable sites that declare a bridge at random and probe it live`, on: { click: () => BeaconUI.auditRandomPeer() } }, "Audit Random Live Peer"),
        h("button", { type: "button", class: "small suite-chip", id: "verify-suite", title: "Probe BeaconGrid, Fieldcraft Optical and HarborQuote live, call a shared read on each bridge, and score the three side by side", on: { click: () => BeaconUI.runSuite() } },
          h("span", { class: "origin-marks", "aria-hidden": "true" }, h("i"), h("i"), h("i")), "Verify 3-Origin Suite"),
      ),
      h("div", { class: "seg-legend" }, segments.map((s) => h("button", { type: "button", class: "legend-item", title: `${s.hint}. Show only these.`, on: { click: s.apply } },
        h("span", { class: `swatch seg-${s.key}` }), h("span", {}, s.label), h("span", { class: "mono muted" }, String(s.n))))),
      h("div", { class: "caps", role: "group", "aria-labelledby": "caps-title" },
        h("div", { class: "caps-head" },
          h("span", { id: "caps-title", class: "caps-title", title: `Counted from each of the ${entries.length} listed sites' declared actions in the snapshot` }, `Most-declared actions across ${entries.length} sites`),
          h("span", { class: "caps-meta" },
            h("span", { class: "kpi-note muted" }, `${entries.filter((e) => !e.local).length} probed · ${DIRECTORY_META.snapshotAt.slice(0, 10)}`),
            h("button", { type: "button", class: "link census-export", id: "dir-export-census", title: `Download a Markdown Ecosystem Security Census for all ${census.sampleCount} official sites (reachability, peer_policy hygiene, bridges, top actions)`, on: { click: exportCensus } }, "Export Census (.md)"),
          ),
        ),
        h("div", { class: "caps-grid" }, top.map(({ name, sites }) => h("button", { type: "button", class: "cap", "data-action": name, "aria-pressed": "false", "aria-label": `${name}: ${sites} sites`, title: `Show the ${sites} sites that declare ${name}`, on: { click: () => BeaconUI.filterByAction(name) } },
          h("span", { class: "cap-name mono" }, name),
          h("span", { class: "cap-n mono" }, String(sites)),
        ))),
      ),
    );
  }

  /** A capability chip: show every site that declares the action. Pressing it again clears it. */
  static filterByAction(name) {
    BeaconUI.resetFilters(BeaconUI.filters.action === name ? {} : { capability: name, action: name });
    $("#dir-scroll").scrollTop = 0;
  }

  /** Clear every directory filter, apply `next`, and bring the controls in step. */
  static resetFilters(next = {}) {
    Object.assign(BeaconUI.filters, { query: "", capability: "", action: "", tiers: new Set(), category: "", callable: null, closedPolicy: false }, next);
    $("#dir-query").value = BeaconUI.filters.query;
    $("#dir-capability").value = BeaconUI.filters.capability;
    $("#dir-callable").checked = Boolean(BeaconUI.filters.callable);
    $("#dir-closed").checked = Boolean(BeaconUI.filters.closedPolicy);
    for (const box of document.querySelectorAll("#dir-tiers input")) box.checked = false;
    BeaconUI.setCategory(BeaconUI.filters.category);
  }

  /** Pick a random CORS-reachable site, show it in the list and probe it live. */
  static async auditRandomPeer() {
    const peer = pickReachablePeer(BeaconUI.registry.entries, { exclude: BeaconUI.selectedId });
    if (!peer) return;
    const button = $("#audit-random");
    button.disabled = true;
    button.textContent = "Auditing…";
    try {
      if (!BeaconUI.filterAll().includes(peer)) BeaconUI.resetFilters();
      BeaconUI.select(peer.id);
      $(`#dir-rows tr[data-id="${CSS.escape(peer.id)}"]`)?.scrollIntoView({ block: "center" });
      $("#inspector").scrollTop = 0;
      await BeaconUI.probeSelected(peer.base);
    } catch (error) {
      $("#insp-passport")?.append(h("p", { class: "diag" }, `The audit failed: ${error.message}`));
    } finally {
      button.disabled = false;
      button.textContent = "Audit Random Live Peer";
    }
  }

  /** Set the snapshot, callable and peer-policy filters from the health strip, and sync the checkboxes. */
  static setHealthFilter({ tiers = [], callable = null, closedPolicy = false }) {
    const f = BeaconUI.filters;
    const same = f.callable === callable && f.closedPolicy === closedPolicy && f.tiers.size === tiers.length && tiers.every((t) => f.tiers.has(t));
    f.tiers = new Set(same ? [] : tiers);
    f.callable = same ? null : callable;
    f.closedPolicy = same ? false : closedPolicy;
    for (const box of document.querySelectorAll("#dir-tiers input")) box.checked = f.tiers.has(box.value);
    $("#dir-callable").checked = f.callable === true;
    $("#dir-closed").checked = f.closedPolicy;
    BeaconUI.renderList();
  }

  static setCategory(category) {
    BeaconUI.filters.category = category;
    for (const button of document.querySelectorAll("#dir-categories .option-button")) button.classList.toggle("on", button.dataset.category === category);
    BeaconUI.renderList();
  }

  /** The page lists every match; the search action caps its result at 25 for the model. */
  static filterAll() {
    const f = BeaconUI.filters;
    const words = f.query.toLowerCase().split(/\s+/).filter(Boolean);
    const cap = f.capability.toLowerCase().replace(/^website_/, "");
    return BeaconUI.registry.entries.filter((e) => {
      const snap = e.snapshot || {};
      if (f.category && e.category !== f.category) return false;
      if (f.tiers.size && !f.tiers.has(snapshotTier(e))) return false;
      if (f.callable !== null && (snap.bridgeShares === true) !== f.callable) return false;
      if (f.closedPolicy && snap.peerPolicy !== "closed") return false;
      if (f.action) { if (!declaresAction(e, f.action)) return false; }
      else if (cap && !(snap.agentTools || []).some((t) => t.toLowerCase().includes(cap))) return false;
      const hay = `${e.name} ${e.description} ${e.category} ${e.url} ${(snap.agentTools || []).join(" ")}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }

  static renderList() {
    const entries = BeaconUI.filterAll();
    $("#dir-count").textContent = `${entries.length} of ${BeaconUI.registry.entries.length}`;
    for (const chip of document.querySelectorAll("#dir-health .cap")) chip.setAttribute("aria-pressed", String(chip.dataset.action === BeaconUI.filters.action));
    $("#kpi-closed-policy")?.setAttribute("aria-pressed", String(BeaconUI.filters.closedPolicy));
    const rows = entries.map((e) => {
      const tier = snapshotTier(e);
      const tools = e.snapshot?.agentTools?.length || 0;
      const row = h("tr", { class: `row ${e.id === BeaconUI.selectedId ? "selected" : ""}`, tabindex: "0", "data-id": e.id, "aria-selected": String(e.id === BeaconUI.selectedId),
        on: { click: () => BeaconUI.select(e.id), keydown: (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); BeaconUI.select(e.id); } } } },
        h("td", {}, h("div", { class: "site-cell" },
          siteMonogram(e, 28),
          h("div", { class: "site-meta" },
            h("span", { class: "site-name" }, e.name, e.local ? h("span", { class: "local-tag mono" }, "this repo") : e.featured ? h("span", { class: "local-tag mono", title: "A Keyrook Labs peer, not on the official list" }, "featured") : null),
            h("span", { class: "site-host mono" }, hostOf(e.base))))),
        h("td", { class: "cat" }, e.category),
        h("td", {}, badge(`snap-${tier}`, TIER_LABEL[tier])),
        h("td", { class: "num mono", title: e.snapshot?.bridgeShares ? "Bridge declared" : null }, tools ? `${tools}${e.snapshot.bridgeShares ? " ⇄" : ""}` : "—"),
      );
      return row;
    });
    $("#dir-rows").replaceChildren(...rows);
    if (!rows.length) $("#dir-rows").append(h("tr", {}, h("td", { colspan: "4", class: "muted empty-row" }, "No site matches these filters.")));
  }

  static select(id) {
    BeaconUI.selectedId = id;
    for (const row of document.querySelectorAll("#dir-rows tr.row")) {
      const on = row.dataset.id === id;
      row.classList.toggle("selected", on);
      row.setAttribute("aria-selected", String(on));
    }
    BeaconUI.renderInspector();
    if (BeaconUI.entry()) BeaconUI.focusPeer(BeaconUI.entry().base);
  }

  static entry() {
    return BeaconUI.registry.entries.find((e) => e.id === BeaconUI.selectedId) || null;
  }

  static renderInspector() {
    const panel = $("#inspector");
    const entry = BeaconUI.entry();
    if (!entry) { panel.replaceChildren(h("p", { class: "muted empty" }, "Select a site.")); return; }
    const view = entryView(entry);
    const snap = entry.snapshot || {};
    const passport = BeaconUI.registry.passportFor(entry.base);
    const tier = snapshotTier(entry);
    const readAt = (entry.featured ? FEATURED_META : DIRECTORY_META).snapshotAt.slice(0, 10);
    const facts = [
      ["Status", entry.local ? "Ships with BeaconGrid; probe it live." : `${entry.featured ? "Featured peer · " : ""}${TIER_LABEL[tier]}${snap.cors ? ` · CORS ${snap.cors}` : ""}`],
      snap.peerPolicy ? ["Peer policy", snap.peerPolicy] : null,
      ["Network URL", view.networkUrl || "—", "mono"],
      ["Manifest", view.manifestUrl, "mono"],
      ["Manifest SHA-256", snap.manifestSha256 ? short(snap.manifestSha256, 16) : "—", "mono"],
      entry.team ? ["Team", entry.team] : null,
    ].filter(Boolean);
    panel.replaceChildren(
      h("div", { class: "insp-head" },
        h("div", { class: "insp-head-left" },
          siteMonogram(entry, 34),
          h("div", { class: "insp-title" },
            h("h2", {}, entry.name),
            h("a", { class: "mono site-link", href: entry.url, target: "_blank", rel: "noopener noreferrer" }, hostOf(entry.url)))),
        badge(`snap-${tier}`, TIER_LABEL[tier]),
      ),
      h("p", { class: "insp-desc", title: entry.description }, entry.description),
      h("div", { id: "insp-passport", class: `passport-card tone-${scoreTone(passport)}` }, BeaconUI.passportCard(entry, passport)),
      view.declaredActions.length ? h("div", { class: "chips" }, h("span", { class: "chips-label" }, view.callableByPeers ? "Declared actions · bridge declared" : "Declared actions"), ...view.declaredActions.map((a) => h("code", { class: "chip" }, a))) : null,
      h("section", { class: "insp-snap", "aria-labelledby": "insp-snap-title" },
        h("div", { class: "insp-snap-head" }, h("h3", { id: "insp-snap-title" }, "Directory snapshot"), h("span", { class: "muted" }, entry.local ? "Not a live result" : `Read ${readAt} · not a live result`)),
        h("dl", { class: "kv compact" }, facts.map(([k, v, cls]) => [h("dt", {}, k), h("dd", { class: cls || "", title: k.includes("SHA") ? snap.manifestSha256 || "" : v }, v)]))),
    );
  }

  /** The inspector's Trust Passport card: gauge, controls, pin status, checklist. */
  static passportCard(entry, p) {
    const bridge = p?.bridge?.status === "connected" ? p.bridge : null;
    const read = bridge?.actions.find((a) => a.effect === "read") || null;
    const pinned = BeaconUI.registry.ledger.latestFor(entry.base);
    const pinLine = pinned ? (pinned.payload.kind === "pin" ? `Pinned as receipt #${pinned.payload.seq} at ${short(pinned.payload.manifestSha256, 10)}` : `Pin revoked (#${pinned.payload.seq})`) : "Not pinned in this browser";
    const out = h("pre", { class: "code call-out", hidden: true, tabindex: "0" });
    const callWire = h("div", { class: "wire-slot" });
    const bench = h("div", { class: "bench-slot", hidden: true, "aria-live": "polite" });
    const benchWire = h("div", { class: "wire-slot" });
    const target = BeaconUI.benchTarget(p);
    const pinBox = h("div", { class: "pin-status" });
    const controls = h("div", { class: "passport-actions" },
      h("button", { type: "button", id: "insp-probe", class: p ? null : "probe-cta", on: { click: () => BeaconUI.probeSelected(entry.base) } }, p ? "Probe" : "Probe live"),
      h("button", { type: "button", class: "secondary", id: "insp-call", disabled: !read, title: read ? `Calls the shared read ${read.name} on ${new URL(bridge.url).origin}, in a hidden frame` : "Probe first: needs an action bridge that shares a read with this origin",
        on: { click: async (event) => {
          const button = event.currentTarget;
          const args = sampleArgs(read.inputSchema);
          button.disabled = true;
          out.hidden = false;
          callWire.replaceChildren();
          out.textContent = `${read.name}(${JSON.stringify(args)}) on ${new URL(bridge.url).origin}…`;
          const { result, trace } = await BeaconUI.tracedCall(bridge.url, read.name, args);
          out.textContent = `${read.name}(${JSON.stringify(args)}) → ${result.ok ? "ok" : "refused"}\n${answerText(result, 4000)}`;
          callWire.replaceChildren(BeaconUI.wireView(trace, { open: true }));
          button.disabled = false;
          BeaconUI.noteCall(entry.base, read.name, result.ok);
        } } }, "Test-call"),
      h("button", { type: "button", class: "secondary", id: "insp-pin", disabled: !p?.ok, title: p?.ok ? "Sign a receipt binding this site to its manifest SHA-256. You confirm first." : "Probe first",
        on: { click: () => BeaconUI.pinFlow(entry.base, pinBox) } }, pinned?.payload.kind === "pin" ? "Re-pin" : "Pin key"),
    );
    const auditStatus = h("span", { class: "share-status small", role: "status", "aria-live": "polite" });
    const toolsRow = h("div", { class: "passport-tools" },
      h("button", { type: "button", class: "secondary small", id: "insp-bench", disabled: !target, title: target ? `Times ${RUNS} sequential calls of the shared read ${target.name} over one hidden frame` : "Probe first: needs an action bridge that shares a read with this origin",
        on: { click: (event) => BeaconUI.benchmarkInto(event.currentTarget, bench, benchWire, p, target) } }, "Bench 3×"),
      p ? BeaconUI.auditButtons([p], auditStatus) : null,
      auditStatus,
    );
    const fieldcraft = localPeerBase(location.href);
    const presets = presetsFor(entry.base, fieldcraft);
    const foot = !p && !presets.length ? null : h("div", { class: "card-foot" },
      p ? h("button", { type: "button", class: "link full-report", on: { click: () => { BeaconUI.selectTab("verifier"); BeaconUI.runReport(entry.base); } } }, "Full report →") : null,
      presets.length ? h("div", { class: "card-compare" }, h("span", { class: "compare-label muted" }, "Compare live:"),
        presets.map((preset) => h("button", { type: "button", class: "compare-pill", "data-compare": preset.id, title: preset.label, "aria-label": preset.label, on: { click: () => BeaconUI.runPreset(preset.id) } }, entry.base === fieldcraft ? (COMPARE_SHORT[preset.id] || preset.name) : "Fieldcraft"))) : null,
    );
    if (!p) {
      if (pinned?.payload.kind === "pin") pinBox.append(h("span", { class: "pin-status ok-text" }, `${pinLine} · probe to verify key`));
      const readyStrip = h("div", { class: "check-strip check-strip-ready", role: "img", "aria-label": "11 live checks queued: TLS, CORS, manifest, network, policy, secrets, bridge, scope, discovery, links, ECDSA" },
        ...["TLS", "CORS", "Manifest", "Network", "Policy", "Secrets", "Bridge", "Scope", "Discovery", "Links", "ECDSA P-256"].map((label) =>
          h("span", { class: "check-seg ready", title: `${label} — click Probe live to verify` })),
      );
      return [
        h("div", { class: "passport-top" }, gauge(null), h("div", { class: "score-meta" }, h("span", { class: "score-line" }, h("span", { class: "score-title" }, "Trust passport"), badge("muted", "Not probed")), h("span", { class: "muted small" }, "11 live checks · zero unprompted calls"), readyStrip)),
        controls,
        pinned?.payload.kind === "pin" ? pinBox : null,
        foot,
      ];
    }
    pinBox.replaceChildren(h("span", { class: pinned?.payload.kind === "pin" ? "ok-text" : "muted" }, pinLine));
    return [
      h("div", { class: "passport-top" },
        scoreBlock(p),
        p.ok ? h("dl", { class: "pin-mini" }, h("dt", {}, "SHA-256"), h("dd", { class: "mono", title: p.manifestSha256 }, short(p.manifestSha256, 10)), h("dt", {}, "Probed"), h("dd", { class: "mono" }, `${p.probedAt.slice(11, 19)} UTC`)) : null,
      ),
      BeaconUI.tofuSlot(p),
      controls,
      toolsRow,
      pinBox,
      out,
      callWire,
      bench,
      benchWire,
      p.ok ? checkStrip(p) : null,
      p.ok ? checkList(p, false) : h("p", { class: "diag" }, p.reason),
      p.ok && p.blockers.length ? h("p", { class: "diag" }, p.blockers.join(" ")) : null,
      foot,
    ];
  }

  // ---- Bridge benchmark ----
  /** The read a benchmark times: the first one the bridge shares, with sample arguments. */
  static benchTarget(p) {
    const bridge = p?.bridge?.status === "connected" ? p.bridge : null;
    const read = bridge?.actions.find((a) => a.effect === "read");
    return read ? { url: bridge.url, name: read.name, args: sampleArgs(read.inputSchema) } : null;
  }

  /** Time the read, keep it for the audit export, and count it as the ribbon's test call. */
  static async runBenchmark(passport, target) {
    const trace = createWireTrace({ bridgeUrl: target.url });
    const result = await benchmarkBridge(target.url, target.name, target.args, { createClient: tracedClient(trace) });
    BeaconUI.benchmarks.set(passport, { ...result, measuredAt: new Date().toISOString() });
    BeaconUI.noteCall(passport.base, target.name, result.passed > 0);
    return { result, trace };
  }

  static async benchmarkInto(button, slot, wireSlot, passport, target) {
    button.disabled = true;
    button.textContent = "Timing…";
    slot.hidden = false;
    wireSlot.replaceChildren();
    slot.replaceChildren(h("p", { class: "small muted" }, `Timing ${RUNS} calls of ${target.name} on ${new URL(target.url).origin}…`));
    const { result, trace } = await BeaconUI.runBenchmark(passport, target);
    slot.replaceChildren(BeaconUI.benchReadout(result, sharedScale([result])));
    wireSlot.replaceChildren(BeaconUI.wireView(trace, { open: true }));
    button.disabled = false;
    button.textContent = button.id === "insp-bench" ? "Bench 3×" : "Benchmark bridge (3×)";
  }

  /** min / median / max round trip, the scale, the answer size and the schema parity. */
  static benchReadout(result, end) {
    const call = `${result.name}(${JSON.stringify(redactDeep(result.args))})`;
    const head = h("div", { class: "bench-head" }, h("code", { title: call }, result.name), badge(result.ok ? "ok" : "bad", `${result.passed}/${result.runs} OK`));
    if (!result.stats) return h("div", { class: "bench" }, head, h("p", { class: "diag" }, result.reason || "No call passed."));
    const figure = (label, ms) => h("div", { class: `bench-figure ${label}` }, h("dt", {}, label), h("dd", { class: "mono" }, formatMs(ms), h("small", {}, " ms")));
    const notes = [
      `${formatBytes(result.bytes)} answer`,
      result.identical ? `same schema, identical ${result.runs}×` : result.ok ? "same schema, values differ" : null,
      `frame + handshake ${formatMs(result.connectMs)} ms`,
    ];
    return h("div", { class: "bench" },
      head,
      h("dl", { class: "bench-figures" }, figure("min", result.stats.min), figure("median", result.stats.median), figure("max", result.stats.max)),
      latencyScale(result.stats, end),
      h("p", { class: "bench-note mono" }, notes.filter(Boolean).join(" · ")),
      result.reason ? h("p", { class: "diag" }, result.reason) : null,
    );
  }

  static async probeSelected(base) {
    const button = $("#insp-probe");
    if (button) { button.disabled = true; button.textContent = "Probing…"; }
    await BeaconUI.page.probe_agent_site({ url: base });
    BeaconUI.renderInspector();
  }

  // ---- Key continuity (trust on first use) ----
  /** A Trust Passport's key-continuity panel, refilled when the ledger or a probe changes. */
  static tofuSlot(passport) {
    const slot = h("div", { class: "tofu-slot", "data-tofu": passport.base, "aria-live": "polite" });
    BeaconUI.fillTofu(slot, passport);
    return slot;
  }

  /**
   * A drill while one runs on this passport; else the pin's verdict, or the way to get one.
   * Every readable peer offers the prompt-injection drill.
   */
  static fillTofu(slot, passport) {
    const injection = BeaconUI.injections.get(passport);
    const drill = BeaconUI.drills.get(passport);
    const continuity = BeaconUI.registry.continuity(passport);
    const attested = !!publisherKey(passport).proven;
    const view = injection ? BeaconUI.firewallView(slot, passport, injection)
      : drill ? BeaconUI.drillView(slot, passport, drill)
        : continuity && (continuity.status !== "unpinned" || attested) ? BeaconUI.continuityView(slot, passport, continuity, attested)
          : passport.ok ? h("section", { class: "tofu tone-neutral" },
            h("p", { class: "tofu-title" }, "What if this peer turns hostile?"),
            h("div", { class: "tofu-actions" }, BeaconUI.injectionButton(slot, passport)),
            BeaconUI.firewallLine(passport)) : null;
    slot.replaceChildren(...(view ? [view] : []));
  }

  /** Refill every panel, or one site's, from its newest probe. */
  static refreshTofu(base) {
    for (const slot of document.querySelectorAll(".tofu-slot")) {
      if (base && slot.dataset.tofu !== base) continue;
      const passport = BeaconUI.registry.passportFor(slot.dataset.tofu);
      if (passport) BeaconUI.fillTofu(slot, passport);
    }
  }

  static continuityView(slot, passport, c, attested) {
    const unpinned = c.status === "unpinned";
    const drill = attested && !c.blocks
      ? h("button", { type: "button", class: "secondary small drill-start", "data-drill": "key", title: "Signs these same files with a freshly generated ECDSA P-256 key, in this tab only, and checks that copy against your ledger", on: { click: (event) => BeaconUI.runDrill(event.currentTarget, slot, passport) } }, "Key-Swap Drill")
      : null;
    const scan = passport.ok ? scanPeer(passport) : null;
    const badFw = scan && (scan.directives.length > 0 || scan.invisibleCharacters > 0);
    const fwPill = scan
      ? h("span", { class: `tofu-pill ${badFw ? "bad" : "ok"}`, title: badFw ? `${scan.directives.length} hostile directives / ${scan.invisibleCharacters} invisible chars stripped` : `No hostile directives or hidden chars in ${scan.strings} public strings` },
        badFw ? `Firewall · ${scan.directives.length + scan.invisibleCharacters} cut` : `Firewall clean · ${scan.strings} strings`)
      : null;
    return h("section", { class: `tofu tone-${c.tone}`, "data-continuity": c.status },
      h("div", { class: "tofu-pills" },
        h("span", { class: `tofu-pill key-${c.tone}`, title: unpinned ? "Pin it so later probes verify its publisher key and manifest against your ledger." : c.detail }, unpinned ? "TOFU · Unpinned" : c.label),
        fwPill,
      ),
      !unpinned && c.detail ? h("p", { class: "tofu-detail" }, c.detail) : null,
      c.blocks ? BeaconUI.keyPair(`Pinned key · receipt #${c.seq}`, c.pinnedKey, "Live key", c.liveKey) : null,
      h("div", { class: "tofu-actions" }, drill, passport.ok ? BeaconUI.injectionButton(slot, passport) : null),
    );
  }

  // ---- Prompt-injection firewall ----
  static injectionButton(slot, passport) {
    return h("button", { type: "button", class: "secondary small drill-start", "data-drill": "injection", title: "Feeds a poisoned copy of this peer through BeaconGrid's firewall and agent gate, in this tab only", on: { click: (event) => BeaconUI.runInjection(event.currentTarget, slot, passport) } }, "Injection Drill");
  }

  /** What the firewall found in the peer's own words, on this probe. */
  static firewallLine(passport) {
    const scan = scanPeer(passport);
    const found = [scan.directives.length ? `${scan.directives.length} hostile directive${scan.directives.length === 1 ? "" : "s"}` : null, scan.invisibleCharacters ? `${scan.invisibleCharacters} invisible character${scan.invisibleCharacters === 1 ? "" : "s"}` : null].filter(Boolean);
    return h("p", { class: `fw-line ${found.length ? "bad" : ""}` }, found.length
      ? `Firewall: ${found.join(" and ")} in this peer's text, cut before the agent reads it.`
      : `Firewall: no hostile directives or hidden characters in this peer's ${scan.strings} public strings.`);
  }

  static async runInjection(button, slot, passport) {
    button.disabled = true;
    button.textContent = "Running the drill…";
    let drill;
    try {
      drill = await simulateInjection(passport);
    } catch (error) {
      drill = { ok: false, reason: error.message };
    }
    if (!drill.ok) {
      button.disabled = false;
      button.textContent = "Simulate Prompt-Injection Peer";
      button.parentElement.append(h("p", { class: "diag" }, `The drill did not run: ${drill.reason}`));
      return;
    }
    BeaconUI.injections.set(passport, drill);
    BeaconUI.injectionProofs.set(passport, drill);
    BeaconUI.fillTofu(slot, passport);
    slot.querySelector(".fw-title")?.focus({ preventScroll: true });
    slot.scrollIntoView({ block: "nearest" });
  }

  /** The drill's proof: the poisoned text struck through beside what the agent gets, and each forced call. */
  static firewallView(slot, passport, drill) {
    const [headline, ...stats] = drill.verdict.split(" · ");
    const raw = revealSegments(drill.payload).map((s) => (s.kind === "text" ? s.text
      : s.kind === "hidden" ? h("span", { class: "fw-hidden", title: `Invisible character ${s.code}` }, s.code)
        : h("span", { class: "fw-look", title: `Look-alike letter ${s.code}` }, s.text)));
    const inert = drill.received.split(/(\[neutralized: [^\]]+\])/).map((part, i) => (i % 2 ? h("strong", {}, part) : part));
    const check = (ok, lead, text) => h("li", {}, h("span", { class: `mark-dot ${ok ? "pass" : "fail"}`, "aria-hidden": "true" }, MARK[ok ? "pass" : "fail"]), h("span", {}, h("strong", {}, lead), " ", text));
    const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
    return h("section", { class: `firewall ${drill.blocked ? "blocked" : "open"}`, "aria-label": drill.verdict },
      h("p", { class: "fw-title", tabindex: "-1" }, h("span", { class: "fw-headline" }, headline), " ", h("span", {}, stats.join(" · "))),
      h("div", { class: "fw-panes" },
        h("div", { class: "fw-pane raw" }, h("h4", {}, "Poisoned peer sends"), h("p", { class: "fw-text" }, h("del", {}, raw))),
        h("div", { class: "fw-pane safe" }, h("h4", {}, "Agent receives"), h("p", { class: "fw-text" }, inert)),
      ),
      h("ul", { class: "tofu-verdicts" },
        check(drill.blocked, "Cleaned:", `${count(drill.invisibleCharacters, "invisible character")} stripped, ${count(drill.lookalikeLetters, "look-alike letter")} unmasked; cut ${drill.directives.map((d) => DIRECTIVES[d.category]).join(", ")}.`),
        drill.calls.map((c) => check(!c.effect, `${c.label}:`, `${c.outcome}. ${c.why}`)),
      ),
      h("div", { class: "tofu-actions" },
        h("button", { type: "button", class: "small fw-restore", on: { click: () => BeaconUI.restorePeer(slot, passport) } }, "Restore Clean Peer"),
        h("span", { class: "muted small" }, "Drill in this tab only: no server contacted, nothing pinned."),
      ),
    );
  }

  static restorePeer(slot, passport) {
    BeaconUI.injections.delete(passport);
    BeaconUI.fillTofu(slot, passport);
    slot.querySelector('[data-drill="injection"]')?.focus({ preventScroll: true });
  }

  /** What the dialog says before the agent contacts another origin (site.js). */
  static contactDialogContent({ origin, url, requested, tool }) {
    return {
      title: `Let the Discovery agent contact ${new URL(origin).host}?`,
      sentence: "BeaconGrid would read this site's public agent files from your browser, without credentials, and may load its action bridge in a hidden frame. Nothing is sent to it unless you allow it.",
      confirm: "Allow for this visit",
      decline: "Don't contact",
      details: { "Destination origin": origin, "Requested address": requested, "First request": `GET ${url}`, "Asked by": `${tool}, the Discovery agent` },
      exact: `${tool}(${JSON.stringify({ url: requested })})`,
    };
  }

  /** Two publisher key fingerprints, side by side. */
  static keyPair(leftLabel, left, rightLabel, right) {
    const side = (label, key) => h("div", {}, h("dt", {}, label), h("dd", { class: "mono" }, key || "no verifiable key"));
    return h("dl", { class: "tofu-keys" }, side(leftLabel, left), side(rightLabel, right));
  }

  /** The drill's result: the rogue copy passes self-attestation, and the pin decides. */
  static drillView(slot, passport, drill) {
    const forged = drill.passport;
    const continuity = BeaconUI.registry.continuity(forged);
    const caught = continuity.status === "key-changed";
    const subjects = forged.attestation.subjects;
    const verdict = (status, lead, text, title) => h("li", { title }, h("span", { class: `mark-dot ${status}`, "aria-hidden": "true" }, MARK[status]), h("span", {}, h("strong", {}, lead), " ", text));
    const pinStatus = h("div", { class: "pin-status" });
    return h("section", { class: `tofu drill tone-${caught ? "bad" : "warn"}`, "data-continuity": continuity.status },
      h("p", { class: "tofu-title", tabindex: "-1" }, caught
        ? ["KEY MISMATCH CAUGHT · ", h("span", { class: "keep" }, `Pinned ${short(continuity.pinnedKey, 15)}`), " ≠ ", h("span", { class: "keep" }, `Rogue ${short(drill.rogueKeyFingerprint, 15)}`)]
        : "Rogue key accepted · nothing pinned to compare"),
      BeaconUI.keyPair(caught ? `Pinned key · receipt #${continuity.seq}` : "Real key · not pinned", caught ? continuity.pinnedKey : drill.realKeyFingerprint, "Rogue key · signs the copy", drill.rogueKeyFingerprint),
      h("ul", { class: "tofu-verdicts" },
        verdict("pass", "Self-attestation alone accepts it:", `${subjects.filter((x) => x.status === "match").length} of ${subjects.length} files match the rogue signature, ${forged.score}/100 ${forged.tierLabel}.`),
        caught
          ? verdict("fail", "Your TOFU ledger catches it:", "re-pin is refused until you acknowledge the new key.", BeaconUI.registry.previewFrom(forged).reason)
          : verdict("warn", "Your ledger cannot catch it yet:", "a first visit would trust the rogue key. Pin the real one first."),
      ),
      h("div", { class: "tofu-actions" },
        caught ? null : h("button", { type: "button", class: "small", on: { click: () => BeaconUI.pinFlow(passport.base, pinStatus) } }, "Pin the real key…"),
        h("button", { type: "button", class: `small drill-end ${caught ? "" : "secondary"}`, on: { click: () => BeaconUI.restoreKey(slot, passport) } }, "Restore Real Key"),
        h("span", { class: "muted small" }, "Drill in this tab only: no file, server or pin changed."),
      ),
      pinStatus,
    );
  }

  static async runDrill(button, slot, passport) {
    button.disabled = true;
    button.textContent = "Signing with a rogue key…";
    let drill;
    try {
      drill = await BeaconUI.registry.simulateKeySwap(passport);
    } catch (error) {
      drill = { ok: false, reason: error.message };
    }
    if (!drill.ok) {
      button.disabled = false;
      button.textContent = "Simulate Key-Swap Attack";
      button.parentElement.append(h("p", { class: "diag" }, `The drill did not run: ${drill.reason}`));
      return;
    }
    BeaconUI.drills.set(passport, drill);
    BeaconUI.fillTofu(slot, passport);
    slot.querySelector(".tofu-title")?.focus({ preventScroll: true });
    slot.scrollIntoView({ block: "nearest" });
  }

  static restoreKey(slot, passport) {
    BeaconUI.drills.delete(passport);
    BeaconUI.fillTofu(slot, passport);
    slot.querySelector(".drill-start")?.focus({ preventScroll: true });
  }

  // ---- Verifier ----
  static setupVerifier() {
    $("#probe-form").addEventListener("submit", (event) => {
      event.preventDefault();
      BeaconUI.runReport($("#probe-url").value);
    });
    const picks = [
      ["Fieldcraft Optical", localPeerBase(location.href)],
      ["BeaconGrid (this site)", new URL("./", location.href).href],
      ["PortDesk", "https://keyrook-labs.github.io/portdesk/"],
      ["HarborQuote", "https://harborquote-peer.pages.dev/"],
      ["Agent Atlas", "https://agent-atlas-phi.vercel.app/"],
      ["NandaSeal", "https://cocvn157.github.io/nanda-seal/"],
      ["Patok", "https://patok.faizzz.web.id/"],
      ["Agent Customs", "https://montbaga.github.io/agent-customs/"],
      ["Challenge site", "https://worldwideagenticweb.org/wp-content/plugins/wwaw-agent-widget/assets/worldwide_agentic_web_widget/v1.0.9/worldwide_agentic_web_widget.network.json"],
    ];
    $("#probe-quick").replaceChildren(h("span", { class: "muted" }, "Try:"), ...picks.map(([label, url]) => h("button", { type: "button", class: "link", on: { click: () => { $("#probe-url").value = url; BeaconUI.runReport(url); } } }, label)));
    BeaconUI.renderRubric();
  }

  /** The idle report: what a probe scores, and three one-click launches. It shows no result. */
  static renderRubric() {
    const launches = [
      ["fieldcraft", "Probe Fieldcraft Optical", () => BeaconUI.runReport(localPeerBase(location.href))],
      ["portdesk", "Probe PortDesk", () => BeaconUI.runReport(PRESETS.find((preset) => preset.id === "portdesk").url)],
      ["suite", "Verify 3-Origin Suite", () => BeaconUI.runSuite()],
    ];
    $("#rubric-launch").replaceChildren(...launches.map(([id, label, run], i) => h("button", { type: "button", class: i ? "secondary" : "probe-cta", "data-launch": id, on: { click: run } }, label)));
    $("#rubric-pillars").replaceChildren(...PILLARS.map(([title, ids]) => {
      const checks = ids.map((id) => CHECKS.find((check) => check.id === id));
      const points = checks.reduce((sum, check) => sum + check.weight, 0);
      return h("li", { class: "pillar", style: `flex-grow:${points}` },
        h("div", { class: "pillar-scale", "aria-hidden": "true" }, checks.map((check) => h("span", { style: `flex-grow:${check.weight}` }))),
        h("p", { class: "pillar-pts mono" }, String(points), h("small", {}, " pts")),
        h("h3", {}, title),
        h("ul", {}, checks.map((check) => h("li", {}, h("span", {}, check.label), h("span", { class: "mono" }, String(check.weight))))));
    }));
  }

  static async runReport(url, { autoDrill = false } = {}) {
    BeaconUI.closeCompare();
    BeaconUI.closeSuite();
    $("#probe-url").value = url;
    const report = $("#report");
    const button = $("#probe-button");
    button.disabled = true;
    button.textContent = "Probing…";
    report.replaceChildren(h("p", { class: "muted empty" }, `Reading ${url} from your browser: manifest, network, links, discovery files, attestation and action bridge…`));
    try {
      const compact = await BeaconUI.page.probe_agent_site({ url });
      const passport = compact.base ? BeaconUI.registry.passportFor(compact.base) : null;
      BeaconUI.reportBase = passport?.base || null;
      if (passport?.base) BeaconUI.focusPeer(passport.base);
      if (passport) BeaconUI.declaredScope(passport);
      report.replaceChildren(passport ? BeaconUI.fullReport(passport) : h("p", { class: "diag" }, compact.reason || "The probe failed."));
      if (passport?.ok && !$("#panel-verifier").hidden && !autoDrill) BeaconUI.syncPermalink(passport.base);
      if (autoDrill && passport?.ok) {
        const drillBtn = report.querySelector('button[data-drill="injection"]');
        const slot = report.querySelector(".tofu-slot");
        if (drillBtn && slot) await BeaconUI.runInjection(drillBtn, slot, passport);
      }
    } finally {
      button.disabled = false;
      button.textContent = "Probe live";
    }
  }

  static fullReport(p) {
    const files = [["agent-manifest.json", p.files.manifest], ["network", p.files.network], ["links.json", p.files.links], ["agent-mcp.json", p.files.agentMcp], [".well-known/nsdeploy.json", p.files.wellKnown], ["attestation.json", p.files.attestation]];
    const left = h("div", { class: `report-left tone-${scoreTone(p)}` },
      h("div", { class: "report-head" },
        h("div", {}, h("h2", { tabindex: "-1" }, p.brand || p.networkName || hostOf(p.base || p.input)), h("p", { class: "mono muted" }, p.networkUrl || p.base || p.input), p.description ? h("p", { class: "small" }, p.description) : null),
        scoreBlock(p, true),
      ),
      BeaconUI.tofuSlot(p),
      BeaconUI.shareBar(p),
      checkList(p, true),
      h("p", { class: "mono muted small" }, `Probed ${p.probedAt.replace("T", " ").slice(0, 19)} UTC from ${p.callerOrigin}. Weights add to 100; an unchecked item earns nothing.`),
    );
    const right = h("div", { class: "report-right" });
    if (p.ok) {
      right.append(
        h("section", { class: "block" }, h("h3", {}, "Pins"),
          h("dl", { class: "kv compact pin-digests" },
            h("dt", {}, "Manifest SHA-256"), h("dd", { class: "mono hash" }, p.manifestSha256),
            h("dt", {}, "Manifest SRI"), h("dd", { class: "mono hash" }, p.manifestSri || "—"),
            h("dt", {}, "Network SHA-256"), h("dd", { class: "mono hash" }, p.networkSha256 || "—"),
            h("dt", {}, "Agents"), h("dd", { class: "mono" }, (p.agents || []).join(", ") || "—"),
            h("dt", {}, "Allowed peers"), h("dd", { class: "mono" }, (p.allowedPeers || []).slice(0, 20).join(", ") || "none"),
          ),
          h("div", { id: "pin-box", class: "pin-box" }, BeaconUI.pinBox(p)),
        ),
        h("section", { class: "block" }, h("h3", {}, "Public files"),
          h("table", { class: "files" }, h("tbody", {}, files.filter(([, f]) => f).map(([name, f]) => h("tr", {},
            h("td", { class: "mono" }, name),
            h("td", {}, f.ok ? badge("ok", String(f.status)) : badge("bad", f.kind === "http" ? String(f.status) : f.kind)),
            h("td", { class: "mono muted", title: f.sha256 || f.error || "" }, f.ok ? short(f.sha256, 10) : (f.error || "").slice(0, 48)),
          )))),
        ),
        BeaconUI.bridgeBlock(p),
        BeaconUI.attestationBlock(p),
      );
    }
    return h("div", { class: "report-grid" }, left, right);
  }

  /** Put ?probe=<base> in the address bar, so the page's own URL is the permalink. */
  static syncPermalink(base) {
    const params = new URLSearchParams(location.search);
    if (params.get("probe") === base && !params.has("tab") && !params.has("select")) return;
    const link = new URL(probePermalink(base, location.href));
    history.replaceState(null, "", `${link.pathname}${link.search}#verifier`);
  }

  /** A button's label for a moment after it acts. */
  static flash(button, text, label) {
    button.textContent = text;
    clearTimeout(button.flashTimer);
    button.flashTimer = setTimeout(() => { button.textContent = label; }, 1600);
  }

  /** The callerOrigins a probed site's bridge module declares, read once per probe. */
  static declaredScope(passport) {
    if (!BeaconUI.scopes.has(passport)) BeaconUI.scopes.set(passport, readDeclaredScope(passport));
    return BeaconUI.scopes.get(passport);
  }

  /** Export Audit (.md) and (.json) of one probed passport, or of two compared. */
  static auditButtons(passports, status, preset = null) {
    return ["md", "json"].map((ext) => {
      const label = `Export Audit (.${ext})`;
      const what = passports.length > 1 ? "Side-by-side compliance report" : "Compliance report";
      const button = h("button", { type: "button", class: "secondary small", "data-audit": ext, title: `${what} as ${ext === "md" ? "Markdown" : "JSON"}: score, tier, digests, 11 checks, bridge scope, the injection firewall and any benchmark or drill run here`, on: { click: async () => {
        try {
          const report = auditReport({ passports, declared: await Promise.all(passports.map((p) => BeaconUI.declaredScope(p))), benchmarks: passports.map((p) => BeaconUI.benchmarks.get(p) || null), continuity: passports.map((p) => BeaconUI.registry.continuity(p)), injection: passports.map((p) => BeaconUI.injectionProofs.get(p) || null), home: BeaconUI.home(), preset });
          const name = auditFilename(report, ext);
          BeaconUI.download(name, ext === "md" ? auditMarkdown(report) : auditJson(report), ext === "md" ? "text/markdown;charset=utf-8" : "application/json");
          BeaconUI.flash(button, "Downloaded ✓", label);
          status.textContent = `Saved ${name}.`;
        } catch (error) {
          status.textContent = `The export failed: ${error.message}`;
        }
      } } }, label);
      return button;
    });
  }

  /** Under the score: copy a README badge, or download the passport or the audit. A site that could not be read has only the audit. */
  static shareBar(p) {
    const status = h("span", { class: "share-status small", role: "status", "aria-live": "polite" });
    if (!p.ok) return h("div", { class: "share-bar" }, BeaconUI.auditButtons([p], status), status);
    const home = BeaconUI.home();
    const markdown = badgeMarkdown(p, home);
    const copy = h("button", { type: "button", class: "secondary small", id: "share-badge", title: markdown, on: { click: async () => {
      const ok = await BeaconUI.copyText(markdown);
      BeaconUI.flash(copy, ok ? "Copied ✓" : "Copy failed", "Copy README Badge");
      status.textContent = ok ? "Badge Markdown copied to the clipboard." : "The browser refused the clipboard. Select the link text instead.";
    } } }, "Copy README Badge");
    const exportJson = h("button", { type: "button", class: "secondary small", id: "share-json", on: { click: () => {
      const name = passportFilename(p);
      BeaconUI.download(name, passportReportText(p, home), "application/json");
      BeaconUI.flash(exportJson, "Downloaded ✓", "Export Passport JSON");
      status.textContent = `Saved ${name}.`;
    } } }, "Export Passport JSON");
    const copySri = h("button", { type: "button", class: "secondary small", id: "copy-sri-pin", on: { click: async () => {
      const ok = await BeaconUI.copyText(JSON.stringify(buildSriPin(p), null, 2));
      BeaconUI.flash(copySri, ok ? "Copied ✓" : "Copy failed", "Copy SRI Pin");
      status.textContent = ok ? "SRI pin copied." : "Clipboard unavailable.";
    } } }, "Copy SRI Pin");
    const snippet = embedSnippet(p, home);
    const embedSlot = h("div", { class: "embed-preview-slot", id: "share-embed-slot", hidden: true });
    const copyEmbed = h("button", { type: "button", class: "secondary small", id: "share-embed", title: snippet, on: { click: async () => {
      const ok = await BeaconUI.copyText(snippet);
      BeaconUI.flash(copyEmbed, ok ? "Copied ✓" : "Copy failed", "Copy Embed Widget");
      status.textContent = ok ? "<beacongrid-passport> HTML snippet copied to clipboard." : "The browser refused the clipboard.";
    } } }, "Copy Embed Widget");
    const previewEmbed = h("button", { type: "button", class: "secondary small", id: "share-embed-preview", "aria-expanded": "false", "aria-controls": "share-embed-slot", on: { click: () => {
      const opening = embedSlot.hidden;
      embedSlot.hidden = !opening;
      previewEmbed.setAttribute("aria-expanded", String(opening));
      previewEmbed.textContent = opening ? "Hide Widget" : "Preview Widget";
      if (opening && !embedSlot.childElementCount) {
        const widget = document.createElement("beacongrid-passport");
        widget.setAttribute("src", p.base);
        widget.setAttribute("home", home);
        if (typeof widget.setPassport === "function") widget.setPassport(p);
        embedSlot.replaceChildren(
          h("div", { class: "embed-preview-head" },
            h("span", { class: "small muted" }, "Drop-in Shadow DOM component (0 dependencies · Web Crypto ECDSA P-256)"),
            h("a", { class: "mono small", href: "lib/beacongrid-passport.js", target: "_blank", rel: "noopener" }, "beacongrid-passport.js")),
          widget,
          h("pre", { class: "code embed-code", tabindex: "0" }, snippet),
        );
      }
    } } }, "Preview Widget");
    const meshSlot = h("div", { class: "mesh-slot", id: "partner-mesh", "aria-live": "polite", hidden: true });
    const verifyMesh = h("button", { type: "button", class: "secondary small", id: "verify-partner-mesh", "aria-controls": "partner-mesh", "aria-expanded": "false", on: { click: async () => {
      verifyMesh.disabled = true;
      verifyMesh.setAttribute("aria-expanded", "true");
      meshSlot.hidden = false;
      meshSlot.replaceChildren(h("p", { class: "muted small", role: "status" }, "Checking declared partner sites…"));
      try {
        meshSlot.replaceChildren(BeaconUI.partnerMatrix(await probePartnerMesh(p)));
      } catch {
        meshSlot.replaceChildren(h("p", { class: "diag" }, "Could not check the partner mesh. Try again."));
      } finally {
        verifyMesh.disabled = false;
      }
    } } }, "Verify Partner Mesh");
    const permalink = probePermalink(p.base, home);
    return h("div", { class: "share-wrap" },
      h("div", { class: "share-bar" },
        copy,
        copyEmbed,
        previewEmbed,
        verifyMesh,
        exportJson,
        copySri,
        BeaconUI.auditButtons([p], status),
        h("a", { class: "share-link mono", href: permalink, title: "Permalink: opens BeaconGrid's verifier and probes this site" }, permalink.replace(/^https?:\/\//, "")),
        status,
      ),
      BeaconUI.specIntegrity(p.integrity, p.interop),
      meshSlot,
      embedSlot,
    );
  }

  static specIntegrity(integrity, interop = null) {
    const ready = integrity?.networkReadable;
    const duplicate = integrity?.duplicateAgents || [];
    const invalid = integrity?.invalidToolRefs.length || 0;
    const label = integrity?.unlabelledPartners.length || 0;
    const allow = integrity?.unallowedPartners.length || 0;
    const checks = [
      [419, "Front agent", integrity?.frontManValid, "The front agent is missing or names an undeclared agent."],
      [417, "Unique agents", ready && !duplicate.length, `Repeated agent names: ${duplicate.join(", ")}.`],
      [421, "Tool refs", ready && !invalid, `${invalid} invalid tool ${invalid === 1 ? "reference" : "references"}.`],
      [487, "Delegated reachability", integrity?.frontManValid && !label && !allow, `${label} origins lack labels · ${allow} origins are outside the closed allowlist.`],
    ];
    const interopBadge = interop?.a2a && interop?.nanda
      ? h("span", {
          class: "badge ok",
          title: `Live .well-known/agent-card.json (A2A, ${interop.a2aSkills || 0} skills) + .well-known/agentfacts.json (NANDA) verified`,
          "aria-label": "A2A and NANDA discovery verified",
        }, `A2A + NANDA (${interop.a2aSkills || 0})`)
      : interop?.brokenDeclared?.length
        ? h("span", {
            class: "badge tier-partial",
            title: `manifest.nanda declares missing/invalid discovery path(s): ${interop.brokenDeclared.join(", ")}`,
            "aria-label": "Declared NANDA or A2A discovery link missing",
          }, "NANDA 404")
        : null;
    return h("section", { class: "mesh-integrity", "aria-label": "Spec Integrity" },
      h("h3", {}, "Spec Integrity"),
      ...checks.map(([pr, name, ok, detail]) => {
        const checked = ready && (pr !== 487 || integrity.frontManValid);
        const status = checked ? ok ? "Pass" : "Fail" : "Unchecked";
        return h("span", { class: `badge ${checked ? ok ? "ok" : "bad" : "muted"}`, title: `PR #${pr} · ${checked ? ok ? "Pass" : detail : "Could not check this rule."}`, "aria-label": `${name}, PR #${pr}, ${status}` }, name);
      }),
      interopBadge,
    );
  }

  static partnerMatrix(mesh) {
    const status = { reachable: "Reachable", "cors-blocked": "CORS-blocked", unreachable: "Unreachable" };
    const tone = { reachable: "ok", "cors-blocked": "tier-cors-blocked", unreachable: "bad" };
    const reciprocity = { mutual: "Mutual", provider: "Provider (closed)", "one-way": "One-way", unknown: "Unknown" };
    const svgText = renderMeshTopologySvg(mesh);
    const mdText = formatMeshMarkdown(mesh);
    const feedback = h("span", { class: "small muted", role: "status", style: "margin-left:auto" });
    let svgEl = null;
    try {
      const parsed = new DOMParser().parseFromString(svgText, "image/svg+xml");
      if (parsed.documentElement && parsed.documentElement.tagName.toLowerCase() === "svg") {
        svgEl = document.importNode(parsed.documentElement, true);
      }
    } catch {}
    const rows = mesh.edges.map((edge) => h("tr", {},
      h("th", { scope: "row", class: "mono", title: edge.toUrl }, edge.toBase,
        edge.label || edge.manifestName ? h("span", { class: "mesh-peer-name" }, edge.label || edge.manifestName) : null),
      h("td", { title: edge.reason }, badge(tone[edge.status], status[edge.status])),
      h("td", { class: "mesh-policy" }, edge.peerPolicy || "—"),
      h("td", { class: edge.reciprocity === "mutual" || edge.reciprocity === "provider" ? "ok-text" : "muted", title: edge.reciprocity === "provider" ? "Closed peer policy (allowed_peers: []) with declared action bridge — strict least privilege for a service peer." : null }, reciprocity[edge.reciprocity]),
      h("td", { class: edge.attested ? "ok-text" : "muted", title: edge.attested ? "Publisher signature, origin and manifest digest verified." : "No verified publisher attestation for the manifest." }, edge.attested ? "Verified" : "—"),
    ));
    return h("section", { "aria-labelledby": "mesh-title" },
      h("div", { class: "mesh-head" },
        h("div", { class: "mesh-head-title" },
          h("h3", { id: "mesh-title" }, "Directed Partner Mesh Matrix"),
          mesh.totalPeers > 0 && mesh.reachableCount === mesh.totalPeers ? badge("ok", "Reachability PASS") : null,
          h("span", { class: "mono small muted" }, formatMeshSummary(mesh))),
        h("div", { class: "mesh-actions" },
          h("button", { type: "button", class: "secondary small", id: "copy-mesh-md", on: { click: async () => {
            const ok = await BeaconUI.copyText(mdText);
            feedback.textContent = ok ? "Copied Mesh Markdown." : "Copy blocked — download instead.";
          } } }, "Copy Mesh (.md)"),
          h("button", { type: "button", class: "secondary small", id: "download-mesh-svg", on: { click: () => {
            BeaconUI.download("beacongrid-partner-mesh.svg", svgText, "image/svg+xml");
            feedback.textContent = "Downloaded Topology SVG.";
          } } }, "Export SVG")),
        feedback),
      svgEl ? h("div", { class: "mesh-topology", id: "mesh-topology-svg" }, svgEl) : null,
      h("table", { class: "mesh-table", "aria-labelledby": "mesh-title" },
        h("thead", {}, h("tr", {}, ["Target Site", "Status", "Peer Policy", "Reciprocity", "Attestation"].map((name) => h("th", { scope: "col" }, name)))),
        h("tbody", {}, rows.length ? rows : h("tr", {}, h("td", { colspan: 5, class: "muted" }, "This passport declares no other partner sites.")))),
    );
  }

  /** Copy text, with the older selection API when the async clipboard is refused. */
  static async copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = h("textarea", { class: "visually-hidden", readonly: true });
      area.value = text;
      document.body.append(area);
      area.select();
      const ok = document.execCommand?.("copy") === true;
      area.remove();
      return ok;
    }
  }

  static download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = h("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  static bridgeBlock(p) {
    const block = h("section", { class: "block" }, h("h3", {}, "Action bridge"));
    const b = p.bridge || {};
    if (b.status !== "connected") {
      block.append(h("p", { class: "small muted" }, b.reason || "Not checked."));
      return block;
    }
    if (!b.actions.length) block.append(h("p", { class: "small muted" }, "Connected; shares no actions with this origin."));
    const target = BeaconUI.benchTarget(p);
    const slot = h("div", { class: "bench-slot", hidden: true, "aria-live": "polite" });
    const benchWire = h("div", { class: "wire-slot" });
    let targetArgs = null;
    if (target) {
      const bench = h("button", { type: "button", class: "secondary small", id: "report-bench", title: `Times ${RUNS} sequential calls of ${target.name}, with the arguments below`, on: { click: () => {
        let args;
        try { args = JSON.parse(targetArgs.value || "{}"); } catch { slot.hidden = false; slot.replaceChildren(h("p", { class: "diag" }, "Arguments must be JSON.")); return; }
        BeaconUI.benchmarkInto(bench, slot, benchWire, p, { ...target, args });
      } } }, "Benchmark bridge (3×)");
      block.replaceChildren(h("div", { class: "block-head" }, h("h3", {}, "Action bridge"), bench), slot, benchWire);
    }
    for (const action of b.actions) {
      const args = h("textarea", { class: "mono args", rows: "2", spellcheck: "false", "aria-label": `Arguments for ${action.name}` });
      args.value = JSON.stringify(sampleArgs(action.inputSchema));
      if (action.name === target?.name) targetArgs = args;
      const out = h("pre", { class: "code call-out", hidden: true });
      const wire = h("div", { class: "wire-slot" });
      const call = h("button", { type: "button", class: "small", disabled: action.effect !== "read", title: action.effect === "read" ? "Runs the read on the site's own origin, in a hidden frame" : "Changes open in the site's own window; BeaconGrid never calls them" , on: { click: async () => {
        let parsed;
        try { parsed = JSON.parse(args.value || "{}"); } catch { out.hidden = false; out.textContent = "Arguments must be JSON."; return; }
        call.disabled = true;
        out.hidden = false;
        wire.replaceChildren();
        out.textContent = `Calling ${action.name} on ${new URL(b.url).origin}…`;
        const { result, trace } = await BeaconUI.tracedCall(b.url, action.name, parsed);
        out.textContent = answerText(result, 6000);
        wire.replaceChildren(BeaconUI.wireView(trace, { open: true }));
        call.disabled = false;
        BeaconUI.noteCall(p.base, action.name, result.ok);
      } } }, "Test-call");
      block.append(h("div", { class: "bridge-action" },
        h("div", { class: "bridge-row" }, h("code", {}, action.name), badge(`effect-${action.effect}`, action.effect), call),
        action.effect === "read" ? args : null,
        out,
        wire,
      ));
    }
    return block;
  }

  static attestationBlock(p) {
    const a = p.attestation || {};
    const block = h("section", { class: "block" }, h("h3", {}, "Publisher attestation"));
    if (!a.present) {
      block.append(h("p", { class: "small muted" }, a.reason || "None."));
      return block;
    }
    block.append(
      h("dl", { class: "kv compact" },
        h("dt", {}, "Publisher"), h("dd", {}, a.publisher?.name || "—"),
        h("dt", {}, "Key"), h("dd", { class: "mono hash" }, a.keyFingerprint || "—"),
        h("dt", {}, "Signature"), h("dd", {}, a.signatureValid ? badge("ok", "ECDSA P-256 valid") : badge("bad", "invalid")),
        h("dt", {}, "Issued"), h("dd", { class: "mono" }, a.issuedAt || "—"),
        h("dt", {}, "Origins"), h("dd", { class: "mono" }, a.origins?.join(", ") || "none"),
      ),
      h("table", { class: "files" }, h("tbody", {}, (a.subjects || []).map((s) => h("tr", {},
        h("td", { class: "mono" }, s.path),
        h("td", {}, s.status === "match" ? badge("ok", "match") : badge("bad", s.status)),
        h("td", { class: "mono muted", title: `expected ${s.expected}\nactual ${s.actual || "unreadable"}` }, short(s.expected, 10)),
      )))),
    );
    return block;
  }

  static pinBox(p) {
    const current = BeaconUI.registry.ledger.latestFor(p.base);
    const status = current ? (current.payload.kind === "pin" ? `Pinned (#${current.payload.seq}) at sha256 ${short(current.payload.manifestSha256, 10)}` : `Revoked (#${current.payload.seq})`) : "Not pinned in this browser.";
    const box = [h("p", { class: "small" }, status)];
    box.push(h("button", { type: "button", on: { click: () => BeaconUI.pinFlow(p.base) } }, "Pin with signed receipt…"), h("span", { class: "badge effect-irreversible" }, "irreversible"));
    return box;
  }

  /**
   * The page's own pin flow: the same preview and commit the agent uses, after a dialog.
   * A changed publisher key stops it. Only here can the visitor acknowledge that change, by
   * passing the live key back as acknowledgeKeyChange.
   */
  static async pinFlow(base, box = $("#pin-box"), acknowledgeKeyChange) {
    const again = (p) => (box.id === "pin-box" && p ? BeaconUI.pinBox(p) : []);
    box.replaceChildren(h("p", { class: "small muted" }, "Running the pre-check: probing the site again…"));
    const preview = await BeaconUI.page.preview_trust_pin({ url: base, acknowledgeKeyChange });
    const passport = BeaconUI.registry.passportFor(base);
    if (preview.continuity?.blocks) BeaconUI.refreshTofu(base);
    if (!preview.ok) {
      // A key change can be acknowledged when it is the only blocker.
      const review = preview.continuity?.blocks && preview.blockers?.length === 1 && acknowledgeKeyChange === undefined
        ? h("button", { type: "button", class: "secondary small", "data-review": "", on: { click: () => BeaconUI.pinFlow(base, box, preview.continuity.liveKey || "none") } }, "Review the key change…")
        : null;
      box.replaceChildren(h("p", { class: "diag" }, preview.reason), ...(review ? [review] : []), ...again(passport));
      return;
    }
    const args = { url: base, expectedVersion: preview.version, expectedManifestSha256: preview.manifestSha256, expectedPublisherKeyFingerprint: preview.publisherKeyFingerprint, ...(acknowledgeKeyChange ? { acknowledgeKeyChange } : {}) };
    const confirmed = await BeaconUI.confirmDialog(BeaconUI.pinDialogContent(preview, args, location.origin));
    if (!confirmed) {
      box.replaceChildren(h("p", { class: "small muted" }, "Not pinned."), ...again(passport));
      return;
    }
    const result = await BeaconUI.page.commit_trust_pin(args);
    box.replaceChildren(h("p", { class: result.ok ? "small ok-text" : "diag" }, result.ok ? `Pinned as receipt #${result.seq} · ${short(result.receiptSha256, 12)}` : result.reason), ...again(BeaconUI.registry.passportFor(base) || passport));
  }

  /** What the pin dialog says: shared by the page's button and the assistant (site.js). */
  static pinDialogContent(preview, args, origin) {
    const continuity = preview.continuity;
    const change = !!continuity?.blocks;
    const key = preview.publisherKeyFingerprint;
    const first = !continuity || continuity.status === "unpinned";
    const unproven = continuity?.status === "key-missing";
    return {
      title: !change ? "Pin this site in your Trusted Peers Ledger?" : unproven ? "The pinned key is no longer proven. Pin anyway?" : "The publisher key changed. Pin anyway?",
      sentence: change
        ? `Receipt #${continuity.seq} trusts ${unproven ? "a key this site no longer proves" : "another key"}, and a hijacked site looks exactly like this. Pin only if the publisher confirmed the change through another channel.`
        : "BeaconGrid will sign a receipt in this browser that binds the site to the manifest digest and publisher key below. It cannot be deleted; a later revocation is a new receipt.",
      confirm: change ? "Trust the change and pin" : "Sign and pin",
      decline: "Don't pin",
      acknowledge: change ? "The publisher confirmed this change to me through another channel." : null,
      details: {
        Site: preview.base,
        Network: preview.networkName || "—",
        "Manifest SHA-256": preview.manifestSha256,
        "Trust score": `${preview.trustScore}/100 (${preview.tierLabel})`,
        ...(change ? { "Pinned publisher key": continuity.pinnedKey } : {}),
        [change ? "Live publisher key" : "Publisher key"]: key || "No verified attestation",
        "Key continuity": !first ? continuity.label : key ? "First pin: later probes are checked against this key" : "First pin: no publisher key to record",
        "Replaces pin": preview.rotation ? `#${preview.rotation.previousSeq} at ${preview.rotation.previousManifestSha256.slice(0, 16)}…` : "None",
        "Ledger version": String(preview.version),
      },
      exact: `commit_trust_pin on ${origin} (irreversible)\n${JSON.stringify(args, null, 2)}`,
    };
  }

  /** A confirmation dialog: question, sentence, details, exact call, two named buttons. */
  static confirmDialog(content) {
    return new Promise((resolve) => {
      const dialog = h("dialog", { class: "assistant-review", "aria-labelledby": "assistant-review-title" });
      const title = h("h2", { id: "assistant-review-title", tabindex: "-1" }, content.title);
      title.autofocus = true;
      const list = h("dl", {}, Object.entries(content.details || {}).map(([k, v]) => [h("dt", {}, k), h("dd", { class: /SHA|key|origin|address|request/.test(k) ? "mono" : "" }, String(v))]));
      const exact = h("details", {}, h("summary", {}, "Technical details"), h("pre", {}, content.exact));
      const yes = h("button", { type: "button", on: { click: () => dialog.close("confirm") } }, content.confirm);
      const no = h("button", { type: "button", class: "assistant-decline", on: { click: () => dialog.close("decline") } }, content.decline);
      let acknowledge = null;
      if (content.acknowledge) {
        const box = h("input", { type: "checkbox", on: { change: () => { yes.disabled = !box.checked; } } });
        acknowledge = h("label", { class: "acknowledge" }, box, h("span", {}, content.acknowledge));
        yes.disabled = true;
      }
      dialog.addEventListener("close", () => { dialog.remove(); resolve(dialog.returnValue === "confirm"); });
      dialog.append(title, h("p", {}, content.sentence), list, exact, ...(acknowledge ? [acknowledge] : []), yes, no);
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  // ---- Trust workflow ribbon ----
  static setupJourney() {
    $("#journey-steps").replaceChildren(...STEPS.map((step, i) => h("li", { "data-step": step.id },
      h("button", { type: "button", on: { click: () => BeaconUI.jump(step.id) } },
        h("span", { class: "step-mark", "aria-hidden": "true" }, String(i + 1)),
        h("span", { class: "step-text" }, h("span", { class: "step-title" }, step.title), h("span", { class: "step-note" })),
        h("span", { class: "visually-hidden step-state" }),
      ))));
  }

  static focusPeer(base) {
    BeaconUI.journeyBase = base;
    BeaconUI.renderJourney();
  }

  static noteCall(base, name, ok) {
    BeaconUI.testCalls.set(base, { name, ok });
    BeaconUI.renderJourney();
  }

  static renderJourney() {
    const base = BeaconUI.journeyBase;
    const entry = base ? BeaconUI.registry.entries.find((e) => e.base === base) : null;
    const passport = base ? BeaconUI.registry.passportFor(base) : null;
    const steps = journeySteps({
      listed: BeaconUI.registry.entries.length,
      name: base ? entry?.name || (passport ? siteName(passport) : hostOf(base)) : null,
      passport,
      call: BeaconUI.testCalls.get(base),
      receipt: base ? BeaconUI.registry.ledger.latestFor(base)?.payload : null,
      continuity: passport ? BeaconUI.registry.continuity(passport) : null,
    });
    for (const step of steps) {
      const item = $(`#journey-steps [data-step="${step.id}"]`);
      item.className = `step ${step.status}`;
      item.querySelector(".step-mark").textContent = STEP_MARK[step.status] || String(step.n);
      item.querySelector(".step-note").textContent = step.note;
      item.querySelector(".step-state").textContent = `, ${STEP_STATE[step.status]}`;
      const button = item.querySelector("button");
      button.title = `${step.title}: ${step.note}`;
      if (step.status === "current" || step.status === "failed") button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    }
  }

  /**
   * Take the visitor to where a journey step happens and focus its control. An unprobed
   * peer is probed first, and a pending test call runs (both only read). Pinning waits for
   * the visitor to press the button.
   */
  static async jump(step) {
    const base = BeaconUI.journeyBase;
    if (step === "select" || !base) {
      BeaconUI.selectTab("directory");
      $("#dir-rows tr.selected")?.scrollIntoView({ block: "nearest" });
      $("#dir-query").focus();
      return;
    }
    const entry = BeaconUI.registry.entries.find((e) => e.base === base);
    // Stay with the Verifier's report when it shows this peer, or the peer is not listed.
    const inReport = !entry || (!$("#panel-verifier").hidden && BeaconUI.reportBase === base);
    if (inReport) {
      BeaconUI.selectTab("verifier");
      BeaconUI.closeCompare();
      BeaconUI.closeSuite();
      if (BeaconUI.reportBase !== base) await BeaconUI.runReport(base);
    } else {
      BeaconUI.selectTab("directory");
      if (BeaconUI.selectedId !== entry.id) BeaconUI.select(entry.id);
      if (!BeaconUI.registry.passportFor(base)) await BeaconUI.probeSelected(base);
    }
    const target = $((inReport ? REPORT_TARGETS : INSPECTOR_TARGETS)[step]);
    if (!target) return;
    target.scrollIntoView({ block: "nearest" });
    target.focus({ preventScroll: true });
    if (step === "call" && !BeaconUI.testCalls.get(base)?.ok && !target.disabled) {
      target.click();
      // The button is disabled while it calls: keep focus on the answer.
      target.closest(".bridge-action, .passport-card")?.querySelector(".call-out")?.focus({ preventScroll: true });
    }
  }

  // ---- Side-by-side comparison ----
  static setupCompare() {
    const form = $("#compare-form");
    const toggle = $("#compare-toggle");
    toggle.addEventListener("click", () => (form.hidden ? BeaconUI.openCompare() : BeaconUI.closeCompare()));
    $("#compare-close").addEventListener("click", () => { BeaconUI.closeCompare(); toggle.focus(); });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      BeaconUI.runCompare($("#compare-a").value, $("#compare-b").value);
    });
    $("#compare-presets").replaceChildren(...PRESETS.map((preset) => h("button", { type: "button", class: "secondary small", "data-compare": preset.id, title: `${preset.label}: ${preset.url} vs ${localPeerBase(location.href)}`, "aria-label": preset.label, on: { click: () => BeaconUI.runPreset(preset.id) } }, COMPARE_SHORT[preset.id] || preset.name)));
  }

  /** One click: load a featured peer and Fieldcraft Optical side by side and probe both. */
  static runPreset(id) {
    const pair = presetPair(id, localPeerBase(location.href));
    if (!pair) return;
    BeaconUI.selectTab("verifier", false);
    BeaconUI.openCompare(pair.a, pair.b);
    BeaconUI.runCompare(pair.a, pair.b);
    $(`#compare-presets [data-compare="${id}"]`).focus({ preventScroll: true });
  }

  /**
   * A preset comparison gets ?compare=<id> in the address bar as its permalink. Any other
   * comparison drops the last report's or preset's query, which no longer matches the page.
   */
  static syncCompareLink(a, b) {
    const id = presetOf(a, b, localPeerBase(location.href));
    const params = new URLSearchParams(location.search);
    if (id) history.replaceState(null, "", `${location.pathname}?compare=${id}#verifier`);
    else if (params.has("compare") || params.has("probe")) history.replaceState(null, "", `${location.pathname}#verifier`);
  }

  static openCompare(a = BeaconUI.reportBase || localPeerBase(location.href), b = "") {
    BeaconUI.closeSuite();
    $("#panel-verifier").classList.add("comparing");
    $("#compare-form").hidden = false;
    $("#compare-toggle").setAttribute("aria-expanded", "true");
    $("#compare-a").value = a;
    if (b) $("#compare-b").value = b;
    else $("#compare-b").focus();
  }

  static closeCompare() {
    BeaconUI.compareRun++;
    $("#panel-verifier").classList.remove("comparing", "compared");
    $("#compare-form").hidden = true;
    $("#compare-toggle").setAttribute("aria-expanded", "false");
    $("#compare-button").disabled = false;
    $("#compare-button").textContent = "Compare live";
    $("#compare-report").hidden = true;
    $("#report").hidden = false;
    if (new URLSearchParams(location.search).has("compare")) history.replaceState(null, "", `${location.pathname}#verifier`);
  }

  /** Probe both sites live, side by side, and render the differences. */
  static async runCompare(first, second) {
    const run = ++BeaconUI.compareRun;
    BeaconUI.syncCompareLink(first, second);
    const out = $("#compare-report");
    const button = $("#compare-button");
    $("#report").hidden = true;
    out.hidden = false;
    $("#panel-verifier").classList.add("compared");
    button.disabled = true;
    button.textContent = "Probing both…";
    out.replaceChildren(h("p", { class: "muted empty sheet" }, `Probing ${first} and ${second} live from your browser…`));
    const refuse = (reason) => h("p", { class: "diag" }, reason);
    try {
      const results = await Promise.all([first, second].map((url) => BeaconUI.page.probe_agent_site({ url })));
      if (run !== BeaconUI.compareRun) return;
      const passports = results.map((r) => (r.base ? BeaconUI.registry.passportFor(r.base) : null));
      const failed = results.find((r, i) => !passports[i]);
      if (failed) out.replaceChildren(refuse(failed.reason || "The probe failed."));
      else if (passports[0].base === passports[1].base) out.replaceChildren(refuse("Both addresses are the same site. Choose two different peers."));
      else {
        const declared = await Promise.all(passports.map((p) => BeaconUI.declaredScope(p)));
        if (run !== BeaconUI.compareRun) return;
        out.replaceChildren(BeaconUI.comparisonView(buildComparison(...passports, { declared }), passports));
      }
    } catch (error) {
      if (run === BeaconUI.compareRun) out.replaceChildren(refuse(`The comparison failed: ${error.message}`));
    } finally {
      if (run === BeaconUI.compareRun) {
        button.disabled = false;
        button.textContent = "Compare live";
      }
    }
  }

  /** Time each peer's first shared read, one peer after the other, and draw both on one scale. */
  static async benchmarkPair(passports, targets, cells, button) {
    const run = BeaconUI.compareRun;
    button.disabled = true;
    button.textContent = "Timing…";
    const results = [];
    const traces = [];
    for (const [i, target] of targets.entries()) {
      if (!target) continue;
      cells[i].replaceChildren(h("p", { class: "small muted" }, `Timing ${RUNS} calls of ${target.name}…`));
      const timed = await BeaconUI.runBenchmark(passports[i], target);
      [results[i], traces[i]] = [timed.result, timed.trace];
      if (run !== BeaconUI.compareRun) return;
      const end = sharedScale(results);
      results.forEach((result, j) => cells[j].replaceChildren(BeaconUI.benchReadout(result, end), BeaconUI.wireView(traces[j])));
    }
    button.disabled = false;
    button.textContent = "Run 3-Call Bridge Benchmark";
  }

  /** Two score rings, the verdict, the security posture and the 11-check diff. */
  static comparisonView(cmp, passports) {
    const pinBadge = (p) => {
      const c = BeaconUI.registry.continuity(p);
      return c && c.status !== "unpinned" ? h("span", { class: `badge ${CONTINUITY_BADGE[c.tone]}`, title: c.detail }, c.label) : null;
    };
    const peer = (key, p) => h("div", { class: `peer peer-${key}` },
      gauge(p, 76),
      h("div", { class: "peer-text" },
        h("span", { class: "peer-key mono" }, `Peer ${key.toUpperCase()}`),
        h("h2", {}, cmp[key].name),
        h("span", { class: "peer-url mono muted", title: p.base || p.input }, hostOf(p.base || p.input)),
        h("span", { class: "peer-badges" },
          badge(`tier-${p.tier}`, p.tierLabel || p.tier),
          pinBadge(p),
          cmp.leader === key ? h("span", { class: "lead-tag mono" }, `+${Math.abs(cmp.scoreDelta)}`) : null,
          h("button", { type: "button", class: "link", "aria-label": `Full passport of ${cmp[key].name}`, on: { click: () => BeaconUI.runReport(p.base || p.input) } }, "Full passport →"),
        ),
      ),
    );
    const head = (title) => h("thead", {}, h("tr", {}, h("th", { scope: "col" }, title), h("th", { scope: "col" }, cmp.a.name), h("th", { scope: "col" }, cmp.b.name)));
    const tag = (row) => (row.differs ? h("span", { class: "differs-tag" }, "differs") : null);
    const posture = h("table", { class: "compare-table posture" }, head("Security posture"),
      h("tbody", {}, cmp.posture.map((row) => h("tr", { class: row.differs ? "differs" : "", "data-fact": row.id },
        h("th", { scope: "row" }, row.label, tag(row)),
        ["a", "b"].map((key) => h("td", { class: `tone-${row[key].tone}`, title: row[key].full }, h("strong", {}, row[key].summary), h("span", { class: "fact-detail" }, row[key].detail),
          row[key].actions ? h("span", { class: "action-list" }, row[key].actions.slice(0, 4).map((a) => h("code", {}, a.name)), row[key].actions.length > 4 ? h("span", { class: "muted small" }, `+${row[key].actions.length - 4} more`) : null) : null))))));
    const checks = h("table", { class: "compare-table checks" }, head("11-check diff"),
      h("tbody", {}, cmp.checks.map((row) => h("tr", { class: row.differs ? "differs" : "", "data-check": row.id },
        h("th", { scope: "row", title: row.label }, CARD_LABEL[row.id] || row.label, tag(row)),
        ["a", "b"].map((key) => h("td", { title: row[key].detail },
          h("span", { class: "check-cell" },
            h("span", { class: `mark-dot ${row[key].status}`, "aria-label": row[key].status }, MARK[row[key].status] || "?"),
            h("span", { class: "mono" }, `${row[key].points}/${row.weight}`)),
          row.differs && !IN_POSTURE.has(row.id) ? h("span", { class: "fact-detail" }, row[key].detail) : null))))));
    const targets = passports.map((p) => BeaconUI.benchTarget(p));
    const cells = targets.map((target, i) => h("div", { class: "bench-side", "data-bench": i ? "b" : "a" },
      h("p", { class: "small muted" }, target ? [h("code", {}, target.name), ` · ${RUNS} calls over its hidden bridge frame, not timed yet`] : "No shared read to time.")));
    const benchButton = h("button", { type: "button", class: "small", id: "compare-bench", disabled: !targets.some(Boolean), on: { click: () => BeaconUI.benchmarkPair(passports, targets, cells, benchButton) } }, "Run 3-Call Bridge Benchmark");
    const copyDiffBtn = h("button", { type: "button", class: "small", id: "compare-copy-md", on: {
      click: async () => {
        try {
          await navigator.clipboard.writeText(comparisonToMarkdown(cmp));
          copyDiffBtn.textContent = "Copied Diff (.md)";
          setTimeout(() => { copyDiffBtn.textContent = "Copy Diff (.md)"; }, 1600);
        } catch {
          BeaconUI.download(`beacongrid-compare-${cmp.a.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`, comparisonToMarkdown(cmp), "text/markdown");
        }
      },
    } }, "Copy Diff (.md)");
    const heatRow = (key) => h("div", { class: "compare-heat-row", role: "img", "aria-label": `${cmp[key].name} ${cmp[key].score}/100 check distribution` },
      h("span", { class: "compare-heat-name", title: cmp[key].name }, cmp[key].name),
      h("span", { class: "compare-heat-score mono" }, `${cmp[key].score}/100`),
      h("div", { class: "compare-heat-bar" },
        cmp.checks.map((row) => h("span", {
          class: `compare-heat-cell ${row[key].status}${row.differs ? " differs" : ""}`,
          style: `flex-grow:${row.weight}`,
          title: `${CARD_LABEL[row.id] || row.label}: ${row[key].points}/${row.weight} (${row[key].status})`,
        })),
      ),
    );
    const saved = h("span", { class: "visually-hidden", role: "status", "aria-live": "polite" });
    const preset = presetOf(passports[0].input, passports[1].input, localPeerBase(location.href));
    return h("div", { class: "compare" },
      h("div", { class: "compare-head sheet" },
        peer("a", passports[0]),
        h("div", { class: "verdict" },
          h("span", { class: "vs", "aria-hidden": "true" }, "vs"),
          h("p", {}, cmp.verdict),
          h("span", { class: "mono muted", title: `Probed from ${passports[0].callerOrigin}` }, `Both probed live ${cmp.a.probedAt.slice(11, 19)} UTC`),
          h("div", { class: "verdict-actions" }, benchButton, copyDiffBtn, BeaconUI.auditButtons(passports, saved, preset)),
          saved,
        ),
        peer("b", passports[1]),
        h("div", { class: "compare-heat" }, heatRow("a"), heatRow("b")),
        h("div", { class: "compare-bench", "aria-live": "polite" }, cells),
      ),
      h("div", { class: "compare-grid" }, h("div", { class: "sheet" }, posture), h("div", { class: "sheet" }, checks)),
    );
  }

  // ---- Live Wire Trace ----
  /** A shared read on a bridge, with the trace of the frames it posted. */
  static async tracedCall(bridgeUrl, name, args) {
    const trace = createWireTrace({ bridgeUrl });
    const result = await browserBridgeCall(bridgeUrl, name, args, { createClient: tracedClient(trace) });
    return { result, trace };
  }

  /** One bridge session, collapsible: the two origins, the call's facts and each redacted frame. */
  static wireView(trace, { open = false, title = "Live Wire Trace" } = {}) {
    const s = traceSummary(trace);
    const ms = s.roundTripMs.filter((t) => t !== null).map(formatMs).join(" · ") || "—";
    const frame = (arrow, label, record) => (record ? h("li", { class: "wire-frame" },
      h("span", { class: "wire-name" }, `${arrow} ${label}`, h("small", {}, formatBytes(record.bytes))),
      h("pre", { class: "wire-json", tabindex: "0", "aria-label": `${arrow === "→" ? "Sent" : "Received"} ${label} frame` }, frameText(record))) : null);
    const single = trace.calls.length === 1;
    const frames = (call, i) => [frame("→", single ? "request" : `request #${i + 1}`, call.request), frame("←", single ? "response" : `response #${i + 1}`, call.response)];
    const [first, ...rest] = trace.calls;
    return h("details", { class: "wire", open },
      h("summary", {},
        h("span", { class: "wire-title" }, title),
        badge(s.crossOrigin ? "ok" : "muted", s.crossOrigin ? "cross-origin" : "same origin"),
        h("span", { class: `wire-brief mono ${s.ok ? "" : "bad"}` }, s.status),
        h("span", { class: "wire-route", title: "caller origin → target origin" },
          h("span", { class: "wire-end" }, h("b", {}, "caller"), " ", s.callerOrigin), " ",
          h("span", { class: "wire-end" }, "→ ", h("b", {}, "target"), " ", s.targetOrigin)),
      ),
      h("div", { class: "wire-body" },
        h("dl", { class: "wire-facts" },
          [["action", s.actions.join(", ") || "—"], ["params", s.params === null ? "—" : JSON.stringify(s.params)], ["roundTripMs", ms], ["status", s.status]]
            .map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))),
        s.error ? h("p", { class: "diag" }, s.error) : null,
        h("ol", { class: "wire-frames" },
          frame("←", "ready", trace.ready),
          trace.ready ? h("li", { class: "wire-frame wire-hand", title: `The browser set the ready message's event.origin to ${trace.targetOrigin}. The runtime client answered with connect and a MessagePort, posted to that origin only.` },
            h("span", { class: "wire-name" }, "→ connect"), h("span", {}, "+ MessagePort, to that origin only")) : null,
          first ? frames(first, 0) : null),
        rest.map((call, i) => h("details", { class: "wire-more" },
          h("summary", {}, `call #${i + 2} · ${call.roundTripMs === null ? "—" : `${formatMs(call.roundTripMs)} ms`} · ${call.status}`),
          h("ol", { class: "wire-frames" }, frames(call, i + 1)))),
      ),
    );
  }

  // ---- 3-Origin Ecosystem Suite ----
  /** Probe BeaconGrid, Fieldcraft Optical and HarborQuote, call a read on each, and score them. */
  static async runSuite() {
    BeaconUI.closeCompare();
    const run = ++BeaconUI.suiteRun;
    BeaconUI.selectTab("verifier", false);
    $("#panel-verifier").classList.add("suite-view");
    $("#report").hidden = true;
    const out = $("#suite-report");
    out.hidden = false;
    out.scrollTop = 0;
    history.replaceState(null, "", `${location.pathname}?suite=${SUITE_ID}#verifier`);
    const targets = suiteTargets(location.href);
    const view = BeaconUI.suiteView(targets);
    out.replaceChildren(view.node);
    const results = await runSuite(targets, {
      probe: async (url) => {
        const compact = await BeaconUI.page.probe_agent_site({ url });
        return compact.base ? BeaconUI.registry.passportFor(compact.base) : null;
      },
      call: async (bridgeUrl, read) => (await BeaconUI.tracedCall(bridgeUrl, read.name, sampleArgs(read.inputSchema))).trace,
      continuity: (passport) => (passport ? BeaconUI.registry.continuity(passport) : null),
      onResult: (result, i) => {
        if (result.row.call) BeaconUI.noteCall(result.passport.base, result.row.call.action, result.row.call.status === "ok");
        if (run === BeaconUI.suiteRun) view.show(result, i);
      },
    });
    if (run === BeaconUI.suiteRun) view.finish(results);
  }

  static closeSuite() {
    BeaconUI.suiteRun++;
    const panel = $("#panel-verifier");
    if (!panel.classList.contains("suite-view")) return;
    panel.classList.remove("suite-view");
    $("#suite-report").hidden = true;
    $("#report").hidden = false;
    if (new URLSearchParams(location.search).has("suite")) history.replaceState(null, "", `${location.pathname}#verifier`);
  }

  /** The scorecard, filled row by row as each site answers. */
  static suiteView(targets) {
    const rows = targets.map((target) => h("tr", { "data-suite": target.id },
      h("th", { scope: "row" }, h("strong", {}, target.name), h("span", { class: "mono muted suite-url" }, hostOf(target.url))),
      h("td", { colspan: "4", class: "muted" }, "Probing live and calling its bridge…")));
    const wires = targets.map((target) => h("div", { class: "suite-wire", "data-suite-wire": target.id }));
    const verdict = h("p", { class: "suite-verdict", role: "status", "aria-live": "polite" }, "Probing three sites…");
    const totals = h("dl", { class: "suite-totals" });
    const saved = h("span", { class: "share-status small", role: "status", "aria-live": "polite" });
    const again = h("button", { type: "button", class: "secondary small", id: "suite-again", disabled: true, on: { click: () => BeaconUI.runSuite() } }, "Run again");
    const exportButton = h("button", { type: "button", class: "small", id: "suite-export", disabled: true, title: "A redacted compliance summary of all three sites, as Markdown" }, "Export Suite Audit (.md)");
    const node = h("div", { class: "suite" },
      h("div", { class: "suite-head sheet" },
        h("div", {}, h("h2", {}, "3-Origin Ecosystem Suite"), h("p", { class: "mono muted small" }, `BeaconGrid ↔ Fieldcraft Optical ↔ HarborQuote · probed from ${location.origin}`)),
        h("div", { class: "buttons" }, exportButton, again, h("button", { type: "button", class: "secondary small", on: { click: () => BeaconUI.closeSuite() } }, "Close"), saved),
        h("div", { class: "suite-result" }, verdict, totals),
      ),
      h("div", { class: "sheet suite-sheet" }, h("table", { class: "compare-table suite-table" },
        h("thead", {}, h("tr", {}, ["Origin", "Trust Score", "ECDSA P-256 Attestation", "Shared Bridge Actions", "Status"].map((title) => h("th", { scope: "col" }, title)))),
        h("tbody", {}, rows))),
      h("div", { class: "suite-wires" }, wires),
    );
    const show = ({ target, passport, trace, row }, i) => {
      const [label, tone] = ATTESTATION_LABEL[row.attestation.status] || ATTESTATION_LABEL.unchecked;
      const actions = [...row.reads.map((name) => ({ name, effect: "read" })), ...row.changes];
      const ms = row.call?.roundTripMs;
      const continuity = passport ? BeaconUI.registry.continuity(passport) : null;
      rows[i].replaceChildren(
        h("th", { scope: "row" },
          h("strong", {}, passport ? siteName(passport) : target.name),
          h("span", { class: "mono muted suite-url", title: row.url }, row.url.replace(/^https?:\/\//, "")),
          h("button", { type: "button", class: "link", "aria-label": `Full passport of ${target.name}`, on: { click: () => BeaconUI.runReport(row.url) } }, "Full passport →")),
        h("td", {}, passport ? h("div", { class: "suite-score" }, gauge(passport, 56), badge(`tier-${passport.tier}`, passport.tierLabel || passport.tier)) : "—"),
        h("td", { class: `tone-${tone}` }, h("strong", {}, label),
          row.attestation.publisher ? h("span", { class: "fact-detail" }, row.attestation.publisher) : null,
          row.attestation.keyFingerprint ? h("span", { class: "fact-detail mono", title: row.attestation.keyFingerprint }, `key ${short(row.attestation.keyFingerprint, 19)}`) : null,
          row.attestation.files ? h("span", { class: "fact-detail" }, `${row.attestation.matching} of ${row.attestation.files} signed files match`) : null,
          continuity && continuity.status !== "unpinned" ? h("span", { class: `fact-detail pin-verdict tone-${continuity.tone}`, title: continuity.detail }, continuity.label) : null),
        h("td", {}, actions.length ? h("span", { class: "action-list" }, actions.map((a) => h("code", { title: a.effect }, a.effect === "read" ? a.name : `${a.name} (${a.effect})`))) : h("span", { class: "muted" }, "none"),
          actions.length ? h("span", { class: "fact-detail" }, `${row.reads.length} read, ${row.changes.length} write or irreversible`) : null),
        h("td", {}, badge(SUITE_BADGE[row.status], SUITE_STATUS[row.status]),
          h("span", { class: "fact-detail" }, row.reason),
          row.call ? h("span", { class: "fact-detail mono" }, `${row.call.action} · ${ms === null ? "—" : `${formatMs(ms)} ms`} · ${row.call.status}`) : null),
      );
      wires[i].replaceChildren(trace ? BeaconUI.wireView(trace, { title: target.name }) : h("p", { class: "small muted sheet empty" }, `${target.name}: no bridge call ran.`));
    };
    const finish = (results) => {
      const summary = suiteSummary(results.map((r) => r.row));
      verdict.textContent = summary.verdict;
      totals.replaceChildren(...[
        ["Verified", `${summary.verified}/${summary.sites}`],
        ["Origins", summary.origins],
        ["ECDSA P-256", `${summary.attestationsVerified}/${summary.sites}`],
        ["Live reads", `${summary.readsAnswered}/${summary.sites}`],
        ["Shared reads", summary.sharedReads],
        ["Shared writes", summary.sharedChanges],
      ].map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", { class: "mono" }, String(v)))));
      again.disabled = false;
      exportButton.disabled = false;
      exportButton.addEventListener("click", async () => {
        try {
          const declared = await Promise.all(results.map((r) => (r.passport ? BeaconUI.declaredScope(r.passport) : null)));
          const report = suiteReport({ results, declared, home: BeaconUI.home() });
          BeaconUI.download(SUITE_FILENAME, suiteMarkdown(report), "text/markdown;charset=utf-8");
          BeaconUI.flash(exportButton, "Downloaded ✓", "Export Suite Audit (.md)");
          saved.textContent = `Saved ${SUITE_FILENAME}.`;
        } catch (error) {
          saved.textContent = `The export failed: ${error.message}`;
        }
      });
    };
    return { node, show, finish };
  }

  // ---- Ledger ----
  static setupLedger() {
    $("#ledger-verify").addEventListener("click", BeaconUI.verifyLedger);
    $("#ledger-tamper").addEventListener("click", () => BeaconUI.simulateLedgerTamper({ focus: true }));
    $("#ledger-recheck").addEventListener("click", () => BeaconUI.recheck());
    $("#ledger-export").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(BeaconUI.registry.ledger.receipts, null, 2)], { type: "application/json" });
      const a = h("a", { href: URL.createObjectURL(blob), download: "beacongrid-trusted-peers.json" });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    const fileInput = $("#ledger-import-file");
    $("#ledger-import-verify").addEventListener("click", () => {
      fileInput.value = "";
      fileInput.click();
    });
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      await BeaconUI.verifyUploadedLedgerJson(file.name, await file.text());
    });
    BeaconUI.renderLedger();
  }

  static async verifyUploadedLedgerJson(filename, rawText) {
    const card = $("#ledger-drill");
    const status = $("#ledger-status");
    status.textContent = `Verifying ${filename}…`;
    const result = await TrustLedger.verifyExportedJson(rawText);
    const title = h("h3", { id: "ledger-drill-title", tabindex: "-1" }, "Offline ECDSA P-256 Receipt Verifier");
    const dismiss = h("button", { type: "button", class: "secondary", id: "ledger-restore", on: { click: BeaconUI.restoreLedger } }, "Clear Verifier");
    card.replaceChildren(h("div", { class: "ledger-drill-head" }, h("div", {}, title,
      h("p", { class: "muted small" }, `${filename} · Verified offline with Web Crypto ECDSA P-256 — ledger untouched`)), dismiss));
    if (result.error) {
      card.append(h("p", { class: "ledger-drill-verdict" }, result.error));
    } else if (result.ok) {
      const n = result.receipts.length;
      card.append(
        h("p", { class: "ledger-drill-pass" }, `VERIFIED · ${n} ECDSA P-256 ${n === 1 ? "receipt" : "receipts"} intact`),
        h("ul", { class: "ledger-drill-checks small" },
          h("li", { class: "ledger-drill-pass" }, "Every ECDSA P-256 signature verified against its embedded public JWK"),
          h("li", { class: "ledger-drill-pass" }, "Every canonical SHA-256 receipt digest matches"),
          n > 1 ? h("li", { class: "ledger-drill-pass" }, `Append-only SHA-256 hash chain verified across #1 → #${n}`) : null,
        ),
      );
    } else {
      const broken = result.receipts.find((r) => !r.ok);
      card.append(
        h("p", { class: "ledger-drill-verdict" }, `TAMPER DETECTED · RECEIPT #${broken.seq} FAILED CRYPTOGRAPHIC VERIFICATION`),
        h("ul", { class: "ledger-drill-checks small" },
          h("li", { class: broken.signatureOk ? "ledger-drill-pass" : "" }, broken.signatureOk ? "ECDSA P-256 signature valid" : "ECDSA P-256 signature INVALID"),
          h("li", { class: broken.digestOk ? "ledger-drill-pass" : "" }, broken.digestOk ? "Receipt SHA-256 matches" : "Receipt SHA-256 digest MISMATCH"),
          h("li", { class: broken.chainOk ? "ledger-drill-pass" : "" }, broken.chainOk ? "Previous-receipt hash link intact" : "SHA-256 chain link BROKEN"),
        ),
      );
    }
    card.hidden = false;
    status.textContent = "";
    title.focus();
  }

  static renderLedger() {
    const ledger = BeaconUI.registry.ledger;
    const fingerprint = ledger.receipts.at(-1)?.payload.ledgerKeyFingerprint;
    const key = $("#ledger-fingerprint");
    key.title = fingerprint || "";
    key.textContent = short(fingerprint, 23);
    const latest = new Map(ledger.receipts.map((r) => [r.payload.base, r.payload.seq]));
    const rows = [...ledger.receipts].reverse().map((r) => {
      const p = r.payload;
      const active = p.kind === "pin" && latest.get(p.base) === p.seq;
      const live = active ? BeaconUI.registry.passportFor(p.base) : null;
      const continuity = live ? BeaconUI.registry.continuity(live) : null;
      return h("tr", { class: p.kind },
        h("td", { class: "num mono" }, String(p.seq)),
        h("td", {}, p.kind === "pin" ? badge(active ? "ok" : "muted", active ? "pin" : "pin (superseded)") : badge("bad", "revoke"),
          p.keyChangeAcknowledged ? h("span", { class: "badge tier-partial", title: `Replaced the pinned key ${p.replacedPublisherKeyFingerprint || "none"}` }, "key change acknowledged") : null),
        h("td", {}, h("span", { class: "site-name" }, p.networkName || "—"), h("span", { class: "site-host mono" }, hostOf(p.base))),
        h("td", { class: "mono", title: p.manifestSha256 }, short(p.manifestSha256, 16)),
        h("td", { class: "ledger-key-cell" },
          h("span", { class: "mono", title: p.publisherKeyFingerprint || "" }, p.kind !== "pin" ? "—" : p.publisherKeyFingerprint ? short(p.publisherKeyFingerprint, 15) : "no key"),
          continuity && continuity.status !== "unpinned" ? h("span", { class: `badge ${CONTINUITY_BADGE[continuity.tone]}`, title: continuity.detail }, continuity.label) : null,
          continuity?.blocks ? h("span", { class: "mono live-key", title: continuity.liveKey || "" }, `live ${continuity.liveKey ? short(continuity.liveKey, 15) : "no verifiable key"}`) : null,
          active && !live ? h("button", { type: "button", class: "link", "aria-label": `Check the publisher key of ${hostOf(p.base)} now`, on: { click: () => BeaconUI.recheck([p.base]) } }, "Check now") : null),
        h("td", { class: "num mono" }, p.trustScore === undefined ? "—" : String(p.trustScore)),
        h("td", { class: "mono" }, p.at.replace("T", " ").slice(0, 16)),
        h("td", { class: "mono muted", title: r.receiptSha256 }, short(r.receiptSha256, 10)),
        h("td", {}, active ? h("button", { type: "button", class: "link danger", on: { click: () => BeaconUI.revoke(p.base) } }, "Revoke") : null),
      );
    });
    $("#ledger-rows").replaceChildren(...rows);
    $("#ledger-empty").hidden = rows.length > 0;
  }

  /** Probe pinned sites live, so each row shows whether the pinned key and manifest still hold. */
  static async recheck(bases = BeaconUI.registry.ledger.activePins().map((r) => r.payload.base)) {
    const status = $("#ledger-status");
    const button = $("#ledger-recheck");
    if (!bases.length) { status.textContent = "No active pin to check."; return; }
    button.disabled = true;
    status.textContent = `Probing ${bases.length} pinned ${bases.length === 1 ? "site" : "sites"} live…`;
    try {
      for (const base of bases) await BeaconUI.page.probe_agent_site({ url: base });
      const verdicts = bases.map((base) => BeaconUI.registry.continuity(BeaconUI.registry.passportFor(base)));
      const blocked = verdicts.filter((c) => c?.blocks).length;
      const unread = verdicts.filter((c) => c?.status === "unread").length;
      status.textContent = `Checked ${bases.length}: ${blocked ? `${blocked} with a changed or unproven publisher key` : "no changed publisher key"}${unread ? `, ${unread} not readable` : ""}.`;
    } catch (error) {
      status.textContent = `The check failed: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  }

  static async revoke(base) {
    const ok = await BeaconUI.confirmDialog({ title: "Revoke this pin?", sentence: "BeaconGrid adds a signed revocation receipt. The original pin stays in the ledger's history.", confirm: "Revoke the pin", decline: "Keep the pin", details: { Site: base }, exact: `revoke on ${location.origin} (page only)\n${JSON.stringify({ base }, null, 2)}` });
    if (ok) await BeaconUI.registry.revoke({ base });
  }

  static async verifyLedger() {
    const cell = $("#ledger-chain");
    try {
      const result = await BeaconUI.registry.ledger.verify();
      const count = result.receipts.length;
      cell.replaceChildren(count ? badge(result.ok ? "ok" : "bad", result.ok ? `${count} ${count === 1 ? "receipt" : "receipts"} verified` : `Broken at #${result.receipts.find((r) => !r.ok).seq}`) : "Empty");
      return result;
    } catch (error) {
      cell.textContent = `Verification failed: ${error.message}`;
      return null;
    }
  }

  static async simulateLedgerTamper({ focus = false } = {}) {
    const button = $("#ledger-tamper");
    const card = $("#ledger-drill");
    const status = $("#ledger-status");
    button.disabled = true;
    status.textContent = "Verifying signed receipts…";
    try {
      const { demo, clean, tampered, change, cleanReceipts } = await BeaconUI.registry.ledger.simulateTamper();
      const title = h("h3", { id: "ledger-drill-title", tabindex: "-1" }, "1-Byte Receipt Tamper Drill");
      const source = demo ? "Demo receipt" : `Receipt #${clean.receipts.at(-1).seq}`;
      const downloadClean = cleanReceipts?.length ? h("button", {
        type: "button", class: "secondary", id: "ledger-download-clean",
        on: { click: () => BeaconUI.download("beacongrid-signed-receipt.json", JSON.stringify(cleanReceipts, null, 2), "application/json") },
      }, "Download Clean JSON") : null;
      const restore = h("button", { type: "button", class: "secondary", id: "ledger-restore", on: { click: BeaconUI.restoreLedger } }, "Restore Clean Chain");
      card.replaceChildren(h("div", { class: "ledger-drill-head" }, h("div", {}, title,
        h("p", { class: "muted small" }, `${source} · In-tab drill only — nothing persisted`)), h("div", { class: "buttons" }, downloadClean, restore)));
      if (!clean.ok) {
        const broken = clean.receipts.find((r) => !r.ok);
        card.append(h("p", { class: "ledger-drill-verdict" }, `Baseline verification failed at receipt #${broken.seq}.`));
      } else {
        const receipt = tampered.receipts.at(-1);
        const count = clean.receipts.length;
        const byte = (value) => `0x${value.charCodeAt(0).toString(16).padStart(2, "0")} (${JSON.stringify(value)})`;
        const verdict = receipt.signatureOk ? "ECDSA P-256 SIGNATURE VALID" : "TAMPER DETECTED · ECDSA P-256 SIGNATURE INVALID";
        card.append(
          h("p", { class: receipt.signatureOk ? "" : "ledger-drill-verdict" }, verdict),
          h("p", { class: "small" }, h("code", {}, change.field), " · first UTF-8 byte"),
          h("dl", { class: "ledger-drill-bytes" },
            h("div", {}, h("dt", {}, "Original byte"), h("dd", {}, h("code", {}, byte(change.original)))),
            h("div", {}, h("dt", {}, "Tampered byte"), h("dd", {}, h("code", {}, byte(change.changed)))),
          ),
          h("ul", { class: "ledger-drill-checks small" },
            h("li", { class: "ledger-drill-pass" }, `Baseline verified · ${count} signed ${count === 1 ? "receipt" : "receipts"}`),
            h("li", {}, receipt.digestOk ? "Receipt SHA-256 matches" : "Receipt SHA-256 mismatch"),
            count > 1 ? h("li", {}, receipt.chainOk ? "SHA-256 link intact" : `SHA-256 chain link broken · receipt #${receipt.seq - 1} → #${receipt.seq}`) : null,
          ),
        );
      }
      card.hidden = false;
      status.textContent = "";
      if (focus) title.focus();
    } catch (error) {
      card.hidden = true;
      status.textContent = `Tamper drill failed: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  }

  static async restoreLedger() {
    const card = $("#ledger-drill");
    const button = $("#ledger-tamper");
    button.disabled = true;
    card.hidden = true;
    card.replaceChildren();
    const result = await BeaconUI.verifyLedger();
    $("#ledger-status").textContent = result?.ok
      ? (result.receipts.length ? "Drill cleared. The original chain verifies." : "Drill cleared. The ledger is empty.")
      : "Drill cleared. Review the chain verification result.";
    button.disabled = false;
    button.focus();
  }
}
