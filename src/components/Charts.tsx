// Server-side chart wrappers. The year grid is plain SVG; the day curve hands its points to the client Chart Line.
import { bucket, type Day } from "@/lib/daily";
import type { PowerPoint } from "@/lib/data";
import { ChartLine } from "@/components/ui/ChartLine";

export const kwhFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const wFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const axis = "fill-muted font-outlier text-[13px]"; // SVG units: the year grid scales near 1:1 at desktop widths

/** Rounds up to 1, 2 or 5 times a power of ten, so the top tick reads cleanly. */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}

const minutes = (time: string) => Number(time.slice(11, 13)) * 60 + Number(time.slice(14, 16));

/** Power through the day, from 06:00 to 19:00, under the system's capacity. Drawn by the client Chart Line. */
export function PowerCurve({ points, capacityW, expected }: { points: PowerPoint[]; capacityW: number; expected?: { minutes: number; watts: number }[] }) {
  const start = 6 * 60, end = 19 * 60;
  const shown = points.filter((p) => minutes(p.time) >= start && minutes(p.time) <= end);
  if (!shown.length) return null;
  const peak = shown.reduce((a, b) => (b.watts > a.watts ? b : a), shown[0]);
  const top = Math.max(capacityW, niceMax(peak.watts)); // the system's capacity is the honest ceiling
  return (
    <ChartLine
      expected={expected?.filter((p) => p.minutes >= start && p.minutes <= end).map((p) => ({ x: p.minutes, y: p.watts }))}
      points={shown.map((p) => ({ x: minutes(p.time), y: p.watts, label: p.time.slice(11, 16), value: `${wFmt.format(p.watts)} W` }))}
      xMin={start}
      xMax={end}
      yMax={top}
      xTicks={[6, 9, 12, 15, 18].map((h) => ({ at: h * 60, label: `${String(h).padStart(2, "0")}:00` }))}
      yTicks={[0, top / 2, top].map((v) => ({ at: v, label: v === 0 ? "0" : `${kwhFmt.format(v / 1000)} kW` }))}
      ariaLabel={`Power through the day. Peak ${wFmt.format(peak.watts)} watts at ${peak.time.slice(11, 16)}, latest ${wFmt.format(shown.at(-1)!.watts)} watts at ${shown.at(-1)!.time.slice(11, 16)}.${expected?.length ? ` Forecast peak ${wFmt.format(Math.max(...expected.map((p) => p.watts)))} watts.` : ""}`}
    />
  );
}

const DAY_MS = 864e5;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const MONTH = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" });
// Sunlight per day: pale gold to full gold, then gold burnt toward brown on the best days.
const STEPS = [
  "var(--color-paper-3)",
  "color-mix(in oklab, var(--color-gold) 35%, var(--color-paper-3))",
  "color-mix(in oklab, var(--color-gold) 70%, var(--color-paper-3))",
  "var(--color-gold)",
  "color-mix(in oklab, var(--color-ink-2) 40%, var(--color-gold))",
];
const stepFill = (s: number) => STEPS[s];

/**
 * A year of days as week columns, one square per day, shaded by output against the year's best day.
 * Grid layout adapted from 21st.dev's Calendar Heatmap (id 28204).
 */
export function YearGrid({ days }: { days: Day[] }) {
  const end = Date.parse(days.at(-1)!.date);
  const first = end - 364 * DAY_MS;
  const byDate = new Map(days.map((d) => [d.date, d.kwh]));
  const max = Math.max(...days.filter((d) => Date.parse(d.date) >= first).map((d) => d.kwh));
  const weekStart = first - new Date(first).getUTCDay() * DAY_MS;
  const cols = Math.ceil((end - weekStart + DAY_MS) / (7 * DAY_MS));
  const cell = 12, gap = 2, LBL = 34, TOP = 18;
  const W = LBL + cols * (cell + gap), H = TOP + 7 * (cell + gap);

  const months: { x: number; label: string }[] = [];
  for (let c = 0; c < cols; c++) {
    const t = Math.max(weekStart + c * 7 * DAY_MS, first);
    const d = new Date(t);
    if (c === 0 || d.getUTCDate() <= 7) {
      const x = LBL + c * (cell + gap);
      if (!months.length || x - months.at(-1)!.x > 28) months.push({ x, label: MONTH.format(t) });
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[640px] lg:min-w-0" role="img" aria-label="Daily production over the last 365 days, one square per day.">
          {months.map((m) => (
            <text key={m.x} x={m.x} y={12} className={axis}>
              {m.label}
            </text>
          ))}
          {[1, 3, 5].map((r) => (
            <text key={r} x={0} y={TOP + r * (cell + gap) + cell / 2} dominantBaseline="middle" className={axis}>
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][r]}
            </text>
          ))}
          {Array.from({ length: cols * 7 }, (_, i) => {
            const t = weekStart + i * DAY_MS;
            if (t < first || t > end) return null;
            const date = isoDay(t);
            const kwh = byDate.get(date);
            return (
              <rect
                key={date}
                x={LBL + Math.floor(i / 7) * (cell + gap)}
                y={TOP + (i % 7) * (cell + gap)}
                width={cell}
                height={cell}
                rx={0}
                style={{ fill: stepFill(bucket(kwh ?? 0, max)) }}
              >
                <title>{kwh == null ? `${date}: no reading` : `${date}: ${kwhFmt.format(kwh)} kWh`}</title>
              </rect>
            );
          })}
        </svg>
      </div>
      <p className="small flex items-center gap-1.5" aria-hidden="true">
        Less
        {STEPS.map((_, s) => (
          <span key={s} className="size-3" style={{ background: stepFill(s) }} />
        ))}
        More
      </p>
    </div>
  );
}
