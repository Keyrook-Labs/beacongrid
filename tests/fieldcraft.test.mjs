// Fieldcraft Optical: quote math against hand-worked totals, working-day dates, the job
// ticket and its reservation guards, the dialog content, and bridge schema parity.
import assert from "node:assert/strict";
import test from "node:test";
import { ActionRegistry } from "../demo-shop/runtime/actions.js";
import { Clock, addWorkingDays, quote } from "../demo-shop/fieldcraft-core.js";
import { AGENT_TOOLS, createFieldcraftAgent, receiptExport, receiptFilename } from "../demo-shop/fieldcraft-agent.js";
import { canonicalJson, keyFingerprint, sha256Hex, verifyPayload } from "../demo-shop/lib/agentify-dom.js";
import { readJson, readText } from "./helpers.mjs";

// Wednesday 6 January 2027, 10:00 local time.
Clock.now = () => new Date(2027, 0, 6, 10);

test("one autofocus calibration: $85.00, 3 bench days + 2 queue days, ready Wed Jan 13", () => {
  const q = quote({ serviceId: "af-calibration", quantity: 1 });
  assert.deepEqual([q.totalCents, q.total, q.workingDays, q.readyBy.iso, q.readyBy.label], [8500, "$85.00", 5, "2027-01-13", "Wed, Jan 13, 2027"]);
});

test("two units get no volume discount; three get 10% off the line", () => {
  const two = quote({ serviceId: "rangefinder-align", quantity: 2 });
  assert.deepEqual([two.lineCents, two.discountCents, two.totalCents], [22000, 0, 22000]);
  const three = quote({ serviceId: "rangefinder-align", quantity: 3 });
  // 3 × $110 = $330.00, less 10% = $297.00; bench 3 + floor(2/2) = 4 days + 2 queue.
  assert.deepEqual([three.lineCents, three.discountCents, three.totalCents, three.workingDays], [33000, 3300, 29700, 6]);
});

test("rush adds 40% after the discount, halves bench days (rounded up) and skips the queue", () => {
  const q = quote({ serviceId: "af-calibration", quantity: 3, rush: true });
  // $255.00 − $25.50 = $229.50; + 40% ($91.80) = $321.30. Bench 4 → 2 days, no queue.
  assert.deepEqual([q.totalCents, q.total, q.rushCents, q.workingDays, q.queueDays], [32130, "$321.30", 9180, 2, 0]);
  const six = quote({ serviceId: "sensor-clean", quantity: 6, rush: true });
  // 6 × $65 = $390 − $39 = $351 + $140.40 = $491.40; bench 1 + 2 = 3 → ceil(1.5) = 2.
  assert.deepEqual([six.totalCents, six.workingDays], [49140, 2]);
});

test("services that cannot be rushed refuse rush with the site's reason", () => {
  for (const id of ["element-clean", "mtf-report"]) {
    const q = quote({ serviceId: id, quantity: 1, rush: true });
    assert.deepEqual([q.ok, q.field], [false, "rush"]);
  }
});

test("quantity limits: 1 and 6 are accepted, 0 and 7 refused", () => {
  assert.equal(quote({ serviceId: "sensor-clean", quantity: 1 }).ok, true);
  assert.equal(quote({ serviceId: "sensor-clean", quantity: 6 }).ok, true);
  assert.equal(quote({ serviceId: "sensor-clean", quantity: 0 }).field, "quantity");
  assert.equal(quote({ serviceId: "sensor-clean", quantity: 7 }).field, "quantity");
});

test("working days skip weekends, and weekend drop-offs are refused", () => {
  assert.equal(addWorkingDays("2027-01-08", 1), "2027-01-11", "Friday + 1 = Monday");
  assert.equal(addWorkingDays("2027-01-09", 1), "2027-01-12", "a Saturday drop-off starts Monday");
  assert.equal(quote({ serviceId: "sensor-clean", quantity: 1, dropOffDate: "2027-01-09" }).field, "dropOffDate");
  assert.equal(quote({ serviceId: "sensor-clean", quantity: 1, dropOffDate: "2027-01-05" }).field, "dropOffDate", "past");
  assert.equal(quote({ serviceId: "sensor-clean", quantity: 1, dropOffDate: "2027-01-20" }).ok, true, "today + 14");
  assert.equal(quote({ serviceId: "sensor-clean", quantity: 1, dropOffDate: "2027-01-21" }).field, "dropOffDate", "today + 15");
});

