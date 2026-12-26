// Every outside API address, shared by the site and scripts/sync-daily.mjs. Plain values only: Node runs this file directly.

const GROWATT_API = "https://openapi.growatt.com/v1";

export const GROWATT = {
  plants: `${GROWATT_API}/plant/list`,
  live: `${GROWATT_API}/plant/data`,
  power: `${GROWATT_API}/plant/power`,
  energy: `${GROWATT_API}/plant/energy`,
};

export const OPEN_METEO_FORECAST = "https://api.open-meteo.com/v1/forecast";

/** The same models as the forecast, for past dates, so the two can be compared. */
export const OPEN_METEO_PAST = "https://historical-forecast-api.open-meteo.com/v1/forecast";
