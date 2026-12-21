import { describe, expect, it } from 'vitest';
import { FLOOR_GROW_MS } from '@/core/config';
import { advance } from '@/core/game';
import { deserialize, newGame, SAVE_VERSION, serialize } from '@/core/save';
import { addFloor } from '@/core/tower';

describe('save', () => {
  it('save → load → same result', () => {
    const s = newGame(0, 99);
    advance(s, FLOOR_GROW_MS);
    addFloor(s.tower, FLOOR_GROW_MS);
    advance(s, FLOOR_GROW_MS * 1.3);
    expect(deserialize(serialize(s))).toEqual(s);
  });

  it('unknown fields from future versions are not lost', () => {
    const s = newGame(0, 1);
    const data = JSON.parse(serialize(s)) as Record<string, unknown>;
    data.pets = [{ kind: 'pet.cat' }];
    (data.tower as { floors: Record<string, unknown>[] }).floors[0]!.kind = 'floor.glass';
    const loaded = deserialize(JSON.stringify(data)) as unknown as Record<string, unknown>;
    expect(loaded.pets).toEqual([{ kind: 'pet.cat' }]);
    expect(JSON.parse(serialize(loaded as never)).tower.floors[0].kind).toBe('floor.glass');
  });

  it('missing fields get default values', () => {
    const json = JSON.stringify({ version: SAVE_VERSION, tower: { seed: 5, floors: [{ growth: 0.5 }] } });
    const s = deserialize(json);
    expect(s.tower.floors[0]).toMatchObject({ kind: 'floor.cube', growth: 0.5, windows: 2, glazing: 'glass' });
    expect(s.tower.condition).toBe(1);
  });

  it('old floors without balcony axis get alternating axes', () => {
    const floor = { growth: 1, balconySide: 1 };
    const json = JSON.stringify({ version: SAVE_VERSION, tower: { seed: 5, floors: [floor, floor, floor, floor] } });
    const axes = deserialize(json).tower.floors.map(f => f.balconyAxis);
    expect(axes[2]).not.toBe(axes[1]);
    expect(axes[3]).not.toBe(axes[2]);
  });

  it('save from a newer version gives a clear error, not corruption', () => {
    expect(() => deserialize(JSON.stringify({ version: SAVE_VERSION + 1 }))).toThrow(/newer game version/);
  });

  it('garbage is an error', () => {
    expect(() => deserialize('{"a":1}')).toThrow();
  });
});

/**
 * Archive of saves from old versions: each must always load.
 * When changing SAVE_VERSION, add a sample save of the previous version here.
 */
const ARCHIVE: Record<string, string> = {
  v1: JSON.stringify({
    version: 1,
    createdAt: 1766250000000,
    lastSeen: 1766260000000,
    tower: {
      seed: 123,
      condition: 1,
      floors: [
        { kind: 'floor.cube', placedAt: 1766250000000, growth: 1, x: 0, z: 0, turn: 0, windows: 2,
          balconySide: 1, wallColor: '#C9744E', flowerHue: 30 },
        { kind: 'floor.cube', placedAt: 1766255000000, growth: 0.3, x: 0.2, z: -0.1, turn: 0.05, windows: 3,
          balconySide: 2, wallColor: '#E2D3C0', flowerHue: 200 },
      ],
    },
  }),
};

describe('old save archive', () => {
  for (const [name, json] of Object.entries(ARCHIVE)) {
    it(`${name} loads`, () => {
      const s = deserialize(json);
      expect(s.tower.floors.length).toBeGreaterThan(0);
      expect(deserialize(serialize(s))).toEqual(s);
    });
  }
});
