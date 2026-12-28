// Shared paths for the build, test and serve scripts.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// The official cognizant-ai-labs/agentic-web checkout. Override with AGENTIC_WEB_REF.
export const REF = process.env.AGENTIC_WEB_REF
  || "/Users/ngominhphuong/.gemini/antigravity/brain/118c7ff9-b46f-4f8b-87b4-2dffb511b57c/scratch/agentic-web-ref";
export const SKILL = path.join(REF, "skills", "agentify-website");
export const BUILDER = path.join(SKILL, "scripts", "build_network.mjs");
export const REF_RUNTIME = path.join(SKILL, "runtime");
export const HAS_REF = existsSync(BUILDER);

export const LIB_SRC = path.join(ROOT, "packages", "agentify-dom", "src", "agentify-dom.js");
export const LIB_DIST = path.join(ROOT, "packages", "agentify-dom", "agentify-dom.js");

// The two sites, their network names and the files their publisher attestation covers.
export const SITES = [
  {
    dir: path.join(ROOT, "site"),
    hocon: "beacongrid.hocon",
    network: "beacongrid",
    publisher: { name: "BeaconGrid", contact: "https://github.com/cognizant-ai-labs/agentic-web" },
    origins: ["http://127.0.0.1:8082", "http://localhost:8082"],
  },
  {
    dir: path.join(ROOT, "demo-shop"),
    hocon: "fieldcraft.hocon",
    network: "fieldcraft",
    publisher: { name: "Fieldcraft Optical", contact: "bench@fieldcraft-optical.example" },
    origins: ["http://localhost:8083", "http://127.0.0.1:8083"],
  },
];

// Files each attestation signs, relative to the site folder.
export const ATTESTED = (site) => [
  "agent-manifest.json",
  `${site.network}.network.json`,
  "links.json",
  "agent-mcp.json",
  "bridge/agent-manifest.json",
  "bridge/bridge-actions.js",
  "site-actions.js",
];
