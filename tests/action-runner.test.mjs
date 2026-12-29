// The playground's "Run Generated Action" tester (site/action-runner.js), run on the shipped
// agentify-dom: what it discovers in the page HTML, valid runs, and each refusal preset
// against the guard it names.
import assert from "node:assert/strict";
import test from "node:test";
import { demoPrice, guardsFor, jsonLines, liveAgent, refusalArgs, runAction, validArgs } from "../site/action-runner.js";
import { TEMPLATES, isActionName, scaffoldChecks, scaffoldFiles, sharedReads } from "../site/playground-core.js";
import { scanDeclarativeActions } from "../site/lib/agentify-dom.js";
import { readText } from "./helpers.mjs";
import { parseHtml } from "./mini-dom.mjs";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const [BAKERY, DENTAL, FREIGHT] = TEMPLATES;

/** What the page does with #pg-html: scan it, build the live agent, record handler runs. */
function open(html, priced = []) {
  const actions = scanDeclarativeActions(parseHtml(html)).filter((a) => isActionName(a.name));
  const runs = [];
  const live = liveAgent(actions, { priced: new Set(priced), onRun: (name, args) => runs.push([name, args]) });
  const entry = (name) => live.entries.find((e) => e.name === name);
  const run = (name, args) => runAction(live.agent, entry(name), typeof args === "string" ? args : JSON.stringify(args));
  const valid = (name) => validArgs(entry(name), { version: live.agent.version, now: NOW });
  const refusal = (name, guard) => refusalArgs(entry(name), guard, { version: live.agent.version, now: NOW });
  return { ...live, actions, runs, entry, run, valid, refusal };
}

const names = (page) => page.entries.map((e) => [e.name, e.effect]);
const irreversibleNames = (html) => open(html).entries.filter((e) => e.effect === "irreversible").map((e) => e.name);

test("each template lists its actions with their effect, and only the rate quote is on the bridge", () => {
  const listed = TEMPLATES.map((t) => {
    const page = open(t.html);
    const shared = sharedReads(page.actions, t.share);
    return page.entries.map((e) => [e.name, e.effect, shared.includes(e.name) ? "bridge" : "local"]);
  });
  assert.deepEqual(listed, [
    [["get_bakery_menu", "read", "local"], ["preorder_cake", "irreversible", "local"]],
    [["get_open_slots", "read", "local"], ["book_cleaning", "irreversible", "local"]],
    [["quote_freight_rate", "read", "bridge"], ["book_shipment", "irreversible", "local"]],
  ]);
});

test("the schema shown is agentify-dom's: closed, and a change also requires expectedVersion", () => {
  const page = open(FREIGHT.html);
  const quote = page.entry("quote_freight_rate").schema;
  const book = page.entry("book_shipment").schema;
  assert.equal(quote.additionalProperties, false);
  assert.deepEqual(quote.required, ["lane", "weightKg"]);
  assert.deepEqual([quote.properties.weightKg.minimum, quote.properties.weightKg.maximum], [1, 20000]);
  assert.ok(!("expectedVersion" in quote.properties));
  assert.deepEqual(book.required, ["lane", "weightKg", "readyDate", "shipper", "expectedVersion"]);
  assert.deepEqual(book, page.agent.definitions({ only: ["book_shipment"] })[0].inputSchema);
});

test("valid arguments start from the markup's own values", () => {
  const page = open(FREIGHT.html);
  assert.deepEqual(page.valid("book_shipment"), { lane: "vnsgn-nlrtm", weightKg: 1200, readyDate: "2027-01-01", shipper: "Alex Tran", expectedVersion: 0 });
  const marked = open(`<form data-oaw-action="pick" data-oaw-effect="write">
    <select data-oaw-param="size"><option value="s">S</option><option value="m" selected>M</option></select>
    <input data-oaw-param="gift" type="checkbox" checked>
    <input data-oaw-param="count" type="number" min="2" max="9" value="7">
    <input data-oaw-param="code" maxlength="4" value="far-too-long">
    <input data-oaw-param="email" type="email" required>
  </form>`);
  assert.deepEqual(marked.valid("pick"), { size: "m", gift: true, count: 7, code: "exam", email: "visitor@example.org" });
});

for (const template of TEMPLATES) {
  test(`${template.label}: valid arguments run every action, priced or not`, async () => {
    for (const priced of [[], irreversibleNames(template.html)]) {
      const page = open(template.html, priced);
      for (const { name, effect } of page.entries) {
        const args = page.valid(name);
        const before = page.agent.version;
        const outcome = await page.run(name, args);
        assert.equal(outcome.status, "ok", `${name}: ${outcome.result?.reason || outcome.reason}`);
        assert.deepEqual(outcome.result.received, args);
        assert.equal(outcome.version, before + (effect === "read" ? 0 : 1));
        assert.deepEqual(page.runs.at(-1), [name, args]);
      }
      assert.equal(page.runs.length, page.entries.length);
    }
  });

  test(`${template.label}: each refusal preset is refused by the guard it names, and nothing runs`, async () => {
    const page = open(template.html, irreversibleNames(template.html));
    let tried = 0;
    for (const entry of page.entries) {
      assert.deepEqual(guardsFor(entry), entry.effect === "irreversible" ? ["schema", "version", "total"] : ["schema"]);
      for (const guard of guardsFor(entry)) {
        const { args, why } = page.refusal(entry.name, guard);
        const outcome = await page.run(entry.name, args);
        assert.deepEqual([outcome.status, outcome.guard, outcome.result.ok], ["refused", guard, false], `${entry.name} ${guard}: ${why}`);
        assert.ok(why && outcome.result.reason);
        tried++;
      }
    }
    assert.equal(tried, 4);
    assert.deepEqual([page.runs.length, page.agent.version], [0, 0]);
  });
}

