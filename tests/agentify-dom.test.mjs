// agentify-dom: action registration, refusals, version and total guards, the confirmation
// hook, declarative scanning, ECDSA P-256 attestations and the scaffold generator.
// These run the shipped (minified) build, the file other sites copy.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { ActionRegistry } from "../site/runtime/actions.js";
import {
  buildInputSchema, canonicalJson, createDomAgent, generateAgenticScaffold, generateSigningKeys,
  keyFingerprint, publicJwk, readPageFacts, scanDeclarativeActions, sha256Hex,
  signManifestAttestation, signPayload, validateArgs, verifyManifestAttestation,
} from "../packages/agentify-dom/agentify-dom.js";
import { BUILDER, HAS_REF } from "../scripts/paths.mjs";
import { ROOT } from "./helpers.mjs";

const SCOPE = { base: "http://localhost:9000", network: "demo" };

/** A small shop built with agentify-dom: a read, a write and an irreversible order. */
function shop() {
  const cart = [];
  const orders = [];
  const agent = createDomAgent({
    state: { name: "get_shop_state", description: "Read the cart." },
    stateReader: () => ({ cart: [...cart], totalCents: cart.length * 250 }),
    actions: {
      add_item: { effect: "write", description: "Add one item.", params: { id: { enum: ["bun", "loaf"], required: true, description: "Item." } }, run: ({ id }) => { cart.push(id); return { cart: [...cart] }; } },
      price_check: { effect: "read", description: "Price.", params: { qty: { type: "integer", min: 1, max: 5, required: true } }, run: ({ qty }) => ({ cents: qty * 250 }) },
      broken_read: { effect: "read", description: "Fails.", params: {}, run: () => { throw new Error("disk gone"); } },
      place_order: {
        effect: "irreversible",
        description: "Order the cart.",
        params: { name: { type: "string", minLength: 1, maxLength: 20, required: true } },
        total: () => cart.length * 250,
        check: () => (cart.length ? { ok: true, items: cart.length } : { ok: false, field: "name", reason: "The cart is empty." }),
        dialog: { title: "Place it?", sentence: "We bake it.", confirm: "Place the order", decline: "Don't order" },
        details: (args, checked) => ({ Name: args.name, Total: checked.total }),
        run: ({ name }) => { orders.push({ name, items: [...cart] }); cart.length = 0; return { code: `O${orders.length}` }; },
      },
      flaky_order: { effect: "irreversible", description: "Throws mid-way.", params: {}, run: () => { throw new Error("network dropped"); } },
    },
  });
  return { agent, cart, orders };
}

test("createDomAgent registers every action with the real runtime registry, all local-only", async () => {
  const { agent } = shop();
  const registry = new ActionRegistry();
  agent.registerActions({ register: (d) => registry.register(SCOPE, d) });
  const catalog = registry.catalog(SCOPE);
  assert.deepEqual(catalog.map((c) => c.name).sort(), ["add_item", "broken_read", "flaky_order", "get_shop_state", "place_order", "price_check"]);
  assert.ok(catalog.every((c) => c.availability === "local-only"));
  const order = catalog.find((c) => c.name === "place_order");
  assert.equal(order.effect, "irreversible");
  assert.deepEqual(order.inputSchema.required.sort(), ["expectedTotalCents", "expectedVersion", "name"]);
  assert.equal(order.inputSchema.additionalProperties, false);
});

test("param specs become a runtime-safe JSON Schema (min/max renamed, required lifted)", () => {
  const schema = buildInputSchema({ qty: { type: "integer", min: 1, max: 6, required: true, description: "n" }, note: { maxLength: 30 } });
  assert.deepEqual(schema, { type: "object", properties: { qty: { type: "integer", minimum: 1, maximum: 6, description: "n" }, note: { maxLength: 30, type: "string" } }, required: ["qty"], additionalProperties: false });
});

test("bad input returns {ok:false, field, reason} and never throws", async () => {
  const { agent, cart } = shop();
  assert.deepEqual(await agent.page.add_item({}), { ok: false, field: "id", reason: "id is required." });
  const wrongEnum = await agent.page.add_item({ id: "cake" });
  assert.equal(wrongEnum.ok, false);
  assert.match(wrongEnum.reason, /one of: bun, loaf/);
  assert.equal((await agent.page.price_check({ qty: 9 })).field, "qty");
  assert.equal((await agent.page.price_check({ qty: 1.5 })).ok, false);
  assert.equal((await agent.page.add_item({ id: "bun", extra: 1 })).reason, "Unexpected field extra.");
  assert.equal(cart.length, 0, "a refused call changes nothing");
});

