// The reads BeaconGrid shares with every other agent website, through its action bridge.
// The build names this file in bridge/agent-manifest.json. The bridge loads it in a hidden
// frame on BeaconGrid's origin, which has no page: it uses a fresh registry over the same
// directory data, and no Trusted Peers Ledger, which belongs to each visitor.
//
// Both reads return only what BeaconGrid's public page shows (the directory and its
// counts), so they use callerOrigins ["*"]: any agentic website can ask BeaconGrid to find
// peers. Probes and pins stay on this site's own page.
import { TrustRegistry } from "../registry-core.js";
import { SHARED_READS, SPECS } from "../action-specs.js";

class BridgeActions {
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads with the bridge's registry.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    const registry = new TrustRegistry({ ledger: null, href: new URL("../", import.meta.url).href });
    const run = {
      search_agent_directory: (args) => registry.search(args),
      get_registry_state: () => registry.getState(),
    };
    for (const name of SHARED_READS) {
      actions.register({ ...SPECS[name], availability: "bridge", callerOrigins: BridgeActions.EVERY_SITE, execute: run[name] });
    }
  }
}

export const registerActions = BridgeActions.registerActions;
