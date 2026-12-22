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

/**
 * kWh this system makes per kWh/m² of sunlight, the median over recent days that have both a reading and a forecast.
 * One number holds panel area, efficiency, inverter losses, dust and shade, so no spec sheet is needed;
 * the median keeps a day the inverter was off, or the forecast missed a storm, from moving it.
 * Null below 7 days: too few to trust.
 */
export function calibrate(actual: Day[], sun: Map<string, number>, days = 30): number | null {
  const ratios = actual
    .filter((d) => d.kwh > 0 && (sun.get(d.date) ?? 0) > 0.5)
    .slice(-days)
    .map((d) => d.kwh / sun.get(d.date)!)
    .sort((a, b) => a - b);
  if (ratios.length < 7) return null;
  const mid = ratios.length >> 1;
  return ratios.length % 2 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2;
}

/** Expected watts through one day, placed at the middle of each hour the forecast averages. */
export function expectedCurve(h: Hourly, date: string, factor: number): { minutes: number; watts: number }[] {
  return h.time.flatMap((t, i) =>
    t.startsWith(date) ? [{ minutes: Number(t.slice(11, 13)) * 60 - 30, watts: (h.global_tilted_irradiance[i] ?? 0) * factor }] : [],
  );
}
