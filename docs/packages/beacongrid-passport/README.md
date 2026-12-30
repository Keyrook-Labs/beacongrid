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
3. **Peer Policy & Bridge Declaration:** Reads `peer_policy.mode` (`closed` vs `open`) and `actions.bridge`.
4. **ECDSA P-256 Publisher Attestation:** Fetches `attestation.json` (if present), recomputes the canonical JSON payload + `sha256:` key fingerprint, verifies the `ES256` signature via `crypto.subtle.verify`, verifies `origins` binding, and confirms the `agent-manifest.json` digest matches the signed subject.

## Programmatic API

```js
import { inspectPassport } from "./beacongrid-passport.js";

const result = await inspectPassport("https://keyrook-labs.github.io/portdesk/");
console.log(result.tier, result.manifestSha256, result.attestation.status);
```

MIT License · Keyrook Labs · [BeaconGrid Live Registry](https://keyrook-labs.github.io/beacongrid/)
