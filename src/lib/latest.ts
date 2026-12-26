// Growatt's cloud runs 30 to 50 minutes behind the inverter (seen 16 Dec), so only an hour's silence means trouble
const STALE_MS = 60 * 60 * 1000;
const SAME_UPLOAD_MS = 30 * 60 * 1000;

/** Growatt writes plant-local times; this plant reports in IST. */
const ist = (time: string) => Date.parse(`${time.replace(" ", "T")}+05:30`);
export const isStale = (time: string, now: number) => now - ist(time) > STALE_MS;

type Reading = { watts: number; updated: string; stale: boolean };

/**
 * Growatt keeps yesterday's total as today's until the inverter wakes, so a reading from an earlier day means 0 so far.
 * Ask before withLatest, whose curve point can carry today's date beside a total still from yesterday.
 */
export function sinceMidnight<T extends { updated: string; todayKwh: number }>(live: T, now: number): T {
  const today = new Date(now + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10); // IST
  return live.updated.slice(0, 10) < today ? { ...live, todayKwh: 0 } : live;
}

/**
 * plant/data's current_power reads 0 even while the plant produces (seen 16 Dec: 0 W at 10:31, curve 1.3 kW),
 * so watts come from the 5-minute power curve's newest point when it is from the same upload window.
 */
export function withLatest<T extends Reading>(live: T, points: { time: string; watts: number }[], now: number): T {
  const last = points.at(-1);
  if (!last) return live;
  const updated = last.time.length === 16 ? `${last.time}:00` : last.time;
  if (updated > live.updated) return { ...live, watts: last.watts, updated, stale: isStale(updated, now) };
  // an older point only stands in for a reading taken in the same half hour, never for last evening's curve
  if (ist(live.updated) - ist(updated) <= SAME_UPLOAD_MS) return { ...live, watts: last.watts };
  return live;
}

const FADING_WATTS = 100; // the last upload before the inverter switches off is about 15 W (seen 11 to 18 Dec)

/**
 * The inverter switches off after sunset without ever sending a 0, so its last few watts would stay up all night.
 * An hour of silence means it stopped for the night when it is dark (20:00 to 07:00), or when it is evening or early
 * morning and the last reading was already fading. Silence by day, or after a strong reading, stays a stale reading.
 */
export function settleForNight<T extends Reading>(live: T, now: number): T & { asleep: boolean } {
  const stale = isStale(live.updated, now); // asked again here, as the cached answer can be minutes old
  const hour = new Date(now + 5.5 * 60 * 60 * 1000).getUTCHours(); // IST
  const asleep = stale && (hour >= 20 || hour < 7 || ((hour >= 17 || hour < 8) && live.watts < FADING_WATTS));
  return asleep ? { ...live, watts: 0, stale: false, asleep } : { ...live, stale, asleep };
}
