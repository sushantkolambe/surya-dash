import { test } from "node:test";
import assert from "node:assert/strict";
import { smoothPath } from "./smooth.ts";

test("smoothPath handles empty and single points", () => {
  assert.equal(smoothPath([]), "");
  assert.equal(smoothPath([[1, 2]]), "M1,2");
});

test("smoothPath control points stay within each segment's range", () => {
  const pts: [number, number][] = [[0, 100], [10, 100], [20, 0], [30, 50], [40, 50], [50, 90]];
  const nums = smoothPath(pts).slice(1).split(/[C ,]/).filter(Boolean).map(Number);
  const ys = nums.filter((_, i) => i % 2 === 1).slice(1); // skip the start point's y
  for (let s = 0; s < pts.length - 1; s++) {
    const lo = Math.min(pts[s][1], pts[s + 1][1]), hi = Math.max(pts[s][1], pts[s + 1][1]);
    for (const y of ys.slice(s * 3, s * 3 + 3)) assert.ok(y >= lo - 1e-9 && y <= hi + 1e-9, `segment ${s}: ${y} outside ${lo}..${hi}`);
  }
});
