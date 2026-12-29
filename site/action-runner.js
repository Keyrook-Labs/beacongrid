// The playground's action runner: the live agent over the actions read from #pg-html, a
// valid and a refusal set of arguments for each, and one run through the real library.
// No DOM: playground.js renders it and the Node tests drive the same code.
import { createDomAgent, money, validateArgs } from "./lib/agentify-dom.js";
import { isActionName } from "./playground-core.js";

/** The arguments agentify-dom adds to guard an irreversible action. */
const GUARD_FIELDS = ["expectedVersion", "expectedTotalCents"];
const DAY = 864e5;
const isNumber = (schema) => schema.type === "integer" || schema.type === "number";
const isGuard = (entry, name) => entry.effect === "irreversible" && GUARD_FIELDS.includes(name);

/**
 * A demo total() for an irreversible action: $25.00, plus $1.00 per unit of its first number.
 * data-oaw-* markup cannot carry a price; a real site passes total() in its JS spec.
 */
export function demoPrice(params = {}) {
  const per = Object.keys(params).find((name) => isNumber(params[name]));
  return {
    formula: per ? `$25.00 + $1.00 × ${per}` : "a flat $25.00",
    total: (args) => Math.max(0, Math.round(2500 + 100 * (Number.isFinite(args?.[per]) ? args[per] : 0))),
  };
}

/**
 * The playground page's agent: one createDomAgent over the scanned actions. The widget's
 * forms and the runner share it, so they share one version counter. Handlers only echo
 * their arguments: nothing leaves the page.
 *
 * :param actions: From scanDeclarativeActions. Unusable names are skipped, and a repeated
 *   name keeps its last form.
 * :param options: {priced: names of irreversible actions that also get a demo total();
 *   onRun(name, args): called when a handler runs}.
 * :return: {agent, entries: [{name, effect, params, element, price, schema}]}. schema is the
 *   inputSchema agentify-dom generates.
 */
export function liveAgent(actions, { priced = new Set(), onRun = () => {} } = {}) {
  const byName = new Map(actions.filter((a) => isActionName(a.name)).map((a) => [a.name, a]));
  const specs = [...byName.values()].map((a) => ({ ...a, price: a.effect === "irreversible" && priced.has(a.name) ? demoPrice(a.params) : null }));
  const agent = createDomAgent({
    actions: Object.fromEntries(specs.map(({ name, effect, description, params, price }) => [name, {
      effect, description, params, total: price?.total,
      run: (args) => { onRun(name, args); return { demo: true, received: args }; },
    }])),
  });
  const schemas = new Map(agent.definitions().map((d) => [d.name, d.inputSchema]));
  return { agent, entries: specs.map(({ name, effect, params, element, price }) => ({ name, effect, params, element, price, schema: schemas.get(name) })) };
}

/** validateArgs' refusal, or null. It throws on an impossible date such as month 13. */
function refusalOf(schema, value, name) {
  try {
    return validateArgs(schema, value, name);
  } catch (error) {
    return { field: name, reason: error.message };
  }
}

/** The markup's own default: value="...", a selected option or a ticked box. */
function markupValue(element, name, schema) {
  const fields = element?.matches?.("input,select,textarea") ? [element] : [...(element?.querySelectorAll?.("[data-oaw-param]") || [])];
  const field = fields.find((f) => (f.getAttribute("data-oaw-param") || f.getAttribute("name")) === name);
  if (!field) return undefined;
  if (schema.type === "boolean") return field.hasAttribute("checked");
  const picked = [...(field.querySelectorAll?.("option") || [])].find((o) => o.hasAttribute("selected"));
  const raw = picked ? picked.getAttribute("value") ?? picked.textContent : field.getAttribute("value");
  if (!raw) return undefined;
  return isNumber(schema) ? Number(raw) : raw;
}

/** A value the parameter's schema accepts: the markup's default if it fits, else an example. */
function exampleValue(name, schema, element, now) {
  const text = schema.format === "date" ? new Date(now + 3 * DAY).toISOString().slice(0, 10)
    : schema.format === "email" ? "visitor@example.org"
      : /name|shipper|company/i.test(name) ? "Alex Tran" : "example";
  const candidates = [
    markupValue(element, name, schema),
    ...(schema.enum || []),
    ...(isNumber(schema) ? [schema.minimum ?? Math.min(1, schema.maximum ?? 1), Math.ceil(schema.minimum ?? 1), schema.maximum] : []),
    ...(schema.type === "boolean" ? [false] : []),
    ...(schema.type === "string" ? [text.padEnd(schema.minLength || 0, "x").slice(0, Number.isFinite(schema.maxLength) ? schema.maxLength : undefined)] : []),
  ].filter((value) => value !== undefined);
  return candidates.find((value) => !refusalOf(schema, value, name)) ?? candidates[0] ?? "";
}

