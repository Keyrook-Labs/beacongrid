// The agentify-dom playground's starter templates, the files it generates and its 8 checks.
// No DOM: playground.js renders them and the Node tests run the same code.
import { VERSION, generateAgenticScaffold } from "./lib/agentify-dom.js";

const BAKERY_HTML = `<!-- A bakery page. Each data-oaw-action form becomes a site action. -->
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

const DENTAL_HTML = `<!-- A dental clinic. Reading slots changes nothing; booking is version-checked. -->
<form data-oaw-action="get_open_slots" data-oaw-effect="read"
      data-oaw-description="Read the open teeth-cleaning slots this week or next. Changes nothing.">
  <select data-oaw-param="week" data-oaw-description="Which week to list.">
    <option value="this-week">This week</option>
    <option value="next-week">Next week</option>
  </select>
  <button>Show open slots</button>
</form>

<form data-oaw-action="book_cleaning" data-oaw-effect="irreversible"
      data-oaw-description="Book a teeth cleaning. First read the open slots, then ask for the slot, name and email.">
  <select data-oaw-param="slot" required data-oaw-description="Slot id from the open slots.">
    <option value="tue-0900">Tue 09:00, Dr. Okafor</option>
    <option value="wed-1430">Wed 14:30, Dr. Lind</option>
    <option value="fri-1100">Fri 11:00, Dr. Okafor</option>
  </select>
  <input data-oaw-param="patientName" maxlength="80" required
         data-oaw-description="The patient's full name.">
  <input data-oaw-param="email" type="email" maxlength="120" required
         data-oaw-description="Email for the confirmation.">
  <button>Book cleaning</button>
</form>

<p data-oaw-state="hours">Open Monday to Friday, 08:00 to 17:00.</p>
<p data-oaw-state="cancellation">Free cancellation up to 24 hours before.</p>`;

const LANES = `<option value="vnsgn-nlrtm">Ho Chi Minh City to Rotterdam, sea</option>
    <option value="sgsin-uslax">Singapore to Los Angeles, sea</option>
    <option value="hkhkg-defra">Hong Kong to Frankfurt, air</option>`;

const FREIGHT_HTML = `<!-- An export freight desk. The rate quote is public: the scaffold shares it with
     every site in bridge/bridge-actions.js, callerOrigins ["*"]. Booking stays local. -->
<form data-oaw-action="quote_freight_rate" data-oaw-effect="read"
      data-oaw-description="Quote an export rate for a lane and weight. Changes nothing and holds no space.">
  <select data-oaw-param="lane" required data-oaw-description="Trade lane id.">
    ${LANES}
  </select>
  <input data-oaw-param="weightKg" type="number" min="1" max="20000" step="1" value="1200"
         required data-oaw-description="Gross weight in kilograms.">
  <button>Get rate</button>
</form>

<form data-oaw-action="book_shipment" data-oaw-effect="irreversible"
      data-oaw-description="Book freight space. First quote the lane, then ask for the shipper and cargo-ready date.">
  <select data-oaw-param="lane" required data-oaw-description="Trade lane id.">
    ${LANES}
  </select>
  <input data-oaw-param="weightKg" type="number" min="1" max="20000" step="1" value="1200"
         required data-oaw-description="Gross weight in kilograms.">
  <input data-oaw-param="readyDate" type="date" required
         data-oaw-description="Cargo ready date, YYYY-MM-DD.">
  <input data-oaw-param="shipper" maxlength="80" required
         data-oaw-description="The shipper's company name.">
  <button>Book space</button>
</form>

