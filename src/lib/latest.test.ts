import { test } from "node:test";
import assert from "node:assert/strict";
import { settleForNight, sinceMidnight, withLatest } from "./latest.ts";

const live = { watts: 0, updated: "2026-12-14 08:00:10", stale: true, todayKwh: 1 };
const at = (t: string) => Date.parse(`${t.replace(" ", "T")}+05:30`);

test("a newer curve point replaces plant/data's watts and time", () => {
  const got = withLatest(live, [{ time: "2026-12-14 09:30", watts: 812 }], at("2026-12-14 09:33"));
  assert.deepEqual(got, { watts: 812, updated: "2026-12-14 09:30:00", stale: false, todayKwh: 1 });
});

test("a curve point a few minutes older still gives the watts plant/data reports as 0", () => {
  const got = withLatest(live, [{ time: "2026-12-14 07:55", watts: 90 }], at("2026-12-14 08:01"));
  assert.deepEqual(got, { ...live, watts: 90 });
});

test("a point over half an hour older, or an empty curve, keeps plant/data", () => {
  assert.equal(withLatest(live, [{ time: "2026-12-14 07:20", watts: 90 }], 0), live);
  assert.equal(withLatest(live, [], 0), live);
});

test("silence at night reads as 0 W, but silence by day or after a strong evening reading stays stale", () => {
  const settle = (watts: number, updated: string, now: string) => {
    const { watts: w, stale, asleep } = settleForNight({ ...live, watts, updated: `2026-12-14 ${updated}:00` }, at(now));
    return { w, stale, asleep };
  };
  const off = { w: 0, stale: false, asleep: true };
  assert.deepEqual(settle(15, "17:49", "2026-12-14 19:00"), off);
  assert.deepEqual(settle(15, "17:49", "2026-12-15 06:30"), off);
  assert.deepEqual(settle(600, "17:05", "2026-12-14 20:30"), off); // dark, whatever the last reading was
  assert.deepEqual(settle(15, "17:49", "2026-12-14 18:20"), { w: 15, stale: false, asleep: false }); // may still be uploading
  assert.deepEqual(settle(600, "17:05", "2026-12-14 18:30"), { w: 600, stale: true, asleep: false });
  assert.deepEqual(settle(15, "17:49", "2026-12-15 10:00"), { w: 15, stale: true, asleep: false }); // an outage, not night
});

test("yesterday's total is not today's: 0 from midnight IST until the first reading of the day", () => {
  assert.equal(sinceMidnight(live, at("2026-12-14 23:59:00")).todayKwh, 1);
  assert.equal(sinceMidnight(live, at("2026-12-15 00:01:00")).todayKwh, 0);
});
