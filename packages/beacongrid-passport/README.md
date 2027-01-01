# `<beacongrid-passport>` · Embeddable Open Agentic Web Trust Passport

A zero-dependency Shadow DOM Web Component that lets any Open Agentic Website publisher display a live, browser-verified Trust Passport card on their site or documentation page.

## Quickstart (2 lines)

```html
<script type="module" src="https://keyrook-labs.github.io/beacongrid/packages/beacongrid-passport/beacongrid-passport.js"></script>
<beacongrid-passport src="https://your-site.example/"></beacongrid-passport>
```

## What it verifies in the visitor's browser (0 servers, 0 dependencies)

1. **Strict URL & Transport Gate:** Accepts `https://` origins (and loopback `http://` for local dev); refuses `javascript:`, `data:`, and embedded credentials.
2. **Manifest Digest:** Fetches `agent-manifest.json` and computes its live `SHA-256` hash via Web Crypto (`crypto.subtle`).
3. **Peer Mesh & Bridge Declaration:** Displays `peer_policy.mode` and the number of `allowed_peers` in a compact pill such as `Closed · 2 peers`. Also reads `actions.bridge`.
4. **ECDSA P-256 Publisher Attestation:** Fetches `attestation.json` (if present), recomputes the canonical JSON payload + `sha256:` key fingerprint, verifies the `ES256` signature via `crypto.subtle.verify`, verifies `origins` binding, and confirms the `agent-manifest.json` digest matches the signed subject.

## Optional peer reachability, BYOK hygiene & network integrity (v1.2.0)

```html
<beacongrid-passport src="https://your-site.example/" verify-peers verify-network></beacongrid-passport>
```

- **BYOK Key Hygiene (`checkKeyHygiene`, always on):** Scans `agent-manifest.json` for leaked provider keys (`sk-`, `otk_`, `AIza`, `AKIA`, `ghp_`), rejects `llm_router.mock: true`, and catches same-origin BYOK proxies (visitor API keys must go straight to the LLM provider/router).
- **`verify-peers`:** Makes credential-free browser requests for up to eight distinct `allowed_peers` origins (`1/2 reachable`).
- **`verify-network`:** Fetches the declared `.network.json` and checks `front_man`, unique agent names, and `llm_config.model_name`. The file is read only on the checked site's own origin; a manifest that points `hocon` anywhere else is refused, never requested.
- **Expandable `Inspect trust details ▾`:** Click inside the card to inspect BYOK Hygiene, Network Graph, Front Agent, and Key Fingerprint inline without leaving the page.

## Safe on the page that hosts it (v1.2.1)

- **One check per page view.** When a custom element upgrades, the browser calls `attributeChangedCallback` once per attribute and then `connectedCallback`. v1.2.0 started a full check on each call, so `src` + `verify-peers` + `verify-network` sent every request 4 times. v1.2.1 combines them into a single check.
- **Hardened reads.** Every request sends `credentials: "omit"`, `redirect: "error"` and `referrerPolicy: "no-referrer"`. It also gives up after 8 s, including the body (`timeoutMs` in the API). A newer check (`refresh()`) or removing the card cancels any reads still in flight.
- **Never stuck on VERIFYING.** A hung host shows `Timed Out`. A page served over plain HTTP shows `Needs HTTPS`, since Web Crypto is missing there. Any unexpected error shows `Check Failed` with its reason.

## Programmatic API

```js
import { inspectPassport } from "./beacongrid-passport.js";

const result = await inspectPassport("https://keyrook-labs.github.io/portdesk/", { verifyPeers: true, verifyNetwork: true });
console.log(result.peerPolicy, result.keyHygiene, result.networkGraph, result.peerReachability);
```

MIT License · Keyrook Labs · [BeaconGrid Live Registry](https://keyrook-labs.github.io/beacongrid/)
