import { describe, expect, it } from 'vitest';
import { FLOWER_CHARGE_MS, FLOWERS_PER_SPOT } from '@/core/config';
import { canPlaceFlower, chargeFlowers, freeSpots, placeFlower } from '@/core/flowers';
import { addFloor, createTower, grow } from '@/core/tower';

describe('flowers', () => {
  it('meter fills up; without balconies there is nowhere to place', () => {
    const t = createTower(1, 0);
    chargeFlowers(t, FLOWER_CHARGE_MS);
    expect(t.flowers.charge).toBe(1);
    expect(freeSpots(t)).toEqual([]);
    expect(canPlaceFlower(t)).toBe(false);
  });

  it('place on balcony, meter resets, spots run out', () => {
    const t = createTower(1, 0);
    grow(t, 1e12);
    addFloor(t, 0);
    grow(t, 1e12);
    // Ground floor has a spot by the entrance, second floor has two balconies.
    expect(freeSpots(t)).toHaveLength(3);
    const spot = freeSpots(t)[1]!;
    for (let i = 0; i < FLOWERS_PER_SPOT; i++) {
      chargeFlowers(t, FLOWER_CHARGE_MS);
      expect(placeFlower(t, spot.floor, spot.side, i)).toBe(true);
      expect(t.flowers.charge).toBe(0);
    }
    chargeFlowers(t, FLOWER_CHARGE_MS);
    expect(placeFlower(t, spot.floor, spot.side, 9)).toBe(false);
    expect(freeSpots(t)).toHaveLength(2);
    expect(new Set(t.flowers.placed.map(f => f.slot)).size).toBe(FLOWERS_PER_SPOT);
  });

  it('terrace has no flower spots, window has two (ring holders)', () => {
    const t = createTower(1, 0);
    grow(t, 1e12);
    addFloor(t, 0, { kind: 'floor.terrace' });
    grow(t, 1e12);
    addFloor(t, 0, { kind: 'floor.window', color: '#CFE3D0' });
    grow(t, 1e12);
    expect(freeSpots(t).filter(s => s.floor === 1)).toHaveLength(0);
    expect(freeSpots(t).filter(s => s.floor === 2)).toHaveLength(2);
    expect(t.floors[2]!.wallColor).toBe('#CFE3D0');
    expect(t.floors[2]!.room).not.toBe('room.fishing');
  });

  it('empty meter cannot place', () => {
    const t = createTower(1, 0);
    grow(t, 1e12);
    expect(placeFlower(t, 0, t.floors[0]!.balconySide, 0)).toBe(false);
  });
});
