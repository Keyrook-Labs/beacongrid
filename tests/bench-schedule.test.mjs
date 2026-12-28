// Fieldcraft Optical's bench schedule builder, behind the estimator's visual timeline:
// drop-off, bench queue, bench days, weekends, the ready day and the warranty, always equal
// to the quote the page and the bridge give.
import assert from "node:assert/strict";
import test from "node:test";
import { Clock, RULES, SERVICES, addDays, benchSchedule, quote } from "../demo-shop/fieldcraft-core.js";

// Monday 4 January 2027, 10:00 local time.
Clock.now = () => new Date(2027, 0, 4, 10);

const kinds = (s) => s.days.map((d) => `${d.weekday}:${d.kind}`);

test("Monday drop-off, one autofocus calibration: 2 queue days, 3 bench days, ready next Monday", () => {
  const s = benchSchedule({ serviceId: "af-calibration", quantity: 1 });
  assert.deepEqual([s.ok, s.queueDays, s.benchDays, s.workingDays, s.ready.iso, s.warrantyDays], [true, 2, 3, 5, "2027-01-11", 90]);
  assert.deepEqual(kinds(s), ["Mon:dropoff", "Tue:queue", "Wed:queue", "Thu:bench", "Fri:bench", "Sat:weekend", "Sun:weekend", "Mon:bench"]);
  assert.deepEqual(s.dropOff, { iso: "2027-01-04", weekday: "Mon", day: 4, month: "Jan" });
  assert.equal(s.summary, "Drop-off Mon → 2d bench queue → 3d collimator service → Ready Mon · 90-day warranty");
});

test("rush skips the queue and halves the bench days", () => {
  const s = benchSchedule({ serviceId: "af-calibration", quantity: 1, rush: true });
  assert.deepEqual(kinds(s), ["Mon:dropoff", "Tue:bench", "Wed:bench"]);
  assert.equal(s.summary, "Drop-off Mon → queue skipped → 2d collimator service → Ready Wed · 90-day warranty");
  assert.equal(s.quote.total, "$119.00", "$85 + 40%");
});

test("more units add bench days, and an acronym in a stage name keeps its capitals", () => {
  const one = benchSchedule({ serviceId: "rangefinder-align", quantity: 1 });
  const three = benchSchedule({ serviceId: "rangefinder-align", quantity: 3 });
  const five = benchSchedule({ serviceId: "rangefinder-align", quantity: 5 });
  assert.deepEqual([one.benchDays, three.benchDays, five.benchDays], [3, 4, 5]);
  assert.ok(one.ready.iso < three.ready.iso && three.ready.iso < five.ready.iso);
  assert.match(benchSchedule({ serviceId: "mtf-report", quantity: 1 }).summary, /2d MTF report → Ready Fri/);
});

test("every service, quantity, rush and drop-off day agrees with its quote", () => {
  let checked = 0;
  for (const service of SERVICES) {
    for (let quantity = 1; quantity <= RULES.maxQuantity; quantity++) {
      for (const rush of service.rush ? [false, true] : [false]) {
        for (let ahead = 0; ahead <= RULES.dropOffWindowDays; ahead++) {
          const args = { serviceId: service.id, quantity, rush, dropOffDate: addDays("2027-01-04", ahead) };
          const q = quote(args);
          const s = benchSchedule(args);
          if (!q.ok) {
            assert.deepEqual(s, q, "a refused quote has no schedule");
            continue;
          }
          const work = s.days.filter((d) => d.kind === "queue" || d.kind === "bench");
          assert.equal(work.length, q.workingDays);
          assert.equal(work.filter((d) => d.kind === "queue").length, q.queueDays);
          assert.equal(s.days.at(-1).iso, q.readyBy.iso);
          assert.ok(work.every((d) => d.weekday !== "Sat" && d.weekday !== "Sun"));
          s.days.forEach((d, i) => assert.equal(d.iso, addDays(q.dropOff.iso, i), "one cell per calendar day"));
          checked++;
        }
      }
    }
  }
  assert.ok(checked > 500);
});

test("refusals come back as the quote's own: weekend drop-off and no-rush services", () => {
  assert.equal(benchSchedule({ serviceId: "sensor-clean", quantity: 1, dropOffDate: "2027-01-09" }).field, "dropOffDate");
  assert.equal(benchSchedule({ serviceId: "element-clean", quantity: 1, rush: true }).field, "rush");
  assert.equal(benchSchedule({ serviceId: "sensor-clean", quantity: 7 }).field, "quantity");
});
