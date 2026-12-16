import { test } from "node:test";
import assert from "node:assert/strict";
import { withLatest } from "./latest.ts";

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
