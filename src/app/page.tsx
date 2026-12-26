import { Suspense } from "react";
import { PowerCurve, YearGrid, kwhFmt } from "@/components/Charts";
import { RadialProgress } from "@/components/ui/RadialProgress";
import { HistoryCard, type Series } from "@/components/HistoryCard";
import { getDaily, getForecast, getHealth, getLive, getTodayPower, tariff } from "@/lib/data";
import { aggregate, RANGES, yearEarlier, type Day, type Range } from "@/lib/daily";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const wattsFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** "2026-12-11 17:46:15" -> "17:46, 11 Dec" without touching time zones: Growatt already writes plant-local time. */
function readingTime(updated: string) {
  const [date, time] = updated.split(" ");
  const month = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" }).format(Date.parse(date));
  return `${time.slice(0, 5)}, ${Number(date.slice(8))} ${month}`;
}

function Failure({ what, error }: { what: string; error: string }) {
  return (
    <p className="text-ink-2" role="status">
      Couldn&rsquo;t load {what}: <span className="font-medium text-ink">{error}</span>. It retries within 5 minutes.
    </p>
  );
}

function Unit({ children }: { children: React.ReactNode }) {
  return <span className="ml-1 font-body text-sm text-muted">{children}</span>;
}

/** A heading with whatever reads beside it on the right. */
function Head({ id, title, children }: { id: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <h2 id={id} className="text-2xl">{title}</h2>
      {children}
    </div>
  );
}

function Figure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="small">{label}</dt>
      <dd className="font-display text-2xl leading-tight lg:max-xl:text-xl tabular-nums text-ink">{children}</dd>
    </div>
  );
}

/** Warns only once output is this far under normal; over 2024-26 a 10% line would have shown a quarter of the time. */
const LOW = 0.85;

async function Health() {
  const health = await getHealth();
  if (health === null || health >= LOW) return null;
  return (
    <p className="chip" title="Output for the sunlight of the last 3 weeks, against the same weeks in earlier years. Dust or new shade are the usual causes.">
      {Math.round((1 - health) * 100)}% below normal, check panels
    </p>
  );
}

async function Now() {
  const live = await getLive();
  if (!live.ok) return <Failure what="the live reading" error={live.error} />;
  const d = live.data;
  return (
    <>
      <div className="flex items-center gap-4">
        <RadialProgress
          value={d.watts}
          max={d.capacityKw * 1000}
          size="size-37.5 lg:max-xl:size-30"
          isLive={d.watts > 0 && !d.stale}
          label={`Power now, ${wattsFmt.format(d.watts)} of ${wattsFmt.format(d.capacityKw * 1000)} watts`}
        >
          <span className="font-display text-2xl leading-none tabular-nums text-accent">{wattsFmt.format(d.watts)}</span>
          <span className="small">W of {kwhFmt.format(d.capacityKw)} kW</span>
        </RadialProgress>
        <div className="flex min-w-0 flex-col gap-2">
          <p className="small">
            Last reading <span className="text-ink-2 tabular-nums">{readingTime(d.updated)}</span>
          </p>
          {live.demo && <span className="chip w-fit">Demo data, captured {readingTime(d.updated)}</span>}
          {d.asleep && <span className="chip w-fit">Stopped for the night</span>}
          {d.stale && <span className="chip w-fit">No new reading for over an hour</span>}
        </div>
      </div>
      <dl className="mt-auto grid grid-cols-2 gap-x-4 gap-y-3 border-t border-gold pt-3">
        <Figure label="This month">
          {kwhFmt.format(d.monthKwh)}
          <Unit>kWh</Unit>
        </Figure>
        <Figure label="This year">
          {kwhFmt.format(d.yearKwh)}
          <Unit>kWh</Unit>
        </Figure>
        <Figure label="Since installation">
          {kwhFmt.format(d.totalKwh)}
          <Unit>kWh</Unit>
        </Figure>
        <Figure label="Saved">
          {tariff ? (
            <>
              {inr.format(d.totalKwh * tariff)}
              <span className="small block">at ₹{tariff} per kWh</span>
            </>
          ) : (
            <span className="block font-body text-base leading-snug text-muted">Set TARIFF_INR_PER_KWH</span>
          )}
        </Figure>
      </dl>
    </>
  );
}