test("validateArgs checks dates and emails in plain words", () => {
  const schema = buildInputSchema({ day: { type: "string", format: "date", required: true }, mail: { type: "string", format: "email" } });
  assert.equal(validateArgs(schema, { day: "2027-02-30" }).field, "day");
  assert.equal(validateArgs(schema, { day: "2027-02-28", mail: "nope" }).field, "mail");
  assert.equal(validateArgs(schema, { day: "2027-02-28", mail: "a@b.co" }), null);
});

test("a read that throws comes back as ok:false, not a thrown error", async () => {
  const { agent } = shop();
  const result = await agent.page.broken_read({});
  assert.equal(result.ok, false);
  assert.match(result.reason, /disk gone/);
});

test("writes bump the version counter and notify listeners; reads do not", async () => {
  const { agent } = shop();
  const seen = [];
  agent.onChange((name) => seen.push(name));
  assert.equal((await agent.page.get_shop_state({})).version, 0);
  await agent.page.price_check({ qty: 2 });
  const added = await agent.page.add_item({ id: "bun" });
  assert.equal(added.version, 1);
  assert.deepEqual(seen, ["add_item"]);
});

test("irreversible actions refuse a stale version, older or newer, and change nothing", async () => {
  const { agent, orders } = shop();
  await agent.page.add_item({ id: "bun" });
  await agent.page.add_item({ id: "loaf" });
  for (const stale of [1, 3]) {
    const result = await agent.page.place_order({ name: "Sam", expectedVersion: stale, expectedTotalCents: 500 });
    assert.equal(result.ok, false);
    assert.equal(result.field, "expectedVersion");
  }
  assert.equal(orders.length, 0);
});

test("irreversible actions refuse a changed total, and the site's own check", async () => {
  const { agent, orders } = shop();
  await agent.page.add_item({ id: "bun" });
  const changed = await agent.page.place_order({ name: "Sam", expectedVersion: 1, expectedTotalCents: 999 });
  assert.equal(changed.field, "expectedTotalCents");
  assert.match(changed.reason, /\$2\.50, not \$9\.99/);
  const empty = shop();
  assert.equal((await empty.agent.page.place_order({ name: "Sam", expectedVersion: 0, expectedTotalCents: 0 })).reason, "The cart is empty.");
  const ok = await agent.page.place_order({ name: "Sam", expectedVersion: 1, expectedTotalCents: 250 });
  assert.deepEqual([ok.ok, ok.code, ok.version, orders.length], [true, "O1", 2, 1]);
});

test("an irreversible run that throws is 'unknown' on the page, and a throw for the runtime", async () => {
  const { agent } = shop();
  const page = await agent.page.flaky_order({ expectedVersion: 0 });
  assert.equal(page.outcome, "unknown");
  const registry = new ActionRegistry();
  agent.registerActions({ register: (d) => registry.register(SCOPE, d) });
  const ref = registry.catalog(SCOPE).find((c) => c.name === "flaky_order").ref;
  const plan = registry.prepare({ kind: "action", action: ref, arguments: { expectedVersion: 0 } });
  const [receipt] = await registry.execute(plan, async () => true, "t");
  assert.equal(receipt.status, "unknown");
});

test("confirmHook runs the check first: a refusal throws the reason and opens no dialog", async () => {
  const { agent } = shop();
  let opened = 0;
  const hook = createDomAgent({ actions: {} }).confirmHook; // shape check only
  assert.equal(typeof hook, "function");
  const review = agent.confirmHook(async () => "fallback");
  agent.page; // the shop has an empty cart
  await assert.rejects(review([{ action: "place_order", origin: "x", effect: "irreversible", arguments: { name: "A", expectedVersion: 0, expectedTotalCents: 0 } }]), /The cart is empty/);
  assert.equal(opened, 0);
  assert.equal(await review([{ action: "add_item", origin: "x", effect: "write", arguments: {} }]), "fallback", "other actions get the runtime's dialog");
});

test("confirmHook gives onConfirm the dialog words, details and the exact call", async () => {
  const contents = [];
  const cart = ["bun"];
  const agent = createDomAgent({
    onConfirm: async (content) => { contents.push(content); return false; },
    actions: { place_order: { effect: "irreversible", params: { name: { type: "string", required: true } }, total: () => cart.length * 250, dialog: { title: "Place it?", sentence: "s", confirm: "Place the order", decline: "Don't order" }, details: (a, c) => ({ Name: a.name, Total: c.total }), run: () => ({}) } },
  });
  const answer = await agent.confirmHook(async () => true)([{ action: "place_order", origin: "o", effect: "irreversible", arguments: { name: "Sam", expectedVersion: 0, expectedTotalCents: 250 } }]);
  assert.equal(answer, false);
  assert.equal(contents[0].title, "Place it?");
  assert.deepEqual(contents[0].details, { Name: "Sam", Total: "$2.50" });
  assert.match(contents[0].exact, /place_order on o \(irreversible\)/);
});

