// Pure helpers that turn Open-Meteo's sunlight on the panels into expected kWh. No Next.js imports, so `node --test` runs them.
import type { Day } from "@/lib/daily";

/** Open-Meteo's hourly block: local times "YYYY-MM-DDTHH:mm" and W/m² on the tilted panels, each the mean of the hour before. */
export type Hourly = { time: string[]; global_tilted_irradiance: (number | null)[] };

/** kWh/m² that fell on the panels each day: the hourly means in W/m² add up to Wh/m². */
export function sunPerDay(h: Hourly): Map<string, number> {
  const days = new Map<string, number>();
  h.time.forEach((t, i) => days.set(t.slice(0, 10), (days.get(t.slice(0, 10)) ?? 0) + (h.global_tilted_irradiance[i] ?? 0) / 1000));
  return days;
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** Median kWh per kWh/m² over days that have both a reading and enough sunlight to judge by; null with fewer than `min`. */
function medianRatio(usable: Day[], sun: Map<string, number>, min: number): number | null {
  if (usable.length < min) return null;
  return median(usable.map((d) => d.kwh / sun.get(d.date)!));
}
const usableDays = (actual: Day[], sun: Map<string, number>) => actual.filter((d) => d.kwh > 0 && (sun.get(d.date) ?? 0) > 0.5);

/**
 * kWh this system makes per kWh/m² of sunlight, the median over recent days that have both a reading and a forecast.
 * One number holds panel area, efficiency, inverter losses, dust and shade, so no spec sheet is needed;
 * the median keeps a day the inverter was off, or the forecast missed a storm, from moving it.
 * Null below 7 days: too few to trust.
 */
export function calibrate(actual: Day[], sun: Map<string, number>, days = 30): number | null {
  return medianRatio(usableDays(actual, sun).slice(-days), sun, 7);
}

export type Span = { start: string; end: string };
const DAY_MS = 864e5;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * The 21 days up to the last reading, then the month around those same dates in each earlier year on record.
 * Same season only: this system makes 1.45 kWh per kWh/m² in August and 2.0 in May, every year.
 */
export function healthSpans(first: string, last: string): Span[] {
  const end = Date.parse(last);
  const spans = [{ start: iso(end - 20 * DAY_MS), end: last }];
  for (let years = 1; ; years++) {
    const middle = end - (10 + 365.25 * years) * DAY_MS;
    const span = { start: iso(middle - 15 * DAY_MS), end: iso(middle + 15 * DAY_MS) };
    if (span.start < first) return spans;
    spans.push(span);
  }
}

/** Output per unit of sunlight in the first span against the median of the others: 1 is normal. Null without enough days. */
export function health(actual: Day[], sun: Map<string, number>, spans: Span[]): number | null {
  const usable = usableDays(actual, sun);
  const [recent, ...earlier] = spans.map((s) => medianRatio(usable.filter((d) => d.date >= s.start && d.date <= s.end), sun, 15));
  const normal = earlier.filter((r) => r !== null);
  if (recent === null || !normal.length) return null;
  return recent / median(normal);
}

/** Expected watts through one day, placed at the middle of each hour the forecast averages. */
export function expectedCurve(h: Hourly, date: string, factor: number): { minutes: number; watts: number }[] {
  return h.time.flatMap((t, i) =>
    t.startsWith(date) ? [{ minutes: Number(t.slice(11, 13)) * 60 - 30, watts: (h.global_tilted_irradiance[i] ?? 0) * factor }] : [],
  );
}
