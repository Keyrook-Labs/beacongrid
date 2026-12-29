# BeaconGrid demo script (v1.9, 2:00)

Record at 1280×800 in a fresh browser profile, with downloads allowed.

- **Hosted, once v1.9 is published:** `https://keyrook-labs.github.io/beacongrid/`.
  Three public HTTPS origins; the suite scores 100/100 on each.
- **Local:** `npm run serve`, then `http://127.0.0.1:8082/`. Fieldcraft Optical is then
  `localhost:8083`. HarborQuote is always hosted, so the suite needs an internet connection.

| Time | Screen | Say |
| --- | --- | --- |
| 0:00–0:14 | **Directory** tab | "Agentic websites can call each other. How does an agent find a peer, and know who it is talking to? BeaconGrid indexes all 358 listed sites, and is callable itself." |
| 0:14–0:23 | Ecosystem strip: under **Most-declared actions**, click `get_desk_state`, then click it again | "The strip shows how many sites declare a bridge, and which actions they declare. One click lists every site with that action." |
| 0:23–0:40 | **Verify 3-Origin Suite** | "One click probes three sites on three origins and calls a read on each. Three of three verified: Trust Score, ECDSA P-256 publisher attestation, shared actions, no shared writes." |
| 0:40–0:52 | Open **Fieldcraft Optical**'s wire trace under the table | "This is the Live Wire Trace: the postMessage frames themselves. Caller origin, target origin as the browser reports it, action, params and round trip, with secrets redacted." |
| 0:52–0:56 | **Export Suite Audit (.md)** | "The whole suite exports as one Markdown audit." |
| 0:56–1:08 | In Fieldcraft's row, **Full passport →**, then **Export Audit (.md)** and **Export Audit (.json)** | "Each site has a full passport, eleven checks that add to 100, and its own audit as Markdown or JSON: digests, key fingerprint and bridge scope." |
| 1:08–1:21 | **agentify-dom** tab, **Export Freight Desk**. In **Page HTML**, change the first `max="20000"` to `max="500"` | "Any page can join. These are plain forms with data-oaw attributes. I change one limit, and the widget, the generated files and the schema follow." |
| 1:21–1:32 | **Run Generated Action**, `quote_freight_rate`, **Test Invalid / Refusal**, **Run Action** | "Run what was generated. The rate quote is on the bridge for every site. 501 kilograms is refused by the new schema, and nothing runs." |
| 1:32–1:50 | `book_shipment`: **Run Action**, **Run Action** again, then the **total** guard and **Run Action** | "Booking stays local. It runs once. The same call again is stale, so the version guard refuses it. Add a price, and a total the visitor did not see is refused too." |
| 1:50–2:00 | **Download .zip**, open the zip | "One click downloads the site with the library in it. Find, verify, trust, build. That's BeaconGrid." |

What the refusals read, to check before recording:

- `weightKg must be between 1 and 500.`
- `Stale version: the page is at version 1. Read it again.`
- `The total is now $1225.00, not $1220.00.` The runner adds a demo `total()` for this,
  `$25.00 + $1.00 × weightKg`; the downloaded files have none.

## Optional extra scene, if there is time

With an Otari or OpenRouter key in **AI model settings**, open **Discovery agent**, ask
"Ask Fieldcraft Optical what one lens autofocus calibration costs" and allow the consent
card: "The agent does it in chat, on my own key, and asks Fieldcraft only after I approve."
Without a key, use the guided walkthrough (steps 1–3) and say it calls no model.
