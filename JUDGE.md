# BeaconGrid v2.2.0 — 30-Second Judge Fast-Path

**Live Two-Origin HTTPS Demo (0 API key required for every proof below):**
- **BeaconGrid (`github.io`):** https://keyrook-labs.github.io/beacongrid/
- **Fieldcraft Optical Peer (`pages.dev`):** https://fieldcraft-optical.pages.dev/
- **Official Stage 1 Conformance (`conformance/check_site.mjs`):** Both sites pass with **0 FAIL, 0 WARN**.

| Step | Link / Action | What You Verify |
| --- | --- | --- |
| **1** | [Verify 3-Origin Suite](https://keyrook-labs.github.io/beacongrid/?suite=3origin) | Probes **BeaconGrid** (`github.io`), **Fieldcraft Optical** (`pages.dev`), and **HarborQuote** (`pages.dev`) in parallel: **100/100 Attested** with ECDSA P-256 publisher signatures and live read-only `postMessage` wire traces. |
| **2** | [One-Click Prompt-Injection Firewall Drill](https://keyrook-labs.github.io/beacongrid/?probe=https://fieldcraft-optical.pages.dev/&drill=injection) | Poisons a copy of Fieldcraft Optical with zero-width/bidi/tag Unicode, Cyrillic homoglyph `cоmmit_trust_pin`, and 3 hostile directives: **`INJECTION BLOCKED · 0 unauthorized calls · 0 keys exposed`**. |
| **3** | Click **Pin with signed receipt…** → **Simulate Key-Swap Attack** | Pins Fieldcraft's publisher key in the hash-chained TOFU ledger, then signs the same files with a rogue ECDSA P-256 key: **`KEY MISMATCH CAUGHT`** blocks silent re-pinning. |
| **4** | Open **Directory** tab (410 sites) or **Verifier** tab (`Try: Patok / Agent Customs / Agent Atlas`) | Live cross-origin probing and prompt-injection surface scanning of ANY real Open Agentic Website on the web. |
| **5** | Open **`agentify-dom`** tab (`14.9 KB`, zero dependencies) | Test live actions, refusal guards, and export a ready-to-deploy `.zip` that passes `build_network.mjs` with 0 errors and 0 warnings. |
