// BeaconGrid's action definitions: name, description, effect and input schema. The page's
// site-actions.js and the bridge's bridge-actions.js both build from these, so a partner
// site gets the same schema and the same rules as this page's own assistant.
import { CATEGORIES, SNAPSHOT_TIERS } from "./registry-core.js";

const URL_FIELD = { type: "string", minLength: 1, maxLength: 300, description: "The site's address: its home page, agent-manifest.json, a .network.json file or its network URL." };

export const SPECS = {
  search_agent_directory: {
    name: "search_agent_directory",
    effect: "read",
    description: "Search BeaconGrid's directory of Open Agentic Websites (the official list plus local peers) by words, a declared action name, category, snapshot tier, or whether other sites can call its actions. Returns up to `limit` matches with network URLs, declared actions and snapshot status. Changes nothing. Snapshot facts are dated; use website_probe_agent_site for a live check.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", maxLength: 120, description: "Words that must all appear in the name, description or actions, such as \"calibration\" or \"deadline\". Optional." },
        capability: { type: "string", maxLength: 60, description: "Part of a declared action name, such as \"estimate\" or \"search\". Optional." },
        category: { type: "string", enum: CATEGORIES, description: "Only this category. Optional." },
        tier: { type: "string", enum: SNAPSHOT_TIERS, description: "Only this snapshot status: reachable (manifest read with CORS), cors-missing, unreachable, invalid, or local-peer. Optional." },
        callableByPeers: { type: "boolean", description: "True for sites whose action bridge shares actions with other sites. Optional." },
        limit: { type: "integer", minimum: 1, maximum: 25, description: "How many results to return, 1 to 25. Default 10." },
      },
    },
  },
  get_registry_state: {
    name: "get_registry_state",
    effect: "read",
    description: "Read BeaconGrid's state: directory counts by category and snapshot status, the snapshot date, the visitor's trusted pins with their manifest digests, the ledger version, recent live probes, and the Fieldcraft Optical partner's page link. Changes nothing. Call it before answering about pins or the directory, and again in each turn that needs it.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
  },
  probe_agent_site: {
    name: "probe_agent_site",
    effect: "read",
    description: "Check one site live from the visitor's browser: read its agent-manifest.json, network, links.json, discovery files and attestation.json, ask its action bridge what it shares with this origin, verify any ECDSA P-256 publisher signature, and score its Trust Passport (0-100) with the SHA-256 of its manifest. With source \"snapshot\", return the dated directory facts instead, with no network call. Changes nothing on the page.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["url"],
      properties: {
        url: URL_FIELD,
        source: { type: "string", enum: ["live", "snapshot"], description: "live (default) probes the site now; snapshot returns the directory's dated facts." },
      },
    },
  },
  preview_trust_pin: {
    name: "preview_trust_pin",
    effect: "read",
    description: "The check before a pin. Probes the site live and returns what a pin would bind: base, manifestSha256, trust score and tier, and the ledger version; or ok false with the reasons it cannot be pinned (unreachable, tampered attestation, a write shared with every site, a credential in a public file, a score under 40, or already pinned at this digest). Changes nothing.",
    inputSchema: { type: "object", additionalProperties: false, required: ["url"], properties: { url: URL_FIELD } },
  },
  commit_trust_pin: {
    name: "commit_trust_pin",
    effect: "irreversible",
    description: "Pin a site in this visitor's Trusted Peers Ledger: sign a browser-local ECDSA P-256 receipt binding the site to its manifest SHA-256. In the turn you call it, first call website_preview_trust_pin with the same url and wait for its result: pass its version and manifestSha256, since results from earlier turns are not kept. It runs the check again and refuses a stale version or a changed manifest. The browser asks the visitor to confirm.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["url", "expectedVersion", "expectedManifestSha256"],
      properties: {
        url: URL_FIELD,
        expectedVersion: { type: "integer", minimum: 0, description: "version from website_preview_trust_pin in this turn." },
        expectedManifestSha256: { type: "string", minLength: 64, maxLength: 64, description: "manifestSha256 from website_preview_trust_pin in this turn." },
      },
    },
  },
};

/** The order the manifest lists them in actions.agentTools. */
export const AGENT_TOOLS = Object.keys(SPECS);

/** The reads BeaconGrid shares with every site through its bridge. */
export const SHARED_READS = ["search_agent_directory", "get_registry_state"];
