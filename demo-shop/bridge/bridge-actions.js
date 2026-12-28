// The reads Fieldcraft Optical shares with every other agent website, through its action
// bridge. The build names this file in bridge/agent-manifest.json. The bridge loads it in a
// hidden frame on this site's origin, which has no page, so it uses the site's business
// module (fieldcraft-core.js) with a fresh state and reads the page's facts from its HTML.
//
// Both reads return only what the public page shows (prices, bench days, hours, address),
// so they use callerOrigins ["*"]. The ticket and the reservation stay on this site's page:
// agentify-dom refuses to share anything but a read with "*".
import { createDomAgent, readPageFacts } from "../lib/agentify-dom.js";
import { publicReadSpecs } from "../fieldcraft-core.js";
import { trustedHtml } from "../runtime/trusted-types.js";

/**
 * Shares Fieldcraft's two public reads with partner sites.
 */
class BridgeActions {
  static EVERY_SITE = ["*"];

  static PAGE = new URL("../index.html", import.meta.url).href;

  /**
   * Register the shared reads with the bridge's registry.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    const agent = createDomAgent({ actions: publicReadSpecs(BridgeActions.pageFacts) });
    for (const definition of agent.definitions({ availability: "bridge", callerOrigins: BridgeActions.EVERY_SITE })) {
      actions.register(definition);
    }
  }

  /**
   * Read the facts that only the page's HTML holds: hours, address, queue and policies.
   *
   * :return: A promise of the facts, keyed by their data-oaw-state names, or a note
   *   saying why they could not be read.
   */
  static async pageFacts() {
    try {
      return readPageFacts(await BridgeActions.readPage(BridgeActions.PAGE));
    } catch (error) {
      // The prices and rules above still come from the site's own module.
      return { unavailable: `The page's facts could not be read: ${error.message}` };
    }
  }

  /**
   * Fetch the site's page and parse it, so its facts can be read as on the page.
   *
   * :param url: The page's address.
   * :return: A promise of the parsed document.
   * :raises Error: When there is no DOMParser, or the page cannot be read.
   */
  static async readPage(url) {
    // Check first: Node has fetch but no DOMParser, so a test never sends a real request.
    if (typeof DOMParser === "undefined") {
      throw new Error("Reading the site's page needs a browser.");
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The site's page answered ${response.status}.`);
    }
    const page = new DOMParser().parseFromString(trustedHtml(await response.text()), "text/html");
    const base = page.createElement("base");
    base.href = url;
    page.head.prepend(base);
    return page;
  }
}

export const registerActions = BridgeActions.registerActions;
