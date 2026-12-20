import { describe, expect, it } from 'vitest';
import {
  conditionOf, dirtIndex, generateGrass, isDirtyAt, neglect, wipe,
} from '@/core/care';
import { DIRT_COLS, DIRT_ROWS, FLOOR_SIZE, GRASS_TUFTS, PLINTH_SIZE, SIM_STEP_MS } from '@/core/config';
import { addFloor, createTower } from '@/core/tower';

const DAY = 24 * 3600 * 1000;

/** Age the house by simulation steps (as in the game): ivy climbs one row per step. */
function age(tower: ReturnType<typeof createTower>, ms: number): void {
  for (let t = 0; t < ms; t += SIM_STEP_MS) neglect(tower, SIM_STEP_MS);
}

describe('care', () => {
  it('grass is on the slab, not under the house, not clumped', () => {
    const tufts = generateGrass(5);
    expect(tufts).toHaveLength(GRASS_TUFTS);
    for (const t of tufts) {
      expect(Math.max(Math.abs(t.x), Math.abs(t.z))).toBeGreaterThan(FLOOR_SIZE / 2);
      expect(Math.max(Math.abs(t.x), Math.abs(t.z))).toBeLessThan(PLINTH_SIZE / 2);
    }
  });

  it('ivy climbs bottom-up; torn off with a finger', () => {
    const tower = createTower(3, 0);
    age(tower, DAY);
    const floor = tower.floors[0]!;
    let bottom = 0;
    let top = 0;
    for (let c = 0; c < DIRT_COLS; c++) {
      bottom += floor.dirt[dirtIndex(0, c, 0)]!;
      top += floor.dirt[dirtIndex(0, c, DIRT_ROWS - 1)]!;
    }
    expect(bottom).toBeGreaterThan(top);
    expect(top).toBe(0);
    expect(isDirtyAt(floor, 0, 0.5, 0.1)).toBe(true);
    const before = floor.dirt[dirtIndex(0, 4, 0)]!;
    for (let i = 0; i < 20; i++) wipe(floor, 0, 0.55, 0.1);
    expect(floor.dirt[dirtIndex(0, 4, 0)]).toBe(0);
    expect(before).toBeGreaterThan(0);
    // Other sides are unaffected.
    expect(floor.dirt[dirtIndex(1, 4, 0)]).toBeGreaterThan(0);
  });

  it('grass grows by itself and does not affect care', () => {
    const tower = createTower(3, 0);
    neglect(tower, 3 * DAY);
    expect(tower.grass.some(g => g.g > 0.5)).toBe(true);
    for (const f of tower.floors) f.dirt.fill(0);
    expect(conditionOf(tower)).toBe(1);
  });

  it('ivy spreads to the upper floor only from an overgrown lower one', () => {
    const tower = createTower(3, 0);
    tower.floors[0]!.growth = 1;
    addFloor(tower, 0);
    age(tower, DAY);
    expect(tower.floors[1]!.dirt.every(v => v === 0)).toBe(true);
    age(tower, 10 * DAY);
    expect(tower.floors[1]!.dirt.some(v => v > 0)).toBe(true);
  });

  it('neglect slows growth, care restores it', () => {
    const tower = createTower(3, 0);
    expect(conditionOf(tower)).toBe(1);
    age(tower, 5 * DAY);
    const dirty = conditionOf(tower);
    expect(dirty).toBeLessThan(0.6);
    for (const f of tower.floors) f.dirt.fill(0);
    expect(conditionOf(tower)).toBe(1);
  });
});