test("the refusals are agentify-dom's own words", async () => {
  const bakery = open(BAKERY.html, ["preorder_cake"]);
  const said = async (page, name, guard) => {
    const { result } = await page.run(name, page.refusal(name, guard).args);
    return [result.field, result.reason];
  };
  assert.deepEqual(await said(bakery, "preorder_cake", "schema"), ["servings", "servings must be between 6 and 24."]);
  assert.deepEqual(await said(bakery, "preorder_cake", "version"), ["expectedVersion", "Stale version: the page is at version 0. Read it again."]);
  assert.deepEqual(await said(bakery, "preorder_cake", "total"), ["expectedTotalCents", "The total is now $31.00, not $26.00."]);
  assert.deepEqual(await said(bakery, "get_bakery_menu", "schema"), ["coupon", "Unexpected field coupon."]);
  assert.deepEqual(await said(open(DENTAL.html), "get_open_slots", "schema"), ["week", "week must be one of: this-week, next-week."]);
  assert.deepEqual(await said(open(FREIGHT.html), "quote_freight_rate", "schema"), ["weightKg", "weightKg must be between 1 and 20000."]);
});

test("the schema preset breaks whichever rule the action has", async () => {
  const cases = [
    ['<input data-oaw-param="n" type="number" min="3">', "n must be between 3 and ∞."],
    ['<input data-oaw-param="note" required>', "note is required."],
    ['<input data-oaw-param="day" type="date">', "day must be a date (YYYY-MM-DD)."],
    ['<input data-oaw-param="email" type="email">', "email must be an email address."],
    ['<input data-oaw-param="gift" type="checkbox">', "gift must be true or false."],
    ['<input data-oaw-param="note">', "note must be text."],
    ["", "Unexpected field coupon."],
  ];
  for (const [field, reason] of cases) {
    const page = open(`<form data-oaw-action="act" data-oaw-effect="read">${field}</form>`);
    const outcome = await page.run("act", page.refusal("act", "schema").args);
    assert.deepEqual([outcome.guard, outcome.result.reason], ["schema", reason], field);
    assert.equal((await page.run("act", page.valid("act"))).status, "ok", field);
  }
});

test("running the same change twice is refused as stale; fresh arguments run again", async () => {
  const page = open(DENTAL.html);
  const args = page.valid("book_cleaning");
  assert.equal((await page.run("book_cleaning", args)).status, "ok");
  const again = await page.run("book_cleaning", args);
  assert.deepEqual([again.status, again.guard, again.result.reason], ["refused", "version", "Stale version: the page is at version 1. Read it again."]);
  assert.equal(page.refusal("book_cleaning", "version").args.expectedVersion, 0, "an older version once there is one");
  assert.equal((await page.run("book_cleaning", page.valid("book_cleaning"))).status, "ok");
  assert.deepEqual([page.runs.length, page.agent.version], [2, 2]);
});

test("the total guard needs a total(): the schema then requires expectedTotalCents", async () => {
  const plain = open(FREIGHT.html);
  assert.equal(plain.entry("book_shipment").price, null);
  assert.ok(!("expectedTotalCents" in plain.entry("book_shipment").schema.properties));
  assert.equal(plain.refusal("book_shipment", "total"), null);
  assert.equal(plain.refusal("quote_freight_rate", "version"), null);

  const priced = open(FREIGHT.html, ["book_shipment", "quote_freight_rate"]);
  assert.equal(priced.entry("quote_freight_rate").price, null, "a read is never priced");
  const entry = priced.entry("book_shipment");
  assert.ok(entry.schema.required.includes("expectedTotalCents"));
  assert.equal(entry.price.formula, "$25.00 + $1.00 × weightKg");
  const args = priced.valid("book_shipment");
  assert.equal(args.expectedTotalCents, 2500 + 100 * 1200);
  const heavier = await priced.run("book_shipment", { ...args, weightKg: 1300 });
  assert.deepEqual([heavier.guard, heavier.result.reason], ["total", "The total is now $1325.00, not $1225.00."]);
  assert.equal((await priced.run("book_shipment", args)).status, "ok");

  assert.equal(demoPrice({}).total({}), 2500);
  assert.equal(demoPrice({ n: { type: "number" } }).total({ n: -100 }), 0);
});

