# agentify-dom

Turn an ordinary static web page into an **Open Agentic Website** that other agents can call.
One zero-dependency ES module, 14,914 bytes (`agentify-dom.js`, minified from
[`src/agentify-dom.js`](src/agentify-dom.js)). MIT.

It produces exactly what the
[agentify-website](https://github.com/cognizant-ai-labs/agentic-web/tree/main/skills/agentify-website)
runtime expects, so it works with the official `runtime/` and `build_network.mjs` unchanged:

| You write | agentify-dom gives you |
| --- | --- |
| `data-oaw-action`, `data-oaw-effect`, `data-oaw-param`, `data-oaw-state` attributes, or JS action specs | An `App.page` object: one method per action, each returning `{ok, ...}` or `{ok: false, field, reason}`, never a raw throw |
| `params: {qty: {type: "integer", min: 1, max: 6, required: true}}` | A JSON Schema that passes the runtime's restricted schema checker (`additionalProperties: false`, only allowed keywords) |
| `effect: "irreversible"` (+ optional `total()` and `check()`) | An automatic `expectedVersion` guard, an `expectedTotalCents` guard, and a read-only pre-check that runs before the confirmation dialog |
| `data-oaw-state="hours"` on any element | That text (and its link) in every state read, as `pageFacts.hours`, so page-only facts never get copied into prompts |
| `onConfirm(content)` | A drop-in `engine.onActionConfirm` that refuses with the site's reason before any dialog opens |
| Nothing | `signManifestAttestation()` / `verifyManifestAttestation()`: ECDSA P-256 publisher signatures over your agent files, via Web Crypto |
| A site name and a list of actions | `generateAgenticScaffold()`: `<network>.hocon`, `agent-manifest.json`, `site-actions.js`, `links.json`, which pass `build_network.mjs` with 0 errors and 0 warnings |

## Quickstart (15 lines)

```js
import { createDomAgent } from "./lib/agentify-dom.js";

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
export const registerActions = agent.registerActions;
```

With this markup:

```html
<form data-oaw-action="preorder_cake" data-oaw-effect="irreversible"
      data-oaw-description="Pre-order a whole cake. First ask for the cake, the date and a name.">
  <select data-oaw-param="cake" required>
    <option value="lemon-drizzle">Lemon drizzle</option>
    <option value="dark-chocolate">Dark chocolate</option>
  </select>
  <input data-oaw-param="pickupDate" type="date" required>
  <input data-oaw-param="servings" type="number" min="6" max="24" step="1" required>
  <input data-oaw-param="name" maxlength="80" required>
  <button>Pre-order</button>
</form>
<p data-oaw-state="hours">Open Tuesday to Saturday, 07:00 to 15:00.</p>
```

`preorder_cake` gets the schema `{cake: enum, pickupDate: date, servings: integer 6..24,
name: string ≤80, expectedVersion: integer}`, all required. Then:

```sh
node <agentic-web>/skills/agentify-website/scripts/build_network.mjs bakery.hocon --manifest agent-manifest.json
```

## API

### `createDomAgent(options)`

| Option | Meaning |
| --- | --- |
| `actions` | `{name: {effect, description, params, run(args, ctx), check?, total?, dialog?, details?}}` |
| `root` | A document or element. Its `[data-oaw-action]` forms become actions (JS specs of the same name win); its `[data-oaw-state]` elements become `pageFacts`. |
| `handlers` | `run` functions for declared actions, by name or by `data-oaw-handler`. A declared action with no handler refuses with "No handler". |
| `state` | `{name, description}`: adds a read action that returns `stateReader()`, `pageFacts` and `version`. |
| `stateReader` | Returns plain JSON about the page. |
| `onConfirm` | `async (content) => boolean`, given `{title, sentence, confirm, decline, details, exact}`. |

Returns `{page, check, definitions, registerActions, confirmHook, bindForms, onChange, version}`:

- `page[name](args)`: validates, runs the guards, runs, bumps `version` after a successful
  `write` or `irreversible`. A read that throws returns `ok: false`. An irreversible run that
  throws returns `{ok: false, outcome: "unknown"}` on the page, and throws for the runtime,
  which reports outcome `unknown` ("may have happened, do not retry").
  One change runs at a time: a `write` or `irreversible` call made while another is in flight
  returns `{ok: false, field: "expectedVersion", reason: "Another action is already in
  progress. Read the state again."}`. Reads are not held.
- `definitions({only, availability, callerOrigins})`: runtime definitions. For a bridge:
  `definitions({only: ["list_prices"], availability: "bridge", callerOrigins: ["*"]})`.
  It throws if you try to share a `write` or `irreversible` action with `"*"`.
- `confirmHook(fallback)`: assign to `engine.onActionConfirm`. Only this page's own
  irreversible action gets your dialog, after its check; everything else goes to `fallback`.
- `bindForms(root, render)`: the page's own forms submit through the same methods. A
  refusal is set on its field with `setCustomValidity`; typing clears it.

### Attestations

```js
const keys = await generateSigningKeys();            // ECDSA P-256, non-extractable
const attestation = await signManifestAttestation({
  files: { "agent-manifest.json": text, "my_site.network.json": text2 },
  ...keys, publisher: { name: "My Site" }, origins: ["https://my.site"],
});
const verdict = await verifyManifestAttestation(attestation, async (path) => fetchBytes(path));
// {ok, signatureValid, fingerprintValid, keyFingerprint, subjects: [{path, status}], reason}
```

The signature covers the canonical JSON (sorted keys) of the payload: type, publisher,
origins, issue time, public JWK, its `sha256:` fingerprint, and the SHA-256 of every file.
Changing one byte of a file, the publisher name, or swapping the key fails verification.
An attestation with no files, or an empty or repeated path, fails. `verifyManifestAttestation`
does not know which origin or files you expect, so check `origins` and `subjects` yourself:
BeaconGrid requires the probed origin, `agent-manifest.json` and the network file.

Publish the result as `attestation.json` next to `agent-manifest.json`; BeaconGrid looks
for it there. Keep the private key off the web host.

### Other exports

`buildInputSchema`, `paramSchema`, `validateArgs`, `scanDeclarativeActions`,
`readPageFacts`, `formArgs`, `money`, `sha256Hex`, `canonicalJson`, `keyFingerprint`,
`publicJwk`, `signPayload`, `verifyPayload`, `b64url`, `unb64url`, `generateAgenticScaffold`.

## Limits

- `write` actions run without a dialog in the agentify-website runtime, as for any site.
  Make anything the visitor cannot undo `irreversible`.
- The declarative scanner reads `select`, `checkbox`, `number`, `date`, `email` and text
  inputs. Anything richer needs a JS spec.
- An attestation is self-attestation. It proves that one key signed these files and that they
  have not changed since. It does not prove who holds the key: no certificate authority is
  involved. It says nothing about whether the agent's instructions are safe.

## Build

`npm run build:lib` at the repository root minifies `src/agentify-dom.js` with esbuild (a
dev dependency only) and copies the same bytes to `site/lib/` and `demo-shop/lib/`.
The tests in `tests/agentify-dom.test.mjs` run against the minified file.
