// The agentify-dom playground: edit HTML with data-oaw-* attributes, try the actions in a
// live widget that runs on the real library, and copy the files build_network.mjs needs.
//
// The edited HTML is parsed with DOMParser and never enters the live page. The widget is
// rebuilt from the scanned action specs with createElement, attributes and textContent.
import { VERSION, createDomAgent, readPageFacts, scanDeclarativeActions } from "./lib/agentify-dom.js";
import { trustedHtml } from "./runtime/trusted-types.js";
import { badge, h } from "./page-ui.js";
import { LIB_PATH, TEMPLATES, isActionName, scaffoldChecks, scaffoldFiles, zipName } from "./playground-core.js";
import { zipStore } from "./zip-store.js";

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

/** A widget input with the markup's own value="..." filled in, if it has one. */
function filledInput(name, spec, source) {
  const input = inputFor(name, spec, source);
  const value = source?.getAttribute?.("value");
  if (value && spec.type !== "boolean") input.value = value;
  return input;
}

export class Playground {
  static template = TEMPLATES[0];
  static shared = [];
  static files = {};
  static current = null;
  static checks = [];
  static agent = null;
  static actions = [];
  /** The site name the current files were generated for. */
  static site = "";
  static libBytes = null;

  static mount() {
    document.querySelector("#pg-templates").replaceChildren(...TEMPLATES.map((t) => h("button", { type: "button", class: "pg-template", "data-template": t.id, "aria-pressed": "false", on: { click: () => Playground.load(t) } },
      h("span", { class: "pg-template-name" }, t.label),
      h("span", { class: "pg-template-pitch" }, t.pitch))));
    let timer;
    const update = () => { clearTimeout(timer); timer = setTimeout(Playground.update, 150); };
    for (const id of ["#pg-html", "#pg-site", "#pg-offers"]) document.querySelector(id).addEventListener("input", update);
    document.querySelector("#pg-copy").addEventListener("click", Playground.copy);
    document.querySelector("#pg-validate").addEventListener("click", Playground.toggleChecks);
    document.querySelector("#pg-log-clear").addEventListener("click", () => { document.querySelector("#pg-log").textContent = "Submit a form above."; });
    document.querySelector("#pg-download").addEventListener("click", () => Playground.download(Playground.current, Playground.files[Playground.current]));
    document.querySelector("#pg-download-all").addEventListener("click", () => Playground.download("agentify-scaffold.json", JSON.stringify({ generator: `agentify-dom ${VERSION}`, files: Playground.files }, null, 2)));
    document.querySelector("#pg-download-zip").addEventListener("click", Playground.downloadZip);
    Playground.library().then((bytes) => {
      document.querySelector("#pg-lib").textContent = `agentify-dom ${VERSION} · ${bytes.byteLength.toLocaleString("en-US")} B · 0 deps`;
      document.querySelector("#pg-lib").title = `${bytes.byteLength.toLocaleString("en-US")} bytes, zero-dependency ES module, as served to this page`;
    }).catch(() => {});
    Playground.load(TEMPLATES[0]);
  }

  /** Put a starter template in the builder, then rebuild the widget, files and checks. */
  static load(template) {
    Playground.template = template;
    document.querySelector("#pg-html").value = template.html;
    document.querySelector("#pg-site").value = template.site;
    document.querySelector("#pg-offers").value = template.offers;
    document.querySelector("#pg-log").textContent = "Submit a form above.";
    for (const pill of document.querySelectorAll("#pg-templates .pg-template")) pill.setAttribute("aria-pressed", String(pill.dataset.template === template.id));
    Playground.update();
    for (const id of ["#pg-html", "#pg-file", ".pg-live"]) document.querySelector(id).scrollTop = 0;
  }