/** The action's parameters, plus the version (and total) that agentify-dom requires now. */
export function validArgs(entry, { version = 0, now = Date.now() } = {}) {
  const args = {};
  for (const [name, schema] of Object.entries(entry.schema.properties)) {
    if (!isGuard(entry, name)) args[name] = exampleValue(name, schema, entry.element, now);
  }
  if (entry.effect === "irreversible") {
    args.expectedVersion = version;
    if (entry.price) args.expectedTotalCents = entry.price.total(args);
  }
  return args;
}

/** One broken input per schema rule, clearest first; the first that agentify-dom refuses. */
function schemaRefusal(entry, args) {
  const own = Object.entries(entry.schema.properties).filter(([name]) => !isGuard(entry, name));
  const set = (name, value, why) => ({ args: { ...args, [name]: value }, why });
  const without = (name) => ({ args: Object.fromEntries(Object.entries(args).filter(([key]) => key !== name)), why: `the required ${name} is missing` });
  const extra = set("coupon", "FREE100", "coupon is not in the schema");
  const tries = [
    ...own.filter(([, s]) => isNumber(s) && Number.isFinite(s.maximum)).map(([n, s]) => set(n, s.maximum + 1, `${n} is above its maximum of ${s.maximum}`)),
    ...own.filter(([, s]) => isNumber(s) && Number.isFinite(s.minimum)).map(([n, s]) => set(n, s.minimum - 1, `${n} is below its minimum of ${s.minimum}`)),
    ...own.filter(([, s]) => s.enum).map(([n]) => set(n, "not-listed", `${n} is not one of its options`)),
    ...own.filter(([n]) => entry.schema.required?.includes(n)).map(([n]) => without(n)),
    ...own.filter(([, s]) => s.format).map(([n, s]) => set(n, s.format === "date" ? "2026-02-30" : "visitor.example.org", `${n} is not a real ${s.format}`)),
    ...own.map(([n, s]) => set(n, s.type === "string" ? 42 : "many", `${n} has the wrong type`)),
  ];
  return tries.find((t) => refusalOf(entry.schema, t.args, "")) || extra;
}

/** The guards a refusal preset can trip, in the order agentify-dom checks them. */
export const guardsFor = (entry) => (entry.effect === "irreversible" ? ["schema", "version", "total"] : ["schema"]);

/**
 * Arguments that deliberately trip one guard, and why. null when the guard does not apply:
 * only irreversible actions have a version guard, and a total guard also needs a total().
 */
export function refusalArgs(entry, guard, { version = 0, now = Date.now() } = {}) {
  const args = validArgs(entry, { version, now });
  if (guard === "schema") return schemaRefusal(entry, args);
  if (entry.effect !== "irreversible") return null;
  if (guard === "version") {
    const stale = version > 0 ? version - 1 : version + 1;
    return { args: { ...args, expectedVersion: stale }, why: `expectedVersion is ${stale} and the page is at version ${version}` };
  }
  if (guard !== "total" || !entry.price) return null;
  const current = args.expectedTotalCents;
  const seen = current >= 500 ? current - 500 : current + 500;
  return { args: { ...args, expectedTotalCents: seen }, why: `expectedTotalCents is ${money(seen)} and total() is ${money(current)}` };
}

/**
 * Run one action through its page method, as the page or the agent would.
 *
 * :param text: The arguments as JSON text.
 * :return: {status: "ok" | "refused" | "not-sent" | "threw", guard, result, reason, version}.
 *   result is what agentify-dom returned; guard names the check that refused.
 */
export async function runAction(agent, entry, text) {
  let args;
  try {
    args = String(text).trim() ? JSON.parse(text) : {};
  } catch (error) {
    return { status: "not-sent", reason: `The arguments are not JSON: ${error.message}`, version: agent.version };
  }
  let result;
  try {
    result = await agent.page[entry.name](args);
  } catch (error) {
    // The checks run before the handler, so a throw here means nothing ran.
    return { status: "threw", reason: `agentify-dom threw ${error.name}: ${error.message}. Nothing ran.`, version: agent.version };
  }
  if (result.ok) return { status: "ok", result, version: agent.version };
  const guard = validateArgs(entry.schema, args) ? "schema" : result.field === "expectedVersion" ? "version" : result.field === "expectedTotalCents" ? "total" : "site";
  return { status: "refused", guard, result, version: agent.version };
}

/**
 * A JSON Schema or a result as text: one top-level key, and one property, per line, which
 * stays readable in a narrow pane. A schema's properties go last, so required is in view.
 */
export function jsonLines(object) {
  // Strings escape their newlines, so every newline matched here is layout.
  const line = (value) => JSON.stringify(value, null, 1).replace(/\[\n\s*/g, "[").replace(/\n\s*\]/g, "]").replace(/\n\s*/g, " ");
  const rows = Object.entries(object).sort(([a], [b]) => (a === "properties") - (b === "properties")).map(([key, value]) => {
    const properties = key === "properties" ? Object.entries(value) : [];
    const text = properties.length ? `{\n${properties.map(([n, s]) => `    ${JSON.stringify(n)}: ${line(s)}`).join(",\n")}\n  }` : line(value);
    return `  ${JSON.stringify(key)}: ${text}`;
  });
  return `{\n${rows.join(",\n")}\n}`;
}
