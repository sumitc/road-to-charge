#!/usr/bin/env node
/**
 * LOCAL-ONLY: give every hotel charger row an honest image where Google has one.
 *
 * Stage 1 asks Places (New) Place Details for exact charger Place IDs that
 * `searchNearby` returned without photos, and stores only refs for that place.
 * Stage 2 borrows a photo from a very close landmark (<= 75 m) for rows that
 * still have no exact photo, storing a `photoSource` disclosure so the card
 * label says it is a nearby landmark, not the charger itself.
 *
 * Results are cached on disk for 30 days, so repeat runs only pay for new Place
 * IDs or coordinates. The durable discovered feed is updated alongside the
 * generated index so future rebuilds do not throw the refs away.
 *
 *   node scripts/backfill-hotel-charger-photos.mjs
 *   node scripts/backfill-hotel-charger-photos.mjs --dry-run
 *   node scripts/backfill-hotel-charger-photos.mjs --force
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const INDEX_PATH = path.join(ROOT, 'src/data/hotels-ev.index.generated.json');
const DISCOVERED_PATH = path.join(ROOT, 'src/data/hotels.discovered.json');
const CACHE_DIR = path.join(os.tmpdir(), 'ampo-hotel-charger-photo-cache-v1');
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PLACES_BASE = 'https://places.googleapis.com/v1';

const LANDMARK_TYPES = [
  'gas_station',
  'convenience_store',
  'car_repair',
  'restaurant',
  'cafe',
];
const LANDMARK_RANK = {
  gas_station: 0,
  convenience_store: 1,
  car_repair: 2,
  restaurant: 3,
  cafe: 4,
};
const LANDMARK_RADII_METERS = [75, 250, 1000];

const argv = process.argv.slice(2);
const flags = new Set(argv.filter(arg => arg.startsWith('--') && !arg.includes('=')));
const dryRun = flags.has('--dry-run');
const force = flags.has('--force');
const delayMs = 80;

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function apiKey() {
  if (process.env.GOOGLE_MAPS_API_KEY) return process.env.GOOGLE_MAPS_API_KEY.trim();
  for (const file of ['.env.vercel', '.env.local', '.env']) {
    try {
      const contents = await fs.readFile(path.join(ROOT, file), 'utf8');
      const match = contents.match(/^GOOGLE_MAPS_API_KEY\s*=\s*(.*)$/m);
      if (match) return match[1].trim().replace(/^["']|["']$/g, '');
    } catch {
      // Optional local env file.
    }
  }
  return '';
}

function nearbyRows(index) {
  return (index.hotels ?? []).flatMap(hotel => hotel.ev?.nearbyChargerSources ?? []);
}

function chargerRows(index) {
  const rows = [];
  for (const hotel of index.hotels ?? []) {
    for (const charger of hotel.ev?.nearbyChargerSources ?? []) rows.push(charger);
    if (hotel.ev?.nearestCharger) rows.push(hotel.ev.nearestCharger);
  }
  return rows;
}

function pointKey(lat, lng) {
  return `${Number(lat).toFixed(4)},${Number(lng).toFixed(4)}`;
}

function chargerPoint(charger) {
  const lat = charger.location?.lat;
  const lng = charger.location?.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng, key: pointKey(lat, lng) };
}

/** Resolution/shape proxy shared with station and hotel photo enrichment. */
function photoScore(photo) {
  const width = photo.widthPx ?? 0;
  const height = photo.heightPx ?? 0;
  if (width <= 0 || height <= 0) return 0;
  const ratio = width / height;
  let value = 0;
  if (width >= 1200) value += 3;
  else if (width >= 800) value += 2;
  else if (width >= 640) value += 1;
  if (ratio >= 1.15 && ratio <= 2.2) value += 3;
  else if (ratio >= 0.85 && ratio < 1.15) value += 1;
  else if (ratio < 0.65 || ratio > 2.8) value -= 3;
  return value;
}

