import { readFileSync } from "node:fs";
import path from "node:path";
import { cacheLife } from "next/cache";
import { connection } from "next/server";
import { parseDaily, type Day } from "@/lib/daily";
import { GROWATT, OPEN_METEO_FORECAST, OPEN_METEO_PAST } from "@/lib/endpoints";
import { isStale, settleForNight, sinceMidnight, withLatest } from "@/lib/latest";
import { calibrate, expectedCurve, health, healthSpans, sunPerDay, type Hourly } from "@/lib/forecast";
import demoLive from "@data/demo/live.json";
import demoPower from "@data/demo/power.json";

type GrowattLive = typeof demoLive;
type GrowattPower = { time: string; power: number | null }[];

export type Live = {
  watts: number;
  todayKwh: number;
  monthKwh: number;
  yearKwh: number;
  totalKwh: number;
  capacityKw: number;
  updated: string; // plant-local time as Growatt writes it, "YYYY-MM-DD HH:mm:ss"
  stale: boolean; // no new reading for an hour, when there should be one
  asleep?: boolean; // the inverter has switched off for the night, so watts is 0
};
export type PowerPoint = { time: string; watts: number };
export type Result<T> = { ok: true; data: T; demo: boolean } | { ok: false; error: string };

const demo = !process.env.GROWATT_TOKEN;
const todayIst = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

async function growatt<T>(url: string, params: Record<string, string> = {}): Promise<T> {
  const res = await fetch(`${url}?${new URLSearchParams(params)}`, {
    headers: { token: process.env.GROWATT_TOKEN! },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Growatt answered HTTP ${res.status}`);
  const body = await res.json();
  if (body.error_code !== 0) throw new Error(`Growatt error ${body.error_code}: ${body.error_msg || "no message"}`);
  return body.data;
}

async function plantId(): Promise<string> {
  "use cache: remote";
  cacheLife("days"); // saves a call per refresh; Growatt rejects frequent access with error 10012
  if (process.env.GROWATT_PLANT_ID) return process.env.GROWATT_PLANT_ID;
  const { plants } = await growatt<{ plants: { plant_id: number }[] }>(GROWATT.plants);
  if (!plants.length) throw new Error("This Growatt account has no plants");
  return String(plants[0].plant_id);
}

function toLive(raw: GrowattLive, now: number): Live {
  return {
    watts: Number(raw.current_power),
    todayKwh: Number(raw.today_energy),
    monthKwh: Number(raw.monthly_energy),
    yearKwh: Number(raw.yearly_energy),
    totalKwh: Number(raw.total_energy),
    capacityKw: Number(raw.peak_power_actual),
    updated: raw.last_update_time,
    // shortcut: assumes the plant reports in IST, true for this plant; read its timezone if that changes
    stale: isStale(raw.last_update_time, now),
  };
}

const toPoints = (raw: GrowattPower): PowerPoint[] =>
  raw
    .filter((p): p is { time: string; power: number } => p.power != null)
    .map((p) => ({ time: p.time, watts: p.power }))
    .sort((a, b) => a.time.localeCompare(b.time));

// In production Next swaps the message of an error thrown in a cached function for a long notice and a digest;
// the real one is in the server log.
const failed = (err: unknown) => ({
  ok: false as const,
  error: err instanceof Error ? ("digest" in err ? "no usable answer from the source" : err.message) : String(err),
});

// The cached fetches throw on failure, so a failure is never cached in place of a good reading.
// Growatt calls use the remote cache: plain "use cache" is per-instance memory, which Vercel drops between requests,
// so every visit would reach Growatt and trip its rate limit.
async function fetchLive(): Promise<Live> {
  "use cache: remote";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 }); // the datalogger uploads every 5 minutes
  const raw = await growatt<GrowattLive>(GROWATT.live, { plant_id: await plantId() });
  return toLive(raw, Date.now());
}

async function fetchTodayPower(): Promise<{ date: string; data: PowerPoint[] }> {
  "use cache: remote";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  const date = todayIst(); // read here: the clock is only readable inside a cached scope under Cache Components
  const raw = await growatt<{ powers: GrowattPower }>(GROWATT.power, { plant_id: await plantId(), date });
  return { date, data: toPoints(raw.powers) };
}

// shortcut: the last good reading lives in this server instance's memory, so a cold start during a Growatt outage
// or rate limit still shows the error; persist it (KV, blob) if that happens often
const lastGood: { live?: Live; power?: { date: string; data: PowerPoint[] } } = {};

export async function getLive(): Promise<Result<Live>> {
  if (demo) return { ok: true, demo, data: { ...toLive(demoLive, 0), stale: false } };
  await connection(); // read per request, never baked into the build, where a rate limit would freeze an error in place
  try {
    lastGood.live = await fetchLive();
  } catch (err) {
    if (!lastGood.live) return failed(err);
    console.warn(`Growatt live reading failed, showing the last good one: ${failed(err).error}`);
  }
  const power = await getTodayPower();
  const now = Date.now();
  const live = sinceMidnight(lastGood.live, now);
  return { ok: true, demo, data: settleForNight(power.ok ? withLatest(live, power.data, now) : live, now) };
}

export async function getTodayPower(): Promise<Result<PowerPoint[]>> {
  if (demo) return { ok: true, demo, data: toPoints(demoPower) };
  await connection();
  try {
    lastGood.power = await fetchTodayPower();
  } catch (err) {
    // shortcut: a failure right after midnight can still show yesterday's curve until the next good fetch
    if (!lastGood.power) return failed(err);
    console.warn(`Growatt power curve failed, showing the last good one: ${failed(err).error}`);
  }
  return { ok: true, demo, data: lastGood.power!.data };
}

/** Read afresh each time, so a pull or a sync shows at once; the synchronous read still lets Next prerender it. */
export async function getDaily(): Promise<Result<Day[]>> {
  try {
    const csv = readFileSync(path.join(process.cwd(), "data", "daily.csv"), "utf8");
    return { ok: true, demo: false, data: parseDaily(csv) };
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? { ok: true, demo: false, data: [] } : failed(err);
  }
}

export type Forecast = {
  todayKwh: number;
  tomorrowKwh: number;
  curve: { minutes: number; watts: number }[];
  /** Expected kWh for each of the last 31 days, by date, from the weather those days actually had. */
  pastKwh: Record<string, number>;
};

/** Hourly sunlight on the tilted panels, for the dates `when` asks for. */
async function fetchSun(url: string, lat: number, lon: number, when: Record<string, string>): Promise<Hourly> {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    hourly: "global_tilted_irradiance",
    tilt: process.env.PANEL_TILT || "18",
    azimuth: process.env.PANEL_AZIMUTH || "0", // 0 faces south, -90 east, 90 west
    timezone: "Asia/Kolkata",
    ...when,
  });
  const res = await fetch(`${url}?${params}`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Open-Meteo answered HTTP ${res.status}`);
  return ((await res.json()) as { hourly: Hourly }).hourly;
}

/** Open-Meteo forecast for the panels, scaled by how this system did on the last 30 days. Null with under 7 days to scale by. */
async function fetchForecast(lat: number, lon: number): Promise<Forecast | null> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 3600, expire: 6 * 3600 }); // Open-Meteo's models update hourly
  const hourly = await fetchSun(OPEN_METEO_FORECAST, lat, lon, { past_days: "31", forecast_days: "3" }); // 3: until 05:30 IST Open-Meteo still counts from yesterday
  const daily = await getDaily();
  const sun = sunPerDay(hourly);
  const factor = daily.ok ? calibrate(daily.data, sun) : null;
  if (factor === null) return null;
  const today = todayIst();
  const tomorrow = new Date(Date.parse(today) + 864e5).toISOString().slice(0, 10);
  return {
    todayKwh: (sun.get(today) ?? 0) * factor,
    tomorrowKwh: (sun.get(tomorrow) ?? 0) * factor,
    curve: expectedCurve(hourly, today, factor),
    pastKwh: Object.fromEntries([...sun].filter(([d]) => d < today).map(([d, kwh]) => [d, kwh * factor])),
  };
}

