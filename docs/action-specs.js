// BeaconGrid's action definitions: name, description, effect and input schema. The page's
// site-actions.js builds from these. The two shared reads come from shared-reads.js, which
// the bridge's bridge-actions.js also uses, so a partner site gets the same schema and the
// same rules as this page's own assistant.
import { SHARED_READS, SHARED_SPECS } from "./shared-reads.js";

/** A shared read as this page registers it: the schema without the bridge's sharing policy. */
const pageSpec = ({ availability, callerOrigins, ...spec }) => spec;

const URL_FIELD = { type: "string", minLength: 1, maxLength: 300, description: "The site's address: its home page, agent-manifest.json, a .network.json file or its network URL." };

export const SPECS = {
  ...Object.fromEntries(SHARED_READS.map((name) => [name, pageSpec(SHARED_SPECS[name])])),
  probe_agent_site: {
    name: "probe_agent_site",
    effect: "read",
    description: "Check one site live from the visitor's browser: read its agent-manifest.json, network, links.json, discovery files and attestation.json, ask its action bridge what it shares with this origin, verify any ECDSA P-256 publisher signature, and score its Trust Passport (0-100) with the SHA-256 of its manifest. For a pinned site, keyContinuity says whether the pinned publisher key and manifest still match. With source \"snapshot\", return the dated directory facts instead, with no network call. Changes nothing on the page.",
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
    description: "The check before a pin. Probes the site live and returns what a pin would bind: base, manifestSha256, trust score and tier, and the ledger version; or ok false with the reasons it cannot be pinned (unreachable, tampered attestation, a write shared with every site, a credential in a public file, a score under 40, a publisher key that differs from or no longer proves the pinned one, or already pinned at this digest). Only the visitor can acknowledge a key change, on BeaconGrid's page. Changes nothing.",
    inputSchema: { type: "object", additionalProperties: false, required: ["url"], properties: { url: URL_FIELD } },
  },
  commit_trust_pin: {
    name: "commit_trust_pin",
    effect: "irreversible",
    description: "Pin a site in this visitor's Trusted Peers Ledger: sign a browser-local ECDSA P-256 receipt binding the site to its manifest SHA-256. In the turn you call it, first call website_preview_trust_pin with the same url and wait for its result: pass its version and manifestSha256, since results from earlier turns are not kept. It runs the check again and refuses a stale version, a changed manifest or a changed publisher key. The browser asks the visitor to confirm.",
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

export { SHARED_READS };
