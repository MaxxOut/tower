import {
  CONDITION_DIRT, DECK_WIDTH, HOUSE_DECK, DIRT_CELLS, DIRT_COLS, DIRT_FULL_MS, DIRT_ROWS, DIRT_VISIBLE, FLOOR_HEIGHT,
  FLOOR_SIZE, GRASS_FULL_MS, GRASS_TUFTS, IVY_CLIMB, PLINTH_SIZE, WIPE_RADIUS, WIPE_STRENGTH,
} from './config';
import { createRng, range, subSeed } from './rng';
import type { Floor, TowerState } from './tower';

/**
 * Neglect and care (CONCEPT 5–6): ivy climbs the walls bottom-up and the player tears it off with a finger;
 * the more ivy, the slower the house grows. Grass on the slab is decoration: it grows over time,
 * sways and flattens under the finger, cannot be pulled out and does not affect care.
 * Ivy is stored in `Floor.dirt` (field name dates from the first version, when it was dirt).
 */

export interface Tuft {
  x: number;
  z: number;
  /** Growth 0..1. */
  g: number;
  /** Growth rate is per tuft, so grass does not appear all at once. */
  rate: number;
}

/** Grass tufts in slab cracks, more often near house walls and the slab edge. None under the house. */
export function generateGrass(seed: number): Tuft[] {
  const rng = createRng(subSeed(seed, 1000));
  const half = PLINTH_SIZE / 2 - DECK_WIDTH - 0.1;
  const house = FLOOR_SIZE / 2 + HOUSE_DECK + 0.1;
  const tufts: Tuft[] = [];
  for (let guard = 0; tufts.length < GRASS_TUFTS && guard < 5000; guard++) {
    const x = range(rng, -half, half);
    const z = range(rng, -half, half);
    const fromHouse = Math.max(Math.abs(x), Math.abs(z)) - house;
    if (fromHouse < 0) continue;
    const fromEdge = half - Math.max(Math.abs(x), Math.abs(z));
    // Closer to the house wall or the boardwalk is more likely.
    const near = Math.min(fromHouse, fromEdge);
    if (rng() > 0.25 + 0.75 * Math.exp(-near * 4)) continue;
    if (tufts.some(t => Math.hypot(t.x - x, t.z - z) < 0.22)) continue;
    tufts.push({ x, z, g: 0, rate: range(rng, 0.4, 1.6) });
  }
  return tufts;
}

export function emptyDirt(): number[] {
  return new Array<number>(DIRT_CELLS).fill(0);
}

/** Dirt cell: side 0..3, column left to right, row bottom to top. */
export function dirtIndex(side: number, col: number, row: number): number {
  return (side * DIRT_ROWS + row) * DIRT_COLS + col;
}

/**
 * Ivy growth rate per cell, derived from the seed, not stored: faster near corners, plus variation
 * (each house has its own ivy, with tongues reaching higher in places, lower in others).
 */
export function dirtRate(seed: number, floor: number, cell: number): number {
  const col = cell % DIRT_COLS;
  const rng = createRng(subSeed(seed, 2000 + floor * DIRT_CELLS + cell));
  const edge = Math.abs(col / (DIRT_COLS - 1) - 0.5) * 2;
  return 0.5 + 0.5 * edge * edge + range(rng, -0.3, 0.8);
}

/** Rates for a whole floor: a month of catch-up is ~20k steps, recomputing each time is costly. */
const rateCache = new Map<string, Float64Array>();
function floorRates(seed: number, floor: number): Float64Array {
  const key = `${seed}:${floor}`;
  let rates = rateCache.get(key);
  if (!rates) {
    rates = new Float64Array(DIRT_CELLS);
    for (let c = 0; c < DIRT_CELLS; c++) rates[c] = dirtRate(seed, floor, c);
    rateCache.set(key, rates);
  }
  return rates;
}

/** One neglect step. Ivy and grass do not depend on care, only on time. */
export function neglect(tower: TowerState, dtMs: number): void {
  const dirtStep = dtMs / DIRT_FULL_MS;
  tower.floors.forEach((floor, f) => {
    const dirt = floor.dirt;
    const below = tower.floors[f - 1]?.dirt;
    const rates = floorRates(tower.seed, f);
    for (let c = 0; c < dirt.length; c++) {
      const v = dirt[c]!;
      if (v >= 1) continue;
      // Climbs from below: from the ground (ground floor), the cell below, or the top row of the floor below.
      const col = c % DIRT_COLS;
      const row = Math.floor(c / DIRT_COLS) % DIRT_ROWS;
      const sideBase = c - row * DIRT_COLS - col;
      const support =
        row > 0 ? dirt[c - DIRT_COLS]! : f === 0 ? 1 : (below?.[sideBase + (DIRT_ROWS - 1) * DIRT_COLS + col] ?? 0);
      if (support < IVY_CLIMB) continue;
      dirt[c] = Math.min(1, v + dirtStep * rates[c]!);
    }
  });
  const grassStep = dtMs / GRASS_FULL_MS;
  for (const t of tower.grass) if (t.g < 1) t.g = Math.min(1, t.g + grassStep * t.rate);
}

/** Average dirt (across all floors) and average grass growth, 0..1. */
export function neglectLevels(tower: TowerState): { dirt: number; grass: number } {
  let dirt = 0;
  let cells = 0;
  for (const f of tower.floors) {
    for (const v of f.dirt) dirt += v;
    cells += f.dirt.length;
  }
  let grass = 0;
  for (const t of tower.grass) grass += t.g;
  return {
    dirt: cells ? dirt / cells : 0,
    grass: tower.grass.length ? grass / tower.grass.length : 0,
  };
}

export function conditionOf(tower: TowerState): number {
  const { dirt } = neglectLevels(tower);
  return Math.max(0, Math.min(1, 1 - dirt * CONDITION_DIRT));
}

/** Whether there is visible ivy near wall point (u, v). */
export function isDirtyAt(floor: Floor, side: number, u: number, v: number, height = FLOOR_HEIGHT): boolean {
  let found = false;
  forCellsNear(side, u, v, height, (i, w) => {
    if (w > 0.3 && floor.dirt[i]! >= DIRT_VISIBLE) found = true;
  });
  return found;
}

/** Tear off ivy at point (u, v) 0..1. Returns how much was removed (for feedback). */
export function wipe(floor: Floor, side: number, u: number, v: number, height = FLOOR_HEIGHT): number {
  let removed = 0;
  forCellsNear(side, u, v, height, (i, w) => {
    const before = floor.dirt[i]!;
    const after = Math.max(0, before - WIPE_STRENGTH * w);
    floor.dirt[i] = after;
    removed += before - after;
  });
  return removed;
}

/** Wall cells near the point and their weight (1 at center → 0 at the "finger" edge). */
function forCellsNear(
  side: number, u: number, v: number, height: number, fn: (index: number, weight: number) => void,
): void {
  for (let row = 0; row < DIRT_ROWS; row++) {
    for (let col = 0; col < DIRT_COLS; col++) {
      const du = ((col + 0.5) / DIRT_COLS - u) * FLOOR_SIZE;
      const dv = ((row + 0.5) / DIRT_ROWS - v) * height;
      const d = Math.hypot(du, dv) / WIPE_RADIUS;
      if (d < 1) fn(dirtIndex(side, col, row), 1 - d * d);
    }
  }
}
