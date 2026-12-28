// Registers BeaconGrid's actions with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a method of the page object in app.js (App.page), the same method the
// page's own buttons call. Those methods refuse bad input with {ok: false, reason, field}
// and throw only on unexpected failures, which the runtime reports as "unknown".
import { App } from "./app.js";
import { AGENT_TOOLS, SPECS } from "./action-specs.js";

/**
 * Describes BeaconGrid's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime, all local-only.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const name of AGENT_TOOLS) {
      actions.register({ ...SPECS[name], availability: "local-only", callerOrigins: [], execute: SiteActions.executor(name) });
    }
  }

  /**
   * Make the execute function for one action.
   *
   * :param name: The action name, which is also the page object's method name.
   * :return: A function that calls App.page[name] with the validated arguments.
   */
  static executor(name) {
    return (args) => App.page[name](args);
  }
}

export const registerActions = SiteActions.registerActions;
