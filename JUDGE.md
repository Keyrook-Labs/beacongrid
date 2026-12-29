# BeaconGrid v2.3.0 — Wave 14 Judge Fast Path

**Live Two-Origin HTTPS Demo (0 API key required for every proof below):**
- **BeaconGrid (`github.io`):** https://keyrook-labs.github.io/beacongrid/
- **Fieldcraft Optical Peer (`pages.dev`):** https://fieldcraft-optical.pages.dev/
- **Official Stage 1 conformance.** BeaconGrid passed all 27 scored checks. Both sites had **0 FAIL, 0 WARN**. [Cognizant checker transcripts](CONFORMANCE.md)

| Step | Link / Action | What You Verify |
| --- | --- | --- |
| **1** | [1-Byte Receipt Tamper Drill](https://keyrook-labs.github.io/beacongrid/?tab=ledger&drill=tamper) | Starts with a signed receipt, then shows the exact byte change and **TAMPER DETECTED · ECDSA P-256 SIGNATURE INVALID**. Works with an empty ledger. **Restore Clean Chain** returns to the stored ledger. |
| **2** | [Verify 3-Origin Suite](https://keyrook-labs.github.io/beacongrid/?suite=3origin) | Probes **BeaconGrid** (`github.io`), **Fieldcraft Optical** (`pages.dev`), and **HarborQuote** (`pages.dev`) in parallel: **100/100 Attested** with ECDSA P-256 publisher signatures and live read-only `postMessage` wire traces. |
| **3** | [One-Click Prompt-Injection Firewall Drill](https://keyrook-labs.github.io/beacongrid/?probe=https://fieldcraft-optical.pages.dev/&drill=injection) | Poisons a copy of Fieldcraft Optical with zero-width/bidi/tag Unicode, Cyrillic homoglyph `cоmmit_trust_pin`, and 3 hostile directives: **`INJECTION BLOCKED · 0 unauthorized calls · 0 keys exposed`**. |
| **4** | Click **Pin with signed receipt…** → **Simulate Key-Swap Attack** | Pins Fieldcraft's publisher key in the hash-chained TOFU ledger, then signs the same files with a rogue ECDSA P-256 key: **`KEY MISMATCH CAUGHT`** blocks silent re-pinning. |
| **5** | Open **Directory** tab (410 sites) or **Verifier** tab (`Try: Patok / Agent Customs / Agent Atlas`) | Live cross-origin probing and prompt-injection surface scanning of ANY real Open Agentic Website on the web. |
| **6** | Open **`agentify-dom`** tab (`14.9 KB`, zero dependencies) | Test live actions, refusal guards, and export a ready-to-deploy `.zip` that passes `build_network.mjs` with 0 errors and 0 warnings. |
