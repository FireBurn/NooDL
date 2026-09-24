/**
 * Coarse location (decision D3). Only geohash cells of `LOCATION_PRECISION`
 * characters are ever stored or compared. Distances shown to people are bands
 * computed between cell centres, so they reveal no more than the cell itself.
 */

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
const BASE32_INDEX = new Map([...BASE32].map((c, i) => [c, i]));

/** Precision 5 is a cell of about 4.9 km by 4.9 km at the equator. */
export const LOCATION_PRECISION = 5;

export function encodeGeohash(latitude: number, longitude: number, precision: number): string {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)
    throw new RangeError('latitude out of range');
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)
    throw new RangeError('longitude out of range');
  let latMin = -90;
  let latMax = 90;
  let lonMin = -180;
  let lonMax = 180;
  let hash = '';
  let bits = 0;
  let bitCount = 0;
  let evenBit = true;
  while (hash.length < precision) {
    if (evenBit) {
      const mid = (lonMin + lonMax) / 2;
      if (longitude >= mid) {
        bits = (bits << 1) | 1;
        lonMin = mid;
      } else {
        bits <<= 1;
        lonMax = mid;
      }
    } else {
      const mid = (latMin + latMax) / 2;
      if (latitude >= mid) {
        bits = (bits << 1) | 1;
        latMin = mid;
      } else {
        bits <<= 1;
        latMax = mid;
      }
    }
    evenBit = !evenBit;
    bitCount += 1;
    if (bitCount === 5) {
      hash += BASE32[bits];
      bits = 0;
      bitCount = 0;
    }
  }
  return hash;
}

export interface CellBounds {
  latMin: number;
  latMax: number;
  lonMin: number;
  lonMax: number;
}

export function isValidGeohash(hash: string): boolean {
  return hash.length > 0 && [...hash].every((c) => BASE32_INDEX.has(c));
}

export function decodeGeohashBounds(hash: string): CellBounds {
  if (!isValidGeohash(hash)) throw new RangeError('invalid geohash');
  let latMin = -90;
  let latMax = 90;
  let lonMin = -180;
  let lonMax = 180;
  let evenBit = true;
  for (const char of hash) {
    const value = BASE32_INDEX.get(char) as number;
    for (let bit = 4; bit >= 0; bit -= 1) {
      const on = ((value >> bit) & 1) === 1;
      if (evenBit) {
        const mid = (lonMin + lonMax) / 2;
        if (on) lonMin = mid;
        else lonMax = mid;
      } else {
        const mid = (latMin + latMax) / 2;
        if (on) latMin = mid;
        else latMax = mid;
      }
      evenBit = !evenBit;
    }
  }
  return { latMin, latMax, lonMin, lonMax };
}

export function cellCentre(hash: string): { latitude: number; longitude: number } {
  const b = decodeGeohashBounds(hash);
  return { latitude: (b.latMin + b.latMax) / 2, longitude: (b.lonMin + b.lonMax) / 2 };
}

/** The cell and its eight neighbours at the same precision. */
export function neighbourhood(hash: string): string[] {
  const b = decodeGeohashBounds(hash);
  const latStep = b.latMax - b.latMin;
  const lonStep = b.lonMax - b.lonMin;
  const centre = cellCentre(hash);
  const cells = new Set<string>();
  for (const dLat of [-1, 0, 1]) {
    for (const dLon of [-1, 0, 1]) {
      const lat = centre.latitude + dLat * latStep;
      if (lat < -90 || lat > 90) continue;
      let lon = centre.longitude + dLon * lonStep;
      if (lon > 180) lon -= 360;
      if (lon < -180) lon += 360;
      cells.add(encodeGeohash(lat, lon, hash.length));
    }
  }
  return [...cells];
}

/** Reduce any supplied geohash to the stored precision. Finer input is truncated, never kept. */
export function coarsenGeohash(hash: string): string | null {
  const lower = hash.trim().toLowerCase();
  if (!isValidGeohash(lower) || lower.length < LOCATION_PRECISION) return null;
  return lower.slice(0, LOCATION_PRECISION);
}

const EARTH_RADIUS_KM = 6371;

export function haversineKm(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export const DISTANCE_BANDS = [
  'nearby',
  'within_10km',
  'within_25km',
  'within_50km',
  'further',
] as const;
export type DistanceBand = (typeof DISTANCE_BANDS)[number];

export const DISTANCE_BAND_LABELS: Record<DistanceBand, string> = {
  nearby: 'Nearby',
  within_10km: 'Within 10 km',
  within_25km: 'Within 25 km',
  within_50km: 'Within 50 km',
  further: 'Further away',
};

/** Band between two stored cells. Same or adjacent cells both report `nearby`. */
export function distanceBand(cellA: string, cellB: string): DistanceBand {
  if (neighbourhood(cellA).includes(cellB)) return 'nearby';
  const km = haversineKm(cellCentre(cellA), cellCentre(cellB));
  if (km <= 10) return 'within_10km';
  if (km <= 25) return 'within_25km';
  if (km <= 50) return 'within_50km';
  return 'further';
}

/**
 * Places offered for travel mode. Only the 5 km cell of the centre is used, so
 * choosing one reveals nothing about where the person actually is.
 */
export const TRAVEL_PLACES: readonly {
  name: string;
  country: string;
  latitude: number;
  longitude: number;
}[] = [
  { name: 'Belfast', country: 'GB', latitude: 54.597, longitude: -5.93 },
  { name: 'Birmingham', country: 'GB', latitude: 52.4862, longitude: -1.8904 },
  { name: 'Brighton', country: 'GB', latitude: 50.8225, longitude: -0.1372 },
  { name: 'Bristol', country: 'GB', latitude: 51.4545, longitude: -2.5879 },
  { name: 'Cardiff', country: 'GB', latitude: 51.4816, longitude: -3.1791 },
  { name: 'Edinburgh', country: 'GB', latitude: 55.9533, longitude: -3.1883 },
  { name: 'Glasgow', country: 'GB', latitude: 55.8642, longitude: -4.2518 },
  { name: 'Leeds', country: 'GB', latitude: 53.8008, longitude: -1.5491 },
  { name: 'Liverpool', country: 'GB', latitude: 53.4084, longitude: -2.9916 },
  { name: 'London', country: 'GB', latitude: 51.5072, longitude: -0.1276 },
  { name: 'Manchester', country: 'GB', latitude: 53.4808, longitude: -2.2426 },
  { name: 'Newcastle', country: 'GB', latitude: 54.9783, longitude: -1.6178 },
  { name: 'Cork', country: 'IE', latitude: 51.8985, longitude: -8.4756 },
  { name: 'Dublin', country: 'IE', latitude: 53.3498, longitude: -6.2603 },
  { name: 'Galway', country: 'IE', latitude: 53.2707, longitude: -9.0568 },
];
