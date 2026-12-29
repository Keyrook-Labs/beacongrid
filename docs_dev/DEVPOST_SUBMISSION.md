# Devpost submission: BeaconGrid

Paste each block into the matching Devpost field. Replace `<…>` with the hosted URLs once
`docs/` is published (`PAGES_URL=… npm run build:pages`) and the video is uploaded.
The two optional Community Tool fields are labeled here by their form ids, #29987 and
#29988; check the wording on the form before pasting.

---

## Project name

BeaconGrid

## Tagline (short description)

Find, verify and trust agentic websites, and turn any web page into one, with a 15 KB zero-dependency library.

## Website URL / Try it out

- BeaconGrid: `https://keyrook-labs.github.io/beacongrid/`
- Fieldcraft Optical (separate HTTPS origin peer built with `agentify-dom`): `https://fieldcraft-optical.pages.dev/`
- Live Trust Passport permalink: `https://keyrook-labs.github.io/beacongrid/?probe=https://fieldcraft-optical.pages.dev/`
- Catch a key swap in three clicks: open that permalink, **Pin with signed receipt…** → **Sign and pin**, then **Simulate Key-Swap Attack**
- One-click 3-Origin Ecosystem Suite (probe, live bridge call and scorecard for all three origins): `https://keyrook-labs.github.io/beacongrid/?suite=3origin`
- One-click live 3-origin peer comparison: `https://keyrook-labs.github.io/beacongrid/?compare=harborquote` (3 distinct HTTPS origins: `github.io`, `harborquote-peer.pages.dev`, `fieldcraft-optical.pages.dev`) or `?compare=portdesk`
- Featured peers in the directory: PortDesk `https://keyrook-labs.github.io/portdesk/` and HarborQuote `https://harborquote-peer.pages.dev/`
- `agentify-dom`: `https://keyrook-labs.github.io/beacongrid/packages/agentify-dom/agentify-dom.js`
- Source: `https://github.com/Keyrook-Labs/beacongrid`

## Agent URL (network URL)

`https://keyrook-labs.github.io/beacongrid/beacongrid` (manifest at `https://keyrook-labs.github.io/beacongrid/agent-manifest.json`; Fieldcraft Optical peer at `https://fieldcraft-optical.pages.dev/fieldcraft`)

## Video

`<YouTube URL>` (2:00, script in docs_dev/DEMO_SCRIPT.md)

## Image gallery

Upload these 1280×800 screenshots.

- [Key-swap attack caught: the rogue key scores 100/100 and the ledger refuses it](screenshot-tofu.png)
- [3-Origin Suite, hosted: three origins verified, with wire traces](screenshot-suite.png)
- [Directory, Trust Passport and Live Wire Trace](screenshot-beacongrid.png)
- [agentify-dom playground: Run Generated Action refusing a stale total](screenshot-playground.png)
- [Two peers compared side by side](screenshot-compare.png)
- [Fieldcraft Optical](screenshot-fieldcraft.png)

![The hosted 3-Origin Suite: BeaconGrid, Fieldcraft Optical and HarborQuote each 100/100 Attested and Verified, with a wire trace per origin](screenshot-suite.png)

---

## About the project

### Inspiration

The Open Agentic Web lets one site's agent call another's. Two questions come right after:
how does an agent find a peer that can do the job, and how does it know who it is talking
to? We also kept seeing teams hand-write the same action registry, schema and version
checks for every site. BeaconGrid takes on three of the challenge's prompts together: a
directory, a trust component, and a reusable library.

### What it does

**Catch a hijacked publisher key (new in v2.0).** A site that signs its own agent files can
be re-signed by whoever takes over its host, and the new signature verifies. BeaconGrid
remembers: a pin records the publisher key, and every later probe compares both the manifest
SHA-256 and the key. The passport then reads **Pinned · Key & Manifest Match**, **Manifest
Updated · Same Publisher Key**, or, in crimson, **PUBLISHER KEY CHANGED · POSSIBLE HIJACK**
with the pinned and live fingerprints side by side. A changed key cannot be re-pinned until the
visitor acknowledges it on the page; the agent has no way to do that. **Simulate Key-Swap
Attack** proves it in one click: a fresh ECDSA P-256 key signs the same files in your tab,
self-attestation accepts them at 100/100, and the ledger answers **KEY MISMATCH CAUGHT**.
**Restore Real Key** ends the drill.

**Run Generated Action.** In the agentify-dom playground, a judge can pick a template or edit the page HTML, choose any action read from it (`read`, `write` or `irreversible`; bridge or local), see its generated JSON Schema, edit the JSON arguments and run it. **Test Invalid / Refusal** fills arguments that trip the library's real schema, version or total guard, and **Run Action** prints the refusal agentify-dom returns.

