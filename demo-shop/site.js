// Mounts the assistant inside the Fieldcraft Optical page (from the skill's templates/site.js).
// Load it with <script type="module" src="site.js"></script>.
//
// The confirmation dialog for reserve_job_ticket comes from agentify-dom's confirmHook: it
// runs the action's own read-only check first (version, total, name, email, drop-off),
// opens no dialog when the site would refuse, and otherwise shows the details from
// fieldcraft-agent.js in shop.js's dialog. Other actions, such as a partner site's, get the
// runtime's own dialog.
import { App } from "./shop.js";

export class AssistantMount {
  /**
   * The first chat message once the visitor has a key.
   */
  static GREETING = "I can price any bench service, tell you when it would be ready, and build and reserve your job ticket. Nothing is charged online.";

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      const runtimeReview = booted.engine.onActionConfirm;
      const review = App.agent.confirmHook(runtimeReview);
      booted.engine.onActionConfirm = async (items) => {
        // A chat form that bundles the reservation with other actions would skip its
        // check and its dialog, so nothing runs.
        if (items.length > 1 && items.some((item) => item.action === "reserve_job_ticket" && item.origin === location.origin)) {
          throw new Error("Nothing ran. Reserving the bench slot needs its own confirmation, so ask the assistant to do that on its own.");
        }
        const confirmed = await review(items);
        AssistantMount.keepFocusInChat();
        return confirmed;
      };
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey
        ? "Assistant needs your AI provider key. Add it in AI model settings below."
        : "Assistant connected to this page.";
      if (!needsKey) {
        const first = document.querySelector("#ns-msgs .ns-msg.bot");
        if (first) first.textContent = AssistantMount.GREETING;
      }
      return booted.engine;
    } catch (error) {
      status.textContent = "The assistant could not load. You can still use the page directly.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Show the runtime's consent card, name it for screen readers and focus its title.
   *
   * :param info: What the card shows.
   * :return: "allow", "always" or "decline".
   */
  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (title) {
      card.setAttribute("role", "group");
      card.setAttribute("aria-label", title.textContent);
      const active = document.activeElement;
      if (!active || active === document.body || active.closest("#agent-app")) {
        title.tabIndex = -1;
        title.focus();
      }
    }
    const decision = await answer;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