test("live-edited #pg-html: added, changed and removed actions are what the runner offers", async () => {
  const edited = `${FREIGHT.html.replace(/<form data-oaw-action="book_shipment"[\s\S]*?<\/form>/, "").replaceAll('max="20000"', 'max="500"')}
<form data-oaw-action="hold_space" data-oaw-effect="write">
  <input data-oaw-param="pallets" type="number" min="1" max="4" step="1" required>
</form>
<form data-oaw-action="list_ports" data-oaw-effect="read"></form>`;
  const page = open(edited);
  assert.deepEqual(names(page), [["quote_freight_rate", "read"], ["hold_space", "write"], ["list_ports", "read"]]);
  assert.deepEqual(sharedReads(page.actions, FREIGHT.share), ["quote_freight_rate"], "a new read stays local");
  assert.equal(page.entry("quote_freight_rate").schema.properties.weightKg.maximum, 500);

  const heavy = await page.run("quote_freight_rate", { lane: "vnsgn-nlrtm", weightKg: 1200 });
  assert.deepEqual([heavy.status, heavy.result.reason], ["refused", "weightKg must be between 1 and 500."]);
  assert.equal(page.valid("quote_freight_rate").weightKg, 1, "the markup's 1200 no longer fits");
  assert.deepEqual(guardsFor(page.entry("hold_space")), ["schema"], "a write has no version guard");
  assert.equal((await page.run("hold_space", page.valid("hold_space"))).status, "ok");
  assert.equal(page.agent.version, 1);
  const removed = await page.agent.page.check("book_shipment", {});
  assert.equal(removed.reason, "No action book_shipment.");
});

test("an unmarked effect is irreversible; unusable names are skipped; a repeated name keeps its last form", () => {
  const page = open(`<form data-oaw-action="send"></form>
    <form data-oaw-action="two words"></form>
    <form data-oaw-action="9lives"></form>
    <form data-oaw-action="peek" data-oaw-effect="write"></form>
    <form data-oaw-action="peek" data-oaw-effect="read"><input data-oaw-param="q"></form>`);
  assert.deepEqual(names(page), [["send", "irreversible"], ["peek", "read"]]);
  assert.deepEqual(Object.keys(page.entry("peek").schema.properties), ["q"]);
  assert.deepEqual(open("<p>No forms here.</p>").entries, []);
});

test("text that is not a JSON object never reaches a handler", async () => {
  const page = open(BAKERY.html);
  const broken = await page.run("preorder_cake", "{ cake: lemon }");
  assert.equal(broken.status, "not-sent");
  assert.match(broken.reason, /^The arguments are not JSON: /);
  for (const text of ["[1]", "null", "7", '"cake"']) {
    const outcome = await page.run("get_bakery_menu", text);
    assert.deepEqual([outcome.status, outcome.guard, outcome.result.reason], ["refused", "schema", "Bad arguments."], text);
  }
  assert.equal((await page.run("get_bakery_menu", "  ")).status, "ok", "empty text means no arguments");
  assert.equal(page.runs.length, 1);
});

test("a date with month 13 is refused by the schema guard and does not run", async () => {
  const page = open(BAKERY.html);
  const outcome = await page.run("preorder_cake", { ...page.valid("preorder_cake"), pickupDate: "2026-13-01" });
  assert.deepEqual([outcome.status, outcome.guard, outcome.result?.reason], ["refused", "schema", "pickupDate must be a date (YYYY-MM-DD)."]);
  assert.deepEqual([page.runs.length, page.agent.version], [0, 0]);
});

test("the 8 scaffold checks pass on the runner's agent, with or without a demo total()", () => {
  for (const template of TEMPLATES) {
    for (const priced of [[], irreversibleNames(template.html)]) {
      const page = open(template.html, priced);
      const { files, shared } = scaffoldFiles({ site: template.site, offers: template.offers, cannot: template.cannot, share: template.share, actions: page.actions, markup: template.html });
      assert.deepEqual(scaffoldChecks(files, page.actions, page.agent, shared).filter((c) => !c.ok), [], template.id);
      assert.doesNotMatch(files["site-actions.js"], /expectedTotalCents/, "the demo total() stays in the runner");
    }
  }
});

test("jsonLines is the same JSON, with a schema's required ahead of its properties", () => {
  const { schema } = open(FREIGHT.html).entry("book_shipment");
  const text = jsonLines(schema);
  assert.deepEqual(JSON.parse(text), schema);
  assert.ok(text.indexOf('"required"') < text.indexOf('"properties"'));
  const odd = { ok: false, field: "a", reason: "two\nlines [ ] \n", received: { list: [[1], []], empty: {} } };
  assert.deepEqual(JSON.parse(jsonLines(odd)), odd);
});

test("the page has every element the playground script looks up", async () => {
  const [script, html] = await Promise.all([readText("site/playground.js"), readText("site/index.html")]);
  const ids = [...new Set([...script.matchAll(/#(pg-[\w-]+)/g)].map((m) => m[1]))];
  assert.ok(ids.includes("pg-run-args") && ids.includes("pg-run-button"), ids.join(" "));
  for (const id of ids) assert.match(html, new RegExp(`id="${id}"`), id);
});
