# BeaconGrid demo script (2:00)

Setup before recording: `npm run build:networks && npm run serve`. Open
`http://127.0.0.1:8082/` and `http://localhost:8083/` in two tabs at 1280×800. Use a
fresh browser profile so the ledger starts empty. Have an Otari or OpenRouter key ready
in AI model settings for the last scene. The random audit needs an internet connection.

| Time | Screen | Say |
| --- | --- | --- |
| 0:00–0:08 | BeaconGrid, Directory tab | "Agentic websites can call each other, but how does an agent find a peer, and know who it's talking to? BeaconGrid indexes all 358 sites in the official list, and is itself callable by other sites." |
| 0:08–0:16 | Under **Most-declared actions**, click `get_desk_state`, then click it again | "The strip shows what the ecosystem declares. One click lists every site with that action." |
| 0:16–0:24 | **Audit Random Live Peer** | "Or audit any reachable site at random. This probe is live, from my browser." |
| 0:24–0:36 | Clear any filter, scroll the list to the top, select Fieldcraft Optical, **Probe live** | "It reads the manifest, network and attestation, asks the action bridge what it shares with a stranger, and verifies the ECDSA P-256 publisher signature. 98 out of 100, Attested. The only deduction is plain HTTP on localhost." |
| 0:36–0:44 | **Benchmark bridge (3×)** | "This is the cross-origin read a partner's agent runs, three times: minimum, median and maximum round trip, the answer's size, and the same schema three times out of three." |
| 0:44–1:02 | **Compare PortDesk vs Fieldcraft** above the list, then **Run 3-Call Bridge Benchmark** | "One click puts two live peers side by side: the 11 checks, two different publisher keys, the actions each bridge shares, and its callerOrigins scope, observed here and declared in signed code. Then both bridges, timed on one scale." |
| 1:02–1:12 | **Directory** tab, **Pin manifest SHA-256**, confirm; open **Trusted peers**, **Verify chain** | "Pinning re-checks the site, refuses a changed manifest, and signs a receipt with a key that never leaves this browser. Receipts chain by digest." |
| 1:12–1:26 | Fieldcraft tab: Estimate 3 × autofocus with rush, **Add to ticket**, enter a name and email, **Sign & reserve slot**, **Download Receipt (.json)** | "Fieldcraft is built with agentify-dom. The same methods serve the page and the agent, with version and total guards on the reservation." |
| 1:26–1:42 | BeaconGrid **agentify-dom** tab: **Export Freight Desk**, **Get rate**, open `bridge/bridge-actions.js`, **Download .zip**, open the zip | "Any page can do this. The freight desk shares its rate quote with every site and keeps booking local. One click downloads the whole site as a zip, library included." |
| 1:42–2:00 | **Discovery agent** tab, ask "Ask Fieldcraft Optical what one lens autofocus calibration costs", Allow the consent card | "And the agent does it in chat, on my own key: it asks Fieldcraft only after I approve the card. Find, verify, trust, delegate. That's BeaconGrid." |

On the hosted site, PortDesk shares BeaconGrid's `github.io` origin, so its callerOrigins
row reads **Same origin**. **Compare HarborQuote vs Fieldcraft** shows three separate
origins. Fieldcraft's service list fetches its page on each call, so its round trips are
slower than PortDesk's pure tariff look-up.

Fallback if no key: replace the last scene with the guided walkthrough (steps 1–3), and
say "this walkthrough calls no model; it runs the same actions the agent calls."
