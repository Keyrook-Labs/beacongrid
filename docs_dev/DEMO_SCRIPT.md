# BeaconGrid demo script (2:00)

Setup before recording: `npm run build:networks && npm run serve`. Open
`http://127.0.0.1:8082/` and `http://localhost:8083/` in two tabs at 1280×800. Use a
fresh browser profile so the ledger starts empty. Have an Otari or OpenRouter key ready
in AI model settings for the last scene. The random audit needs an internet connection.

| Time | Screen | Say |
| --- | --- | --- |
| 0:00–0:10 | BeaconGrid, Directory tab | "Agentic websites can call each other, but how does an agent find a peer, and know who it's talking to? BeaconGrid indexes all 358 sites in the official list, and is itself callable by other sites." |
| 0:10–0:22 | Under **Most-declared actions**, click `get_desk_state`, then click it again; tick **Callable by peers**, type "estimate" in Declared action | "The strip shows what the ecosystem actually declares. One click lists every site with that action, and filters narrow by category and by whether a site shares actions with others." |
| 0:22–0:32 | **Audit Random Live Peer** | "Or audit any reachable site at random. This probe is live, from my browser, right now." |
| 0:32–0:50 | Clear any filter, scroll the list to the top, select Fieldcraft Optical, **Probe live**, then **Open the full report** | "Probe live reads its manifest, network, links and attestation from my browser, asks its action bridge what it shares with this origin, and verifies its ECDSA P-256 publisher signature. 98 out of 100, Attested. The only deduction is plain HTTP on localhost." |
| 0:50–0:58 | In the report, **Test-call** on `estimate_turnaround` | "This is the exact cross-origin read a partner's agent runs: a live quote from Fieldcraft's own code, on Fieldcraft's origin." |
| 0:58–1:10 | **Pin with signed receipt…**, confirm; open **Trusted peers**, **Verify chain** | "Pinning re-checks the site, refuses a stale version or a changed manifest, and signs a receipt with a key that never leaves this browser. Receipts chain by digest." |
| 1:10–1:30 | Fieldcraft tab: Estimate 3 × autofocus with rush, **Add to ticket**, enter a name and email, **Sign & reserve slot**, **Download Receipt (.json)**, **Print Claim Check** (then close the print preview) | "Fieldcraft is built with agentify-dom. The same methods serve the page and the agent, with version and total guards on the reservation. The claim check downloads as signed JSON, or prints on one page." |
| 1:30–1:44 | BeaconGrid **agentify-dom** tab: **Export Freight Desk**, **Get rate**, open `bridge/bridge-actions.js` | "Any page can do this. Pick a starter, or mark up your own form. The freight desk shares its rate quote with every site and keeps booking local. Under 15 KB, zero dependencies, and all three starters pass the official builder with zero warnings." |
| 1:44–2:00 | **Discovery agent** tab, ask "Ask Fieldcraft Optical what one lens autofocus calibration costs", Allow the consent card | "And the agent does it all in chat, on my own key: it asks Fieldcraft only after I approve the card. Find, verify, trust, delegate. That's BeaconGrid." |

Fallback if no key: replace the last scene with the guided walkthrough (steps 1–3), and
say "this walkthrough calls no model; it runs the same actions the agent calls."
