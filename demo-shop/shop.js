// Fieldcraft Optical's page script. It creates the one page object (App.page), renders it,
// and wires the page's own forms to the same methods the assistant calls.
import { createFieldcraftAgent } from "./fieldcraft-agent.js";
import { SERVICES, RULES, catalog, money, nextWorkingDay, rulesText, todayIso, addDays } from "./fieldcraft-core.js";
import { formArgs, verifyManifestAttestation } from "./lib/agentify-dom.js";

const $ = (selector) => document.querySelector(selector);

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

/**
 * The confirmation dialog for the assistant's irreversible calls: a question, a sentence,
 * readable details, the exact call under "Technical details", and two named buttons.
 *
 * :param content: From agentify-dom's confirmHook: title, sentence, confirm, decline, details, exact.
 * :return: A promise of true when the visitor confirms.
 */
export function openReviewDialog(content) {
  return new Promise((resolve) => {
    const dialog = el("dialog", null, "assistant-review");
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const title = el("h2", content.title);
    title.id = "assistant-review-title";
    title.tabIndex = -1;
    title.autofocus = true;
    dialog.append(title, el("p", content.sentence));
    const list = el("dl");
    for (const [label, value] of Object.entries(content.details || {})) list.append(el("dt", label), el("dd", String(value)));
    const exact = el("details");
    exact.append(el("summary", "Technical details"), el("pre", content.exact));
    const confirm = el("button", content.confirm);
    const decline = el("button", content.decline, "assistant-decline");
    confirm.addEventListener("click", () => dialog.close("confirm"));
    decline.addEventListener("click", () => dialog.close("decline"));
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "confirm");
    });
    dialog.append(list, exact, confirm, decline);
    document.body.append(dialog);
    dialog.showModal();
  });
}

const built = createFieldcraftAgent({ root: document, onConfirm: openReviewDialog });

/** The page object the assistant's actions and the page's own controls share. */
export class App {
  static agent = built.agent;
  static page = built.agent.page;
  static ticket = built.ticket;

  static start() {
    App.renderServices();
    App.renderRules();
    App.fillServiceSelect();
    const first = nextWorkingDay(todayIso());
    for (const input of [$("#est-date"), $("#res-date")]) {
      input.min = todayIso();
      input.max = addDays(todayIso(), RULES.dropOffWindowDays);
    }
    $("#res-date").value = first;
    App.agent.bindForms(document, App.afterForm);
    $("#est-add").addEventListener("click", App.addFromEstimator);
    App.agent.onChange(App.render);
    App.render();
    App.checkAttestation();
  }

  static renderServices() {
    const body = $("#service-rows");
    body.replaceChildren();
    for (const service of catalog()) {
      const row = el("tr");
      const name = el("td");
      name.append(el("span", service.name, "svc-name"), el("span", service.detail, "svc-detail"));
      const add = el("button", "Add", "small secondary");
      add.type = "button";
      add.setAttribute("aria-label", `Add ${service.name} to the job ticket`);
      add.addEventListener("click", () => App.page.add_ticket_item({ serviceId: service.id, quantity: 1 }));
      const addCell = el("td");
      addCell.append(add);
      row.append(name, el("td", String(service.benchDays), "num mono"), el("td", service.rushAvailable ? "yes" : "no", service.rushAvailable ? "mono" : "mono muted"), el("td", service.price, "num mono"), addCell);
      body.append(row);
    }
    $("#services-count").textContent = `${SERVICES.length} services · ${RULES.queueDays}-day queue`;
  }

  static renderRules() {
    const text = rulesText();
    document.querySelector('[data-oaw-state="volumeDiscount"]').textContent = text.volumeDiscount;
    document.querySelector('[data-oaw-state="rushPolicy"]').textContent = text.rush;
  }

  static fillServiceSelect() {
    const select = $("#est-service");
    for (const service of SERVICES) {
      const option = el("option", `${service.name} · ${money(service.priceCents)}`);
      option.value = service.id;
      select.append(option);
    }
  }

