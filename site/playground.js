// The agentify-dom playground: edit HTML with data-oaw-* attributes, see the actions
// agentify-dom reads from it, and copy the files build_network.mjs needs.
import { generateAgenticScaffold, readPageFacts, scanDeclarativeActions } from "./lib/agentify-dom.js";
import { trustedHtml } from "./runtime/trusted-types.js";
import { h } from "./page-ui.js";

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

export const QUICKSTART = `import { createDomAgent } from "./lib/agentify-dom.js";

export const agent = createDomAgent({
  root: document,          // reads data-oaw-action forms and data-oaw-state facts
  state: { name: "get_bakery_state", description: "Read the menu, basket and version." },
  stateReader: () => ({ menu: MENU, basket }),
  handlers: {
    get_bakery_menu: () => ({ menu: MENU }),
    preorder_cake: (args) => placePreorder(args), // irreversible: version-checked
  },
  onConfirm: (dialog) => showDialog(dialog),      // leave out for the runtime's dialog
});
agent.bindForms();                                 // page forms call the same methods
export const App = { page: agent.page };           // site-actions.js: App.page[name]
export const registerActions = agent.registerActions;`;

export class Playground {
  static files = {};
  static current = null;

  static mount() {
    const area = document.querySelector("#pg-html");
    area.value = SAMPLE_HTML;
    document.querySelector("#pg-quickstart").textContent = QUICKSTART;
    let timer;
    const update = () => { clearTimeout(timer); timer = setTimeout(Playground.update, 150); };
    for (const id of ["#pg-html", "#pg-site", "#pg-offers"]) document.querySelector(id).addEventListener("input", update);
    document.querySelector("#pg-copy").addEventListener("click", Playground.copy);
    document.querySelector("#pg-download").addEventListener("click", () => Playground.download(Playground.current, Playground.files[Playground.current]));
    document.querySelector("#pg-download-all").addEventListener("click", () => Playground.download("agentify-scaffold.json", JSON.stringify({ generator: "agentify-dom 0.3.0", files: Playground.files }, null, 2)));
    Playground.update();
  }

  /** Read the HTML, list its actions and regenerate the files. */
  static update() {
    const status = document.querySelector("#pg-status");
    const doc = new DOMParser().parseFromString(trustedHtml(document.querySelector("#pg-html").value), "text/html");
    const actions = scanDeclarativeActions(doc).filter((a) => /^[A-Za-z][\w-]{0,79}$/.test(a.name || ""));
    const facts = readPageFacts(doc);
    const rows = actions.map((a) => h("tr", {},
      h("td", { class: "mono" }, a.name),
      h("td", {}, h("span", { class: `badge effect-${a.effect}` }, a.effect)),
      h("td", { class: "mono small" }, Object.entries(a.params).map(([k, v]) => `${k}${v.required ? "*" : ""}: ${v.enum ? v.enum.join("|") : v.type}${v.format ? ` (${v.format})` : ""}${v.min !== undefined || v.max !== undefined ? ` ${v.min ?? ""}..${v.max ?? ""}` : ""}`).join("\n") || "—"),
    ));
    document.querySelector("#pg-actions tbody").replaceChildren(...rows);
    if (!actions.length) {
      status.textContent = "No data-oaw-action found. Add data-oaw-action=\"name\" to a form.";
      Playground.files = {};
      Playground.renderFiles();
      return;
    }
    try {
      Playground.files = generateAgenticScaffold({
        siteName: document.querySelector("#pg-site").value || "My Site",
        offers: document.querySelector("#pg-offers").value || undefined,
        actions: actions.map(({ name, effect, description, params }) => ({ name, effect, description, params })),
        cannot: ["take payment", "deliver"],
      });
      const irreversible = actions.filter((a) => a.effect === "irreversible").length;
      status.textContent = `${actions.length} action${actions.length === 1 ? "" : "s"} (${irreversible} irreversible, each gets expectedVersion) · ${Object.keys(facts).length} page fact${Object.keys(facts).length === 1 ? "" : "s"} · ${Object.keys(Playground.files).length} files ready for build_network.mjs`;
    } catch (error) {
      status.textContent = `Cannot generate: ${error.message}`;
      Playground.files = {};
    }
    Playground.renderFiles();
  }

  static renderFiles() {
    const names = Object.keys(Playground.files);
    if (!names.includes(Playground.current)) Playground.current = names[0] || null;
    const tabs = names.map((name) => h("button", { type: "button", role: "tab", class: "file-tab mono", "aria-selected": String(name === Playground.current), on: { click: () => { Playground.current = name; Playground.renderFiles(); } } }, name));
    document.querySelector("#pg-file-tabs").replaceChildren(...tabs);
    document.querySelector("#pg-file").textContent = Playground.current ? Playground.files[Playground.current] : "";
  }

  static async copy() {
    const button = document.querySelector("#pg-copy");
    try {
      await navigator.clipboard.writeText(Playground.files[Playground.current] || "");
      button.textContent = "Copied";
    } catch {
      button.textContent = "Copy failed";
    }
    setTimeout(() => { button.textContent = "Copy"; }, 1200);
  }

  static download(name, text) {
    if (!name || text === undefined) return;
    const blob = new Blob([text], { type: "text/plain" });
    const a = h("a", { href: URL.createObjectURL(blob), download: name.split("/").pop() });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}
