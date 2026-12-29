// Mounts the assistant inside the BeaconGrid page (from the skill's templates/site.js).
// Load it with <script type="module" src="site.js"></script>.
import { agentGate } from "./agent-gate.js";
import { App } from "./app.js";

/**
 * Boots the browser runtime in the Discovery agent tab, gives commit_trust_pin its own
 * confirmation dialog, written for the visitor, after the action's read-only check, and
 * gives the agent gate the dialog that asks before the agent contacts another origin.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a key.
   */
  static GREETING = "I can find agentic websites by what they do, probe a site and explain its Trust Passport, pin sites you trust in this browser's ledger, and ask Fieldcraft Optical for a repair quote.";

  /**
   * The words of this page's dialog for each irreversible action.
   */
  static DIALOGS = {
    commit_trust_pin: {
      title: "Pin this site in your Trusted Peers Ledger?",
      sentence: "BeaconGrid will sign a receipt in this browser that binds the site to the manifest digest and publisher key below. It cannot be deleted; a later revocation is a new receipt.",
      confirm: "Sign and pin",
      decline: "Don't pin",
    },
  };

  static async start() {
    agentGate.ask = AssistantMount.askContact;
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.trackMessage(booted.engine);
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey
        ? "Assistant needs your AI provider key. Add it in AI model settings below, or use the guided walkthrough, which calls no model."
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
   * Ask the visitor to confirm actions. This page's commit_trust_pin gets this page's dialog
   * after its check; anything else, such as a partner site's action, gets the runtime's.
   *
   * :param items: The actions waiting for confirmation.
   * :return: True when the visitor confirms.
   * :raises Error: The site's reason when its check refuses, or when a chat form bundles
   *   the pin with other actions.
   */
  static async review(items) {
    const pageOrigin = new URL(document.URL).origin;
    if (items.length > 1 && items.some((item) => item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action))) {
      throw new Error(`Nothing ran. "${AssistantMount.DIALOGS.commit_trust_pin.confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
    }
    let confirmed;
    if (items.length === 1 && items[0].origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = await AssistantMount.dialogContent(items[0]);
      if (content.refusal) throw new Error(content.refusal);
      const { BeaconUI } = await import("./page-ui.js");
      confirmed = content.declined ? false : await BeaconUI.confirmDialog(content);
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * Work out the dialog for one action from its read-only check.
   *
   * :param item: The action waiting for confirmation.
   * :return: The dialog content, {declined: true} when the visitor did not allow contacting
   *   the site, or {refusal} when the site would refuse the call.
   */
  static async dialogContent(item) {
    const args = item.arguments;
    // Already inside the runtime's askVisitor, so the contact question is shown directly.
    const preview = await agentGate.run("preview_trust_pin", { url: args.url }, App.page, { ask: AssistantMount.contactDialog });
    if (preview.declined) return { declined: true };
    if (!preview.ok) return { refusal: preview.reason };
    if (preview.version !== args.expectedVersion) return { refusal: `The ledger changed: version ${preview.version}, not ${args.expectedVersion}. Run website_preview_trust_pin again.` };
    if (preview.manifestSha256 !== args.expectedManifestSha256) return { refusal: `The manifest changed: it is now sha256 ${preview.manifestSha256}. Run website_preview_trust_pin again.` };
    // Bind the exact publisher key shown in the confirmation dialog so a key swap between
    // confirmation and commit is refused even on a first-time pin.
    args.expectedPublisherKeyFingerprint = preview.publisherKeyFingerprint;
    const { BeaconUI } = await import("./page-ui.js");
    return { ...BeaconUI.pinDialogContent(preview, args, item.origin), ...AssistantMount.DIALOGS[item.action] };
  }

  /** Keep the running message's clock, so the time a visitor spends on this page's dialog is theirs. */
  static trackMessage(engine) {
    const makeCtx = engine._makeCtx?.bind(engine);
    if (!makeCtx) return;
    engine._makeCtx = (options) => {
      if (options?.composition) AssistantMount.composition = options.composition;
      return makeCtx(options);
    };
  }

  /** The agent gate's question, for a tool the model is running: one visitor dialog at a time. */
  static askContact(request) {
    const engine = AssistantMount.engine;
    const ask = () => AssistantMount.contactDialog(request);
    return engine?.askVisitor ? engine.askVisitor(ask, AssistantMount.composition) : ask();
  }

  static async contactDialog(request) {
    const { BeaconUI } = await import("./page-ui.js");
    const allowed = await BeaconUI.confirmDialog(BeaconUI.contactDialogContent(request));
    AssistantMount.keepFocusInChat();
    return allowed;
  }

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