  /** Re-render the ticket and the latest reservation from the page object's state. */
  static render() {
    const state = App.page.getState();
    const lines = state.ticket.lines;
    $("#ticket-empty").hidden = lines.length > 0;
    const list = $("#ticket-lines");
    list.replaceChildren();
    for (const line of lines) {
      const item = el("li");
      const label = `${line.quantity} × ${line.service}${line.rush ? " · rush" : ""}${line.itemLabel ? ` · ${line.itemLabel}` : ""}`;
      const remove = el("button", "Remove", "link");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove line ${line.lineId}`);
      remove.addEventListener("click", () => App.page.remove_ticket_item({ lineId: line.lineId }));
      item.append(el("span", line.lineId, "mono muted"), el("span", label, "line-label"), el("span", line.total, "mono"), remove);
      list.append(item);
    }
    $("#ticket-total").textContent = state.ticket.total;
    $("#ticket-version").textContent = `v${state.version}`;
    $("#reserve-button").disabled = lines.length === 0;
    App.renderReservation();
  }

  static renderReservation() {
    const latest = App.ticket.latest;
    const panel = $("#reservation");
    panel.hidden = !latest;
    if (!latest) return;
    const details = $("#reservation-details");
    details.replaceChildren();
    const rows = {
      Ticket: latest.code,
      Items: latest.items.map((l) => `${l.quantity} × ${l.service}`).join(", "),
      Total: latest.total,
      "Drop-off": latest.dropOff.label,
      "Ready by": latest.readyBy.label,
      "Receipt SHA-256": latest.receiptSha256,
      "Signing key": latest.keyFingerprint,
    };
    for (const [key, value] of Object.entries(rows)) details.append(el("dt", key), el("dd", value, key === "Ticket" || key.includes("SHA") || key.includes("key") ? "mono" : ""));
  }

  /** Show a form's result next to it: the quote, or the site's reason. */
  static afterForm(action, result, form) {
    if (action === "estimate_turnaround") {
      const out = $("#estimate-out");
      out.replaceChildren();
      if (!result.ok) {
        out.append(el("span", result.reason, "error"));
        return;
      }
      out.append(
        el("strong", result.total, "mono big"),
        el("span", `${result.quantity} × ${result.service}${result.rush ? ", rush" : ""}`),
        el("span", `${result.workingDays} working days${result.queueDays ? ` incl. ${result.queueDays}-day queue` : ", queue skipped"} · drop-off ${result.dropOff.label} · ready ${result.readyBy.label}`, "muted"),
      );
      if (result.discountCents) out.append(el("span", `Volume discount ${result.discount}`, "muted"));
    }
    if (action === "reserve_job_ticket") {
      const error = $("#reserve-error");
      error.hidden = result.ok;
      error.textContent = result.ok ? "" : result.reason;
      if (result.ok) {
        form.reset();
        $("#res-date").value = nextWorkingDay(todayIso());
        $("#reservation").focus();
      }
    }
  }

  static async addFromEstimator() {
    const form = $("#estimate-form");
    const args = formArgs(form, { properties: { serviceId: { type: "string" }, quantity: { type: "integer" }, rush: { type: "boolean" } } });
    delete args.dropOffDate;
    const result = await App.page.add_ticket_item(args);
    const out = $("#estimate-out");
    if (!result.ok) {
      out.replaceChildren(el("span", result.reason, "error"));
    }
  }

  /** Verify this site's own publisher attestation, as any other site can. */
  static async checkAttestation() {
    const chip = $("#attestation-chip");
    try {
      const base = new URL("./", location.href);
      const attestation = await (await fetch(new URL("attestation.json", base), { cache: "no-store" })).json();
      const read = async (path) => {
        const response = await fetch(new URL(path, base), { cache: "no-store" });
        return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
      };
      const result = await verifyManifestAttestation(attestation, read);
      chip.textContent = result.ok ? `Attestation verified · ${result.keyFingerprint.slice(0, 19)}…` : `Attestation failed: ${result.reason}`;
      chip.className = `attest ${result.ok ? "ok" : "bad"}`;
      chip.title = `${result.reason} Key ${result.keyFingerprint}. ${result.subjects.length} files covered.`;
    } catch (error) {
      chip.textContent = "Attestation unavailable";
      chip.className = "attest bad";
      chip.title = String(error.message || error);
    }
  }
}

App.start();
