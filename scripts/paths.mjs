// Shared paths for the build, test and serve scripts.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// The official cognizant-ai-labs/agentic-web skill kit (vendored in vendor/agentify-website, override via AGENTIC_WEB_REF).
export const REF = process.env.AGENTIC_WEB_REF || null;
export const SKILL = REF ? path.join(REF, "skills", "agentify-website") : path.join(ROOT, "vendor", "agentify-website");
export const BUILDER = path.join(SKILL, "scripts", "build_network.mjs");
export const REF_RUNTIME = path.join(SKILL, "runtime");
export const HAS_REF = existsSync(BUILDER);

/** Where the published build lives: BeaconGrid on GitHub Pages, Fieldcraft on its own origin. */
export const HOSTED = Object.freeze({ pages: "https://keyrook-labs.github.io/beacongrid/", partner: "https://fieldcraft-optical.pages.dev/" });

/** BeaconGrid's partner-config.js for a Fieldcraft Optical on its own origin. */
export const partnerConfigModule = (base) => `// Fieldcraft Optical's own origin, written by the build or the dev server.\nexport const PARTNER_BASE = ${JSON.stringify(base)};\n`;

export const LIB_SRC = path.join(ROOT, "packages", "agentify-dom", "src", "agentify-dom.js");
export const LIB_DIST = path.join(ROOT, "packages", "agentify-dom", "agentify-dom.js");

// The two sites, their network names and the files their publisher attestation covers.
export const SITES = [
  {
    dir: path.join(ROOT, "site"),
    hocon: "beacongrid.hocon",
    network: "beacongrid",
    publisher: { name: "BeaconGrid (Keyrook Labs)", contact: "https://github.com/Keyrook-Labs/beacongrid" },
    origins: ["http://127.0.0.1:8082", "http://localhost:8082"],
  },
  {
    dir: path.join(ROOT, "demo-shop"),
    hocon: "fieldcraft.hocon",
    network: "fieldcraft",
    publisher: { name: "Fieldcraft Optical", contact: "bench@fieldcraft-optical.example" },
    origins: ["http://localhost:8083", "http://127.0.0.1:8083"],
    // Deployed on its own host, so a rebuild keeps its attestation while the signed facts hold.
    keepCurrentAttestation: true,
  },
];

// Files each attestation signs, relative to the site folder.
export const ATTESTED = (site) => [
  "agent-manifest.json",
  `${site.network}.network.json`,
  "links.json",
  "agent-mcp.json",
  ".well-known/agent-card.json",
  ".well-known/agentfacts.json",
  "bridge/agent-manifest.json",
  "bridge/bridge-actions.js",
  "site-actions.js",
];
