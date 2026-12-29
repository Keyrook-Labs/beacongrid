// The guided walkthrough: a deterministic, local sequence of the same site actions the
// Discovery agent calls. No model is involved. Each step shows its call and the real result.
import { localPeerBase } from "./registry-core.js";
import { redactDeep } from "./audit-export.js";
import { BeaconUI, h } from "./page-ui.js";

export class Walkthrough {
  static mount(App) {
    const peer = localPeerBase(location.href);
    const state = {};
    const steps = [
      {
        title: "Find peers whose actions other sites can call",
        call: () => ["website_search_agent_directory", { callableByPeers: true, category: "Trust & Safety", limit: 5 }],
        run: (args) => App.page.search_agent_directory(args),
      },
      {
        title: "Probe Fieldcraft Optical live",
        call: () => ["website_probe_agent_site", { url: peer }],
        run: (args) => App.page.probe_agent_site(args),
      },
      {
        title: "Ask Fieldcraft's bridge for a quote (the read a partner's agent runs)",
        call: () => ["bridge estimate_turnaround", { serviceId: "af-calibration", quantity: 1 }],
        run: async (args) => {
          const { result, trace } = await BeaconUI.tracedCall(new URL("bridge/action-bridge.html", peer).href, "estimate_turnaround", args);
          BeaconUI.noteCall(peer, "estimate_turnaround", result.ok);
          wire.replaceChildren(BeaconUI.wireView(trace, { open: true }));
          return redactDeep(result);
        },
      },
      {
        title: "Pre-check the pin",
        call: () => ["website_preview_trust_pin", { url: peer }],
        run: async (args) => {
          const result = await App.page.preview_trust_pin(args);
          state.preview = result;
          return result;
        },
      },
      {
        title: "Pin it (you confirm in a dialog)",
        call: () => ["website_commit_trust_pin", { url: peer, expectedVersion: state.preview?.version ?? null, expectedManifestSha256: state.preview?.manifestSha256 ?? null }],
        run: async (args) => {
          if (!state.preview?.ok) return { ok: false, reason: "Run the pre-check first; it must pass. " + (state.preview?.reason || "") };
          const confirmed = await BeaconUI.confirmDialog(BeaconUI.pinDialogContent(state.preview, args, location.origin));
          if (!confirmed) return { status: "cancelled", note: "You declined; nothing was pinned." };
          return App.page.commit_trust_pin(args);
        },
      },
      {
        title: "Read the registry state",
        call: () => ["website_get_registry_state", {}],
        run: () => App.page.get_registry_state(),
      },
    ];
    const out = document.querySelector("#walk-out");
    const wire = document.querySelector("#walk-wire");
    const list = document.querySelector("#walk-steps");
    list.replaceChildren(...steps.map((step, i) => {
      const button = h("button", { type: "button", class: "small secondary" }, "Run");
      button.addEventListener("click", async () => {
        const [tool, args] = step.call();
        button.disabled = true;
        wire.replaceChildren();
        out.textContent = `→ ${tool}(${JSON.stringify(args)})\n…`;
        try {
          const result = await step.run(args);
          out.textContent = `→ ${tool}(${JSON.stringify(args)})\n${JSON.stringify(result, null, 2).slice(0, 5000)}`;
        } catch (error) {
          out.textContent = `→ ${tool}(${JSON.stringify(args)})\nThrew: ${error.message}`;
        } finally {
          button.disabled = false;
        }
      });
      return h("li", {}, h("span", { class: "walk-n mono" }, String(i + 1).padStart(2, "0")), h("span", { class: "walk-title" }, step.title), button);
    }));
    out.textContent = "Press Run on a step. Results appear here.";
  }
}
