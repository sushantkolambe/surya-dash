import { readFile } from "node:fs/promises";
import path from "node:path";
import { cacheLife } from "next/cache";
import { connection } from "next/server";
import { parseDaily, type Day } from "@/lib/daily";
import { GROWATT, OPEN_METEO_FORECAST } from "@/lib/endpoints";
import { isStale, settleForNight, withLatest } from "@/lib/latest";
import { calibrate, expectedCurve, sunPerDay, type Hourly } from "@/lib/forecast";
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

const failed = (err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) });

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
  return { ok: true, demo, data: settleForNight(power.ok ? withLatest(lastGood.live, power.data, now) : lastGood.live, now) };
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

/** data/daily.csv changes only through the nightly sync commit, which redeploys the site. */
export async function getDaily(): Promise<Result<Day[]>> {
  "use cache";
  cacheLife("days");
  try {
    const csv = await readFile(path.join(process.cwd(), "data", "daily.csv"), "utf8");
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

/** Open-Meteo forecast for the panels, scaled by how this system did on the last 30 days. Null with under 7 days to scale by. */
async function fetchForecast(lat: number, lon: number): Promise<Forecast | null> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 3600, expire: 6 * 3600 }); // Open-Meteo's models update hourly
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    hourly: "global_tilted_irradiance",
    tilt: process.env.PANEL_TILT || "18",
    azimuth: process.env.PANEL_AZIMUTH || "0", // 0 faces south, -90 east, 90 west
    past_days: "31",
    forecast_days: "2",
    timezone: "Asia/Kolkata",
  });
  const res = await fetch(`${OPEN_METEO_FORECAST}?${params}`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Open-Meteo answered HTTP ${res.status}`);
  const { hourly } = (await res.json()) as { hourly: Hourly };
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

export async function getForecast(): Promise<Result<Forecast | null>> {
  // Demo shows a past day's curve, so today's forecast would not match it.
  const lat = Number(process.env.SITE_LAT), lon = Number(process.env.SITE_LON);
  if (demo || !process.env.SITE_LAT || !Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: true, demo, data: null };
  try {
    return { ok: true, demo, data: await fetchForecast(lat, lon) };
  } catch (err) {
    return failed(err);
  }
}

export const tariff = Number(process.env.TARIFF_INR_PER_KWH) || null;
