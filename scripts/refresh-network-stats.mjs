#!/usr/bin/env node
/**
 * Refresh the build-time network counters shown on /about/.
 *
 * Deliberately a manual script: no new Vercel function, no cron, no DB
 * migration. Run it before `npm run build` when the station catalog or hotel
 * index changes materially:
 *
 *   node --env-file=.env.local scripts/refresh-network-stats.mjs
 *
 * POSTGRES_URL / POSTGRES_URL_NON_POOLING must be present in the environment.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'src/data/network-stats.generated.json');
const HOTEL_INDEX = path.join(ROOT, 'src/data/hotels-ev.index.generated.json');

const url = process.env.POSTGRES_URL || process.env.POSTGRES_URL_NON_POOLING;
if (!url) throw new Error('POSTGRES_URL / POSTGRES_URL_NON_POOLING is required');

const sql = postgres(url, { max: 1, ssl: 'require', prepare: false, connect_timeout: 20 });

try {
  const [summary] = await sql`
    select
      count(*)::int as stations,
      coalesce(sum(coalesce(total_chargers, 0)), 0)::int as charger_units,
      coalesce(sum(coalesce(total_connectors, 0)), 0)::int as connectors
    from ev_charging_stations
  `;
  const sources = await sql`
    select coalesce(source_name, 'Other') as source, count(*)::int as stations
    from ev_charging_stations
    group by 1
    order by 2 desc, 1 asc
  `;

  const hotelIndex = JSON.parse(await fs.readFile(HOTEL_INDEX, 'utf8'));
  const stats = {
    generatedAt: new Date().toISOString(),
    stations: summary.stations,
    chargerUnits: summary.charger_units,
    connectors: summary.connectors,
    hotels: hotelIndex.hotels.length,
    areas: hotelIndex.areas.length,
    stationSources: sources.map(row => ({ source: row.source, stations: row.stations })),
  };

  await fs.writeFile(OUT, `${JSON.stringify(stats, null, 2)}\n`);
  console.log(
    `Wrote ${path.relative(ROOT, OUT)}: ${stats.stations} stations, `
    + `${stats.chargerUnits} charger units, ${stats.connectors} connectors, `
    + `${stats.hotels} stays in ${stats.areas} areas`,
  );
} finally {
  await sql.end();
}
