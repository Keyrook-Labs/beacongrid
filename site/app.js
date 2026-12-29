// BeaconGrid's page script. It creates the one page object (App.page) that the page's own
// buttons and the assistant's site actions both call, then mounts the page UI in a browser.
// In Node (the tests) it creates the same object without touching any DOM.
import { TrustRegistry } from "./registry-core.js";

/**
 * The page object: one method per site action, each returning plain JSON. Refusals come
 * back as {ok: false, reason, field}; nothing here throws on bad input.
 */
export class BeaconPage {
  constructor(registry) {
    this.registry = registry;
  }

  getState() {
    return this.registry.getState();
  }

  search_agent_directory(args = {}) {
    return this.registry.search(args);
  }

  get_registry_state() {
    return this.registry.getState();
  }

  // options: probeSite options for one call, such as the agent gate's approve.
  probe_agent_site(args = {}, options) {
    return this.registry.probe(args, options);
  }

  preview_trust_pin(args = {}, options) {
    return this.registry.preview(args, options);
  }

  commit_trust_pin(args = {}, options) {
    return this.registry.commit(args, options);
  }
}

export class App {
  static registry = new TrustRegistry({ href: globalThis.location?.href });

  static page = new BeaconPage(App.registry);
}

if (typeof document !== "undefined") {
  const { BeaconUI } = await import("./page-ui.js");
  BeaconUI.start(App);
}
