// Fieldcraft Optical's catalog and business rules. No DOM: the page (shop.js) and the
// action bridge (bridge/bridge-actions.js) both import this module, so a partner site
// gets the same quote the page shows.

/** The bench's services. Prices in cents; benchDays are working days on the bench; stage names that work on the schedule. */
export const SERVICES = Object.freeze([
  { id: "af-calibration", stage: "Collimator service", name: "Lens autofocus calibration", detail: "Front- and back-focus correction on the collimator, per lens.", priceCents: 8500, benchDays: 3, rush: true },
  { id: "sensor-clean", stage: "Sensor clean", name: "Sensor wet clean and inspection", detail: "Swab clean, dust map and hot-pixel check.", priceCents: 6500, benchDays: 1, rush: true },
  { id: "element-clean", stage: "Element cleaning", name: "Internal element cleaning", detail: "Haze and fungus removal. Needs 48 hours of drying, so no rush service.", priceCents: 14000, benchDays: 5, rush: false },
  { id: "aperture-service", stage: "Aperture service", name: "Aperture blade service", detail: "Degrease, re-seat and time the blades.", priceCents: 12000, benchDays: 4, rush: true },
  { id: "shutter-service", stage: "Shutter service", name: "Shutter speed test and service", detail: "Film bodies: measured at every speed, adjusted and logged.", priceCents: 9500, benchDays: 4, rush: true },
  { id: "rangefinder-align", stage: "Rangefinder alignment", name: "Rangefinder alignment", detail: "Vertical and horizontal patch alignment at infinity and close focus.", priceCents: 11000, benchDays: 3, rush: true },
  { id: "mtf-report", stage: "MTF report", name: "Collimation and MTF bench report", detail: "Centering check with a printed MTF chart. Runs on a fixed schedule, so no rush service.", priceCents: 16000, benchDays: 2, rush: false },
]);

/** Pricing and scheduling rules, shown on the page in the same words. */
export const RULES = Object.freeze({
  maxQuantity: 6,
  volumeFrom: 3,
  volumeDiscountPct: 10,
  rushSurchargePct: 40,
  queueDays: 2,
  maxTicketLines: 8,
  dropOffWindowDays: 14,
  warrantyDays: 90,
});

export const SERVICE_IDS = SERVICES.map((s) => s.id);
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The clock. Tests replace Clock.now to pin "today". */
export const Clock = { now: () => new Date() };

export const money = (cents) => `$${(cents / 100).toFixed(2)}`;

/** Today's date in the visitor's time zone, as YYYY-MM-DD. */
export function todayIso() {
  const d = Clock.now();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const parse = (iso) => new Date(`${iso}T00:00:00Z`);
const iso = (date) => date.toISOString().slice(0, 10);
const isWeekend = (date) => date.getUTCDay() === 0 || date.getUTCDay() === 6;

/** A date in both forms the model needs: {iso, label}, such as "Tue, Jan 5, 2027". */
export function describeDate(value) {
  const d = parse(value);
  return { iso: value, label: `${DAY_NAMES[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}` };
}

/** Add whole days to a YYYY-MM-DD date. */
export function addDays(value, days) {
  const d = parse(value);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}

/** The first working day on or after a date (the bench is closed on weekends). */
export function nextWorkingDay(value) {
  let d = value;
  while (isWeekend(parse(d))) d = addDays(d, 1);
  return d;
}

/** Count forward a number of working days from a drop-off date. */
export function addWorkingDays(value, days) {
  let d = nextWorkingDay(value);
  for (let left = days; left > 0;) {
    d = addDays(d, 1);
    if (!isWeekend(parse(d))) left--;
  }
  return d;
}

export const findService = (id) => SERVICES.find((s) => s.id === id) || null;

/**
 * Check a drop-off date: a working day from today to dropOffWindowDays ahead.
 *
 * :return: null when it is accepted, or a refusal.
 */
export function checkDropOff(value) {
  const today = todayIso();
  const last = addDays(today, RULES.dropOffWindowDays);
  if (value < today) return { ok: false, field: "dropOffDate", reason: `The drop-off date ${value} is in the past. Today is ${describeDate(today).label}.` };
  if (value > last) return { ok: false, field: "dropOffDate", reason: `Drop-offs can be booked up to ${RULES.dropOffWindowDays} days ahead, until ${describeDate(last).label}.` };
  if (isWeekend(parse(value))) return { ok: false, field: "dropOffDate", reason: `${describeDate(value).label} is a weekend. The bench takes drop-offs Monday to Friday.` };
  return null;
}

/**
 * Price and schedule one service line: the same function behind the page's estimator,
 * the ticket and the bridge's estimate_turnaround.
 *
 * :param args: {serviceId, quantity, rush, dropOffDate}
 * :return: The quote, or {ok: false, field, reason}.
 */
export function quote({ serviceId, quantity = 1, rush = false, dropOffDate }) {
  const service = findService(serviceId);
  if (!service) return { ok: false, field: "serviceId", reason: `Unknown service ${serviceId}. Choose one of: ${SERVICE_IDS.join(", ")}.` };
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > RULES.maxQuantity) return { ok: false, field: "quantity", reason: `Quantity must be 1 to ${RULES.maxQuantity}.` };
  if (rush && !service.rush) return { ok: false, field: "rush", reason: `${service.name} cannot be rushed: ${service.detail}` };
  const drop = dropOffDate || nextWorkingDay(todayIso());
  if (dropOffDate) {
    const refused = checkDropOff(dropOffDate);
    if (refused) return refused;
  }
  const lineCents = service.priceCents * quantity;
  const discountCents = quantity >= RULES.volumeFrom ? Math.round((lineCents * RULES.volumeDiscountPct) / 100) : 0;
  const subtotalCents = lineCents - discountCents;
  const rushCents = rush ? Math.round((subtotalCents * RULES.rushSurchargePct) / 100) : 0;
  const totalCents = subtotalCents + rushCents;
  const benchDays = service.benchDays + Math.floor((quantity - 1) / 2);
  const workingDays = rush ? Math.ceil(benchDays / 2) : benchDays + RULES.queueDays;
  const readyBy = addWorkingDays(drop, workingDays);
  return {
    ok: true,
    serviceId: service.id,
    service: service.name,
    quantity,
    rush: !!rush,
    unitPrice: money(service.priceCents),
    lineCents,
    discountCents,
    discount: money(discountCents),
    rushCents,
    rushSurcharge: money(rushCents),
    totalCents,
    total: money(totalCents),
    workingDays,
    queueDays: rush ? 0 : RULES.queueDays,
    dropOff: describeDate(drop),
    readyBy: describeDate(readyBy),
  };
}