test("the page registers exactly the manifest's agentTools, all local-only", async () => {
  const manifest = await readJson("demo-shop/agent-manifest.json");
  assert.deepEqual(manifest.actions.agentTools, AGENT_TOOLS);
  const { agent } = createFieldcraftAgent();
  const reg = new ActionRegistry();
  const scope = { base: "http://localhost:8083", network: "fieldcraft" };
  agent.registerActions({ register: (d) => reg.register(scope, d) });
  assert.deepEqual(reg.catalog(scope).map((c) => c.name).sort(), [...AGENT_TOOLS].sort());
  assert.ok(reg.catalog(scope).every((c) => c.availability === "local-only"));
  const add = reg.catalog(scope).find((c) => c.name === "add_ticket_item");
  assert.match(add.description, /only when the visitor asks/);
});

test("the estimate read leaves the ticket and the version alone", async () => {
  const { agent } = createFieldcraftAgent();
  await agent.page.add_ticket_item({ serviceId: "sensor-clean", quantity: 1 });
  const before = JSON.stringify(agent.page.getState());
  await agent.page.estimate_turnaround({ serviceId: "af-calibration", quantity: 2 });
  await agent.page.list_calibration_services({});
  assert.equal(JSON.stringify(agent.page.getState()), before);
});

test("the ticket total is the sum of each line's quote", async () => {
  const { agent } = createFieldcraftAgent();
  await agent.page.add_ticket_item({ serviceId: "af-calibration", quantity: 3, rush: true, itemLabel: "Nikon 50mm" });
  await agent.page.add_ticket_item({ serviceId: "shutter-service", quantity: 1 });
  const refused = await agent.page.add_ticket_item({ serviceId: "element-clean", quantity: 1, rush: true });
  assert.equal(refused.field, "rush");
  const state = agent.page.getState();
  assert.deepEqual([state.ticket.lineCount, state.ticket.totalCents, state.version], [2, 32130 + 9500, 2]);
  assert.equal((await agent.page.adjust_ticket_line({ lineId: "L9", quantity: 0 })).field, "lineId");
});

test("adjusting a draft line changes its quantity, re-prices it, and 0 takes it off", async () => {
  const { agent } = createFieldcraftAgent();
  await agent.page.add_ticket_item({ serviceId: "sensor-clean", quantity: 1 });
  await agent.page.add_ticket_item({ serviceId: "shutter-service", quantity: 1 });
  const three = await agent.page.adjust_ticket_line({ lineId: "L1", quantity: 3 });
  assert.deepEqual([three.ok, three.adjusted, three.ticket.totalCents], [true, { lineId: "L1", quantity: 3 }, 17550 + 9500]);
  assert.equal((await agent.page.adjust_ticket_line({ lineId: "L1", quantity: 7 })).field, "quantity");
  const gone = await agent.page.adjust_ticket_line({ lineId: "L1", quantity: 0 });
  assert.deepEqual([gone.ticket.lineCount, gone.ticket.totalCents, agent.page.getState().version], [1, 9500, 4]);
  assert.equal(agent.definitions().find((d) => d.name === "adjust_ticket_line").effect, "write");
});

test("reserving refuses stale versions, a changed total, an empty ticket and bad details", async () => {
  const { agent, ticket } = createFieldcraftAgent();
  const base = { customerName: "Alex Kim", email: "alex@example.com", dropOffDate: "2027-01-08" };
  assert.match((await agent.page.reserve_job_ticket({ ...base, expectedVersion: 0, expectedTotalCents: 0 })).reason, /empty/);
  await agent.page.add_ticket_item({ serviceId: "sensor-clean", quantity: 1 });
  const cases = [
    [{ ...base, expectedVersion: 0, expectedTotalCents: 6500 }, "expectedVersion"],
    [{ ...base, expectedVersion: 2, expectedTotalCents: 6500 }, "expectedVersion"],
    [{ ...base, expectedVersion: 1, expectedTotalCents: 6400 }, "expectedTotalCents"],
    [{ ...base, customerName: "   ", expectedVersion: 1, expectedTotalCents: 6500 }, "customerName"],
    [{ ...base, email: "alex@example", expectedVersion: 1, expectedTotalCents: 6500 }, "email"],
    [{ ...base, dropOffDate: "2027-01-09", expectedVersion: 1, expectedTotalCents: 6500 }, "dropOffDate"],
  ];
  for (const [args, field] of cases) assert.equal((await agent.page.reserve_job_ticket(args)).field, field, field);
  assert.equal(ticket.reservations.length, 0);
  assert.equal(ticket.lines.length, 1);
});

