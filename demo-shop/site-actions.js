// Registers Fieldcraft Optical's actions with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// The page object comes from shop.js, imported by the URL index.html loads it from, so the
// assistant and the page's own forms share one state. agentify-dom writes each runtime
// definition (name, description, effect, inputSchema, execute) from the specs in
// fieldcraft-agent.js, including expectedVersion and expectedTotalCents on the
// irreversible reserve_job_ticket.
import { App } from "./shop.js";

/**
 * Register every page action, all local-only, as the runtime expects for website_* tools.
 *
 * :param actions: The runtime registry facade with a register(definition) method.
 */
export function registerActions(actions) {
  App.agent.registerActions(actions);
}