/** Where the panels are; null when unset, and in demo, which shows a past day that today's weather would not match. */
function site(): { lat: number; lon: number } | null {
  const lat = Number(process.env.SITE_LAT), lon = Number(process.env.SITE_LON);
  return demo || !process.env.SITE_LAT || !Number.isFinite(lat) || !Number.isFinite(lon) ? null : { lat, lon };
}

export async function getForecast(): Promise<Result<Forecast | null>> {
  const at = site();
  if (!at) return { ok: true, demo, data: null };
  try {
    return { ok: true, demo, data: await fetchForecast(at.lat, at.lon) };
  } catch (err) {
    return failed(err);
  }
}

async function fetchHealth(lat: number, lon: number, first: string, last: string): Promise<number | null> {
  "use cache: remote";
  cacheLife("days"); // keyed by the last synced day, so each nightly sync works it out afresh
  const daily = await getDaily();
  if (!daily.ok) throw new Error(daily.error);
  const spans = healthSpans(first, last);
  const hours = await Promise.all(spans.map((s) => fetchSun(OPEN_METEO_PAST, lat, lon, { start_date: s.start, end_date: s.end })));
  return health(daily.data, new Map(hours.flatMap((h) => [...sunPerDay(h)])), spans);
}

/** Recent output for the sunlight it got, against the same weeks in earlier years: 1 is normal, null is unknown. */
export async function getHealth(): Promise<number | null> {
  const at = site();
  const daily = await getDaily();
  if (!at || !daily.ok || !daily.data.length) return null;
  try {
    return await fetchHealth(at.lat, at.lon, daily.data[0].date, daily.data.at(-1)!.date);
  } catch (err) {
    console.warn(`Health check skipped: ${failed(err).error}`); // a missing hint is not worth an error on the page
    return null;
  }
}

export const tariff = Number(process.env.TARIFF_INR_PER_KWH) || null;
