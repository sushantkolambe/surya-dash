export type Point = [x: number, y: number];

/**
 * A smooth SVG path through points sorted by x, using monotone cubic tangents (Fritsch-Carlson),
 * so the curve never bulges past its neighbours: power never dips below zero or above a peak it did not reach.
 */
export function smoothPath(p: Point[]): string {
  const n = p.length;
  if (n === 0) return "";
  if (n === 1) return `M${p[0][0]},${p[0][1]}`;
  const d = p.slice(1).map(([x, y], i) => {
    const dx = x - p[i][0];
    return dx === 0 ? 0 : (y - p[i][1]) / dx;
  });
  const t = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      t[i] = t[i + 1] = 0;
      continue;
    }
    const a = t[i] / d[i], b = t[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * d[i];
      t[i + 1] = k * b * d[i];
    }
  }
  const r = (v: number) => Math.round(v * 100) / 100;
  let path = `M${r(p[0][0])},${r(p[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = (p[i + 1][0] - p[i][0]) / 3;
    path += `C${r(p[i][0] + h)},${r(p[i][1] + t[i] * h)} ${r(p[i + 1][0] - h)},${r(p[i + 1][1] - t[i + 1] * h)} ${r(p[i + 1][0])},${r(p[i + 1][1])}`;
  }
  return path;
}
