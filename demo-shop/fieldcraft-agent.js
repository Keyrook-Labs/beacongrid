// Fieldcraft Optical's page object, built with agentify-dom. No DOM is needed to create it,
// so the Node tests run the same code the page runs. shop.js creates the one instance the
// page uses, with root = document, and renders it.
import { createDomAgent, keyFingerprint, publicJwk, readPageFacts, sha256Hex, signPayload, canonicalJson, generateSigningKeys } from "./lib/agentify-dom.js";
import { PARAMS, RULES, checkDropOff, describeDate, findService, money, publicReadSpecs, quote, todayIso } from "./fieldcraft-core.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * A browser-local ECDSA P-256 key that signs job tickets. It is made once per page load and
 * cannot be exported, so a receipt proves it came from this tab's bench page.
 */
export class TicketSigner {
  async keys() {
    this.pair ||= await generateSigningKeys(false);
    return this.pair;
  }

  async sign(payload) {
    const { privateKey, publicKey } = await this.keys();
    const jwk = await publicJwk(publicKey);
    return { signature: await signPayload(payload, privateKey), keyFingerprint: await keyFingerprint(jwk), publicKeyJwk: jwk };
  }
}

/** A random ticket code such as FC-7Q2K9D. */
export function ticketCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `FC-${[...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("")}`;
}

export const receiptFilename = (code) => `fieldcraft-receipt-${code}.json`;

/**
 * One reservation as the visitor keeps it: a readable summary, the visitor's own details,
 * and the signed payload with its signature and public key. The signature is ECDSA P-256
 * with SHA-256 over canonicalJson(payload), so it covers the payload only. The same
 * reservation always gives the same receipt. The download and the printed claim check
 * both come from here.
 *
 * :param record: A reservation from ticket.reservations.
 * :return: The receipt, ready for JSON.stringify.
 */
export function receiptExport(record) {
  // Everything in the record that is not listed here is what the key signed.
  const { customerName, email, notes, receiptSha256, signature, keyFingerprint, publicKeyJwk, ...payload } = record;
  return {
    type: "fieldcraft/job-receipt/v1",
    issuer: "Fieldcraft Optical",
    code: payload.code,
    summary: {
      items: payload.items.map((item) => ({ service: findService(item.serviceId).name, quantity: item.quantity, rush: item.rush, ...(item.itemLabel ? { itemLabel: item.itemLabel } : {}), total: money(item.totalCents) })),
      total: money(payload.totalCents),
      dropOff: describeDate(payload.dropOffDate).label,
      readyBy: describeDate(payload.readyBy).label,
      payment: "At drop-off. Nothing was charged online.",
    },
    visitor: { name: customerName, email, notes },
    payload,
    signature,
    publicKeyJwk,
    keyFingerprint,
    receiptSha256,
    note: "Signed with a key made in the visitor's browser tab: the signature shows that payload is unchanged since signing, not who issued it. It does not cover summary or visitor. Demo bench: no repair is booked and nothing is charged.",
  };
}

/**
 * Create the bench page object.
 *
 * :param options: {root, onConfirm, signer}. root is the page's document, if any.
 * :return: {agent, ticket}: the agentify-dom agent and the ticket store it changes.
 */
