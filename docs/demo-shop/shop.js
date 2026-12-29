// Fieldcraft Optical's page script. It creates the one page object (App.page), renders it,
// and wires the page's own forms to the same methods the assistant calls.
import { createFieldcraftAgent, receiptExport, receiptFilename } from "./fieldcraft-agent.js";
import { SERVICES, RULES, addDays, benchSchedule, catalog, dayParts, findService, nextWorkingDay, quote, rulesText, money, todayIso } from "./fieldcraft-core.js";
import { formArgs, readPageFacts, verifyManifestAttestation } from "./lib/agentify-dom.js";

const $ = (selector) => document.querySelector(selector);
const SVG_NS = "http://www.w3.org/2000/svg";

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

/** One of the engraved icons in index.html's sprite. */
function icon(id) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#i-${id}`);
  svg.append(use);
  return svg;
}

/** "Mon 4 Jan", from a YYYY-MM-DD date. */
function shortDate(iso) {
  const d = dayParts(iso);
  return `${d.weekday} ${d.day} ${d.month}`;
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
  /** True once the visitor has checked a service's schedule: journey step 2. */
  static checkedSchedule = false;
  static shownLines = new Set();

  static start() {
    App.renderServices();
    App.renderRules();
    App.fillServiceSelect();
    const first = nextWorkingDay(todayIso());
    for (const input of [$("#est-date"), $("#res-date")]) {
      input.min = todayIso();
      input.max = addDays(todayIso(), RULES.dropOffWindowDays);
    }
    $("#est-date").value = first;
    $("#res-date").value = first;
    App.agent.bindForms(document, App.afterForm);
    App.bindEstimator();
    App.bindJourney();
    $("#res-date").addEventListener("change", App.render);
    $("#receipt-download").addEventListener("click", App.downloadReceipt);
    $("#receipt-print").addEventListener("click", () => window.print());
    App.agent.onChange(App.render);
    App.renderEstimate();
    App.render();
    App.checkAttestation();
  }

  static renderServices() {
    const body = $("#service-rows");
    body.replaceChildren();
    for (const service of catalog()) {
      const row = el("tr");
      row.dataset.service = service.id;
      const name = el("td");
      const medallion = el("span", null, "svc-icon");
      medallion.append(icon(service.id));
      const pick = el("button", service.name, "svc-pick");
      pick.type = "button";
      pick.title = "Show its price and bench schedule";
      const text = el("span", null, "svc-text");
      text.append(pick, el("span", service.detail, "svc-detail"));
      const wrap = el("span", null, "svc");
      wrap.append(medallion, text);
      name.append(wrap);
      const bench = el("td", null, "num");
      bench.append(el("span", `${service.benchDays}d`, "mono"), el("span", service.rushAvailable ? "rush ok" : "no rush", `rush-tag ${service.rushAvailable ? "" : "off"}`));
      const add = el("button", "Add", "small secondary");
      add.type = "button";
      add.setAttribute("aria-label", `Add ${service.name} to the job ticket`);
      add.addEventListener("click", () => App.page.add_ticket_item({ serviceId: service.id, quantity: 1 }));
      const addCell = el("td", null, "num");
      addCell.append(add);
      row.append(name, bench, el("td", service.price, "num mono price"), addCell);
      row.addEventListener("click", (event) => {
        if (!event.target.closest("button:not(.svc-pick)")) App.pickService(service.id);
      });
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

  /** Show a service from the list in the estimator. */
  static pickService(id) {
    $("#est-service").value = id;
    App.estimatorChanged();
    $("#estimate").scrollIntoView({ block: "nearest" });
  }

  /** The quantity stepper, and a live price and schedule as the estimator changes. */
  static bindEstimator() {
    const form = $("#estimate-form");
    form.addEventListener("input", App.estimatorChanged);
    form.addEventListener("change", App.estimatorChanged);
    $("#est-add").addEventListener("click", App.addFromEstimator);
    const qty = $("#est-qty");
    for (const button of form.querySelectorAll("[data-delta]")) {
      button.addEventListener("click", () => {
        const next = (Number(qty.value) || 0) + Number(button.dataset.delta);
        qty.value = String(Math.min(RULES.maxQuantity, Math.max(1, next)));
        qty.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
  }

  static estimatorChanged() {
    App.checkedSchedule = true;
    App.renderEstimate();
    App.renderJourney();
  }

  static estimatorArgs() {
    const date = $("#est-date").value;
    return { serviceId: $("#est-service").value, quantity: Number($("#est-qty").value), rush: $("#est-rush").checked, ...(date ? { dropOffDate: date } : {}) };
  }

  /** Price and schedule the estimator's choice with the same rules as the read action. */
  static renderEstimate() {
    const service = findService($("#est-service").value);
    const rush = $("#est-rush");
    rush.disabled = !service.rush;
    if (!service.rush) rush.checked = false;
    $("#est-rush-note").textContent = service.rush ? `+${RULES.rushSurchargePct}%, skips queue, halves bench days` : "Not offered for this service";
    const quantity = Number($("#est-qty").value);
    for (const button of document.querySelectorAll("[data-delta]")) button.disabled = Number(button.dataset.delta) < 0 ? quantity <= 1 : quantity >= RULES.maxQuantity;
    for (const row of document.querySelectorAll("#service-rows tr")) row.classList.toggle("picked", row.dataset.service === service.id);
    const schedule = benchSchedule(App.estimatorArgs());
    App.renderSchedule(schedule);
    App.renderQuote(schedule.ok ? schedule.quote : schedule);
  }

  /** Drop-off → bench queue → bench work → ready, then one cell per calendar day. */
  static renderSchedule(schedule) {
    const box = $("#bench-schedule");
    if (!schedule.ok) {
      box.setAttribute("aria-label", "Bench schedule");
      box.replaceChildren(el("p", "No schedule until the estimate is valid.", "muted"));
      return;
    }
    box.setAttribute("aria-label", `Bench schedule: ${schedule.summary}`);
    const step = (kind, label, value, note) => {
      const item = el("li", null, `sched-${kind}`);
      item.append(el("span", label, "sched-k"), el("strong", value), el("span", note, "sched-s"));
      return item;
    };
    const steps = el("ol", null, "sched-steps");
    steps.append(
      step("drop", "Drop-off", schedule.dropOff.weekday, `${schedule.dropOff.day} ${schedule.dropOff.month}`),
      step("queue", "Bench queue", `${schedule.queueDays}d`, schedule.queueDays ? "waiting" : "skipped"),
      step("bench", "On bench", `${schedule.benchDays}d`, schedule.stage),
      step("ready", "Ready", schedule.ready.weekday, `${schedule.ready.day} ${schedule.ready.month}`),
    );
    const bar = el("div", null, "sched-bar");
    bar.setAttribute("aria-hidden", "true");
    let closed = false;
    schedule.days.forEach((day, i) => {
      if (day.kind === "weekend") {
        if (!closed) bar.append(el("span", null, "day weekend"));
        closed = true;
        return;
      }
      closed = false;
      const cell = el("span", null, `day ${day.kind}${i === schedule.days.length - 1 ? " ready" : ""}`);
      cell.title = `${day.weekday} ${day.day} ${day.month}`;
      cell.append(el("i"), el("b", day.weekday.slice(0, 2)), el("span", String(day.day)));
      bar.append(cell);
    });
    const foot = el("p", null, "sched-foot");
    foot.append(el("span", `${schedule.workingDays} working day${schedule.workingDays === 1 ? "" : "s"}${schedule.queueDays ? "" : " · rush"}`), el("span", `${schedule.warrantyDays}-day warranty`, "warranty"));
    box.replaceChildren(steps, bar, foot);
  }

  static renderQuote(q) {
    const out = $("#estimate-out");
    if (!q.ok) {
      out.replaceChildren(el("span", q.reason, "error"));
      return;
    }
    const head = el("span", null, "quote-head");
    head.append(el("strong", q.total, "big"), el("span", `${q.quantity} × ${q.service}${q.rush ? ", rush" : ""}`, "quote-item"));
    out.replaceChildren(head);
    if (q.discountCents) out.append(el("span", `${RULES.volumeDiscountPct}% volume discount −${q.discount}`, "callout discount"));
    else if (q.quantity === RULES.volumeFrom - 1) out.append(el("span", `One more for ${RULES.volumeDiscountPct}% off this line`, "callout hint"));
    if (q.rushCents) out.append(el("span", `Rush +${RULES.rushSurchargePct}%: +${q.rushSurcharge}`, "callout rush"));
  }

  /** The claim check: lines, discounts, total, ready date and the latest reservation. */
  static render() {
    const state = App.page.getState();
    const lines = state.ticket.lines;
    const latest = App.ticket.latest;
    $("#ticket-empty").hidden = lines.length > 0 || !!latest;
    const priced = lines.map((line) => ({ ...line, quote: quote({ serviceId: line.serviceId, quantity: line.quantity, rush: line.rush }) }));
    const list = $("#ticket-lines");
    list.replaceChildren(...priced.map(App.lineItem));
    App.shownLines = new Set(lines.map((line) => line.lineId));
    App.renderBreakdown(priced);
    $("#ticket-total").textContent = state.ticket.total;
    $("#ticket-version").textContent = `v${state.version}`;
    $("#claim-no").textContent = latest && !lines.length ? latest.code : "draft";
    $("#reserve-button").disabled = lines.length === 0;
    $("#reserve-form").hidden = !!latest && !lines.length;
    $(".total-row").hidden = !!latest && !lines.length;
    App.renderReady(lines);
    App.renderReservation(lines.length > 0);
    App.renderJourney();
  }

  static lineItem(line) {
    const q = line.quote;
    const item = el("li", null, App.shownLines.has(line.lineId) ? "" : "fresh");
    const main = el("span", null, "line-main");
    main.append(el("span", `${line.quantity} × ${line.service}`, "line-name"));
    const sub = [`${q.unitPrice} each`, line.itemLabel].filter(Boolean).join(" · ");
    main.append(el("span", sub, "line-sub"));
    const remove = el("button", "Remove", "link");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove line ${line.lineId}`);
    remove.addEventListener("click", () => App.page.adjust_ticket_line({ lineId: line.lineId, quantity: 0 }));
    const amount = el("span", null, "line-amount");
    amount.append(el("span", line.total, "mono"), remove);
    item.append(el("span", line.lineId, "line-id"), main, amount);
    if (q.discountCents) item.append(el("span", `${RULES.volumeDiscountPct}% volume discount −${q.discount}`, "callout discount"));
    if (q.rushCents) item.append(el("span", `Rush +${RULES.rushSurchargePct}%: +${q.rushSurcharge}`, "callout rush"));
    return item;
  }

  /** List price, discount and rush, shown only when one of them changes the total. */
  static renderBreakdown(priced) {
    const sum = (key) => priced.reduce((total, line) => total + line.quote[key], 0);
    const list = $("#ticket-breakdown");
    const rows = [];
    if (sum("discountCents") || sum("rushCents")) {
      rows.push(["Subtotal", money(sum("lineCents"))]);
      if (sum("discountCents")) rows.push(["Volume discount", `−${money(sum("discountCents"))}`, "discount"]);
      if (sum("rushCents")) rows.push(["Rush surcharge", `+${money(sum("rushCents"))}`]);
    }
    list.replaceChildren(...rows.flatMap(([label, value, kind]) => [el("dt", label, kind), el("dd", value, `mono ${kind || ""}`)]));
  }

  /**
   * When every line would be ready if dropped off on the date in the reservation form:
   * {drop, ready}, or the site's refusal of that date.
   */
  static ticketReady(lines) {
    const drop = $("#res-date").value || nextWorkingDay(todayIso());
    const quotes = lines.map((l) => quote({ serviceId: l.serviceId, quantity: l.quantity, rush: l.rush, dropOffDate: drop }));
    const refused = quotes.find((q) => !q.ok);
    return refused || { ok: true, drop, ready: quotes.map((q) => q.readyBy.iso).sort().at(-1) };
  }

  static renderReady(lines) {
    const line = $("#ticket-ready");
    line.hidden = !lines.length;
    if (!lines.length) return;
    const dates = App.ticketReady(lines);
    line.classList.toggle("bad", !dates.ok);
    if (!dates.ok) line.textContent = dates.reason;
    else line.replaceChildren("Drop off ", el("b", shortDate(dates.drop)), " · ready ", el("b", shortDate(dates.ready)));
  }

  static renderReservation(drafting) {
    const latest = App.ticket.latest;
    const panel = $("#reservation");
    panel.hidden = !latest;
    // With a confirmed reservation, printing the page prints its claim check.
    document.body.classList.toggle("has-claim", !!latest);
    if (!latest) return;
    App.renderPrintClaim(App.ticket.reservations.at(-1));
    panel.classList.toggle("previous", drafting);
    $("#stamp").replaceChildren(
      el("span", drafting ? "Last reservation" : "Reserved", "stamp-word"),
      el("span", latest.code, "stamp-code"),
      el("span", `Ready ${shortDate(latest.readyBy.iso)}`, "stamp-date"),
    );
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

  /** The claim check on paper: the receipt's facts, plus where to drop off. */
  static renderPrintClaim(record) {
    const receipt = receiptExport(record);
    const facts = readPageFacts(document);
    const list = (rows) => {
      const dl = el("dl");
      for (const [label, value, className] of rows) if (value) dl.append(el("dt", label), el("dd", value, className));
      return dl;
    };
    const items = el("tbody");
    for (const item of receipt.summary.items) {
      const row = el("tr");
      row.append(el("td", `${item.quantity} × ${item.service}${item.rush ? " (rush)" : ""}${item.itemLabel ? ` for ${item.itemLabel}` : ""}`), el("td", item.total, "num mono"));
      items.append(row);
    }
    const total = el("tr", null, "print-total");
    total.append(el("th", "Total"), el("td", receipt.summary.total, "num mono"));
    items.append(total);
    const table = el("table");
    table.append(items);
    const head = el("header");
    head.append(el("p", "Fieldcraft Optical · Bench claim check", "print-brand"), el("h1", receipt.code), el("p", "Reserved", "print-stamp"));
    $("#print-claim").replaceChildren(
      head,
      list([["Name", receipt.visitor.name], ["Email", receipt.visitor.email], ["Drop-off", receipt.summary.dropOff], ["Ready by", receipt.summary.readyBy], ["Payment", receipt.summary.payment], ["Notes", receipt.visitor.notes]]),
      table,
      list([["Address", facts.address], ["Hours", facts.hours], ["Warranty", facts.warranty]]),
      el("h2", "Signed receipt"),
      list([["Receipt SHA-256", receipt.receiptSha256, "mono"], ["Signing key", receipt.keyFingerprint, "mono"], ["Signature", receipt.signature, "mono"]]),
      el("p", facts.demoNote, "print-demo"),
    );
  }

  /** Save the latest reservation's receipt as a JSON file. */
  static downloadReceipt() {
    const record = App.ticket.reservations.at(-1);
    if (!record) return;
    const link = el("a");
    link.href = URL.createObjectURL(new Blob([`${JSON.stringify(receiptExport(record), null, 2)}\n`], { type: "application/json" }));
    link.download = receiptFilename(record.code);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  /** The three-step strip: select services, check the ready date, sign and reserve. */
  static renderJourney() {
    const { lines, total } = App.page.getState().ticket;
    const reserved = !lines.length && !!App.ticket.latest;
    const done = { select: lines.length > 0 || reserved, schedule: lines.length > 0 || reserved || App.checkedSchedule, sign: reserved };
    const current = Object.keys(done).find((key) => !done[key]);
    for (const item of document.querySelectorAll(".journey li")) {
      const key = item.dataset.step;
      item.classList.toggle("done", done[key]);
      item.classList.toggle("current", key === current);
      const link = item.querySelector("a");
      if (key === current) link.setAttribute("aria-current", "step");
      else link.removeAttribute("aria-current");
    }
    let schedule = "Use the turnaround estimator";
    if (lines.length) {
      const dates = App.ticketReady(lines);
      schedule = dates.ok ? `Ticket ready ${shortDate(dates.ready)}` : "Choose a weekday drop-off";
    }
    else if (reserved) schedule = `Ready ${shortDate(App.ticket.latest.readyBy.iso)}`;
    else if (App.checkedSchedule) {
      const estimate = quote(App.estimatorArgs());
      if (estimate.ok) schedule = `Ready ${shortDate(estimate.readyBy.iso)} · ${estimate.queueDays ? `${estimate.queueDays}-day queue` : "queue skipped"}`;
    }
    $("#journey-select").textContent = lines.length ? `${lines.length} line${lines.length === 1 ? "" : "s"} on the ticket · ${total}` : reserved ? "Services reserved" : `Pick from ${SERVICES.length} bench services`;
    $("#journey-schedule").textContent = schedule;
    $("#journey-sign").textContent = reserved ? `Reserved · ${App.ticket.latest.code}` : lines.length ? "Add your name and email" : "Name and email; pay at drop-off";
  }

  /** Each journey step jumps to its part of the bench and focuses its control. */
  static bindJourney() {
    const targets = {
      select: () => [$("#services"), $("#service-rows .svc-pick")],
      schedule: () => [$("#estimate"), $("#est-service")],
      sign: () => [$("#ticket"), $("#reserve-form").hidden ? $("#reservation") : $("#res-name")],
    };
    for (const item of document.querySelectorAll(".journey li")) {
      item.querySelector("a").addEventListener("click", (event) => {
        event.preventDefault();
        const [section, control] = targets[item.dataset.step]();
        const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
        section.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest" });
        control?.focus({ preventScroll: true });
      });
    }
  }

  /** Show a form's result next to it: the quote, or the site's reason. */
  static afterForm(action, result, form) {
    if (action === "estimate_turnaround") {
      App.checkedSchedule = true;
      App.renderQuote(result);
      const out = $("#estimate-out");
      out.classList.remove("checked");
      void out.offsetWidth; // Restart the highlight.
      if (result.ok) out.classList.add("checked");
      App.renderJourney();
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
    if (!result.ok) $("#estimate-out").replaceChildren(el("span", result.reason, "error"));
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
      chip.textContent = result.ok ? `Attestation verified · ${result.keyFingerprint.slice(0, 15)}…` : `Attestation failed: ${result.reason}`;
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
