// The agentify-dom playground: edit HTML with data-oaw-* attributes, try the actions in a
// live widget that runs on the real library, and copy the files build_network.mjs needs.
//
// The edited HTML is parsed with DOMParser and never enters the live page. The widget is
// rebuilt from the scanned action specs with createElement, attributes and textContent.
import { VERSION, createDomAgent, generateAgenticScaffold, readPageFacts, scanDeclarativeActions } from "./lib/agentify-dom.js";
import { trustedHtml } from "./runtime/trusted-types.js";
import { badge, h } from "./page-ui.js";

export const SAMPLE_HTML = `<!-- A bakery page. Each data-oaw-action form becomes a site action. -->
<form data-oaw-action="get_bakery_menu" data-oaw-effect="read"
      data-oaw-description="Read today's breads and cakes with prices. Changes nothing.">
  <button>Show today's menu</button>
</form>

<form data-oaw-action="preorder_cake" data-oaw-effect="irreversible"
      data-oaw-description="Pre-order a whole cake for pickup. First ask for the cake, the date and a name.">
  <select data-oaw-param="cake" required data-oaw-description="Cake id from the menu.">
    <option value="lemon-drizzle">Lemon drizzle</option>
    <option value="dark-chocolate">Dark chocolate</option>
  </select>
  <input data-oaw-param="pickupDate" type="date" required
         data-oaw-description="Pickup date, YYYY-MM-DD.">
  <input data-oaw-param="servings" type="number" min="6" max="24" step="1" required
         data-oaw-description="How many servings, 6 to 24.">
  <input data-oaw-param="name" maxlength="80" required data-oaw-description="The visitor's name.">
  <button>Pre-order</button>
</form>

<p data-oaw-state="hours">Open Tuesday to Saturday, 07:00 to 15:00.</p>`;

const NAME = /^[A-Za-z][\w-]{0,79}$/;
const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** app.js for the generated site: the page object that site-actions.js imports. */
export function quickstart(actions, net) {
  const width = Math.max(...actions.map((a) => a.name.length)) + 2;
  const lines = actions.map((a) => `  ${`${a.name}:`.padEnd(width)} (args) => ({ ok: true }),${a.effect === "irreversible" ? " // irreversible: version-checked" : ""}`);
  return `import { createDomAgent } from "./lib/agentify-dom.js";

// Your page's own logic: one handler per data-oaw-action, each returns plain JSON.
const handlers = {
${lines.join("\n")}
};

export const agent = createDomAgent({
  root: document,          // reads data-oaw-action forms and data-oaw-state facts
  state: { name: "get_${net}_state", description: "Read the page state and version." },
  handlers,
});
agent.bindForms();                                 // page forms call the same methods
export const App = { page: agent.page };           // site-actions.js: App.page[name]
export const registerActions = agent.registerActions;
`;
}

