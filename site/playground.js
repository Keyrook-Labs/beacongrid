// The agentify-dom playground: edit HTML with data-oaw-* attributes, try the actions in a
// live widget and the action runner, both on the real library, and copy the files
// build_network.mjs needs.
//
// The edited HTML is parsed with DOMParser and never enters the live page. The widget is
// rebuilt from the scanned action specs with createElement, attributes and textContent.
import { VERSION, readPageFacts, scanDeclarativeActions } from "./lib/agentify-dom.js";
import { trustedHtml } from "./runtime/trusted-types.js";
import { badge, h } from "./page-ui.js";
import { guardsFor, jsonLines, liveAgent, refusalArgs, runAction, validArgs } from "./action-runner.js";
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
  /** The live agent and its actions, shared by the widget and the action runner. */
  static live = { agent: null, entries: [] };
  /** Irreversible actions the runner gave a demo total(), so the total guard can be tried. */
  static priced = new Set();
  /** The runner's selected action, its last preset and guard, and the schema they were for. */
  static runner = { action: null, preset: "valid", guard: null, schema: "" };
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
    Playground.setupRunner();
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
    Playground.priced.clear();
    Playground.runner = { action: null, preset: "valid", guard: null, schema: "" };
    Playground.update();
    for (const id of ["#pg-html", "#pg-file", ".pg-live", "#pg-run-view"]) document.querySelector(id).scrollTop = 0;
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
    Playground.rebuild();
    Playground.renderFiles();
  }

  /** A new live agent for the current actions, then the widget, checks and runner on it. */
  static rebuild() {
    Playground.renderWidget(Playground.actions, Playground.shared);
    Playground.runChecks(Playground.actions);
    Playground.renderRunner();
  }

  static showVersion() {
    for (const id of ["#pg-version", "#pg-run-version"]) document.querySelector(id).textContent = `version ${Playground.agent.version}`;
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
        h("div", { class: "pg-card-foot" }, h("button", { type: "submit", class: a.effect === "read" ? "secondary small" : "small" }, label.slice(0, 40)), a.effect === "irreversible" ? h("span", { class: "muted small" }, Playground.priced.has(a.name) ? "sends expectedVersion and expectedTotalCents" : "sends expectedVersion") : null),
      );
    });
    widget.replaceChildren(...(cards.length ? cards : [h("p", { class: "muted small" }, "No actions yet.")]));
    const calls = new Map();
    Playground.live = liveAgent(actions, { priced: Playground.priced, onRun: (name, args) => calls.set(name, args) });
    Playground.agent = Playground.live.agent;
    Playground.showVersion();
    Playground.agent.bindForms(widget, (name, result) => {
      Playground.showVersion();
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

  // ---- Run Generated Action ----
  static setupRunner() {
    const tabs = [...document.querySelectorAll("#pg-views [role=tab]")];
    for (const tab of tabs) {
      tab.addEventListener("click", () => Playground.showView(tab.dataset.view));
      tab.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        const next = tabs.find((t) => t !== tab);
        next.focus();
        Playground.showView(next.dataset.view);
      });
    }
    document.querySelector("#pg-run-valid").addEventListener("click", () => Playground.applyPreset("valid"));
    // The page's most telling refusal: a stale version for a change, a broken input for a read.
    document.querySelector("#pg-run-invalid").addEventListener("click", () => {
      const entry = Playground.selectedEntry();
      if (!entry) return;
      const guards = guardsFor(entry);
      Playground.applyPreset(guards.includes(Playground.runner.guard) ? Playground.runner.guard : guards.includes("version") ? "version" : "schema");
    });
    document.querySelector("#pg-run-unprice").addEventListener("click", () => {
      Playground.priced.delete(Playground.runner.action);
      Playground.runner.guard = null;
      Playground.rebuild();
    });
    document.querySelector("#pg-run-args").addEventListener("input", () => {
      Playground.runner.preset = "edited";
      document.querySelector("#pg-run-note").textContent = "Edited by you. Run Action shows what agentify-dom answers.";
      Playground.markPreset();
    });
    document.querySelector("#pg-run-button").addEventListener("click", Playground.runSelected);
  }

  static showView(view) {
    for (const tab of document.querySelectorAll("#pg-views [role=tab]")) {
      const on = tab.dataset.view === view;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !on;
    }
    document.querySelector("#pg-download").hidden = view !== "files"; // it saves the open file
  }

  static selectedEntry() {
    return Playground.live.entries.find((entry) => entry.name === Playground.runner.action) || null;
  }

  static selectAction(name) {
    Object.assign(Playground.runner, { action: name, guard: null });
    Playground.renderRunner();
  }

  /** Every action in the HTML, the selected one's schema, and its arguments. */
  static renderRunner() {
    const state = Playground.runner;
    const { entries } = Playground.live;
    if (!entries.some((entry) => entry.name === state.action)) state.action = entries[0]?.name || null;
    const entry = Playground.selectedEntry();
    const list = document.querySelector("#pg-run-actions");
    list.replaceChildren(...(entries.length ? entries.map((e) => {
      const shared = Playground.shared.includes(e.name);
      return h("button", { type: "button", class: "run-action", "data-run-action": e.name, "aria-pressed": String(e === entry), on: { click: () => Playground.selectAction(e.name) } },
        h("code", {}, e.name),
        badge(`effect-${e.effect}`, e.effect),
        h("span", { class: `pg-scope mono ${shared ? "shared" : ""}`, title: shared ? 'Shared with every site in bridge/bridge-actions.js, callerOrigins ["*"]' : "Only this page can run it" }, shared ? "⇄ bridge" : "local"));
    }) : [h("p", { class: "muted small" }, "No data-oaw-action found. Add one to a form in Page HTML.")]));
    for (const id of ["#pg-run-button", "#pg-run-valid", "#pg-run-invalid", "#pg-run-args"]) document.querySelector(id).disabled = !entry;
    document.querySelector("#pg-run-schema").replaceChildren(highlight(entry ? jsonLines(entry.schema) : "", "json"));
    document.querySelector("#pg-run-unprice").hidden = !entry?.price;
    Playground.clearResult();
    document.querySelector("#pg-run-guards").parentElement.hidden = !entry;
    document.querySelector("#pg-run-guards").replaceChildren(...(entry ? guardsFor(entry) : []).map((guard) => h("button", { type: "button", class: "run-guard", "data-guard": guard, "aria-pressed": "false", title: guard === "total" && !entry.price ? "Adds a demo total() to this action first" : `Fill arguments the ${guard} guard refuses`, on: { click: () => Playground.applyPreset(guard) } }, guard)));
    // Hand-edited arguments stay while the schema does. A preset is filled again, because a
    // rebuilt agent starts at version 0.
    const schema = entry ? JSON.stringify([entry.name, entry.schema]) : "";
    const same = schema === state.schema;
    state.schema = schema;
    if (same && state.preset === "edited") return Playground.markPreset();
    if (entry) return Playground.applyPreset(same ? state.preset : "valid");
    document.querySelector("#pg-run-args").value = "";
    document.querySelector("#pg-run-note").textContent = "";
    Playground.markPreset();
  }

  static clearResult() {
    document.querySelector("#pg-run-result").replaceChildren(...(Playground.selectedEntry() ? [h("p", { class: "muted small" }, "Press Run Action to see what agentify-dom returns.")] : []));
  }

  /** Fill the arguments with a call agentify-dom accepts, or one that trips a guard. */
  static applyPreset(preset) {
    let entry = Playground.selectedEntry();
    if (!entry) return;
    if (preset === "total" && !entry.price) {
      Playground.priced.add(entry.name);
      Playground.rebuild(); // the schema now requires expectedTotalCents
      entry = Playground.selectedEntry();
    }
    const { version } = Playground.agent;
    const made = preset === "valid" ? { args: validArgs(entry, { version }) } : refusalArgs(entry, preset, { version });
    if (!made) return;
    Playground.runner.preset = preset;
    if (preset !== "valid") Playground.runner.guard = preset;
    document.querySelector("#pg-run-args").value = JSON.stringify(made.args, null, 2);
    const price = entry.price ? ` Demo total(): ${entry.price.formula}, in this runner only.` : "";
    document.querySelector("#pg-run-note").textContent = `${preset === "valid" ? `Valid at version ${version}.` : `Should be refused: ${made.why}.`}${price}`;
    Playground.clearResult();
    Playground.markPreset();
  }

  static markPreset() {
    const preset = Playground.selectedEntry() ? Playground.runner.preset : "none";
    document.querySelector("#pg-run-valid").setAttribute("aria-pressed", String(preset === "valid"));
    document.querySelector("#pg-run-invalid").setAttribute("aria-pressed", String(["schema", "version", "total"].includes(preset)));
    for (const button of document.querySelectorAll("#pg-run-guards button")) button.setAttribute("aria-pressed", String(button.dataset.guard === preset));
  }

  /** Run the arguments through the action's page method and print what comes back. */
  static async runSelected() {
    const entry = Playground.selectedEntry();
    if (!entry) return;
    const outcome = await runAction(Playground.agent, entry, document.querySelector("#pg-run-args").value);
    Playground.showVersion();
    const [tone, label] = {
      ok: ["ok", "ok"],
      refused: ["tier-partial", `refused · ${outcome.guard} guard`],
      "not-sent": ["bad", "not sent"],
      threw: ["bad", "threw"],
    }[outcome.status];
    const note = outcome.status !== "ok" ? `nothing ran · version ${outcome.version}`
      : entry.effect === "read" ? `ran · version ${outcome.version}`
        : entry.effect === "write" ? `ran · now version ${outcome.version}`
          : `ran · now version ${outcome.version}, so these arguments are stale`;
    const result = document.querySelector("#pg-run-result");
    result.replaceChildren(
      h("div", { class: "run-result-head" }, badge(tone, label), h("span", { class: "muted small" }, note)),
      h("pre", { class: "code", tabindex: "0" }, outcome.result ? highlight(jsonLines(outcome.result), "json") : outcome.reason));
    result.scrollIntoView({ block: "nearest" });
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