test("definitions() refuses to share a write with every site", () => {
  const { agent } = shop();
  assert.throws(() => agent.definitions({ availability: "bridge", callerOrigins: ["*"] }), /never share it with "\*"/);
  const reads = agent.definitions({ only: ["price_check"], availability: "bridge", callerOrigins: ["*"] });
  assert.deepEqual(reads.map((d) => [d.name, d.availability, d.callerOrigins]), [["price_check", "bridge", ["*"]]]);
});

/** A minimal element stand-in for the declarative scanner. */
function el(tag, attrs = {}, children = [], text = "") {
  return {
    tagName: tag.toUpperCase(),
    textContent: text,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    hasAttribute: (k) => k in attrs,
    matches: (sel) => sel.split(",").includes(tag),
    querySelector: () => null,
    querySelectorAll: (sel) => {
      const all = children.flatMap((c) => [c, ...(c.all || [])]);
      if (sel === "[data-oaw-param]") return all.filter((c) => c.getAttribute("data-oaw-param") !== null);
      if (sel === "option") return all.filter((c) => c.tagName === "OPTION");
      if (sel === "[data-oaw-action]") return all.filter((c) => c.getAttribute("data-oaw-action") !== null);
      if (sel === "[data-oaw-state]") return all.filter((c) => c.getAttribute("data-oaw-state") !== null);
      return [];
    },
    all: children.flatMap((c) => [c, ...(c.all || [])]),
  };
}

test("scanDeclarativeActions reads data-oaw-* forms into typed parameter specs", () => {
  const select = el("select", { "data-oaw-param": "cake", required: "" }, [el("option", { value: "lemon" }), el("option", { value: "choc" })]);
  const form = el("form", { "data-oaw-action": "preorder", "data-oaw-effect": "irreversible", "data-oaw-description": "Pre-order." }, [
    select,
    el("input", { "data-oaw-param": "servings", type: "number", min: "6", max: "24", step: "1", required: "" }),
    el("input", { "data-oaw-param": "day", type: "date" }),
    el("input", { "data-oaw-param": "gift", type: "checkbox" }),
    el("input", { "data-oaw-param": "name", maxlength: "80" }),
  ]);
  const [action] = scanDeclarativeActions(el("body", {}, [form]));
  assert.equal(action.name, "preorder");
  assert.equal(action.effect, "irreversible");
  assert.deepEqual(action.params.cake, { description: "cake", enum: ["lemon", "choc"], type: "string", required: true });
  assert.deepEqual([action.params.servings.type, action.params.servings.min, action.params.servings.max], ["integer", 6, 24]);
  assert.equal(action.params.day.format, "date");
  assert.equal(action.params.gift.type, "boolean");
  assert.equal(action.params.name.maxLength, 80);
});

test("data-oaw-state facts flow into getState().pageFacts", async () => {
  const root = el("body", {}, [el("p", { "data-oaw-state": "hours" }, [], "  Open   9 to 5. ")]);
  assert.deepEqual(readPageFacts(root), { hours: "Open 9 to 5." });
  const agent = createDomAgent({ root: { querySelectorAll: root.querySelectorAll }, stateReader: () => ({ a: 1 }) });
  assert.deepEqual(agent.page.getState(), { a: 1, pageFacts: { hours: "Open 9 to 5." }, version: 0 });
});

test("canonicalJson sorts keys at every depth, so signatures cover meaning, not layout", () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [3, { y: 1, x: 2 }], c: null } }), '{"a":{"c":null,"d":[3,{"x":2,"y":1}]},"b":1}');
});

test("an ECDSA P-256 attestation signs every file and verifies", async () => {
  const keys = await generateSigningKeys();
  const files = { "agent-manifest.json": '{"networks":[]}', "site.network.json": "{}" };
  const attestation = await signManifestAttestation({ files, ...keys, publisher: { name: "T" }, origins: ["https://t.example"] });
  assert.equal(attestation.alg, "ES256");
  assert.equal(attestation.keyFingerprint, await keyFingerprint(await publicJwk(keys.publicKey)));
  assert.equal(attestation.subjects[0].sha256, await sha256Hex(files["agent-manifest.json"]));
  const verdict = await verifyManifestAttestation(attestation, files);
  assert.equal(verdict.ok, true, verdict.reason);
});