function rankPhotoRefs(photos) {
  return (photos ?? [])
    .filter(photo => typeof photo?.name === 'string' && photo.name.startsWith('places/'))
    .map(photo => ({ name: photo.name, score: photoScore(photo) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(photo => photo.name);
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = value => value * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function landmarkRank(place) {
  const ranks = (place.types ?? [])
    .map(type => LANDMARK_RANK[type])
    .filter(rank => Number.isFinite(rank));
  return ranks.length ? Math.min(...ranks) : Number.MAX_SAFE_INTEGER;
}

async function readCache(cachePath, stats) {
  if (force) return undefined;
  try {
    const cached = JSON.parse(await fs.readFile(cachePath, 'utf8'));
    if (Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      stats.cacheHits += 1;
      return cached;
    }
  } catch {
    // Missing/corrupt cache entry: fall through to the API.
  }
  return undefined;
}

async function writeCache(cachePath, payload) {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(cachePath, JSON.stringify({ fetchedAt: Date.now(), ...payload }));
}

async function exactPhotoRefs(placeId, key, stats) {
  const cachePath = path.join(CACHE_DIR, `${sha256(`place-details:v1:${placeId}`)}.json`);
  const cached = await readCache(cachePath, stats);
  if (cached) {
    const photos = cached.photos ?? [];
    if (photos.length) stats.idsWithPhotos += 1;
    return photos;
  }

  stats.apiCalls += 1;
  try {
    const response = await fetch(`${PLACES_BASE}/places/${encodeURIComponent(placeId)}`, {
      headers: {
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'id,photos.name,photos.widthPx,photos.heightPx',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      stats.errors.push(`${placeId}: HTTP ${response.status}`);
      return [];
    }
    const data = await response.json();
    const photos = rankPhotoRefs(data.photos);
    await writeCache(cachePath, { placeId, photos });
    if (photos.length) stats.idsWithPhotos += 1;
    return photos;
  } catch (error) {
    stats.errors.push(`${placeId}: ${String(error).slice(0, 100)}`);
    return [];
  }
}

async function nearbyLandmark(point, key, stats, radiusMeters) {
  const cacheKey = radiusMeters === 75
    ? `landmark:v1:${point.key}`
    : `landmark:${radiusMeters}:v1:${point.key}`;
  const cachePath = path.join(CACHE_DIR, `${sha256(cacheKey)}.json`);
  const cached = await readCache(cachePath, stats);
  if (cached) {
    const landmark = cached.landmark ?? null;
    if (landmark) stats.pointsWithLandmark += 1;
    return landmark;
  }

  stats.apiCalls += 1;
  const fieldMask = [
    'places.id',
    'places.displayName',
    'places.location',
    'places.types',
    'places.photos.name',
    'places.photos.widthPx',
    'places.photos.heightPx',
  ].join(',');
  try {
    const response = await fetch(`${PLACES_BASE}/places:searchNearby`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': fieldMask,
      },
      body: JSON.stringify({
        includedTypes: LANDMARK_TYPES,
        maxResultCount: 20,
        locationRestriction: {
          circle: {
            center: { latitude: point.lat, longitude: point.lng },
            radius: radiusMeters,
          },
        },
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) {
      stats.errors.push(`${point.key}: HTTP ${response.status}`);
      await writeCache(cachePath, { point: point.key, landmark: null });
      return null;
    }
    const data = await response.json();
    const candidates = (data.places ?? [])
      .map(place => ({
        place,
        distanceKm: haversineKm(
          point.lat,
          point.lng,
          place.location?.latitude ?? 0,
          place.location?.longitude ?? 0,
        ),
        refs: rankPhotoRefs(place.photos),
        score: Math.max(0, ...(place.photos ?? []).map(photoScore)),
      }))
      .filter(candidate =>
        candidate.distanceKm <= radiusMeters / 1000
        && candidate.refs.length > 0
        && landmarkRank(candidate.place) !== Number.MAX_SAFE_INTEGER)
      .sort((a, b) => {
        const typeDelta = landmarkRank(a.place) - landmarkRank(b.place);
        if (typeDelta !== 0) return typeDelta;
        if (b.score !== a.score) return b.score - a.score;
        return a.distanceKm - b.distanceKm;
      });
    const best = candidates[0];
    const landmark = best ? {
      refs: best.refs,
      source: {
        name: best.place.displayName?.text ?? 'Nearby landmark',
        kind: (best.place.types ?? []).find(type => type in LANDMARK_RANK) ?? 'landmark',
        distanceMeters: Math.round(best.distanceKm * 1000),
        placeId: best.place.id,
        note: 'Photo is from a nearby landmark; station location is unchanged.',
      },
    } : null;
    await writeCache(cachePath, { point: point.key, landmark });
    if (landmark) stats.pointsWithLandmark += 1;
    return landmark;
  } catch (error) {
    stats.errors.push(`${point.key}: ${String(error).slice(0, 100)}`);
    return null;
  }
}

function applyExactRefs(rows, refsById) {
  let changed = 0;
  for (const charger of rows) {
    if (charger.sourceKind !== 'google' || !charger.placeId || charger.photoRefs?.length) continue;
    const refs = refsById.get(charger.placeId);
    if (!refs?.length) continue;
    charger.photoRefs = refs;
    changed += 1;
  }
  return changed;
}

function applyLandmarkRefs(rows, landmarksByPoint) {
  let changed = 0;
  for (const charger of rows) {
    if (charger.photoRefs?.length) continue;
    const point = chargerPoint(charger);
    if (!point) continue;
    const landmark = landmarksByPoint.get(point.key);
    if (!landmark) continue;
    charger.photoRefs = landmark.refs;
    charger.photoSource = landmark.source;
    changed += 1;
  }
  return changed;
}

function missingPoints(rows) {
  const points = new Map();
  for (const charger of rows) {
    if (charger.photoRefs?.length) continue;
    const point = chargerPoint(charger);
    if (point) points.set(point.key, point);
  }
  return [...points.values()];
}

function coverage(index) {
  // Count the rows the UI actually renders; nearestCharger is a duplicate of
  // one of them and must not inflate the totals.
  const rows = nearbyRows(index);
  return {
    rows: rows.length,
    withPhotos: rows.filter(charger => charger.photoRefs?.length).length,
    exact: rows.filter(charger => charger.photoRefs?.length && !charger.photoSource).length,
    disclosed: rows.filter(charger => charger.photoSource).length,
  };
}

async function main() {
  const key = await apiKey();
  if (!key) throw new Error('GOOGLE_MAPS_API_KEY not found in env or local env files');

  const index = JSON.parse(await fs.readFile(INDEX_PATH, 'utf8'));
  let discovered = null;
  try {
    discovered = JSON.parse(await fs.readFile(DISCOVERED_PATH, 'utf8'));
  } catch {
    // The discovered feed is optional.
  }

  const before = coverage(index);
  const exactStats = { apiCalls: 0, cacheHits: 0, idsWithPhotos: 0, errors: [] };
  const landmarkStats = { apiCalls: 0, cacheHits: 0, pointsWithLandmark: 0, errors: [] };

  // Stage 1: exact photos from Place Details.
  const missingIds = [...new Set(chargerRows(index)
    .filter(charger => charger.sourceKind === 'google' && charger.placeId && !charger.photoRefs?.length)
    .map(charger => charger.placeId))];
  const refsById = new Map();
  for (const placeId of missingIds) {
    const refs = await exactPhotoRefs(placeId, key, exactStats);
    if (refs.length) refsById.set(placeId, refs);
    await sleep(delayMs);
  }
  const exactChanged = applyExactRefs(chargerRows(index), refsById);
  const discoveredExactChanged = discovered ? applyExactRefs(chargerRows(discovered), refsById) : 0;

  // Stage 2: disclosed nearby-landmark photos for whatever is still empty.
  const points = missingPoints(discovered
    ? [...chargerRows(index), ...chargerRows(discovered)]
    : chargerRows(index));
  const landmarksByPoint = new Map();
  const remaining = new Map(points.map(point => [point.key, point]));
  for (const radiusMeters of LANDMARK_RADII_METERS) {
    for (const point of [...remaining.values()]) {
      const landmark = await nearbyLandmark(point, key, landmarkStats, radiusMeters);
      if (landmark) {
        landmarksByPoint.set(point.key, landmark);
        remaining.delete(point.key);
      }
      await sleep(delayMs);
    }
    console.error(`landmark pass ${radiusMeters}m: ${remaining.size} points still empty`);
  }
  const landmarkChanged = applyLandmarkRefs(chargerRows(index), landmarksByPoint);
  const discoveredLandmarkChanged = discovered
    ? applyLandmarkRefs(chargerRows(discovered), landmarksByPoint)
    : 0;

  const after = coverage(index);
  const stamp = new Date().toISOString();
  index.hotelChargerPhotosBackfilledAt = stamp;
  index.coverage = {
    ...(index.coverage ?? {}),
    hotelChargerPhotos: after,
  };

  console.log(JSON.stringify({
    before,
    after,
    exact: {
      placeIdsChecked: missingIds.length,
      ...exactStats,
      errors: exactStats.errors.slice(0, 5),
    },
    landmark: {
      pointsChecked: points.length,
      ...landmarkStats,
      errors: landmarkStats.errors.slice(0, 5),
    },
    indexRowsChanged: exactChanged + landmarkChanged,
    discoveredRowsChanged: discoveredExactChanged + discoveredLandmarkChanged,
    dryRun,
  }, null, 2));

  if (dryRun) return;

  // Keep the committed generated files readable; match the pretty formatting
  // used by the seed builder so photo backfills do not churn the whole file.
  await fs.writeFile(INDEX_PATH, `${JSON.stringify(index, null, 2)}\n`);
  if (discovered) {
    discovered.hotelChargerPhotosBackfilledAt = stamp;
    await fs.writeFile(DISCOVERED_PATH, `${JSON.stringify(discovered, null, 2)}\n`);
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
