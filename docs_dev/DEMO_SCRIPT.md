# BeaconGrid demo script (v2.0, 2:00)

Record at 1280×800 in a fresh browser profile (an empty ledger), with downloads allowed.

- **Hosted, once v2.0 is published:** `https://keyrook-labs.github.io/beacongrid/`.
  Three public HTTPS origins; the suite scores 100/100 on each.
- **Local:** `npm run serve`, then `http://127.0.0.1:8082/`. Fieldcraft Optical is then
  `localhost:8083`. HarborQuote is always hosted, so the suite needs an internet connection.

| Time | Screen | Say |
| --- | --- | --- |
| 0:00–0:12 | **Directory** tab | "Agentic websites can call each other. How does an agent find a peer, and know who it is talking to? BeaconGrid indexes all 358 listed sites, and is callable itself." |
| 0:12–0:18 | Ecosystem strip: under **Most-declared actions**, click `get_desk_state`, then click it again | "It shows how many sites declare a bridge, and filters by the actions they declare." |
| 0:18–0:31 | **Verify 3-Origin Suite** | "One click probes three sites on three origins and calls a read on each. Three of three verified: score, ECDSA P-256 attestation, shared actions, no shared writes." |
| 0:31–0:39 | Open **Fieldcraft Optical**'s wire trace under the table | "These are the postMessage frames themselves: both origins, action, params and round trip, with secrets redacted." |
| 0:39–0:51 | In Fieldcraft's row, **Full passport →**. Under **Pins**, **Pin with signed receipt…**, **Sign and pin** | "Fieldcraft signs its own files, so I pin it. My browser signs a receipt that binds its manifest and its publisher key." |
| 0:51–1:11 | **Simulate Key-Swap Attack**. Point at the two keys, the green line, then the red line | "Now the host is hijacked. A new key signs the exact same files, in my tab only. The signature verifies and it still scores 100 out of 100, so self-attestation alone is fooled. My ledger is not: key mismatch caught, and it refuses to re-pin." |
| 1:11–1:18 | **Restore Real Key**, then **Export Audit (.md)** | "The real key is back and matches. The audit export records that verdict." |
| 1:18–1:30 | **agentify-dom** tab, **Export Freight Desk**. In **Page HTML**, change the first `max="20000"` to `max="500"` | "Any page can join. These are plain forms with data-oaw attributes. I change one limit, and the widget, the generated files and the schema follow." |
| 1:30–1:40 | **Run Generated Action**, `quote_freight_rate`, **Test Invalid / Refusal**, **Run Action** | "Run what was generated. 501 kilograms is refused by the new schema, and nothing runs." |
| 1:40–1:52 | `book_shipment`: **Run Action**, **Run Action** again, then the **total** guard and **Run Action** | "Booking stays local. It runs once. The same call again is stale, so the version guard refuses it, and so is a total the visitor did not see." |
| 1:52–2:00 | **Download .zip**, open the zip | "One click downloads the site with the library in it. Find, verify, remember, build. That's BeaconGrid." |

What the screen reads, to check before recording:

- The drill's title: `KEY MISMATCH CAUGHT · Pinned sha256:ea80be38…7c0b ≠ Rogue sha256:…`.
  The pinned end is hosted Fieldcraft's key; the rogue end is new on every run.
- `weightKg must be between 1 and 500.`
- `Stale version: the page is at version 1. Read it again.`
- `The total is now $1225.00, not $1220.00.` The runner adds a demo `total()` for this,
  `$25.00 + $1.00 × weightKg`; the downloaded files have none.

## Optional extra scene, if there is time

With an Otari or OpenRouter key in **AI model settings**, open **Discovery agent**, ask
"Ask Fieldcraft Optical what one lens autofocus calibration costs" and allow the consent
card: "The agent does it in chat, on my own key, and asks Fieldcraft only after I approve."
Without a key, use the guided walkthrough (steps 1–3) and say it calls no model.
