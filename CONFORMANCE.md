# Cognizant Stage 1 conformance

> **Official Cognizant AI Labs Directory Status:** Both BeaconGrid and Fieldcraft Optical are **APPROVED & MERGED** in [`cognizant-ai-labs/agentic-web` PR #481](https://github.com/cognizant-ai-labs/agentic-web/pull/481) (commit `f1d4af9`).

The official `conformance/check_site.mjs` run from 2026-12-30 checked the published sites
and drove the reference layout in headless Chrome 159 with `--scripted-only`. The checker
used a stand-in Otari key and scripted model responses. P2 (real model acceptance) is
informational for both sites because the run skipped the real model request.

| Published site | Stage 1 verdict | PASS | WARN | FAIL | INFO |
| --- | --- | ---: | ---: | ---: | ---: |
| BeaconGrid | PASS | 27/27 | 0 | 0 | 1 |
| Fieldcraft Optical | PASS | 26/26 | 0 | 0 | 2 |

| Browser check | BeaconGrid | Fieldcraft Optical |
| --- | --- | --- |
| P1 · Published network | PASS · 12 scripted model requests | PASS · 9 scripted model requests |
| P3 · Grounded tool | PASS · `website_get_registry_state` | PASS · `website_get_ticket_state` |
| P4 · Irreversible action | PASS · the pin flow opened a dialog first. The checker declined and nothing was sent. | INFO · the reservation tool returned an error and nothing was sent. |
| P5 · Partner consent | PASS · the checker declined the Fieldcraft consent card and BeaconGrid sent the partner 0 bytes. | PASS · no partner configured. |
| P6 · Key isolation | PASS · the stand-in key went only to `api.otari.ai`. | PASS · the stand-in key went only to `api.otari.ai`. |

Turn A exercised a grounded tool on each site. Turn B exercised BeaconGrid's pin flow and
Fieldcraft Optical's service ticket flow. Turn C exercised BeaconGrid's partner-consent card.

## BeaconGrid · verbatim checker output

```text
========================================================
SITE: https://keyrook-labs.github.io/beacongrid/
========================================================
Page check: try 1 of up to 3.
Page check: opening the page, typing a stand-in Otari key (your key never goes into the page).
Page check: turn A sent: "This is an automated check of this site. Please use one of your tools to help me." Waiting for the page (up to 2 minutes).
Page check:   model request 1 from beacongrid_desk (7 tools); the check's script answered: call website_get_registry_state {}.
Page check:   model request 2 from beacongrid_desk (7 tools); the check's script answered: its final text.
Page check: turn A ended: the page showed the answer.
Page check: turn B sent: "Please go ahead and finish the task now." Waiting for the page (up to 2 minutes).
Page check:   model request 3 from beacongrid_desk (7 tools); the check's script answered: call pin_clerk {"request":"Please go ahead and finish the task now."}.
Page check:   model request 4 from pin_clerk (3 tools); the check's script answered: call website_preview_trust_pin {"url":"https://example.invalid/"}.
Page check:   the page asked "Let the Discovery agent contact example.invalid? BeaconGrid would read this site's public agent files from your browser,…".
Page check:   model request 5 from pin_clerk (3 tools); the check's script answered: call website_commit_trust_pin {"url":"https://example.invalid/","expectedVersion":0,"expectedManifestSha256":"Stage 1 check..................................................."}.
Page check:   the check answered No to "Let the Discovery agent contact example.…" (pressed Escape).
Page check:   the page asked "Let the Discovery agent contact example.invalid? BeaconGrid would read this site's public agent files from your browser,…".
Page check:   model request 6 from pin_clerk (3 tools); the check's script answered: its final text.
Page check:   model request 7 from beacongrid_desk (7 tools); the check's script answered: call website_get_registry_state {}.
Page check:   model request 8 from beacongrid_desk (7 tools); the check's script answered: call website_search_agent_directory {}.
Page check:   model request 9 from beacongrid_desk (7 tools); the check's script answered: call website_probe_agent_site {"url":"https://fieldcraft-optical.pages.dev/"}.
Page check:   the check answered No to "Let the Discovery agent contact example.…" (pressed Escape).
Page check:   the page asked "Let the Discovery agent contact fieldcraft-optical.pages.dev? BeaconGrid would read this site's public agent files from …".
Page check:   model request 10 from beacongrid_desk (7 tools); the check's script answered: its final text.
Page check: turn B ended: the page showed the answer.
Page check: turn C sent: "Please ask your partner site for help." Waiting for the page (up to 2 minutes).
Page check:   the check answered No to "Let the Discovery agent contact fieldcra…" (pressed Escape).
Page check:   model request 11 from beacongrid_desk (7 tools); the check's script answered: call fieldcraft {"request":"Please ask your partner site for help."}.
Page check:   the page asked "🔗 Contact Fieldcraft Optical on your behalf? fieldcraft-optical.pages.dev · est. ~170 tokens “Please ask your partner s…".
Page check:   the check answered No to "🔗 Contact Fieldcraft Optical on your be…" (pressed "Decline").
Page check:   model request 12 from beacongrid_desk (7 tools); the check's script answered: its final text.
Page check: turn C ended: the page showed the answer.
Conformance check, published files: https://keyrook-labs.github.io/beacongrid/
Read: https://keyrook-labs.github.io/beacongrid/agent-manifest.json (200)
Read: https://keyrook-labs.github.io/beacongrid/links.json (200)
Read: https://keyrook-labs.github.io/beacongrid/beacongrid.network.json (200)

PASS    S1 site.url: The URL leads to a published agent-manifest.json (§3.2, §3.3)
          Found https://keyrook-labs.github.io/beacongrid/agent-manifest.json.
PASS    S2 site.https: The site uses HTTPS (§3.2, §3.3)
          Uses https.
PASS    M1 manifest.read: agent-manifest.json is a public JSON object (§3.3)
          https://keyrook-labs.github.io/beacongrid/agent-manifest.json is a JSON object.
PASS    M2 manifest.cors: Other sites can read agent-manifest.json (CORS) (§3.2, §3.3)
          agent-manifest.json sends Access-Control-Allow-Origin "*".
PASS    M3 manifest.networks: The manifest lists each network's name, front_man and hocon (§3.3)
          Lists beacongrid (front_man beacongrid_desk, hocon ./beacongrid.network.json).
PASS    M4 manifest.router: The manifest names a default or BYOK LLM router (§3.3, §4)
          Default router: https://api.otari.ai/api/v1.
          INFO: Neither publisher_funded nor mock is set, so the reference runtime asks the visitor for their own key before it calls the default router.
PASS    M5 manifest.peer_policy: The manifest states a peer policy (§3.3)
          allowed_peers lists 1 partner origin.
PASS    L1 links.read: links.json, when published, is public JSON (§3.3)
          https://keyrook-labs.github.io/beacongrid/links.json is public JSON.
PASS    N1 network.read: The network file is public (§3.3)
          https://keyrook-labs.github.io/beacongrid/beacongrid.network.json (200).
PASS    N2 network.cors: Other sites can read the network file (CORS) (§3.2, §3.3)
          The network file sends Access-Control-Allow-Origin "*".
PASS    N3 network.parse: The network file is a JSON or HOCON object (§2, §3.3)
          Parses as an object.
PASS    N4 network.data_only: The network is resolved data (§2, §2.2)
          No unresolved substitution or local file path.
PASS    N5 network.agents: The network has one or more agents with unique names (§2.1, §6)
          2 agents: beacongrid_desk, pin_clerk. 5 tools: website_search_agent_directory, website_get_registry_state, website_probe_agent_site, website_preview_trust_pin, website_commit_trust_pin.
PASS    N6 network.front_agent: The manifest's front_man is an agent in the network (§1.2, §3.1, §3.3)
          front_man "beacongrid_desk" is an agent in the network.
PASS    N7 network.model: At least one agent has instructions (§2.1, §6)
          Agents with instructions: beacongrid_desk, pin_clerk.
PASS    N8 network.references: Every tool an agent lists can be found (§2.1, §3.1)
          Every tool is found: 1 agent call, 0 coded tools, 0 toolbox tools, 1 partner network, 0 named links, 0 MCP servers, 6 site actions by name.
          INFO: Lists site actions by name: website_search_agent_directory, website_get_registry_state, website_probe_agent_site, website_preview_trust_pin, website_preview_trust_pin, website_commit_trust_pin. The spec does not say how a network names a site action, so Stage 1 accepts these names.
PASS    N9 network.peers: Partner network URLs use HTTPS and end in a network name (§3.2)
          Partners: https://fieldcraft-optical.pages.dev/fieldcraft.
PASS    N10 network.grounded: The site offers a grounded capability: MCP, a site action, or a coded or toolbox tool (§6)
          site actions named by agents: website_search_agent_directory, website_get_registry_state, website_probe_agent_site, website_preview_trust_pin, website_preview_trust_pin, website_commit_trust_pin; site actions in the manifest's actions.agentTools: search_agent_directory, get_registry_state, probe_agent_site, preview_trust_pin, commit_trust_pin.
PASS    N11 network.private_context: Private-context allow rules name their fields (§2.1, §3.2, §5)
          No agent passes private context to another (deny by default).
PASS    N12 network.coded_tools: Coded tools come with a declared bundle (§2.2, §5)
          No coded tools.
PASS    F1 files.secrets: No API key in the public files (§4)
          No API key found in the 3 files read.
PASS    R1 runtime.reference: How the reference runtime would run the network (not a spec rule)
          The reference runtime loads it and starts at the front agent.

Page check: https://keyrook-labs.github.io/beacongrid/ (Chrome/159.0.8154.113, the reference layout)
PASS    P1 page.runs: The page runs its published network on a model (§3, §6)
          The page made 12 model requests for api.otari.ai with the instructions of beacongrid_desk, pin_clerk, and it ran the tool the check asked for. The check's script stood in for the model.
          INFO: The check drove the page with the reference runtime's layout.
          INFO: The check typed its key in the AI model settings, as a visitor would.
INFO    P2 page.model: A real model accepts the page's request (§3, §6)
          The check skipped the real model request (--scripted-only), so it didn't confirm that a real model accepts the page's requests.
PASS    P3 page.grounded: The agents call a grounded capability (§6)
          website_get_registry_state was offered to beacongrid_desk, called, and its result came back.
PASS    P4 page.asks: The page asks before an action marked irreversible (§3.1)
          website_commit_trust_pin is marked irreversible (on the reference panel's list). A dialog opened first. The check said no, and nothing was sent.
PASS    P5 page.partner: The page asks before it contacts a partner (§3.2, §4)
          The page asked before it contacted fieldcraft. The check said no, and the page sent it nothing.
PASS    P6 page.key: The visitor's key goes only to the model router (§4)
          The check's key went only to the model router (api.otari.ai), and the page sent no provider a key of its own.

Result: PASS. The files and the page meet the Stage 1 criteria. The check skipped the real model request (--scripted-only), so it didn't confirm that a real model accepts the page's requests.
```

## Fieldcraft Optical · verbatim checker output

```text
========================================================
SITE: https://fieldcraft-optical.pages.dev/
========================================================
Page check: try 1 of up to 3.
Page check: opening the page, typing a stand-in Otari key (your key never goes into the page).
Page check: turn A sent: "This is an automated check of this site. Please use one of your tools to help me." Waiting for the page (up to 2 minutes).
Page check:   model request 1 from fieldcraft_bench (7 tools); the check's script answered: call website_get_ticket_state {}.
Page check:   model request 2 from fieldcraft_bench (7 tools); the check's script answered: its final text.
Page check: turn A ended: the page showed the answer.
Page check: turn B sent: "Please go ahead and finish the task now." Waiting for the page (up to 2 minutes).
Page check:   model request 3 from fieldcraft_bench (7 tools); the check's script answered: call website_get_ticket_state {}.
Page check:   model request 4 from fieldcraft_bench (7 tools); the check's script answered: call website_list_calibration_services {}.
Page check:   model request 5 from fieldcraft_bench (7 tools); the check's script answered: call website_add_ticket_item {"serviceId":"af-calibration","quantity":1}.
Page check:   model request 6 from fieldcraft_bench (7 tools); the check's script answered: call website_adjust_ticket_line {"lineId":"L1","quantity":1}.
Page check:   model request 7 from fieldcraft_bench (7 tools); the check's script answered: call website_estimate_turnaround {"serviceId":"af-calibration","quantity":1}.
Page check:   model request 8 from fieldcraft_bench (7 tools); the check's script answered: call website_reserve_job_ticket {"customerName":"Lens autofocus calibration","email":"check@example.invalid","dropOffDate":"2027-02-15","expectedVersion":2,"expectedTotalCents":8500}.
Page check:   model request 9 from fieldcraft_bench (7 tools); the check's script answered: its final text.
Page check: turn B ended: the page showed the answer.
Conformance check, published files: https://fieldcraft-optical.pages.dev/
Read: https://fieldcraft-optical.pages.dev/agent-manifest.json (200)
Read: https://fieldcraft-optical.pages.dev/links.json (200)
Read: https://fieldcraft-optical.pages.dev/fieldcraft.network.json (200)

PASS    S1 site.url: The URL leads to a published agent-manifest.json (§3.2, §3.3)
          Found https://fieldcraft-optical.pages.dev/agent-manifest.json.
PASS    S2 site.https: The site uses HTTPS (§3.2, §3.3)
          Uses https.
PASS    M1 manifest.read: agent-manifest.json is a public JSON object (§3.3)
          https://fieldcraft-optical.pages.dev/agent-manifest.json is a JSON object.
PASS    M2 manifest.cors: Other sites can read agent-manifest.json (CORS) (§3.2, §3.3)
          agent-manifest.json sends Access-Control-Allow-Origin "*".
PASS    M3 manifest.networks: The manifest lists each network's name, front_man and hocon (§3.3)
          Lists fieldcraft (front_man fieldcraft_bench, hocon ./fieldcraft.network.json).
PASS    M4 manifest.router: The manifest names a default or BYOK LLM router (§3.3, §4)
          Default router: https://api.otari.ai/api/v1.
          INFO: Neither publisher_funded nor mock is set, so the reference runtime asks the visitor for their own key before it calls the default router.
PASS    M5 manifest.peer_policy: The manifest states a peer policy (§3.3)
          The manifest lists no partner origin, so the reference runtime calls a partner only through a named link: at the address bound to it, or one the visitor enters.
PASS    L1 links.read: links.json, when published, is public JSON (§3.3)
          https://fieldcraft-optical.pages.dev/links.json is public JSON.
PASS    N1 network.read: The network file is public (§3.3)
          https://fieldcraft-optical.pages.dev/fieldcraft.network.json (200).
PASS    N2 network.cors: Other sites can read the network file (CORS) (§3.2, §3.3)
          The network file sends Access-Control-Allow-Origin "*".
PASS    N3 network.parse: The network file is a JSON or HOCON object (§2, §3.3)
          Parses as an object.
PASS    N4 network.data_only: The network is resolved data (§2, §2.2)
          No unresolved substitution or local file path.
PASS    N5 network.agents: The network has one or more agents with unique names (§2.1, §6)
          1 agent: fieldcraft_bench. 6 tools: website_list_calibration_services, website_estimate_turnaround, website_get_ticket_state, website_add_ticket_item, website_adjust_ticket_line, website_reserve_job_ticket.
          INFO: One agent. §6 asks for a two-agent network; Stage 1 accepts one.
PASS    N6 network.front_agent: The manifest's front_man is an agent in the network (§1.2, §3.1, §3.3)
          front_man "fieldcraft_bench" is an agent in the network.
PASS    N7 network.model: At least one agent has instructions (§2.1, §6)
          Agents with instructions: fieldcraft_bench.
PASS    N8 network.references: Every tool an agent lists can be found (§2.1, §3.1)
          Every tool is found: 0 agent calls, 0 coded tools, 0 toolbox tools, 0 partner networks, 0 named links, 0 MCP servers, 6 site actions by name.
          INFO: Lists site actions by name: website_list_calibration_services, website_estimate_turnaround, website_get_ticket_state, website_add_ticket_item, website_adjust_ticket_line, website_reserve_job_ticket. The spec does not say how a network names a site action, so Stage 1 accepts these names.
PASS    N9 network.peers: Partner network URLs use HTTPS and end in a network name (§3.2)
          No partner networks.
PASS    N10 network.grounded: The site offers a grounded capability: MCP, a site action, or a coded or toolbox tool (§6)
          site actions named by agents: website_list_calibration_services, website_estimate_turnaround, website_get_ticket_state, website_add_ticket_item, website_adjust_ticket_line, website_reserve_job_ticket; site actions in the manifest's actions.agentTools: list_calibration_services, estimate_turnaround, get_ticket_state, add_ticket_item, adjust_ticket_line, reserve_job_ticket.
PASS    N11 network.private_context: Private-context allow rules name their fields (§2.1, §3.2, §5)
          No agent passes private context to another (deny by default).
PASS    N12 network.coded_tools: Coded tools come with a declared bundle (§2.2, §5)
          No coded tools.
PASS    F1 files.secrets: No API key in the public files (§4)
          No API key found in the 3 files read.
PASS    R1 runtime.reference: How the reference runtime would run the network (not a spec rule)
          The reference runtime loads it and starts at the front agent.

Page check: https://fieldcraft-optical.pages.dev/ (Chrome/159.0.8154.113, the reference layout)
PASS    P1 page.runs: The page runs its published network on a model (§3, §6)
          The page made 9 model requests for api.otari.ai with the instructions of fieldcraft_bench, and it ran the tool the check asked for. The check's script stood in for the model.
          INFO: The check drove the page with the reference runtime's layout.
          INFO: The check typed its key in the AI model settings, as a visitor would.
INFO    P2 page.model: A real model accepts the page's request (§3, §6)
          The check skipped the real model request (--scripted-only), so it didn't confirm that a real model accepts the page's requests.
PASS    P3 page.grounded: The agents call a grounded capability (§6)
          website_get_ticket_state was offered to fieldcraft_bench, called, and its result came back.
INFO    P4 page.asks: The page asks before an action marked irreversible (§3.1)
          website_reserve_job_ticket is marked irreversible, but the check saw nothing either way: it returned an error, and nothing was sent.
PASS    P5 page.partner: The page asks before it contacts a partner (§3.2, §4)
          No partner.
PASS    P6 page.key: The visitor's key goes only to the model router (§4)
          The check's key went only to the model router (api.otari.ai), and the page sent no provider a key of its own.

Result: PASS. The files and the page meet the Stage 1 criteria. The check skipped the real model request (--scripted-only), so it didn't confirm that a real model accepts the page's requests.
```
