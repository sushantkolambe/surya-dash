import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeRows, windows } from "./sync-daily.mjs";

test("windows splits into inclusive 7-day chunks", () => {
  assert.deepEqual(windows("2026-01-01", "2026-01-16"), [
    ["2026-01-01", "2026-01-07"],
    ["2026-01-08", "2026-01-14"],
    ["2026-01-15", "2026-01-16"],
  ]);
  assert.deepEqual(windows("2026-01-01", "2026-01-01"), [["2026-01-01", "2026-01-01"]]);
});

test("mergeRows fills gaps, later values win, output sorted", () => {
  const merged = mergeRows(
    [{ date: "2026-01-03", kwh: "4" }, { date: "2026-01-01", kwh: "1" }],
    [{ date: "2026-01-02", kwh: "2" }, { date: "2026-01-03", kwh: "5" }],
  );
  assert.deepEqual(merged.map((r) => `${r.date}=${r.kwh}`), ["2026-01-01=1", "2026-01-02=2", "2026-01-03=5"]);
});
