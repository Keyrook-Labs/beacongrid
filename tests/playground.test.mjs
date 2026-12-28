// The agentify-dom playground's three starter templates: each passes the 8 scaffold checks
// the page shows and the official builder, and the freight desk's generated bridge shares
// its rate quote and nothing else.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { BRIDGE_FILE, TEMPLATES, isActionName, scaffoldChecks, scaffoldFiles } from "../site/playground-core.js";
import { createDomAgent, readPageFacts, scanDeclarativeActions } from "../site/lib/agentify-dom.js";
import { BUILDER, HAS_REF, REF_RUNTIME } from "../scripts/paths.mjs";
import { ROOT } from "./helpers.mjs";
import { parseHtml } from "./mini-dom.mjs";

const EXPECTED = {
  bakery: { actions: [["get_bakery_menu", "read"], ["preorder_cake", "irreversible"]], facts: ["hours"], shared: [] },
  dental: { actions: [["get_open_slots", "read"], ["book_cleaning", "irreversible"]], facts: ["hours", "cancellation"], shared: [] },
  freight: { actions: [["quote_freight_rate", "read"], ["book_shipment", "irreversible"]], facts: ["cutoff"], shared: ["quote_freight_rate"] },
};

/** What the playground does with a template: scan it, generate the files, build the live agent. */
function generate(template) {
  const page = parseHtml(template.html);
  const actions = scanDeclarativeActions(page).filter((a) => isActionName(a.name));
  const facts = readPageFacts(page);
  const { files, shared } = scaffoldFiles({ site: template.site, offers: template.offers, cannot: template.cannot, share: template.share, actions, markup: template.html });
  const handlers = Object.fromEntries(actions.map((a) => [a.name, (args) => ({ demo: true, received: args })]));
  const agent = createDomAgent({ root: page, handlers, state: { name: "get_page_state", description: "Read the version." } });
  return { actions, facts, files, shared, agent };
}

/** Write a generated scaffold into a fresh folder, run `use` on it, then remove it. */
async function inScaffold(files, use) {
  const dir = await mkdtemp(path.join(tmpdir(), "playground-scaffold-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
      await writeFile(path.join(dir, name), text);
    }
    return await use(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("the playground offers Corner Bakery, Dental Clinic and Export Freight Desk", () => {
  assert.deepEqual(TEMPLATES.map((t) => [t.id, t.label]), [["bakery", "Corner Bakery"], ["dental", "Dental Clinic"], ["freight", "Export Freight Desk"]]);
});

for (const template of TEMPLATES) {
  test(`${template.label}: all 8 scaffold checks pass`, () => {
    const { actions, facts, files, shared, agent } = generate(template);
    const expected = EXPECTED[template.id];
    assert.deepEqual(actions.map((a) => [a.name, a.effect]), expected.actions);
    assert.deepEqual(Object.keys(facts), expected.facts);
    assert.deepEqual(shared, expected.shared);
    assert.equal(BRIDGE_FILE in files, expected.shared.length > 0);
    const checks = scaffoldChecks(files, actions, agent, shared);
    assert.equal(checks.length, 8);
    assert.deepEqual(checks.filter((c) => !c.ok), []);
  });

  test(`${template.label}: the scaffold passes the official build_network.mjs with 0 errors and 0 warnings`, { skip: !HAS_REF && "agentic-web reference checkout not found" }, async () => {
    const { files } = generate(template);
    await inScaffold(files, (dir) => {
      const hocon = Object.keys(files).find((name) => name.endsWith(".hocon"));
      const run = spawnSync(process.execPath, [BUILDER, path.join(dir, hocon), "--manifest", path.join(dir, "agent-manifest.json"), "--runtime", REF_RUNTIME], { encoding: "utf8" });
      const output = run.stdout + run.stderr;
      assert.equal(run.status, 0, output);
      assert.doesNotMatch(output, /^(WARNING|ERROR): /m, output);
    });
  });
}

test("the checks fail on a broken scaffold", () => {
  const { actions, files, shared, agent } = generate(TEMPLATES[2]);
  const failing = (broken, sharedNames = shared) => scaffoldChecks(broken, actions, agent, sharedNames).filter((c) => !c.ok).map((c) => c.label);
  const unguarded = { ...files, "site-actions.js": files["site-actions.js"].replace(/"expectedVersion"\n/g, "\n").replace(/,(\s*\])/g, "$1") };
  assert.deepEqual(failing(unguarded), ["Every irreversible action requires expectedVersion"]);
  const overshared = { ...files, [BRIDGE_FILE]: files[BRIDGE_FILE].replace('"effect": "read"', '"effect": "irreversible"') };
  assert.deepEqual(failing(overshared), ["Live agent shares reads with any origin and refuses to share changes"]);
});

test("Export Freight Desk: the generated bridge runs and shares only the rate quote", async () => {
  const { files } = generate(TEMPLATES[2]);
  await inScaffold({ ...files, "package.json": '{"type":"module"}' }, async (dir) => {
    await cp(path.join(ROOT, "site", "lib"), path.join(dir, "lib"), { recursive: true });
    const before = globalThis.document;
    globalThis.document = { querySelectorAll: () => [] }; // app.js reads its page's forms
    try {
      const { registerActions } = await import(pathToFileURL(path.join(dir, BRIDGE_FILE)).href);
      const shared = [];
      registerActions({ register: (d) => shared.push(d) });
      assert.deepEqual(shared.map((d) => [d.name, d.effect, d.availability, d.callerOrigins]), [["quote_freight_rate", "read", "bridge", ["*"]]]);
      assert.equal((await shared[0].execute({ lane: "vnsgn-nlrtm", weightKg: 1200 })).ok, true);
      assert.equal((await shared[0].execute({ lane: "mars", weightKg: 1200 })).field, "lane");
    } finally {
      globalThis.document = before;
    }
    assert.match(await readFile(path.join(dir, "app.js"), "utf8"), /export const handlers = \{/);
  });
});