test("an approved reservation stores a signed receipt and clears the ticket; text at maxLength is accepted", async () => {
  const { agent, ticket } = createFieldcraftAgent();
  await agent.page.add_ticket_item({ serviceId: "rangefinder-align", quantity: 3 });
  const state = agent.page.getState();
  const args = { customerName: ` ${"A".repeat(78)} `, email: `${"e".repeat(108)}@example.com`, dropOffDate: "2027-01-20", notes: "n".repeat(300), expectedVersion: state.version, expectedTotalCents: state.ticket.totalCents };
  const result = await agent.page.reserve_job_ticket(args);
  assert.equal(result.ok, true, result.reason);
  assert.match(result.code, /^FC-[A-Z2-9]{6}$/);
  assert.equal(result.total, "$297.00");
  const record = ticket.reservations[0];
  assert.equal(record.customerName, "A".repeat(78), "trimmed");
  const { type, code, items, totalCents, dropOffDate, readyBy, issuedAt } = record;
  assert.equal(await verifyPayload({ type, code, items, totalCents, dropOffDate, readyBy, issuedAt }, record.signature, record.publicKeyJwk), true);
  assert.equal(ticket.lines.length, 0);
  assert.equal(agent.page.getState().latestReservation.code, result.code);
  assert.ok(!JSON.stringify(result).includes(args.email.trim()), "the email is not echoed back to the model");
});

test("the downloaded receipt holds the signed payload, so anyone can verify the file", async () => {
  const { agent, ticket } = createFieldcraftAgent();
  await agent.page.add_ticket_item({ serviceId: "rangefinder-align", quantity: 3, itemLabel: "Leica M6" });
  await agent.page.add_ticket_item({ serviceId: "af-calibration", quantity: 1, rush: true });
  const state = agent.page.getState();
  const reserved = await agent.page.reserve_job_ticket({ customerName: " Alex Kim ", email: "alex@example.com", dropOffDate: "2027-01-08", notes: "Call first", expectedVersion: state.version, expectedTotalCents: state.ticket.totalCents });
  assert.equal(reserved.ok, true, reserved.reason);
  const record = ticket.reservations[0];
  // What a visitor gets: the file's text, parsed again.
  const receipt = JSON.parse(JSON.stringify(receiptExport(record)));
  assert.deepEqual(receipt, JSON.parse(JSON.stringify(receiptExport(record))), "the same reservation gives the same receipt");
  assert.equal(receiptFilename(receipt.code), `fieldcraft-receipt-${reserved.code}.json`);
  assert.deepEqual([receipt.type, receipt.issuer, receipt.code], ["fieldcraft/job-receipt/v1", "Fieldcraft Optical", reserved.code]);
  // 3 × $110 less 10% = $297.00; 1 × $85 rush +40% = $119.00. Ready: 6 working days from Fri Jan 8.
  assert.deepEqual(receipt.summary, {
    items: [
      { service: "Rangefinder alignment", quantity: 3, rush: false, itemLabel: "Leica M6", total: "$297.00" },
      { service: "Lens autofocus calibration", quantity: 1, rush: true, total: "$119.00" },
    ],
    total: "$416.00",
    dropOff: "Fri, Jan 8, 2027",
    readyBy: "Mon, Jan 18, 2027",
    payment: "At drop-off. Nothing was charged online.",
  });
  assert.deepEqual(receipt.visitor, { name: "Alex Kim", email: "alex@example.com", notes: "Call first" });
  assert.deepEqual(Object.keys(receipt.payload).sort(), ["code", "dropOffDate", "issuedAt", "items", "readyBy", "totalCents", "type"]);
  assert.equal(await verifyPayload(receipt.payload, receipt.signature, receipt.publicKeyJwk), true);
  assert.equal(await sha256Hex(canonicalJson(receipt.payload)), receipt.receiptSha256);
  assert.equal(await keyFingerprint(receipt.publicKeyJwk), receipt.keyFingerprint);
  assert.equal(await verifyPayload({ ...receipt.payload, totalCents: 100 }, receipt.signature, receipt.publicKeyJwk), false);
});

