import { describe, expect, it } from 'vitest';
import { FLOOR_GROW_MS, FLOOR_SHIFT_MAX, FLOOR_TURN_MAX, MAX_FLOORS, STAGES } from '@/core/config';
import { advance } from '@/core/game';
import { newGame } from '@/core/save';
import { conditionOf, neglectLevels } from '@/core/care';
import {
  addFloor, addRoof, canAddFloor, canAddRoof, createTower, floorBottom, floorHeight, grow, nextFloor, stageOf,
} from '@/core/tower';

describe('floors', () => {
  it('new house is one bare floor, cannot add another', () => {
    const tower = createTower(42, 0);
    expect(tower.floors).toHaveLength(1);
    expect(stageOf(tower.floors[0]!.growth)).toBe(0);
    expect(canAddFloor(tower)).toBe(false);
  });

  it('mature top floor allows a new one, placed where the outline was', () => {
    const tower = createTower(42, 0);
    grow(tower, FLOOR_GROW_MS);
    expect(canAddFloor(tower)).toBe(true);
    const preview = nextFloor(tower, 5);
    expect(addFloor(tower, 5)).toBe(true);
    expect(tower.floors[1]).toEqual(preview);
    expect(canAddFloor(tower)).toBe(false);
  });

  it('no more than MAX_FLOORS floors', () => {
    const tower = createTower(7, 0);
    for (let i = 0; i < MAX_FLOORS + 3; i++) {
      grow(tower, FLOOR_GROW_MS);
      addFloor(tower, i);
    }
    expect(tower.floors).toHaveLength(MAX_FLOORS);
    expect(nextFloor(tower, 0)).toBeNull();
  });

  it('skew within limits, generation is deterministic', () => {
    for (let seed = 0; seed < 50; seed++) {
      const a = createTower(seed, 0);
      const b = createTower(seed, 0);
      for (let i = 1; i < MAX_FLOORS; i++) {
        grow(a, FLOOR_GROW_MS);
        grow(b, FLOOR_GROW_MS);
        addFloor(a, i);
        addFloor(b, i);
      }
      expect(a).toEqual(b);
      for (const f of a.floors) {
        expect(Math.abs(f.x)).toBeLessThanOrEqual(FLOOR_SHIFT_MAX);
        expect(Math.abs(f.z)).toBeLessThanOrEqual(FLOOR_SHIFT_MAX);
        expect(Math.abs(f.turn)).toBeLessThanOrEqual(FLOOR_TURN_MAX);
      }
    }
  });

  it('balconies rotate 90° every other floor, no fishing rod on ground floor', () => {
    for (let seed = 0; seed < 30; seed++) {
      const t = createTower(seed, 0);
      for (let i = 1; i < MAX_FLOORS; i++) {
        grow(t, FLOOR_GROW_MS);
        addFloor(t, i);
      }
      expect(t.floors[0]!.room).not.toBe('room.fishing');
      for (let i = 2; i < MAX_FLOORS; i++) {
        expect(t.floors[i]!.balconyAxis).toBe((t.floors[i - 1]!.balconyAxis + 1) % 2);
        expect(t.floors[i]!.room).not.toBe(t.floors[i - 1]!.room);
      }
      expect(new Set(t.floors.map(f => f.room)).size).toBe(MAX_FLOORS);
    }
  });

  it('floors stack on each other, ground floor is taller', () => {
    expect(floorHeight(0)).toBeGreaterThan(floorHeight(1));
    expect(floorBottom(1)).toBeCloseTo(floorBottom(0) + floorHeight(0));
    expect(floorBottom(3)).toBeCloseTo(floorBottom(2) + floorHeight(2));
  });

  it('roof only after all floors and only once', () => {
    const t = createTower(2, 0);
    expect(addRoof(t, 'roof.windmill')).toBe(false);
    for (let i = 1; i < MAX_FLOORS; i++) {
      grow(t, FLOOR_GROW_MS);
      addFloor(t, i);
    }
    expect(canAddRoof(t)).toBe(false);
    grow(t, FLOOR_GROW_MS);
    expect(canAddFloor(t)).toBe(false);
    expect(addRoof(t, 'roof.windmill')).toBe(true);
    expect(addRoof(t, 'roof.pitched')).toBe(false);
    expect(t.roof).toBe('roof.windmill');
  });

  it('stages progress in order', () => {
    STAGES.forEach((s, i) => expect(stageOf(s.from)).toBe(i));
    expect(stageOf(1)).toBe(STAGES.length - 1);
  });
});

describe('time catch-up', () => {
  it('one big step = many small ones (exactly, including dirt and grass)', () => {
    const a = newGame(0, 1);
    const b = newGame(0, 1);
    advance(a, FLOOR_GROW_MS / 2);
    for (let t = 1000; t <= FLOOR_GROW_MS / 2; t += 1000) advance(b, t);
    expect(a).toEqual(b);
    // Dirt accumulates, so growth is slightly slower than ideal.
    const g = a.tower.floors[0]!.growth;
    expect(g).toBeGreaterThan(0.45);
    expect(g).toBeLessThan(0.5);
  });

  it('with time acceleration the result is the same as without', () => {
    const a = newGame(0, 1);
    const b = newGame(0, 1);
    advance(a, FLOOR_GROW_MS);
    for (let t = 16; t <= FLOOR_GROW_MS / 600; t += 16) advance(b, t, 600);
    expect(b.tower).toEqual(a.tower);
  });

  it('a month without care: overgrown, growth stalled; further catch-up is capped', () => {
    const s = newGame(0, 1);
    const t0 = performance.now();
    advance(s, 365 * 24 * 3600 * 1000);
    expect(performance.now() - t0).toBeLessThan(2000);
    const lv = neglectLevels(s.tower);
    expect(lv.dirt).toBeGreaterThan(0.9);
    expect(lv.grass).toBeGreaterThan(0.9);
    expect(conditionOf(s.tower)).toBeLessThan(0.2);
  });

  it('time going backwards (clock changed) breaks nothing', () => {
    const s = newGame(1000, 1);
    advance(s, 500);
    expect(s.tower.floors[0]!.growth).toBe(0);
    expect(s.lastSeen).toBe(1000);
  });
});
