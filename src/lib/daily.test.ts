import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate, bucket, parseDaily, yearEarlier } from "./daily.ts";

const csv = "date,kwh\n2025-12-30,4.5\n2025-12-31,5\n2026-01-01,3.25\nbad,row\n2026-01-02,x\n";

test("parseDaily keeps valid rows only", () => {
  assert.deepEqual(parseDaily(csv), [
    { date: "2025-12-30", kwh: 4.5 },
    { date: "2025-12-31", kwh: 5 },
    { date: "2026-01-01", kwh: 3.25 },
  ]);
  assert.deepEqual(parseDaily(""), []);
});

test("aggregate sums months and years", () => {
  const days = parseDaily(csv);
  assert.deepEqual(aggregate(days, "month").map((b) => [b.key, b.kwh]), [["2025-12", 9.5], ["2026-01", 3.3]]);
  assert.deepEqual(aggregate(days, "year").map((b) => [b.key, b.kwh]), [["2025", 9.5], ["2026", 3.3]]);
  assert.equal(aggregate(days, "day").length, 3);
});

test("bucket maps to 0..4", () => {
  assert.equal(bucket(0, 10), 0);
  assert.equal(bucket(1, 10), 1);
  assert.equal(bucket(10, 10), 4);
  assert.equal(bucket(5, 0), 0);
});

test("yearEarlier stops at the same date in the running period only", () => {
  const days = [
    { date: "2024-12-01", kwh: 1 },
    { date: "2024-12-20", kwh: 2 },
    { date: "2025-01-01", kwh: 4 },
    { date: "2025-12-01", kwh: 8 },
    { date: "2025-12-16", kwh: 16 },
    { date: "2025-12-17", kwh: 32 },
    { date: "2026-12-16", kwh: 64 },
  ];
  assert.equal(yearEarlier(days, "2026-12"), 24); // running: the 17th is left out
  assert.equal(yearEarlier(days, "2026"), 28);
  assert.equal(yearEarlier(days, "2025-12"), 3); // finished: the whole month
  assert.equal(yearEarlier(days, "2025"), null); // 2024 is not on record from January
});