/** A calendar day as the bench schedule prints it: {iso, weekday: "Mon", day: 4, month: "Jan"}. */
export function dayParts(value) {
  const d = parse(value);
  return { iso: value, weekday: DAY_NAMES[d.getUTCDay()], day: d.getUTCDate(), month: MONTHS[d.getUTCMonth()] };
}

/**
 * The bench schedule of one quote, for the page's visual timeline: the drop-off day, then
 * every calendar day up to the ready day, marked queue, bench or weekend (closed).
 *
 * :param args: {serviceId, quantity, rush, dropOffDate}, as for quote().
 * :return: {ok, quote, stage, queueDays, benchDays, workingDays, dropOff, ready, days,
 *   warrantyDays, summary}, or the quote's refusal.
 */
export function benchSchedule(args) {
  const q = quote(args);
  if (!q.ok) return q;
  const { stage } = findService(q.serviceId);
  const days = [{ ...dayParts(q.dropOff.iso), kind: "dropoff" }];
  for (let date = q.dropOff.iso, worked = 0; worked < q.workingDays;) {
    date = addDays(date, 1);
    if (isWeekend(parse(date))) {
      days.push({ ...dayParts(date), kind: "weekend" });
      continue;
    }
    worked++;
    days.push({ ...dayParts(date), kind: worked <= q.queueDays ? "queue" : "bench" });
  }
  const benchDays = q.workingDays - q.queueDays;
  const dropOff = dayParts(q.dropOff.iso);
  const ready = dayParts(q.readyBy.iso);
  const queue = q.queueDays ? `${q.queueDays}d bench queue` : "queue skipped";
  return {
    ok: true,
    quote: q,
    stage,
    queueDays: q.queueDays,
    benchDays,
    workingDays: q.workingDays,
    dropOff,
    ready,
    days,
    warrantyDays: RULES.warrantyDays,
    summary: `Drop-off ${dropOff.weekday} → ${queue} → ${benchDays}d ${stage.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())} → Ready ${ready.weekday} · ${RULES.warrantyDays}-day warranty`,
  };
}

/** The catalog as the model reads it: prices both as shown and in cents. */
export function catalog() {
  return SERVICES.map((s) => ({ id: s.id, name: s.name, detail: s.detail, price: money(s.priceCents), priceCents: s.priceCents, benchDays: s.benchDays, rushAvailable: s.rush }));
}

/** The rules in plain words, for the read action and the page. */
export function rulesText() {
  return {
    volumeDiscount: `${RULES.volumeDiscountPct}% off a line of ${RULES.volumeFrom} or more of the same service.`,
    rush: `Rush adds ${RULES.rushSurchargePct}% to the line, halves the bench days and skips the queue. Not available for every service.`,
    queue: `Standard jobs wait ${RULES.queueDays} working days in the queue before the bench time starts.`,
    multiples: "Each two extra units of a service add one bench day.",
    dropOff: `Drop-offs Monday to Friday, booked up to ${RULES.dropOffWindowDays} days ahead.`,
    maxQuantity: `Up to ${RULES.maxQuantity} of one service per ticket line, and ${RULES.maxTicketLines} lines per ticket.`,
  };
}

/** Parameter specs shared by the page and the bridge, so both publish the same schema. */
export const PARAMS = {
  serviceId: { enum: SERVICE_IDS, required: true, description: "Service id from website_list_calibration_services." },
  quantity: { type: "integer", min: 1, max: RULES.maxQuantity, required: true, description: "How many items need this service." },
  rush: { type: "boolean", description: "Rush service. Leave out unless the visitor asks for it." },
  dropOffDate: { type: "string", format: "date", description: "Drop-off date, YYYY-MM-DD, a weekday within 14 days. Leave out for the next working day." },
};

/**
 * The two public reads, as agentify-dom action specs.
 *
 * :param facts: An async function that returns the page's facts (hours, address...).
 * :return: The action specs for createDomAgent.
 */
export function publicReadSpecs(facts) {
  return {
    list_calibration_services: {
      effect: "read",
      description: "Read Fieldcraft Optical's services (ids, prices, bench days, rush), pricing rules, today's date and the page's facts: hours, address, bench queue and policies. Changes nothing. Call it before answering about services, prices or hours.",
      params: {},
      run: async () => ({ today: describeDate(todayIso()), services: catalog(), rules: rulesText(), pageFacts: await facts() }),
    },
    estimate_turnaround: {
      effect: "read",
      description: "Price one service line and give its ready-by date, using the bench's own rules. Changes nothing and books nothing. Call it for any price or date question; never work out totals yourself.",
      params: { ...PARAMS },
      run: (args) => quote(args),
    },
  };
}
