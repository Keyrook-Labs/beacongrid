// The boundary every Discovery agent tool call crosses (site-actions.js, and site.js's pin
// dialog). The page's own buttons do not come through here: a click is the visitor's own
// decision.
//
// 1. Arguments: the action's schema again, and nothing credential-like. A URL is the one way
//    a tool call could carry a secret out.
// 2. Consent before contact (MVP spec §5): the visitor approves each other origin before the
//    first request to it, and a decline sends it nothing. An approval lasts until the page
//    reloads. Agent probes follow no redirects, so an approved origin cannot forward them to
//    one the visitor never saw.
// 3. Results: injection-guard.js cuts and quotes hostile peer text before the model reads it.
import { SPECS } from "./action-specs.js";
import { redact } from "./audit-export.js";
import { guardResult } from "./injection-guard.js";
import { validateArgs } from "./lib/agentify-dom.js";
import { normalizeTarget } from "./verifier.js";

/** The actions that read another site. */
const CONTACTS = new Set(["probe_agent_site", "preview_trust_pin", "commit_trust_pin"]);

/** Why a call may not run at all, or null. */
export function refusal(name, args) {
  const bad = validateArgs(SPECS[name].inputSchema, args);
  if (bad) return { ok: false, field: bad.field || null, reason: bad.reason };
  if (Object.values(args).some((v) => typeof v === "string" && redact(v) !== v)) {
    return { ok: false, field: "url", reason: "Blocked by the firewall: an argument holds a credential-like value, and agent tools never send credentials." };
  }
  return null;
}

export class AgentGate {
  /**
   * :param options: {ask: async ({origin, url, requested, tool}) => true to allow}. With no
   *   ask, every other origin is refused.
   */
  constructor({ ask = null } = {}) {
    this.ask = ask;
    this.approved = new Set();
    this.tail = Promise.resolve();
  }

  /**
   * Whether the agent may send a request to request.url. It asks one question at a time,
   * remembers an allowed origin for this visit and a declined one for this call.
   */
  approve(request, pageOrigin, { ask = this.ask, declined = new Set() } = {}) {
    const turn = this.tail.then(async () => {
      const { origin } = new URL(request.url);
      if (origin === pageOrigin || this.approved.has(origin)) return true;
      if (declined.has(origin)) return false;
      const allowed = !!ask && (await ask({ ...request, origin })) === true;
      (allowed ? this.approved : declined).add(origin);
      return allowed;
    });
    this.tail = turn.catch(() => {});
    return turn;
  }

  /**
   * Run one site action for the model.
   *
   * :param page: App.page, or the drill's stand-in: the action methods and .registry.
   * :param options: {ask}: how to put the question, when not this.ask.
   * :return: The page method's result, through the firewall, or {ok: false, reason}.
   */
  async run(name, args, page, { ask = this.ask } = {}) {
    const refused = refusal(name, args);
    if (refused) return refused;
    const pageOrigin = page.registry.probeOptions.callerOrigin || globalThis.location?.origin;
    const declined = new Set();
    const approve = (url) => this.approve({ url, requested: args.url, tool: `website_${name}` }, pageOrigin, { ask, declined });
    if (CONTACTS.has(name) && args.source !== "snapshot") {
      const target = normalizeTarget(args.url);
      if (target.ok && !(await approve(new URL("agent-manifest.json", target.candidates[0]).href))) {
        const { origin } = new URL(target.candidates[0]);
        return { ok: false, field: "url", declined: true, reason: `The visitor did not allow contacting ${origin}, so nothing was sent to it.`, ...(name === "probe_agent_site" ? {} : { version: page.registry.version }) };
      }
    }
    return guardResult(await page[name](args, { approve })).result;
  }
}

/** This page's gate. site.js gives it the consent dialog. */
export const agentGate = new AgentGate();