**Directory.** All 358 sites in the official `agentic_websites.md`, plus our three live
peers (Fieldcraft Optical, and PortDesk and HarborQuote as featured peers, probed from
their real HTTPS manifests and tagged as not on the official list), searchable by words, by declared action name (from each site's own manifest), by category
and by whether it declares a bridge. **Bridge declared** is a snapshot fact read from each site's manifests; the live probe and the 3-Origin Suite are what call a bridge. Its two directory reads are shared through the
action bridge with `callerOrigins: ["*"]`, so any other agentic site can ask BeaconGrid to
find peers. An ecosystem strip ranks the six action names the most sites declare, each a
one-click filter, and **Audit Random Live Peer** picks a CORS-reachable site that declares a
bridge at random and probes it live.

**Live prober and Trust Passport.** From the visitor's browser, with no credentials,
BeaconGrid reads a site's `agent-manifest.json`, network, `links.json`, discovery files and
`attestation.json`; loads its action bridge in a sandboxed frame with the runtime's own
client to see which actions it shares with an unrelated origin; verifies an ECDSA P-256
publisher signature over the agent files; and scores 11 transparent checks summing to
100. It flags writes shared with `*`, credentials in public files, open peer policies and
tampered files, and it tells "CORS blocked" apart from "host down". A check it could not
run earns nothing.

The attestation is **origin-bound publisher self-attestation**, not a certificate: the
publisher signs with its own key, and no certificate authority vouches for it. A site is
**Attested** only when the attestation names the probed origin and covers its manifest and
network file. It shows the files are unchanged since that key signed them, not who holds the
key. For that, BeaconGrid relies on trust on first use: the Trusted Peers Ledger pins the key
fingerprint the visitor saw and checks every later probe against it.

**Guided trust workflow and side-by-side comparison.** A four-step ribbon (select peer, live
11-check probe, test-call bridge, pin signed receipt) shows where a peer stands and jumps to
each step. **Compare PortDesk vs Fieldcraft** (or HarborQuote) probes two live peers at once
and diffs all 11 checks and their security posture: CORS, closed peer policy, the actions
each bridge shares, `callerOrigins` scope (what this origin is offered, next to what the
publisher's signed bridge module declares) and the ECDSA P-256 attestation.

**Bridge latency benchmark & compliance audit export.** **Benchmark bridge (3×)** runs three sequential reads over the peer's hidden `action-bridge.html` frame and reports min / median / max round trip, the answer's size in bytes, and `3/3 OK` when every answer has the same schema. A comparison times both peers on one scale. **Export Audit (.md)** and **Export Audit (.json)** download a deterministic, credential-redacted compliance report containing the SHA-256 manifest pin, ECDSA P-256 publisher fingerprint, key-continuity verdict against the pin, 11-check breakdown, `callerOrigins` scope, and benchmark numbers.

**Live Wire Trace.** Every bridge call the page makes shows its `postMessage` session: caller origin → target origin (the browser's own `event.origin`), `action`, `params`, `roundTripMs`, `status` and the request and response frames. It taps the runtime's unchanged bridge client. Credentials, `sly_data` and secret-named fields are redacted before anything is stored or shown.

**Verify 3-Origin Suite.** One click, or `?suite=3origin`, probes BeaconGrid (`github.io`), Fieldcraft Optical (`fieldcraft-optical.pages.dev`) and HarborQuote (`harborquote-peer.pages.dev`) and calls a shared read on each bridge. The scorecard lists Trust Score, ECDSA P-256 attestation, shared bridge actions and status for each origin, with a wire trace per origin and a redacted **Export Suite Audit (.md)** of all three.

**Shareable passports.** `?probe=<https://…>` opens the Verifier and probes a site at
once, so any team can link a live check of its own site:
`https://keyrook-labs.github.io/beacongrid/?probe=https://fieldcraft-optical.pages.dev/`.
Links accept only `https://` (and `http://` on localhost); `javascript:` and `data:` are
refused. Under the score, **Copy README Badge** copies a Shields.io badge linked to that
permalink, and **Export Passport JSON** downloads a deterministic
`beacongrid-passport-<host>.json` with the origin, UTC probe time, manifest SHA-256,
attestation status, score as `X/100` and all 11 checks.

**Trusted Peers Ledger.** Pinning re-runs the check live, refuses a stale version or a
manifest that changed since the preview, and signs a receipt that binds the site to its
manifest SHA-256 with a non-extractable key kept in the browser. The receipt also records the
publisher key fingerprint when the attestation passes. Every later probe is checked against
both, and **Re-check pinned keys** probes all pins at once. Removing `attestation.json` does
not get around it: a pinned key that is no longer proven is also a blocker. Trust on first
use protects from the second visit on, so the first pin trusts the key it sees. Receipts chain
by digest and are written one at a time; revocation appends a new receipt.

**agentify-dom.** A 14,914-byte, zero-dependency ES module. Add `data-oaw-action`,
`data-oaw-effect`, `data-oaw-param` and `data-oaw-state` to a page, or pass JS specs, and
get page methods that return `{ok}` or `{ok: false, field, reason}`, runtime-safe JSON
Schemas, automatic `expectedVersion` and `expectedTotalCents` guards on irreversible
actions, one change at a time (two calls made at once run the handler once), a confirmation hook
that refuses before any dialog opens, ECDSA P-256 attestation signing and verification, and a scaffold generator whose output passes the official
`build_network.mjs` with 0 errors and 0 warnings. BeaconGrid has a playground tab for it,
with three starters (Corner Bakery, Dental Clinic, Export Freight Desk) that run live, pass
8 in-browser checks and pass the official builder. The freight desk also generates a bridge
file that shares its rate quote with every site and keeps booking local. **Run Generated
Action** runs any of the page's actions with arguments you can edit, or with ones the library
refuses. **Download .zip**
hands you the scaffold with the library in one ready-to-unzip file (7 files, 8 with the
bridge), written by a dependency-free store-mode ZIP encoder.

**Fieldcraft Optical.** A camera repair bench built with agentify-dom: live quotes, a visual
bench schedule (drop-off, queue, bench days, ready date, warranty), a claim-check job ticket
and a signed reservation. A confirmed reservation downloads as a JSON receipt that carries
the signed payload and its public key, or prints as a one-page claim check. Its bridge
shares its price and turnaround reads with every site; BeaconGrid's agent asks it after a
consent card.

### How we built it

Both sites follow the agentify-website skill exactly: the runtime copied unchanged, HOCON
networks built with the skill's builder (0 errors, 0 warnings on both), the template's
grounding and partner rules, a two-agent BeaconGrid network where a clerk alone holds the
irreversible pin, and BYOK through the runtime (Otari, OpenRouter, OpenAI, Anthropic). The
registry, prober, comparison, benchmark, wire trace, 3-origin suite, ledger, key continuity,
playground generator, action runner and ZIP writer are DOM-free modules, so 205 `node:test` tests drive
the same code the page runs, against the real runtime registry, the runtime's own bridge
client and the real site files. Web Crypto does every hash and signature; no third-party
script loads.

### Challenges we ran into

Keeping agentify-dom under 15 KB while carrying the template's full grounding rules in the
scaffold. Telling a CORS block from an outage, which browsers hide on purpose. Checking
`callerOrigins` without reading another site's code: we ask its bridge, from an origin it
does not know, what it would share.

### Accomplishments that we're proud of

A generated scaffold passes the official builder with zero warnings. Fieldcraft Optical
scores 100/100 Attested live across two separate HTTPS origins (`github.io` probing
`pages.dev`), and a one-byte change to its manifest drops it to Tampered. The same site
re-signed with a rogue key still scores 100/100, and BeaconGrid's pin catches it. The 3-Origin Suite
checks three publisher signatures and three live cross-window reads in one click. The library
refuses to share a write with `*`. BeaconGrid's two shared reads declare
`availability: "bridge"` and `callerOrigins: ["*"]` in their own source, so a static
callerOrigins audit sees exactly what the bridge registers.

### What we learned

Trust on the open agentic web is mostly about published files and what a bridge shares
with strangers, both of which a browser can check on its own. A signature alone accepts
whatever key signs today, so trust also needs memory: the pin is what turns a signature into
continuity. Whether an agent behaves well is a different question, and the tool should say so.

### What's next for BeaconGrid

Shared, signed pin lists between visitors; attestation support in more sites through
agentify-dom; periodic snapshot refresh; an MCP facade for the directory reads.

## Built with

JavaScript (ES modules), Web Crypto (ECDSA P-256, SHA-256), agentify-website runtime
(nsdeploy, Neuro SAN HOCON), Node.js `node:test`, esbuild (build only), GitHub Pages.

---

## Optional Community Tool, field #29987 (URL to any additional tools or services you built)

`https://github.com/Keyrook-Labs/beacongrid/tree/main/packages/agentify-dom`

## Optional Community Tool, field #29988 (Description of any additional tools or services you built)

**agentify-dom** (14,914-byte zero-dependency ES module, MIT) turns any static web page into an Open Agentic Website in about 15 lines. It works with the official
agentify-website runtime unchanged. Mark up forms with `data-oaw-action`,
`data-oaw-effect="read|write|irreversible"`, `data-oaw-param` and `data-oaw-state`, or pass
JS action specs to `createDomAgent()`. You get: page methods the page and the agent share,
returning `{ok}` or `{ok:false, field, reason}` instead of throwing; JSON Schemas that pass
the runtime's restricted checker; automatic `expectedVersion` and `expectedTotalCents`
guards plus a read-only pre-check on every irreversible action; one change at a time, so two
calls made together cannot both run; a drop-in
`engine.onActionConfirm` that refuses with the site's reason before any dialog;
`definitions()` for bridges that refuses to share writes with `*`; ECDSA P-256
`signManifestAttestation()` / `verifyManifestAttestation()` so a site can self-attest its
agent files, and a verifier can tell they are unchanged since that key signed them; and `generateAgenticScaffold()`, which writes the `.hocon`,
`agent-manifest.json`, `site-actions.js` and `links.json` that pass `build_network.mjs` with
0 errors and 0 warnings. Try it in BeaconGrid's agentify-dom tab, which runs each action with
valid or refused arguments and downloads a ready-to-run `.zip` of the site, or see Fieldcraft
Optical, a full site built with it.
