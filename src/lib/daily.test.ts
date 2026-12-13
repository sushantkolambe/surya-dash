import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate, bucket, parseDaily } from "./daily.ts";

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
