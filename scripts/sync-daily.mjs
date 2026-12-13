// Fills data/daily.csv (date,kwh) with Growatt daily totals, from the day after its last row
// (or the plant's start date) up to yesterday in IST. Re-running it fills any missed days.
// Local: npm run sync   CI: GROWATT_TOKEN from a secret.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const CSV = fileURLToPath(new URL("../data/daily.csv", import.meta.url));
const API = "https://openapi.growatt.com/v1/";
const DAY = 864e5;

const iso = (d) => d.toISOString().slice(0, 10);

/** Inclusive [start, end] ISO date pairs of at most 7 days: Growatt's limit for time_unit=day. */
export function windows(from, to) {
  const out = [];
  const last = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= last; t += 7 * DAY) {
    out.push([iso(new Date(t)), iso(new Date(Math.min(t + 6 * DAY, last)))]);
  }
  return out;
}

/** Rows keyed by date, later rows win; returned sorted. */
export function mergeRows(existing, incoming) {
  const map = new Map(existing.map((r) => [r.date, r.kwh]));
  for (const r of incoming) map.set(r.date, r.kwh);
  return [...map].sort(([a], [b]) => a.localeCompare(b)).map(([date, kwh]) => ({ date, kwh }));
}

async function growatt(path, params = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}${path}?${new URLSearchParams(params)}`, {
      headers: { token: process.env.GROWATT_TOKEN },
    });
    const body = await res.json().catch(() => ({ error_code: -1, error_msg: `HTTP ${res.status}` }));
    if (body.error_code === 0) return body.data;
    if (attempt === 3) throw new Error(`${path}: ${body.error_code} ${body.error_msg}`);
    await new Promise((r) => setTimeout(r, 5000 * attempt));
  }
}

async function readCsv() {
  const text = await readFile(CSV, "utf8").catch(() => "");
  return text
    .trim()
    .split("\n")
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const [date, kwh] = line.split(",");
      return { date, kwh };
    });
}

const writeCsv = (rows) =>
  writeFile(CSV, `date,kwh\n${rows.map((r) => `${r.date},${r.kwh}`).join("\n")}\n`);

async function main() {
  if (!process.env.GROWATT_TOKEN) throw new Error("GROWATT_TOKEN is not set");
  await mkdir(fileURLToPath(new URL("../data/", import.meta.url)), { recursive: true });

  let rows = await readCsv();
  const todayIst = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const yesterday = iso(new Date(Date.parse(`${todayIst}T00:00:00Z`) - DAY));
  const next = rows.length ? iso(new Date(Date.parse(`${rows.at(-1).date}T00:00:00Z`) + DAY)) : null;
  if (next && next > yesterday) return console.log(`Up to date through ${rows.at(-1).date}`); // no API call

  const { plants } = await growatt("plant/list");
  const plant = plants.find((p) => String(p.plant_id) === process.env.GROWATT_PLANT_ID) ?? plants[0];
  const from = next ?? plant.create_date;

  const chunks = from <= yesterday ? windows(from, yesterday) : [];
  console.log(`${chunks.length} request(s) from ${from} to ${yesterday}`);
  for (const [start, end] of chunks) {
    const data = await growatt("plant/energy", {
      plant_id: plant.plant_id,
      start_date: start,
      end_date: end,
      time_unit: "day",
    });
    rows = mergeRows(rows, data.energys.map((e) => ({ date: e.date, kwh: e.energy })));
    await writeCsv(rows); // after every window, so an interrupted backfill keeps its progress
    if (chunks.length > 1) await new Promise((r) => setTimeout(r, 1000));
  }
  console.log(`${rows.length} days in data/daily.csv`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
