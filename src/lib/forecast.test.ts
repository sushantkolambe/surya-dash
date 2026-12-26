import { test } from "node:test";
import assert from "node:assert/strict";
import { calibrate, expectedCurve, health, healthSpans, sunPerDay } from "./forecast.ts";

const hourly = {
  time: ["2026-12-16T11:00", "2026-12-16T12:00", "2026-12-17T12:00", "2026-12-17T13:00"],
  global_tilted_irradiance: [400, 600, 800, null],
};

test("hourly W/m² add up to kWh/m² per day, a missing hour counting as none", () => {
  assert.deepEqual([...sunPerDay(hourly)], [["2026-12-16", 1], ["2026-12-17", 0.8]]);
});

test("the factor is the median ratio, so one bad day does not move it", () => {
  const dates = Array.from({ length: 9 }, (_, i) => `2026-12-0${i + 1}`);
  const sun = new Map(dates.map((d) => [d, 5]));
  const actual = dates.map((date, i) => ({ date, kwh: i === 0 ? 1 : 10 })); // day 1: the inverter tripped
  assert.equal(calibrate(actual, sun), 2);
});

test("fewer than 7 usable days give no factor", () => {
  const sun = new Map([["2026-12-01", 5], ["2026-12-02", 0.1]]); // the second is too dark to count
  assert.equal(calibrate([{ date: "2026-12-01", kwh: 10 }, { date: "2026-12-02", kwh: 1 }], sun), null);
});

test("the expected curve covers one day, each hour drawn at its middle", () => {
  assert.deepEqual(expectedCurve(hourly, "2026-12-16", 2), [
    { minutes: 630, watts: 800 },
    { minutes: 690, watts: 1200 },
  ]);
});

test("health compares the last 3 weeks with the same season in earlier years", () => {
  const first = "2024-01-01", last = "2026-12-16";
  const spans = healthSpans(first, last);
  assert.deepEqual(spans[0], { start: "2026-11-26", end: last });
  assert.equal(spans.length, 3); // this year, 2025 and 2024
  const dates: string[] = [];
  for (let t = Date.parse(first); t <= Date.parse(last); t += 864e5) dates.push(new Date(t).toISOString().slice(0, 10));
  const sun = new Map(dates.map((d) => [d, 5]));
  // summers do twice as well and must not count; the last 3 weeks make 8 kWh where December normally makes 10
  const actual = dates.map((date) => ({ date, kwh: date >= "2026-11-26" ? 8 : /-(11|12)-/.test(date) ? 10 : 20 }));
  assert.equal(health(actual, sun, spans), 0.8);
  assert.equal(health(actual.slice(0, -10), sun, spans), null); // too few recent days
  assert.equal(health(actual, sun, spans.slice(0, 1)), null); // no earlier year
});