async function Today() {
  const [live, power, forecast] = await Promise.all([getLive(), getTodayPower(), getForecast()]);
  const f = forecast.ok ? forecast.data : null;
  return (
    <>
      <Head id="today" title="Today">
        {live.ok && (
          <p className="small">
            <span className="text-ink-2 tabular-nums">{kwhFmt.format(live.data.todayKwh)} kWh</span> so far
            {f && (
              <>
                {" "}of <span className="text-ink-2 tabular-nums">{kwhFmt.format(f.todayKwh)} kWh</span> expected
              </>
            )}
          </p>
        )}
      </Head>
      {!power.ok ? (
        <Failure what="today's curve" error={power.error} />
      ) : power.data.length === 0 ? (
        <p className="text-muted">No production yet today. The curve starts at sunrise.</p>
      ) : (
        <PowerCurve points={power.data} expected={f?.curve} />
      )}
      {f && (
        <p className="small">
          Dashed line: expected from the Open-Meteo forecast, scaled by the last 30 days. Tomorrow about{" "}
          <span className="text-ink-2 tabular-nums">{kwhFmt.format(f.tomorrowKwh)} kWh</span>.
        </p>
      )}
      {!forecast.ok && <p className="small">No forecast right now: {forecast.error}.</p>}
    </>
  );
}

async function Year() {
  const daily = await getDaily();
  const days = daily.ok ? daily.data.slice(-365) : [];
  const total = days.reduce((sum, d) => sum + d.kwh, 0);
  const best = days.reduce((a, b) => (b.kwh > a.kwh ? b : a), days[0]);
  return (
    <>
      <Head id="year" title="Last 365 days">
        {best && (
          <p className="small">
            <span className="text-ink-2 tabular-nums">{kwhFmt.format(total)} kWh</span> in total, best day{" "}
            <span className="text-ink-2 tabular-nums">{kwhFmt.format(best.kwh)} kWh</span> on{" "}
            <span className="text-ink-2">{best.date}</span>
          </p>
        )}
      </Head>
      {!daily.ok ? (
        <Failure what="the daily history" error={daily.error} />
      ) : days.length === 0 ? (
        <p className="text-muted">No daily history yet. Run npm run sync to fill data/daily.csv.</p>
      ) : (
        <YearGrid days={days} />
      )}
    </>
  );
}

/** Days against the weather's forecast, months against the same month a year before; other ranges stand alone. */
function compare(days: Day[], range: Range, bars: { key: string; kwh: number }[], past?: Record<string, number>): Series["compare"] {
  if (range === "day" && past) {
    const values = bars.map((b) => past[b.key] ?? null);
    const known = bars.filter((b) => past[b.key] != null);
    if (!known.length) return undefined;
    const made = known.reduce((sum, b) => sum + b.kwh, 0) / known.reduce((sum, b) => sum + past[b.key], 0);
    return { label: "expected", values, note: `Ink ticks: expected from the weather; ${Math.round(made * 100)}% of it made.` };
  }
  if (range === "month") {
    const values = bars.map((b) => yearEarlier(days, b.key));
    if (values.every((v) => v === null)) return undefined;
    const year = days.at(-1)!.date.slice(0, 4);
    const before = yearEarlier(days, year);
    const change = before ? Math.round((aggregate(days, "year").at(-1)!.kwh / before - 1) * 100) : null;
    const soFar = change === null ? "" : ` ${year} so far: ${change === 0 ? "level with" : `${Math.abs(change)}% ${change > 0 ? "more" : "less"} than`} ${Number(year) - 1}.`;
    return { label: "a year before", values, note: `Ink ticks: the same days a year before.${soFar}` };
  }
}