test("the receipt controls leave the page's data-oaw bindings as they were", async () => {
  const html = await readText("demo-shop/index.html");
  const values = (attribute) => [...html.matchAll(new RegExp(`${attribute}="([^"]*)"`, "g"))].map((m) => m[1]);
  assert.deepEqual(values("data-oaw-action"), ["estimate_turnaround", "reserve_job_ticket"]);
  assert.deepEqual(values("data-oaw-param"), ["serviceId", "quantity", "dropOffDate", "rush", "customerName", "email", "dropOffDate", "notes"]);
  assert.deepEqual(values("data-oaw-state"), ["benchQueue", "hours", "address", "demoNote", "volumeDiscount", "rushPolicy", "warranty", "notOffered"]);
  for (const id of ["receipt-download", "receipt-print", "print-claim"]) assert.ok(html.includes(`id="${id}"`), id);
});

test("the confirmation hook shows the hand-checked details, and declining changes nothing", async () => {
  const shown = [];
  const { agent, ticket } = createFieldcraftAgent({ onConfirm: async (content) => { shown.push(content); return false; } });
  await agent.page.add_ticket_item({ serviceId: "mtf-report", quantity: 1 });
  await agent.page.add_ticket_item({ serviceId: "af-calibration", quantity: 1, itemLabel: "Leica 35mm" });
  await agent.page.add_ticket_item({ serviceId: "sensor-clean", quantity: 2 });
  const state = agent.page.getState();
  const item = { action: "reserve_job_ticket", origin: "http://localhost:8083", effect: "irreversible", arguments: { customerName: " Alex ", email: "a@b.co", dropOffDate: "2027-01-11", expectedVersion: state.version, expectedTotalCents: state.ticket.totalCents } };
  const confirmed = await agent.confirmHook(async () => true)([item]);
  assert.equal(confirmed, false);
  const details = shown[0].details;
  assert.equal(shown[0].confirm, "Reserve the bench slot");
  assert.equal(details.Total, "$375.00", "$160 + $85 + 2 × $65");
  assert.equal(details.Name, "Alex");
  assert.match(details.Items, /1 × Collimation and MTF bench report: \$160\.00; 1 × Lens autofocus calibration for Leica 35mm: \$85\.00; 2 × Sensor wet clean and inspection: \$130\.00/);
  // Slowest line: autofocus, 3 bench + 2 queue = 5 working days from Mon Jan 11 → Mon Jan 18.
  assert.equal(details["Ready by"], "Mon, Jan 18, 2027");
  assert.equal(ticket.reservations.length, 0);
  await assert.rejects(agent.confirmHook(async () => true)([{ ...item, arguments: { ...item.arguments, expectedVersion: 0 } }]), /Stale version/);
});

test("the bridge shares only the two reads, with '*', and the same schemas as the page", async () => {
  const { registerActions } = await import("../demo-shop/bridge/bridge-actions.js");
  const shared = [];
  registerActions({ register: (d) => shared.push(d) });
  const { agent } = createFieldcraftAgent();
  const page = Object.fromEntries(agent.definitions().map((d) => [d.name, d]));
  assert.deepEqual(shared.map((d) => [d.name, d.effect, d.availability, d.callerOrigins]), [["list_calibration_services", "read", "bridge", ["*"]], ["estimate_turnaround", "read", "bridge", ["*"]]]);
  for (const d of shared) {
    assert.deepEqual(d.inputSchema, page[d.name].inputSchema, `${d.name} schema parity`);
    assert.equal(d.description, page[d.name].description);
  }
  const reg = new ActionRegistry();
  for (const d of shared) reg.register({ base: "http://localhost:8083", network: "fieldcraft" }, d);
  const bridged = await shared[1].execute({ serviceId: "af-calibration", quantity: 1 });
  assert.deepEqual(bridged, await agent.page.estimate_turnaround({ serviceId: "af-calibration", quantity: 1 }));
  const listed = await shared[0].execute({});
  assert.match(listed.pageFacts.unavailable, /needs a browser/, "in Node the page facts say why they are missing");
  assert.equal(listed.services.length, 7);
});