test("a one-byte change to a signed file is caught by its digest", async () => {
  const keys = await generateSigningKeys();
  const files = { "agent-manifest.json": '{"networks":[{"name":"a"}]}' };
  const attestation = await signManifestAttestation({ files, ...keys });
  const verdict = await verifyManifestAttestation(attestation, { "agent-manifest.json": '{"networks":[{"name":"b"}]}' });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.subjects[0].status, "mismatch");
  assert.match(verdict.reason, /Changed since signing: agent-manifest.json/);
});

test("editing the attestation itself, or swapping its key, breaks the signature or fingerprint", async () => {
  const keys = await generateSigningKeys();
  const other = await generateSigningKeys();
  const files = { "a.json": "1" };
  const attestation = await signManifestAttestation({ files, ...keys, publisher: { name: "Real" } });
  const renamed = { ...attestation, publisher: { name: "Impostor" } };
  assert.equal((await verifyManifestAttestation(renamed, files)).signatureValid, false);
  const swapped = { ...attestation, publicKeyJwk: await publicJwk(other.publicKey) };
  const verdict = await verifyManifestAttestation(swapped, files);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.fingerprintValid, false);
  assert.equal((await verifyManifestAttestation({ hello: 1 }, files)).ok, false);
});

test("generateAgenticScaffold writes the four files with one consistent network name", () => {
  const files = generateAgenticScaffold({ siteName: "Corner Bakery", actions: [{ name: "get_menu", effect: "read", params: {} }, { name: "preorder", effect: "irreversible", params: { name: { type: "string", required: true } } }] });
  assert.deepEqual(Object.keys(files).sort(), ["agent-manifest.json", "corner_bakery.hocon", "links.json", "site-actions.js"]);
  const manifest = JSON.parse(files["agent-manifest.json"]);
  assert.equal(manifest.networks[0].name, "corner_bakery");
  assert.deepEqual(manifest.actions.agentTools, ["get_menu", "preorder"]);
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.match(files["site-actions.js"], /expectedVersion/);
  assert.deepEqual(JSON.parse(files["links.json"]), { version: 1, networks: { corner_bakery: {} } });
  assert.throws(() => generateAgenticScaffold({ siteName: "x", actions: [] }), /at least one action/);
});

test("a generated scaffold passes the official build_network.mjs with 0 errors and 0 warnings", { skip: !HAS_REF && "agentic-web reference checkout not found" }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "agentify-scaffold-"));
  try {
    const files = generateAgenticScaffold({ siteName: "Corner Bakery", offers: "bread and cake pre-orders", cannot: ["take payment"], actions: [
      { name: "get_bakery_menu", effect: "read", description: "Read the menu. TODO never leaks into the build.", params: {} },
      { name: "add_to_basket", effect: "write", params: { item: { enum: ["bun"], required: true } } },
      { name: "preorder_cake", effect: "irreversible", params: { cake: { enum: ["lemon", "choc"], required: true }, servings: { type: "integer", min: 6, max: 24, required: true } } },
    ] });
    for (const [name, text] of Object.entries(files)) await writeFile(path.join(dir, name), text);
    await cp(path.join(ROOT, "site", "runtime"), path.join(dir, "runtime"), { recursive: true });
    const run = spawnSync(process.execPath, [BUILDER, path.join(dir, "corner_bakery.hocon"), "--manifest", path.join(dir, "agent-manifest.json")], { encoding: "utf8" });
    const out = run.stdout + run.stderr;
    assert.equal(run.status, 0, out);
    assert.doesNotMatch(out, /^(WARNING|ERROR): /m, out);
    assert.ok((await stat(path.join(dir, "corner_bakery.network.json"))).size > 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the shipped library is a zero-dependency ES module under 15 KB, built from src/", async () => {
  const dist = await readFile(path.join(ROOT, "packages/agentify-dom/agentify-dom.js"), "utf8");
  assert.ok(Buffer.byteLength(dist) < 15000, `${Buffer.byteLength(dist)} bytes`);
  // Bundling it pulls in no other file: it imports nothing.
  const { build } = await import("esbuild");
  const { metafile } = await build({ entryPoints: [path.join(ROOT, "packages/agentify-dom/agentify-dom.js")], bundle: true, write: false, metafile: true, format: "esm", logLevel: "silent" });
  assert.deepEqual(Object.keys(metafile.inputs), ["packages/agentify-dom/agentify-dom.js"]);
  const run = spawnSync(process.execPath, [path.join(ROOT, "scripts/build-lib.mjs"), "--check"], { encoding: "utf8" });
  assert.equal(run.status, 0, `dist or a vendored copy is stale: ${run.stderr}`);
  for (const copy of ["site/lib/agentify-dom.js", "demo-shop/lib/agentify-dom.js"]) assert.equal(await readFile(path.join(ROOT, copy), "utf8"), dist, copy);
});

