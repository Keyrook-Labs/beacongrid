# BeaconGrid v2.9.0 — Judge Fast Path

**Live Two-Origin HTTPS Demo (0 API key required for every proof below):**
- **BeaconGrid (`github.io`):** https://keyrook-labs.github.io/beacongrid/
- **Fieldcraft Optical Peer (`pages.dev`):** https://fieldcraft-optical.pages.dev/
- **Official Cognizant Directory:** Merged in [`cognizant-ai-labs/agentic-web` PR #481](https://github.com/cognizant-ai-labs/agentic-web/pull/481) (`f1d4af9`).
- **Official Stage 1 conformance.** BeaconGrid passed all 27 scored checks. Both sites had **0 FAIL, 0 WARN**. [Cognizant checker transcripts](CONFORMANCE.md)

| Step | Link / Action | What You Verify |
| --- | --- | --- |
| **1** | [1-Byte Receipt Tamper Drill](https://keyrook-labs.github.io/beacongrid/?tab=ledger&drill=tamper) → **Download Clean JSON** → **Verify JSON** | Flips one UTF-8 byte in memory (`TAMPER DETECTED · ECDSA P-256 SIGNATURE INVALID`), lets you download the real signed ECDSA P-256 receipt JSON, edit 1 byte locally, and drop it back into **Verify JSON** for independent offline Web Crypto verification. |
| **2** | [Verify 3-Origin Suite](https://keyrook-labs.github.io/beacongrid/?suite=3origin) | Probes **BeaconGrid** (`github.io`), **Fieldcraft Optical** (`pages.dev`), and **HarborQuote** (`pages.dev`) in parallel: **100/100 Attested** with ECDSA P-256 publisher signatures and live read-only `postMessage` wire traces. |
| **3** | [One-Click Prompt-Injection Firewall Drill](https://keyrook-labs.github.io/beacongrid/?probe=https://fieldcraft-optical.pages.dev/&drill=injection) | Poisons a copy of Fieldcraft Optical with zero-width/bidi/tag Unicode, Cyrillic homoglyph `cоmmit_trust_pin`, and 3 hostile directives: **`INJECTION BLOCKED · 0 unauthorized calls · 0 keys exposed`**. |
| **4** | Click **Pin with signed receipt…** → **Simulate Key-Swap Attack** | Pins Fieldcraft's publisher key in the hash-chained TOFU ledger, then signs the same files with a rogue ECDSA P-256 key: **`KEY MISMATCH CAUGHT`** blocks silent re-pinning. |
| **5** | Open **Directory** → hover **Issues**, click a legend filter, or select **Export Census (.md)** | The Observatory includes 485 official sites plus Fieldcraft Optical (486 total). The January 1, 2027 snapshot has 463 CORS-reachable official sites (464 including Fieldcraft), 393 bridge declared, 424 closed policy, and 22 issues (1 No CORS, 9 blocked, 12 invalid JSON). All 10 Compare presets (including LandedDesk #514) and the Markdown census are available from the same directory. |
| **6** | On any Verifier Trust Passport, click **Verify Partner Mesh** → **Copy Mesh (.md)** / **Export SVG** | Runs live cross-origin reachability, reciprocity (`Mutual` vs least-privilege `Provider (closed)`), ECDSA P-256 attestation (9 files including live `.well-known/agent-card.json` A2A & `.well-known/agentfacts.json` NANDA discovery + broken `manifest.nanda` link detection), rendering an inline **Partner Mesh Topology SVG** with 1-click Markdown & SVG export. |
| **7** | Open **agentify-dom** → **Embeddable Trust Passport** → **Copy Embed HTML** | Live Shadow DOM preview for Fieldcraft Optical or the last probed peer. Expand its trust details to see BYOK key hygiene and network graph checks. The two-line embed also verifies declared peer reachability and the ECDSA P-256 publisher signature. |
| **8** | Open **`agentify-dom`** tab (`14.9 KB`, zero dependencies) | Test live actions, refusal guards, and export a ready-to-deploy `.zip` that passes `build_network.mjs` with 0 errors and 0 warnings. |
