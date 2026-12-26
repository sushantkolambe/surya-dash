// Pure helpers over data/daily.csv. No Next.js imports, so `node --test` can run them directly.

export type Day = { date: string; kwh: number };
export type Range = "day" | "month" | "year";
type Bar = { key: string; label: string; kwh: number };

export const RANGES: Range[] = ["day", "month", "year"];

export function parseDaily(csv: string): Day[] {
  return csv
    .trim()
    .split("\n")
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const [date, kwh] = line.split(",");
      return { date, kwh: Number(kwh) };
    })
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && Number.isFinite(d.kwh));
}

const MONTH = new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** Last 30 days, last 12 months, or every year; days must be sorted by date. */
export function aggregate(days: Day[], range: Range): Bar[] {
  if (range === "day") {
    return days.slice(-30).map((d) => ({ key: d.date, label: DAY.format(Date.parse(d.date)), kwh: d.kwh }));
  }
  const width = range === "month" ? 7 : 4;
  const totals = new Map<string, number>();
  for (const d of days) {
    const key = d.date.slice(0, width);
    totals.set(key, (totals.get(key) ?? 0) + d.kwh);
  }
  const bars = [...totals].map(([key, kwh]) => ({
    key,
    label: range === "month" ? MONTH.format(Date.parse(`${key}-01`)) : key,
    kwh: Math.round(kwh * 10) / 10,
  }));
  return range === "month" ? bars.slice(-12) : bars;
}

/**
 * kWh made a year before the month "YYYY-MM" or year "YYYY". For the period still running it stops at the same date,
 * so half a December is never set against a whole one. Null when the records do not cover all of it.
 */
export function yearEarlier(days: Day[], key: string): number | null {
  const last = days.at(-1)!.date;
  const year = Number(key.slice(0, 4)) - 1;
  const before = `${year}${key.slice(4)}`;
  if (days[0].date > `${before}-01-01`.slice(0, 10)) return null;
  const until = last.startsWith(key) ? `${year}${last.slice(4)}` : `${before}-99`;
  const kwh = days.filter((d) => d.date.startsWith(before) && d.date <= until).reduce((sum, d) => sum + d.kwh, 0);
  return Math.round(kwh * 10) / 10;
}

/** Quantizes a day into 0 (none) to 4 (best) against the period's best day, for the heatmap. */
export function bucket(kwh: number, max: number): number {
  return kwh <= 0 || max <= 0 ? 0 : Math.min(4, Math.ceil((kwh / max) * 4));
}