export function createFieldcraftAgent({ root, onConfirm, signer = new TicketSigner() } = {}) {
  const ticket = { lines: [], nextLine: 1, latest: null, reservations: [] };

  const lineQuote = (line) => quote({ serviceId: line.serviceId, quantity: line.quantity, rush: line.rush });
  const priced = () => ticket.lines.map((line) => ({ lineId: line.lineId, itemLabel: line.itemLabel, ...lineQuote(line) }));
  const totalCents = () => priced().reduce((sum, line) => sum + (line.ok ? line.totalCents : 0), 0);
  const readyBy = (dropOffDate) => {
    let latest = null;
    for (const line of ticket.lines) {
      const q = quote({ serviceId: line.serviceId, quantity: line.quantity, rush: line.rush, dropOffDate });
      if (q.ok && (!latest || q.readyBy.iso > latest.iso)) latest = q.readyBy;
    }
    return latest;
  };

  const stateReader = () => ({
    today: describeDate(todayIso()),
    ticket: {
      lines: priced().map((l) => ({ lineId: l.lineId, serviceId: l.serviceId, service: l.service, quantity: l.quantity, rush: l.rush, itemLabel: l.itemLabel, total: l.total, totalCents: l.totalCents, workingDays: l.workingDays })),
      lineCount: ticket.lines.length,
      totalCents: totalCents(),
      total: money(totalCents()),
      readyByIfDroppedOffNextWorkingDay: readyBy(),
    },
    latestReservation: ticket.latest && { code: ticket.latest.code, total: ticket.latest.total, dropOff: ticket.latest.dropOff, readyBy: ticket.latest.readyBy, keyFingerprint: ticket.latest.keyFingerprint },
  });

  const facts = async () => readPageFacts(root);

  const actions = {
    ...publicReadSpecs(facts),
    add_ticket_item: {
      effect: "write",
      description: "Call it only when the visitor asks to add a service to the job ticket on this page. Adds one line (a service, a quantity and rush) to the draft ticket, keeping the other lines. Returns the updated ticket and its new version, or ok false with a reason. Reserves nothing.",
      params: {
        serviceId: PARAMS.serviceId,
        quantity: PARAMS.quantity,
        rush: PARAMS.rush,
        itemLabel: { type: "string", maxLength: 60, description: "The visitor's item, such as \"Leica M6\" or \"Nikon 50mm f/1.8\". Optional." },
      },
      run: (args) => {
        if (ticket.lines.length >= RULES.maxTicketLines) return { ok: false, field: "serviceId", reason: `A ticket holds up to ${RULES.maxTicketLines} lines. Reserve this one first.` };
        const q = quote({ serviceId: args.serviceId, quantity: args.quantity, rush: !!args.rush });
        if (!q.ok) return q;
        const label = (args.itemLabel || "").trim();
        const line = { lineId: `L${ticket.nextLine++}`, serviceId: args.serviceId, quantity: args.quantity, rush: !!args.rush, itemLabel: label || null };
        ticket.lines.push(line);
        return { added: { lineId: line.lineId, ...q, itemLabel: line.itemLabel }, ticket: stateReader().ticket };
      },
    },
    adjust_ticket_line: {
      effect: "write",
      description: "Call it only when the visitor asks to change how many items a draft ticket line covers, or to take the line off. Takes a lineId from website_get_ticket_state and the new quantity; 0 takes the line off the draft, and add_ticket_item can add it again. Reserves nothing. Returns the updated ticket and its new version, or ok false with a reason.",
      params: {
        lineId: { type: "string", maxLength: 8, required: true, description: "The line's id, such as L2, from website_get_ticket_state." },
        quantity: { type: "integer", min: 0, max: RULES.maxQuantity, required: true, description: "The line's new quantity, or 0 to take it off the draft ticket." },
      },
      run: ({ lineId, quantity }) => {
        const index = ticket.lines.findIndex((line) => line.lineId === lineId);
        if (index < 0) return { ok: false, field: "lineId", reason: `There is no line ${lineId} on the ticket.` };
        if (quantity === 0) ticket.lines.splice(index, 1);
        else ticket.lines[index] = { ...ticket.lines[index], quantity };
        return { adjusted: { lineId, quantity }, ticket: stateReader().ticket };
      },
    },
    reserve_job_ticket: {
      effect: "irreversible",
      description: "Reserve a bench slot for every line on the draft job ticket. First ask the visitor for their name, email and drop-off date. Nothing is charged online: they pay at drop-off. Returns the ticket code and the signed receipt.",
      params: {
        customerName: { type: "string", minLength: 1, maxLength: 80, required: true, description: "The name the visitor gave." },
        email: { type: "string", maxLength: 120, required: true, description: "The email the visitor gave." },
        dropOffDate: { ...PARAMS.dropOffDate, required: true, description: "Drop-off date the visitor chose, YYYY-MM-DD, a weekday within 14 days." },
        notes: { type: "string", maxLength: 300, description: "Anything the visitor wants the technician to know. Optional." },
      },
      total: () => totalCents(),
      check: (args) => {
        if (!ticket.lines.length) return { ok: false, field: "serviceId", reason: "The job ticket is empty. Add a service first." };
        if (!args.customerName.trim()) return { ok: false, field: "customerName", reason: "Please give a name for the ticket." };
        if (!EMAIL.test(args.email.trim())) return { ok: false, field: "email", reason: "Please give an email address such as name@example.com." };
        const refused = checkDropOff(args.dropOffDate);
        if (refused) return refused;
        for (const line of priced()) if (!line.ok) return { ok: false, field: "serviceId", reason: `Line ${line.lineId}: ${line.reason}` };
        return { ok: true, lines: priced(), readyBy: readyBy(args.dropOffDate), dropOff: describeDate(args.dropOffDate) };
      },
      dialog: {
        title: "Reserve this bench slot?",
        sentence: "Fieldcraft Optical will hold bench time for the items below. Nothing is charged online: you pay at drop-off.",
        confirm: "Reserve the bench slot",
        decline: "Don't reserve",
      },
      details: (args, checked) => ({
        Items: checked.lines.map((l) => `${l.quantity} × ${l.service}${l.rush ? " (rush)" : ""}${l.itemLabel ? ` for ${l.itemLabel}` : ""}: ${l.total}`).join("; "),
        Total: checked.total,
        "Drop-off": checked.dropOff.label,
        "Ready by": checked.readyBy?.label || "unknown",
        Name: args.customerName.trim(),
        Email: args.email.trim(),
        Payment: "At drop-off. Nothing is charged online.",
      }),
      run: async (args) => {
        const lines = priced();
        const payload = {
          type: "fieldcraft/job-ticket/v1",
          code: ticketCode(),
          items: lines.map((l) => ({ serviceId: l.serviceId, quantity: l.quantity, rush: l.rush, itemLabel: l.itemLabel, totalCents: l.totalCents })),
          totalCents: totalCents(),
          dropOffDate: args.dropOffDate,
          readyBy: readyBy(args.dropOffDate).iso,
          issuedAt: new Date().toISOString(),
        };
        const signed = await signer.sign(payload);
        const record = {
          ...payload,
          customerName: args.customerName.trim(),
          email: args.email.trim(),
          notes: (args.notes || "").trim(),
          receiptSha256: await sha256Hex(canonicalJson(payload)),
          ...signed,
        };
        ticket.reservations.push(record);
        ticket.latest = { code: record.code, total: money(record.totalCents), dropOff: describeDate(record.dropOffDate), readyBy: describeDate(record.readyBy), keyFingerprint: record.keyFingerprint, receiptSha256: record.receiptSha256, signature: record.signature, items: lines };
        ticket.lines = [];
        return { reserved: true, code: record.code, total: money(record.totalCents), dropOff: describeDate(record.dropOffDate), readyBy: describeDate(record.readyBy), receiptSha256: record.receiptSha256, signature: record.signature, keyFingerprint: record.keyFingerprint, payment: "At drop-off. Nothing was charged." };
      },
    },
  };

  const agent = createDomAgent({
    root,
    onConfirm,
    actions,
    stateReader,
    state: { name: "get_ticket_state", description: "Read the draft job ticket on this page (lines with prices and ready dates, total, version) and the latest reservation. Call it before changing or reserving the ticket, and again in each turn that needs it: the visitor can also use the page." },
  });
  return { agent, ticket, findService };
}

/** The action names the manifest lists in actions.agentTools, in its order. */
export const AGENT_TOOLS = ["list_calibration_services", "estimate_turnaround", "get_ticket_state", "add_ticket_item", "adjust_ticket_line", "reserve_job_ticket"];
