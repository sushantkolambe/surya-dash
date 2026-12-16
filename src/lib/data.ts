import { readFile } from "node:fs/promises";
import path from "node:path";
import { cacheLife } from "next/cache";
import { connection } from "next/server";
import { parseDaily, type Day } from "./daily";
import { isStale, withLatest } from "./latest";
import demoLive from "../../data/demo/live.json";
import demoPower from "../../data/demo/power.json";

const API = "https://openapi.growatt.com/v1/";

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
  stale: boolean; // no new reading for an hour when we last asked
};
export type PowerPoint = { time: string; watts: number };
export type Result<T> = { ok: true; data: T; demo: boolean } | { ok: false; error: string };

const demo = !process.env.GROWATT_TOKEN;
const todayIst = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

async function growatt<T>(page: string, params: Record<string, string> = {}): Promise<T> {
  const res = await fetch(`${API}${page}?${new URLSearchParams(params)}`, {
    headers: { token: process.env.GROWATT_TOKEN! },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Growatt answered HTTP ${res.status}`);
  const body = await res.json();
  if (body.error_code !== 0) throw new Error(`Growatt error ${body.error_code}: ${body.error_msg || "no message"}`);
  return body.data;
}

async function plantId(): Promise<string> {
  "use cache";
  cacheLife("days"); // saves a call per refresh; Growatt rejects frequent access with error 10012
  if (process.env.GROWATT_PLANT_ID) return process.env.GROWATT_PLANT_ID;
  const { plants } = await growatt<{ plants: { plant_id: number }[] }>("plant/list");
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
async function fetchLive(): Promise<Live> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 }); // the datalogger uploads every 5 minutes
  const raw = await growatt<GrowattLive>("plant/data", { plant_id: await plantId() });
  return toLive(raw, Date.now());
}

async function fetchTodayPower(): Promise<{ date: string; data: PowerPoint[] }> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  const date = todayIst(); // read here: the clock is only readable inside a cached scope under Cache Components
  const raw = await growatt<{ powers: GrowattPower }>("plant/power", { plant_id: await plantId(), date });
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
  return { ok: true, demo, data: power.ok ? withLatest(lastGood.live, power.data, Date.now()) : lastGood.live };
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

export const tariff = Number(process.env.TARIFF_INR_PER_KWH) || null;