test("an attestation that covers no files, or has an empty or repeated path, does not verify", async () => {
  const keys = await generateSigningKeys();
  const files = { "agent-manifest.json": "{}" };
  const empty = await verifyManifestAttestation(await signManifestAttestation({ files: {}, ...keys }), files);
  assert.deepEqual([empty.ok, empty.signatureValid, empty.reason], [false, true, "Attestation covers no files."]);
  // Each list is signed properly, so only the list itself is wrong.
  const { signature, ...payload } = await signManifestAttestation({ files, ...keys });
  const [good] = payload.subjects;
  for (const subjects of [[good, good], [{ ...good, path: "" }], [{ ...good, path: 7 }], [{ sha256: good.sha256 }], [null]]) {
    const signed = { ...payload, subjects };
    const verdict = await verifyManifestAttestation({ ...signed, signature: await signPayload(signed, keys.privateKey) }, files);
    assert.deepEqual([verdict.ok, verdict.signatureValid, verdict.reason], [false, true, "Attestation has an empty or repeated file path."], JSON.stringify(subjects));
  }
});

const IN_PROGRESS = { ok: false, field: "expectedVersion", reason: "Another action is already in progress. Read the state again." };

test("two calls made together run an irreversible action once, and the second is refused", async () => {
  let runs = 0;
  const later = () => new Promise((resolve) => setImmediate(resolve));
  const agent = createDomAgent({ actions: {
    place_order: { effect: "irreversible", params: {}, run: async () => { await later(); return { order: ++runs }; } },
    add_item: { effect: "write", params: {}, run: () => ({ added: ++runs }) },
    read_cart: { effect: "read", params: {}, run: () => ({ runs }) },
  } });
  const [first, second] = await Promise.all([agent.page.place_order({ expectedVersion: 0 }), agent.page.place_order({ expectedVersion: 0 })]);
  assert.deepEqual([first.ok, first.order, first.version, runs], [true, 1, 1, 1]);
  assert.deepEqual(second, IN_PROGRESS);
  // While a change is in flight, a read still answers and no other change starts, from the page or the runtime.
  const pending = agent.page.place_order({ expectedVersion: 1 });
  const runtime = agent.definitions().find((d) => d.name === "place_order");
  assert.deepEqual(await agent.page.add_item({}), IN_PROGRESS);
  assert.deepEqual(await runtime.execute({ expectedVersion: 1 }), IN_PROGRESS);
  assert.equal((await agent.page.read_cart({})).ok, true);
  assert.deepEqual([(await pending).ok, runs], [true, 2]);
  assert.equal((await agent.page.place_order({ expectedVersion: 0 })).reason, "Stale version: the page is at version 2. Read it again.");
});

test("the in-flight lock is released after a refusal, a check that throws and a handler that throws", async () => {
  let priceDown = true;
  const agent = createDomAgent({ actions: {
    buy: { effect: "irreversible", params: {}, total: () => { if (priceDown) throw new Error("no price"); return 100; }, run: () => { throw new Error("dropped"); } },
    add: { effect: "write", params: {}, run: () => ({ ok: false, reason: "full" }) },
  } });
  const buy = (expectedTotalCents) => ({ expectedVersion: 0, expectedTotalCents });
  await assert.rejects(agent.page.buy(buy(100)), /no price/, "a check that throws is not an unknown outcome: nothing ran");
  priceDown = false;
  assert.equal((await agent.page.buy(buy(1))).field, "expectedTotalCents");
  assert.equal((await agent.page.buy(buy(100))).outcome, "unknown");
  await assert.rejects(agent.definitions().find((d) => d.name === "buy").execute(buy(100)), /dropped/);
  assert.equal((await agent.page.add({})).reason, "full");
  assert.equal((await agent.page.add({})).reason, "full");
});

test("an impossible date such as month 13 is refused in plain words, not thrown", async () => {
  let runs = 0;
  const agent = createDomAgent({ actions: { book: { effect: "irreversible", params: { day: { type: "string", format: "date", required: true } }, run: () => ({ booking: ++runs }) } } });
  for (const day of ["2026-13-01", "2026-00-10", "2026-01-32", "9999-99-99"]) {
    assert.deepEqual(await agent.page.book({ day, expectedVersion: 0 }), { ok: false, field: "day", reason: "day must be a date (YYYY-MM-DD)." }, day);
  }
  assert.equal(runs, 0);
});
