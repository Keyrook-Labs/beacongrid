# BeaconGrid demo script (1:50)

Setup before recording: `npm run build:networks && npm run serve`. Open
`http://127.0.0.1:8082/` and `http://localhost:8083/` in two tabs at 1280×800. Use a
fresh browser profile so the ledger starts empty. Have an Otari or OpenRouter key ready
in AI model settings for the last scene.

| Time | Screen | Say |
| --- | --- | --- |
| 0:00–0:12 | BeaconGrid, Directory tab | "Agentic websites can call each other, but how does an agent find a peer, and know who it's talking to? BeaconGrid indexes all 358 sites in the official list, and is itself callable by other sites." |
| 0:12–0:24 | Tick **Callable by peers**, then type "estimate" in Declared action | "Filter by what a site can actually do: its declared actions, its category, and whether its bridge shares them with other sites." |
| 0:24–0:44 | Select Fieldcraft Optical, **Probe live**, then **Full report** | "Probe live reads its manifest, network, links and attestation from my browser, asks its action bridge what it shares with this origin, and verifies its ECDSA P-256 publisher signature. 98 out of 100, Attested. The only deduction is plain HTTP on localhost." |
| 0:44–0:54 | In the report, **Test-call** on `estimate_turnaround` | "This is the exact cross-origin read a partner's agent runs: a live quote from Fieldcraft's own code, on Fieldcraft's origin." |
| 0:54–1:08 | **Pin with signed receipt…**, confirm; open **Trusted peers**, **Verify chain** | "Pinning re-checks the site, refuses a stale version or a changed manifest, and signs a receipt with a key that never leaves this browser. Receipts chain by digest." |
| 1:08–1:20 | Fieldcraft tab: Estimate 3 × autofocus with rush, Add to ticket | "Fieldcraft is built with agentify-dom. Its forms carry data-oaw attributes; the same methods serve the page and the agent, with version and total guards on the reservation." |
| 1:20–1:34 | BeaconGrid **agentify-dom** tab, edit the select options | "Any page can do this. Mark up a form, and agentify-dom writes the HOCON, manifest and actions module. Under 15 KB, zero dependencies, and the output passes the official builder with zero warnings." |
| 1:34–1:50 | **Discovery agent** tab, ask "Ask Fieldcraft Optical what one lens autofocus calibration costs", Allow the consent card | "And the agent does it all in chat, on my own key: it asks Fieldcraft only after I approve the card. Find, verify, trust, delegate. That's BeaconGrid." |

Fallback if no key: replace the last scene with the guided walkthrough (steps 1–3), and
say "this walkthrough calls no model; it runs the same actions the agent calls."