/** index.html for the generated site: the builder's markup, summarized, plus app.js. */
export function pageHtml(site, actions, facts) {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '  <meta charset="utf-8">',
    `  <title>${escapeHtml(site)}</title>`,
    '  <script type="module" src="app.js"></script>',
    '  <script type="module" src="site.js"></script> <!-- optional: the assistant -->',
    "</head>",
    "<body>",
    "  <!-- Paste the builder's data-oaw-* markup here, unchanged: -->",
    ...actions.map((a) => `  <form data-oaw-action="${a.name}" data-oaw-effect="${a.effect}">…</form>`),
    ...Object.keys(facts).map((k) => `  <p data-oaw-state="${escapeHtml(k)}">…</p>`),
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

// A small highlighter: tokens become spans with textContent, never HTML.
const RULES = {
  json: [/(#[^\n]*)|("(?:[^"\\\n]|\\.)*")(?=\s*:)|("(?:[^"\\\n]|\\.)*")|(-?\b\d+(?:\.\d+)?\b|\btrue\b|\bfalse\b|\bnull\b)/g, ["com", "key", "str", "num"]],
  js: [/(\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(import|export|from|const|let|function|for|of|return|async|await|new)\b|(\b\d+\b|\btrue\b|\bfalse\b|\bnull\b)/g, ["com", "str", "kw", "num"]],
  html: [/(<!--[\s\S]*?-->)|(<\/?[A-Za-z][\w-]*|\/?>)|([\w-]+)(?==")|("[^"\n]*")/g, ["com", "tag", "attr", "str"]],
};

export function highlight(text, lang) {
  const [pattern, classes] = RULES[lang] || RULES.json;
  const out = document.createDocumentFragment();
  let at = 0;
  pattern.lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) out.append(text.slice(at, match.index));
    const group = match.slice(1).findIndex((g) => g !== undefined);
    out.append(h("span", { class: `tok-${classes[group] || "str"}` }, match[0]));
    at = match.index + match[0].length;
  }
  out.append(text.slice(at));
  return out;
}

const langOf = (name) => (name.endsWith(".js") ? "js" : name.endsWith(".html") ? "html" : "json");

/** Default values that let a widget form submit as soon as it is filled in. */
function inputFor(name, spec, source) {
  const common = { "data-oaw-param": name, "data-oaw-description": spec.description || name, required: spec.required ? true : null, "aria-label": name };
  if (spec.enum) {
    const labels = new Map([...(source?.querySelectorAll?.("option") || [])].map((o) => [o.getAttribute("value") ?? o.textContent, o.textContent.trim()]));
    return h("select", common, spec.enum.map((v) => h("option", { value: v }, labels.get(v) || v)));
  }
  if (spec.type === "boolean") return h("input", { ...common, type: "checkbox" });
  if (spec.type === "integer" || spec.type === "number") {
    const input = h("input", { ...common, type: "number", min: spec.min, max: spec.max, step: spec.type === "integer" ? "1" : "any" });
    if (spec.min !== undefined) input.value = String(spec.min);
    return input;
  }
  const input = h("input", { ...common, type: spec.format === "date" || spec.format === "email" ? spec.format : "text", maxlength: spec.maxLength, minlength: spec.minLength, placeholder: spec.format === "email" ? "you@example.org" : spec.format === "date" ? null : name });
  if (spec.format === "date") input.value = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  return input;
}

export class Playground {
  static files = {};
  static current = null;
  static checks = [];
  static agent = null;
  static actions = [];

  static mount() {
    const area = document.querySelector("#pg-html");
    area.value = SAMPLE_HTML;
    let timer;
    const update = () => { clearTimeout(timer); timer = setTimeout(Playground.update, 150); };
    for (const id of ["#pg-html", "#pg-site", "#pg-offers"]) document.querySelector(id).addEventListener("input", update);
    document.querySelector("#pg-copy").addEventListener("click", Playground.copy);
    document.querySelector("#pg-validate").addEventListener("click", Playground.toggleChecks);
    document.querySelector("#pg-log-clear").addEventListener("click", () => { document.querySelector("#pg-log").textContent = "Submit a form above."; });
    document.querySelector("#pg-download").addEventListener("click", () => Playground.download(Playground.current, Playground.files[Playground.current]));
    document.querySelector("#pg-download-all").addEventListener("click", () => Playground.download("agentify-scaffold.json", JSON.stringify({ generator: `agentify-dom ${VERSION}`, files: Playground.files }, null, 2)));
    fetch(new URL("./lib/agentify-dom.js", import.meta.url)).then((r) => r.arrayBuffer()).then((bytes) => {
      document.querySelector("#pg-lib").textContent = `agentify-dom ${VERSION} · ${bytes.byteLength.toLocaleString("en-US")} B · 0 deps`;
      document.querySelector("#pg-lib").title = `${bytes.byteLength.toLocaleString("en-US")} bytes, zero-dependency ES module, as served to this page`;
    }).catch(() => {});
    Playground.update();
  }

  /** Read the HTML, rebuild the widget, regenerate the files and check them. */
  static update() {
    const status = document.querySelector("#pg-status");
    const doc = new DOMParser().parseFromString(trustedHtml(document.querySelector("#pg-html").value), "text/html");
    const actions = scanDeclarativeActions(doc).filter((a) => NAME.test(a.name || ""));
    const facts = readPageFacts(doc);
    const site = document.querySelector("#pg-site").value || "My Site";
    document.querySelector("#pg-count").textContent = `${actions.length} action${actions.length === 1 ? "" : "s"} · ${Object.keys(facts).length} fact${Object.keys(facts).length === 1 ? "" : "s"}`;
    Playground.actions = actions;
    Playground.renderWidget(actions);
    if (!actions.length) {
      status.textContent = "No data-oaw-action found. Add data-oaw-action=\"name\" to a form.";
      Playground.files = {};
      Playground.runChecks(actions);
      Playground.renderFiles();
      return;
    }
    try {
      const files = generateAgenticScaffold({
        siteName: site,
        offers: document.querySelector("#pg-offers").value || undefined,
        actions: actions.map(({ name, effect, description, params }) => ({ name, effect, description, params })),
        cannot: ["take payment", "deliver"],
      });
      const net = Object.keys(files).find((n) => n.endsWith(".hocon")).replace(/\.hocon$/, "");
      Playground.files = { ...files, "app.js": quickstart(actions, net), "index.html": pageHtml(site, actions, facts) };
      const irreversible = actions.filter((a) => a.effect === "irreversible").length;
      status.textContent = `${irreversible} irreversible action${irreversible === 1 ? " gets" : "s get"} expectedVersion · ${Object.keys(Playground.files).length} files`;
    } catch (error) {
      status.textContent = `Cannot generate: ${error.message}`;
      Playground.files = {};
    }
    Playground.runChecks(actions);
    Playground.renderFiles();
  }

  /** One card per action, bound with createDomAgent + bindForms; handlers echo their arguments. */
  static renderWidget(actions) {
    const widget = document.querySelector("#pg-widget");
    const log = document.querySelector("#pg-log");
    const cards = actions.slice(0, 8).map((a) => {
      const fields = Object.entries(a.params).map(([name, spec]) => h("label", { class: `pg-field ${spec.type === "boolean" ? "check" : ""}` }, h("span", { class: "mono" }, `${name}${spec.required ? "" : " (optional)"}`), inputFor(name, spec, a.element.querySelector(`[data-oaw-param="${CSS.escape(name)}"]`))));
      const label = a.element.querySelector("button")?.textContent.trim() || (a.effect === "read" ? "Run" : "Submit");
      return h("form", { class: `pg-card effect-${a.effect}`, "data-oaw-action": a.name, "data-oaw-effect": a.effect, "data-oaw-description": a.description, novalidate: true },
        h("div", { class: "pg-card-head" }, h("code", {}, a.name), badge(`effect-${a.effect}`, a.effect)),
        a.description ? h("p", { class: "pg-card-desc" }, a.description) : null,
        fields.length ? h("div", { class: "pg-fields" }, fields) : null,
        h("div", { class: "pg-card-foot" }, h("button", { type: "submit", class: a.effect === "read" ? "secondary small" : "small" }, label.slice(0, 40)), a.effect === "irreversible" ? h("span", { class: "muted small" }, "sends expectedVersion") : null),
      );
    });
    widget.replaceChildren(...(cards.length ? cards : [h("p", { class: "muted small" }, "No actions yet.")]));
    const calls = new Map();
    const handlers = Object.fromEntries(actions.map((a) => [a.name, (args) => { calls.set(a.name, args); return { demo: true, received: args }; }]));
    Playground.agent = createDomAgent({ root: widget, handlers, state: { name: "get_page_state", description: "Read the widget's version." } });
    const showVersion = () => { document.querySelector("#pg-version").textContent = `version ${Playground.agent.version}`; };
    showVersion();
    Playground.agent.bindForms(widget, (name, result) => {
      showVersion();
      const args = calls.get(name);
      calls.delete(name);
      log.textContent = result.ok
        ? `${name}(${JSON.stringify(args)})\n→ ok · version ${result.version}`
        : `${name} refused: ${result.reason}${result.field ? ` (field ${result.field})` : ""}\n→ nothing ran · version ${Playground.agent.version}`;
    });
  }

  /** Structural checks of the generated files, plus the live agent's sharing rule. */
  static runChecks(actions) {
    const files = Playground.files;
    const checks = [];
    const add = (label, fn) => { let ok = false; let note = ""; try { const r = fn(); ok = r === true; note = typeof r === "string" ? r : ""; } catch (error) { note = error.message; } checks.push({ label, ok, note }); };
    const hoconName = Object.keys(files).find((n) => n.endsWith(".hocon"));
    const net = hoconName?.replace(/\.hocon$/, "");
    const parse = (text) => JSON.parse(text.replace(/^#[^\n]*\n/gm, ""));
    const names = actions.map((a) => a.name);
    const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
    if (!hoconName) {
      checks.push({ label: "At least one data-oaw-action", ok: false, note: "Nothing to generate." });
    } else {
      const manifest = () => JSON.parse(files["agent-manifest.json"]);
      const hocon = () => parse(files[hoconName]);
      const defs = () => JSON.parse(files["site-actions.js"].match(/const DEFINITIONS = (\[[\s\S]*?\n\]);/)[1]);
      add("agent-manifest.json is valid JSON", () => !!manifest());
      add(`${hoconName} parses (HOCON is a superset of JSON)`, () => !!hocon());
      add("Manifest names the network, front agent and network file", () => {
        const n = manifest().networks[0];
        return n.name === net && n.hocon === `./${net}.network.json` && hocon().tools[0].name === n.front_man || "names disagree";
      });
      add("Front agent lists every action as a website_ tool", () => same(hocon().tools[0].tools, names.map((n) => `website_${n}`)) || "tool list differs");
      add("site-actions.js and the manifest declare the same actions", () => (same(defs().map((d) => d.name), names) && same(manifest().actions.agentTools, names)) || "action lists differ");
      add("Every irreversible action requires expectedVersion", () => defs().filter((d) => d.effect === "irreversible").every((d) => d.inputSchema.required?.includes("expectedVersion")) || "missing expectedVersion");
      add("links.json names the network", () => !!JSON.parse(files["links.json"]).networks[net] || "network missing");
      add("Live agent shares reads with any origin and refuses to share changes", () => {
        const agent = Playground.agent;
        const reads = actions.filter((a) => a.effect === "read").map((a) => a.name);
        if (reads.length) agent.definitions({ only: reads, availability: "bridge", callerOrigins: ["*"] });
        return actions.filter((a) => a.effect !== "read").every((a) => { try { agent.definitions({ only: [a.name], availability: "bridge", callerOrigins: ["*"] }); return false; } catch { return true; } }) || "a change could be shared with *";
      });
    }
    Playground.checks = checks;
    const passed = checks.filter((c) => c.ok).length;
    const ok = passed === checks.length;
    const button = document.querySelector("#pg-validate");
    button.className = `pill-button ${ok ? "ok" : "bad"}`;
    document.querySelector("#pg-validate-text").textContent = ok ? `Scaffold valid · ${passed}/${checks.length}` : `${checks.length - passed} issue${checks.length - passed === 1 ? "" : "s"} · ${passed}/${checks.length}`;
    button.title = "In-browser checks of the generated files. Click for the list.";
    document.querySelector("#pg-checks").replaceChildren(...checks.map((c) => h("li", { class: c.ok ? "pass" : "fail" }, h("span", { class: `mark-dot ${c.ok ? "pass" : "fail"}` }, c.ok ? "✓" : "✕"), h("span", {}, c.label, c.note ? h("span", { class: "muted" }, ` · ${c.note}`) : null))),
      h("li", { class: "note muted" }, "These run in your browser. build_network.mjs --check gives the official verdict."));
  }

  static toggleChecks() {
    const list = document.querySelector("#pg-checks");
    Playground.runChecks(Playground.actions);
    list.hidden = !list.hidden;
    document.querySelector("#pg-validate").setAttribute("aria-expanded", String(!list.hidden));
  }

  static renderFiles() {
    const names = Object.keys(Playground.files);
    if (!names.includes(Playground.current)) Playground.current = names[0] || null;
    const tabs = names.map((name) => h("button", { type: "button", role: "tab", class: "file-tab", "aria-selected": String(name === Playground.current), title: name, on: { click: () => { Playground.current = name; Playground.renderFiles(); } } }, name.endsWith(".hocon") ? ".hocon" : name));
    document.querySelector("#pg-file-tabs").replaceChildren(...tabs);
    const text = Playground.current ? Playground.files[Playground.current] : "";
    document.querySelector("#pg-file").replaceChildren(highlight(text, langOf(Playground.current || "")));
    const lines = text ? text.replace(/\n$/, "").split("\n").length : 0;
    document.querySelector("#pg-file-meta").textContent = Playground.current ? `${Playground.current} · ${lines} lines · ${new Blob([text]).size.toLocaleString("en-US")} B` : "";
  }

  static async copy() {
    const button = document.querySelector("#pg-copy");
    try {
      await navigator.clipboard.writeText(Playground.files[Playground.current] || "");
      button.textContent = "Copied ✓";
    } catch {
      button.textContent = "Copy failed";
    }
    setTimeout(() => { button.textContent = "Copy"; }, 1400);
  }

  static download(name, text) {
    if (!name || text === undefined) return;
    const blob = new Blob([text], { type: "text/plain" });
    const a = h("a", { href: URL.createObjectURL(blob), download: name.split("/").pop() });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}