async function History({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const { range: raw } = await searchParams;
  const range: Range = RANGES.includes(raw as Range) ? (raw as Range) : "day";
  const [daily, forecast] = await Promise.all([getDaily(), getForecast()]);
  const past = forecast.ok ? forecast.data?.pastKwh : undefined;
  if (!daily.ok) return <Failure what="the daily history" error={daily.error} />;
  if (!daily.data.length) return <p className="text-muted">No daily history yet. Run npm run sync to fill data/daily.csv.</p>;
  const series = Object.fromEntries(
    RANGES.map((r) => {
      const bars = aggregate(daily.data, r);
      const best = bars.reduce((a, b) => (b.kwh > a.kwh ? b : a), bars[0]);
      const s: Series = {
        data: bars.map((b) => b.kwh),
        labels: bars.map((b) => b.label),
        total: bars.reduce((sum, b) => sum + b.kwh, 0),
        best: { label: best.label, kwh: best.kwh },
        compare: compare(daily.data, r, bars, past),
      };
      return [r, s];
    }),
  ) as Record<Range, Series>;
  return (
    <>
      <Head id="history" title="History" />
      <HistoryCard series={series} initial={range} synced={daily.data.at(-1)!.date} />
    </>
  );
}

/** A still block in the shape of what is coming. */
/** A sun rising over a horizon and setting again while the section's data streams in. */
function Loading({ label, className }: { label: string; className: string }) {
  return (
    <div role="status" aria-label={`Loading ${label}`} className={`flex w-full items-center justify-center bg-paper-3 ${className}`}>
      <svg viewBox="0 0 120 56" className="h-full max-h-16 w-auto" aria-hidden="true">
        <clipPath id={`sky-${label.replace(/\W/g, "")}`}>
          <rect width="120" height="48" />
        </clipPath>
        <g clipPath={`url(#sky-${label.replace(/\W/g, "")})`}>
          {[180, 210, 240, 270, 300, 330, 360].map((deg, i) => {
            const a = (deg * Math.PI) / 180;
            return (
              <line key={deg} className="animate-sun-ray motion-reduce:animate-none stroke-gold" strokeWidth="2.5" style={{ animationDelay: `${i * 70}ms` }}
                x1={60 + 19 * Math.cos(a)} y1={48 + 19 * Math.sin(a)} x2={60 + 27 * Math.cos(a)} y2={48 + 27 * Math.sin(a)} />
            );
          })}
          <circle className="animate-sun-rise motion-reduce:animate-none transform-fill fill-gold" cx="60" cy="48" r="14" />
        </g>
        <line className="stroke-ink" strokeWidth="1.5" x1="8" x2="112" y1="48" y2="48" />
      </svg>
    </div>
  );
}

/** One raised well on the grid; its body streams in behind a block of the same shape. */
function Well({ id, title, span, fill, delay, children }: { id: string; title: string; span: string; fill: string; delay: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className={`well animate-rise motion-reduce:animate-none flex flex-col gap-3 ${span}`} style={{ animationDelay: delay }}>
      <Suspense
        fallback={
          <>
            <h2 id={id} className="text-2xl">{title}</h2>
            <Loading label={title.toLowerCase()} className={fill} />
          </>
        }
      >
        {children}
      </Suspense>
    </section>
  );
}

export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:min-h-[720px]">
      <header className="border-b-2 border-ink">
        <div className="container flex h-12 items-center justify-between">
          <p className="font-display text-xl">Surya Dash</p>
          <p className="small">Rooftop solar, Maharashtra</p>
        </div>
      </header>
      <main className="container grid flex-1 gap-6 py-4 lg:min-h-0 lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)_auto_auto]">
        <h1 className="visually-hidden">Rooftop solar output</h1>
        {/* Phones stack the sections, so Now and Today reserve their full height: a placeholder, an error or a stale chip
            arriving later then moves nothing below them. On large screens the grid row already fixes their height. */}
        <section aria-labelledby="now" className="well animate-rise motion-reduce:animate-none flex flex-col gap-3 max-lg:min-h-108 lg:col-span-4 lg:row-start-1">
          <div className="flex items-center justify-between gap-4">
            <h2 id="now" className="shrink-0 text-2xl">Now</h2>
            <Suspense fallback={null}>
              <Health />
            </Suspense>
          </div>
          <Suspense fallback={<Loading label="the live reading" className="flex-1" />}>
            <Now />
          </Suspense>
        </section>
        <Well id="today" delay="80ms" title="Today" span="max-lg:min-h-91 lg:col-span-4 lg:row-start-1" fill="h-40 flex-1">
          <Today />
        </Well>
        <Well id="history" delay="160ms" title="History" span="lg:col-span-4 lg:col-start-9 lg:row-span-2 lg:row-start-1" fill="h-[300px] flex-1">
          <History searchParams={searchParams} />
        </Well>
        <Well id="year" delay="240ms" title="Last 365 days" span="lg:col-span-8 lg:row-start-2" fill="aspect-[772/114]">
          <Year />
        </Well>
        <p className="small lg:col-span-12 lg:row-start-3">
          Readings from the Growatt cloud, refreshed every 5 minutes. Daily history is synced nightly into data/daily.csv.
        </p>
      </main>
    </div>
  );
}