<p data-oaw-state="cutoff">Bookings close 48 hours before the vessel cut-off.</p>`;

/**
 * The starter templates. `share` names the reads the site shares with every agent website
 * through its bridge; everything else stays local.
 */
export const TEMPLATES = Object.freeze([
  { id: "bakery", label: "Corner Bakery", pitch: "pre-order a cake", site: "Corner Bakery", offers: "bread, cakes and cake pre-orders", cannot: ["take payment", "deliver"], share: [], html: BAKERY_HTML },
  { id: "dental", label: "Dental Clinic", pitch: "book a cleaning", site: "Dental Clinic", offers: "teeth cleaning appointments", cannot: ["give medical advice", "take payment"], share: [], html: DENTAL_HTML },
  { id: "freight", label: "Export Freight Desk", pitch: "public rate bridge", site: "Export Freight Desk", offers: "export freight rates and space bookings", cannot: ["take payment", "clear customs"], share: ["quote_freight_rate"], html: FREIGHT_HTML },
]);

export const BRIDGE_FILE = "bridge/bridge-actions.js";
/** The vendored library the generated app.js imports; the .zip carries it. */
export const LIB_PATH = "lib/agentify-dom.js";
export const isActionName = (name) => /^[A-Za-z][\w-]{0,79}$/.test(name || "");

/** The names to share with every site: only reads, and only the listed ones. */
export const sharedReads = (actions, share = []) => actions.filter((a) => a.effect === "read" && share.includes(a.name)).map((a) => a.name);

/** The .zip's name: a lowercase ASCII slug of the site name, then -oaw-scaffold.zip. */
export function zipName(site) {
  const slug = String(site || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").slice(0, 60).replace(/^-+|-+$/g, "");
  return `${slug || "site"}-oaw-scaffold.zip`;
}

const key = (name) => (name.includes("-") ? JSON.stringify(name) : name);
const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** app.js for the generated site: the page object that site-actions.js imports. */
export function quickstart(actions, net, shared = []) {
  const width = Math.max(...actions.map((a) => key(a.name).length)) + 2;
  const lines = actions.map((a) => `  ${`${key(a.name)}:`.padEnd(width)} (args) => ({ ok: true }),${a.effect === "irreversible" ? " // irreversible: version-checked" : ""}`);
  const bridgeNote = shared.length ? `// ${BRIDGE_FILE} runs ${shared.join(", ")} for other sites, without this page,\n// so keep ${shared.length === 1 ? "that handler" : "those handlers"} free of page code.\n` : "";
  return `import { createDomAgent } from "./lib/agentify-dom.js";

// Your page's own logic: one handler per data-oaw-action, each returns plain JSON.
${bridgeNote}${shared.length ? "export " : ""}const handlers = {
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

/**
 * index.html for the generated site: the builder's markup unchanged, because app.js reads
 * each action's inputs from these forms. The assistant's script is commented out until the
 * skill's runtime/ and site.js are next to it, so the page loads without a missing file.
 */
export function pageHtml(site, markup) {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    `  <title>${escapeHtml(site)}</title>`,
    '  <link rel="icon" href="data:,">',
    '  <script type="module" src="app.js"></script>',
    "  <!-- Optional assistant: add the skill's runtime/ and site.js, then uncomment.",
    '  <script type="module" src="site.js"></script> -->',
    "</head>",
    "<body>",
    String(markup).trim(),
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/**
 * bridge/bridge-actions.js: the only file the official action bridge loads. It shares the
 * listed reads with every site; the builder names it in bridge/agent-manifest.json.
 */
export function bridgeModule(actions, shared) {
  const specs = Object.fromEntries(actions.filter((a) => shared.includes(a.name)).map(({ name, effect, description, params }) => [name, { effect, description, params }]));
  return `// Generated by agentify-dom ${VERSION}. The reads this site shares with every agent website.
// The action bridge loads this file in a hidden frame, without your page, so their schema is
// written out here. Changes stay local: agentify-dom refuses to share them with "*".
import { createDomAgent } from "../lib/agentify-dom.js";
import { handlers } from "../app.js";

const SHARED = ${JSON.stringify(specs, null, 2)};

export function registerActions(actions) {
  const specs = Object.fromEntries(Object.entries(SHARED).map(([name, spec]) => [name, { ...spec, run: handlers[name] }]));
  const agent = createDomAgent({ actions: specs });
  for (const definition of agent.definitions({ availability: "bridge", callerOrigins: ["*"] })) actions.register(definition);
}
`;
}

/**
 * Every file of the generated site, from the actions and facts read from its HTML.
 *
 * :param options: {site, offers, cannot, share, actions, markup}. markup is the page HTML
 *   the actions were read from.
 * :return: {files: {name: text}, shared: [names]}. Throws when there is nothing to generate.
 */
export function scaffoldFiles({ site, offers, cannot = ["take payment", "deliver"], share = [], actions, markup = "" }) {
  const files = generateAgenticScaffold({
    siteName: site,
    offers: offers || undefined,
    actions: actions.map(({ name, effect, description, params }) => ({ name, effect, description, params })),
    cannot,
  });
  const net = Object.keys(files).find((n) => n.endsWith(".hocon")).replace(/\.hocon$/, "");
  const shared = sharedReads(actions, share);
  files["app.js"] = quickstart(actions, net, shared);
  files["index.html"] = pageHtml(site, markup);
  if (shared.length) files[BRIDGE_FILE] = bridgeModule(actions, shared);
  return { files, shared };
}

/**
 * The 8 structural checks of the generated files, plus the live agent's sharing rule.
 *
 * :param files: From scaffoldFiles.
 * :param actions: The scanned action specs.
 * :param agent: The live widget's agentify-dom agent.
 * :param shared: The reads the bridge file should share.
 * :return: [{label, ok, note}].
 */
export function scaffoldChecks(files, actions, agent, shared = []) {
  const checks = [];
  const add = (label, fn) => { let ok = false; let note = ""; try { const r = fn(); ok = r === true; note = typeof r === "string" ? r : ""; } catch (error) { note = error.message; } checks.push({ label, ok, note }); };
  const hoconName = Object.keys(files).find((n) => n.endsWith(".hocon"));
  if (!hoconName) return [{ label: "At least one data-oaw-action", ok: false, note: "Nothing to generate." }];
  const net = hoconName.replace(/\.hocon$/, "");
  const parse = (text) => JSON.parse(text.replace(/^#[^\n]*\n/gm, ""));
  const names = actions.map((a) => a.name);
  const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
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
    const reads = actions.filter((a) => a.effect === "read").map((a) => a.name);
    if (reads.length) agent.definitions({ only: reads, availability: "bridge", callerOrigins: ["*"] });
    if (shared.length) {
      const listed = JSON.parse(files[BRIDGE_FILE].match(/const SHARED = (\{[\s\S]*?\n\});/)[1]);
      if (!same(Object.keys(listed), shared) || Object.values(listed).some((s) => s.effect !== "read")) return "the bridge file shares the wrong actions";
    }
    return actions.filter((a) => a.effect !== "read").every((a) => { try { agent.definitions({ only: [a.name], availability: "bridge", callerOrigins: ["*"] }); return false; } catch { return true; } }) || "a change could be shared with *";
  });
  return checks;
}
