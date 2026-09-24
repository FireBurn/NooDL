import { describe, expect, it } from 'vitest';
import {
  coarsenGeohash,
  decodeGeohashBounds,
  distanceBand,
  encodeGeohash,
  LOCATION_PRECISION,
  neighbourhood,
} from './geo.js';

describe('geohash', () => {
  it('matches known reference values', () => {
    // Reference values from the original geohash.org algorithm.
    expect(encodeGeohash(57.64911, 10.40744, 11)).toBe('u4pruydqqvj');
    expect(encodeGeohash(51.5007, -0.1246, 5)).toBe('gcpuv');
  });

  it('decodes to a cell containing the original point', () => {
    const b = decodeGeohashBounds(encodeGeohash(55.9533, -3.1883, 7));
    expect(55.9533).toBeGreaterThanOrEqual(b.latMin);
    expect(55.9533).toBeLessThanOrEqual(b.latMax);
    expect(-3.1883).toBeGreaterThanOrEqual(b.lonMin);
    expect(-3.1883).toBeLessThanOrEqual(b.lonMax);
  });

  it('rejects out-of-range coordinates', () => {
    expect(() => encodeGeohash(91, 0, 5)).toThrow(RangeError);
    expect(() => encodeGeohash(0, Number.NaN, 5)).toThrow(RangeError);
  });

  it('truncates finer input to the stored precision and rejects coarse or invalid input', () => {
    expect(coarsenGeohash('GCPUVPK44')).toBe('gcpuv');
    expect(coarsenGeohash('gcpu')).toBeNull();
    expect(coarsenGeohash('gcpua')).toBeNull();
    expect(coarsenGeohash('gcpuv')?.length).toBe(LOCATION_PRECISION);
  });

  it('returns nine distinct neighbouring cells away from the poles', () => {
    const cells = neighbourhood('gcpuv');
    expect(cells).toHaveLength(9);
    expect(cells).toContain('gcpuv');
  });
});

describe('distanceBand', () => {
  it('reports adjacent cells as nearby', () => {
    for (const cell of neighbourhood('gcpuv')) {
      expect(distanceBand('gcpuv', cell)).toBe('nearby');
    }
  });

  it('reports London to Edinburgh as further away', () => {
    expect(distanceBand('gcpuv', encodeGeohash(55.9533, -3.1883, 5))).toBe('further');
  });

  it('gives the same answer for any point inside the same cells', () => {
    const a = encodeGeohash(51.5, -0.12, 5);
    const b = encodeGeohash(51.75, -1.25, 5);
    const a2 = encodeGeohash(51.501, -0.121, 5);
    expect(a2).toBe(a);
    expect(distanceBand(a, b)).toBe(distanceBand(a2, b));
  });
});
