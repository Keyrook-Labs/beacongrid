// The reads BeaconGrid shares with every other agent website, through its action bridge.
// The build names this file in bridge/agent-manifest.json. The bridge loads it in a hidden
// frame on BeaconGrid's origin, which has no page: it uses a fresh registry over the same
// directory data, and no Trusted Peers Ledger, which belongs to each visitor.
//
// Both reads return only what BeaconGrid's public page shows (the directory and its
// counts). shared-reads.js declares them with availability "bridge" and callerOrigins
// ["*"], so any agentic website can ask BeaconGrid to find peers, and this file registers
// them as declared. Probes and pins stay on this site's own page, local-only. Listing text
// is written by other sites, so it passes the injection firewall on the way out.
import { guardResult } from "../injection-guard.js";
import { TrustRegistry } from "../registry-core.js";
import { SHARED_READS, SHARED_SPECS } from "../shared-reads.js";

class BridgeActions {
  /**
   * Register the shared reads with the bridge's registry.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    const registry = new TrustRegistry({ ledger: null, href: new URL("../", import.meta.url).href });
    const run = {
      search_agent_directory: (args) => guardResult(registry.search(args)).result,
      get_registry_state: () => guardResult(registry.getState()).result,
    };
    for (const name of SHARED_READS) {
      actions.register({ ...SHARED_SPECS[name], execute: run[name] });
    }
  }
}

export const registerActions = BridgeActions.registerActions;
