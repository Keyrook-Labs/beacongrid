// The two public reads BeaconGrid shares with every agentic website through its action
// bridge, with their sharing policy declared next to their schemas: availability "bridge"
// and callerOrigins ["*"]. Both return only what BeaconGrid's public page already shows
// (the directory and its counts), so any site may ask BeaconGrid to find peers.
//
// bridge/bridge-actions.js registers these as they are. action-specs.js strips the policy
// for this page's own assistant, where every action is local-only. Probes and pins are not
// here: they stay on BeaconGrid's own page.
import { CATEGORIES, SNAPSHOT_TIERS } from "./registry-core.js";

const EVERY_SITE = ["*"];

export const SHARED_SPECS = {
  search_agent_directory: {
    name: "search_agent_directory",
    effect: "read",
    availability: "bridge",
    callerOrigins: EVERY_SITE,
    description: "Search BeaconGrid's directory of Open Agentic Websites (the official list plus BeaconGrid's own peers) by words, a declared action name, category, snapshot tier, or whether other sites can call its actions. Returns up to `limit` matches with network URLs, declared actions and snapshot status. Changes nothing. Snapshot facts are dated; BeaconGrid's own page probes a site live for a scored Trust Passport.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", maxLength: 120, description: "Words that must all appear in the name, description or actions, such as \"calibration\" or \"deadline\". Optional." },
        capability: { type: "string", maxLength: 60, description: "Part of a declared action name, such as \"estimate\" or \"search\". Optional." },
        category: { type: "string", enum: CATEGORIES, description: "Only this category. Optional." },
        tier: { type: "string", enum: SNAPSHOT_TIERS, description: "Only this snapshot status: reachable (manifest read with CORS), cors-missing, unreachable, invalid, or local-peer. Optional." },
        callableByPeers: { type: "boolean", description: "True for sites whose snapshot declares an action bridge. No bridge was called for the snapshot. Optional." },
        limit: { type: "integer", minimum: 1, maximum: 25, description: "How many results to return, 1 to 25. Default 10." },
      },
    },
  },
  get_registry_state: {
    name: "get_registry_state",
    effect: "read",
    availability: "bridge",
    callerOrigins: EVERY_SITE,
    description: "Read BeaconGrid's state: directory counts by category and snapshot status, the snapshot date, the visitor's trusted pins with their manifest digests, the ledger version, recent live probes, and the partners list with each site's name, page and networkUrl. Changes nothing. Call it before answering about pins or the directory, and again in each turn that needs it.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
  },
};

/** The reads BeaconGrid shares with every site through its bridge, in manifest order. */
export const SHARED_READS = Object.keys(SHARED_SPECS);