  /** Read the HTML, rebuild the widget, regenerate the files and check them. */
  static update() {
    const status = document.querySelector("#pg-status");
    const doc = new DOMParser().parseFromString(trustedHtml(document.querySelector("#pg-html").value), "text/html");
    const actions = scanDeclarativeActions(doc).filter((a) => isActionName(a.name));
    const facts = readPageFacts(doc);
    const site = document.querySelector("#pg-site").value || "My Site";
    Playground.site = site;
    Playground.resetFootNote();
    document.querySelector("#pg-count").textContent = `${actions.length} action${actions.length === 1 ? "" : "s"} · ${Object.keys(facts).length} fact${Object.keys(facts).length === 1 ? "" : "s"}`;
    Playground.actions = actions;
    Playground.shared = [];
    Playground.files = {};
    if (actions.length) {
      try {
        const { cannot, share } = Playground.template;
        const offers = document.querySelector("#pg-offers").value;
        const markup = document.querySelector("#pg-html").value;
        ({ files: Playground.files, shared: Playground.shared } = scaffoldFiles({ site, offers, cannot, share, actions, markup }));
        const irreversible = actions.filter((a) => a.effect === "irreversible").length;
        status.textContent = [
          Playground.shared.length ? `${Playground.shared.length} read${Playground.shared.length === 1 ? "" : "s"} shared with every site` : null,
          `${irreversible} irreversible action${irreversible === 1 ? " gets" : "s get"} expectedVersion`,
          `${Object.keys(Playground.files).length} files`,
        ].filter(Boolean).join(" · ");
      } catch (error) {
        status.textContent = `Cannot generate: ${error.message}`;
      }
    } else status.textContent = "No data-oaw-action found. Add data-oaw-action=\"name\" to a form.";
    document.querySelector("#pg-download-zip").disabled = !Object.keys(Playground.files).length;
    Playground.renderWidget(actions, Playground.shared);
    Playground.runChecks(actions);
    Playground.renderFiles();
  }

  /** One card per action, bound with createDomAgent + bindForms; handlers echo their arguments. */
  static renderWidget(actions, shared = []) {
    const widget = document.querySelector("#pg-widget");
    const log = document.querySelector("#pg-log");
    const cards = actions.slice(0, 8).map((a) => {
      const fields = Object.entries(a.params).map(([name, spec]) => h("label", { class: `pg-field ${spec.type === "boolean" ? "check" : ""}` }, h("span", { class: "mono" }, `${name}${spec.required ? "" : " (optional)"}`), filledInput(name, spec, a.element.querySelector(`[data-oaw-param="${CSS.escape(name)}"]`))));
      const label = a.element.querySelector("button")?.textContent.trim() || (a.effect === "read" ? "Run" : "Submit");
      return h("form", { class: `pg-card effect-${a.effect}`, "data-oaw-action": a.name, "data-oaw-effect": a.effect, "data-oaw-description": a.description, novalidate: true },
        h("div", { class: "pg-card-head" }, h("code", {}, a.name), badge(`effect-${a.effect}`, a.effect)),
        shared.length ? h("span", { class: `pg-scope mono ${shared.includes(a.name) ? "shared" : ""}` }, shared.includes(a.name) ? '⇄ every site · callerOrigins ["*"]' : "local-only · not on the bridge") : null,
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
      log.scrollIntoView({ block: "nearest" }); // taller templates push it below the fold
    });
  }

  /** Structural checks of the generated files, plus the live agent's sharing rule. */
  static runChecks(actions) {
    const checks = scaffoldChecks(Playground.files, actions, Playground.agent, Playground.shared);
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
    // No-break spaces keep each number with its unit when the line wraps.
    document.querySelector("#pg-file-meta").textContent = Playground.current ? `${Playground.current} · ${lines}\u00a0lines · ${new Blob([text]).size.toLocaleString("en-US")}\u00a0B` : "";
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

  /** The library's bytes as this page was served them, fetched once. */
  static library() {
    Playground.libBytes ??= fetch(new URL("./lib/agentify-dom.js", import.meta.url)).then(async (r) => {
      if (!r.ok) throw new Error(`lib/agentify-dom.js answered ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    }).catch((error) => { Playground.libBytes = null; throw error; });
    return Playground.libBytes;
  }

  /** Every generated file plus the library app.js imports, in one store-mode .zip. */
  static async downloadZip() {
    const note = document.querySelector("#pg-foot-note");
    const files = { ...Playground.files };
    const name = zipName(Playground.site);
    if (!Object.keys(files).length) return;
    try {
      files[LIB_PATH] = await Playground.library();
      const zip = zipStore(files);
      Playground.download(name, zip, "application/zip");
      const text = `Saved ${name} · ${Object.keys(files).length} files · ${zip.length.toLocaleString("en-US")} B`;
      note.textContent = text;
      note.title = `${text}: ${Object.keys(files).join(", ")}`;
      note.classList.add("ok-text");
    } catch (error) {
      note.textContent = `No .zip: ${error.message}`;
      note.title = note.textContent;
    }
    note.dataset.result = "shown";
  }

  static resetFootNote() {
    const note = document.querySelector("#pg-foot-note");
    if (!note.dataset.result) return;
    delete note.dataset.result;
    note.classList.remove("ok-text");
    note.title = "node build_network.mjs <site>.hocon --manifest agent-manifest.json";
    note.replaceChildren("Official check: ", h("code", {}, "build_network.mjs --check"));
  }

  static download(name, data, type = "text/plain") {
    if (!name || data === undefined) return;
    const blob = new Blob([data], { type });
    const a = h("a", { href: URL.createObjectURL(blob), download: name.split("/").pop() });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}
