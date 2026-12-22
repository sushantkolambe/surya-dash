import { test } from "node:test";
import assert from "node:assert/strict";
import { calibrate, expectedCurve, sunPerDay } from "./forecast.ts";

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
