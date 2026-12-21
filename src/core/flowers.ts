import { FLOOR_KINDS, FLOWER_CHARGE_MS, FLOWERS_PER_SPOT, STAGES } from './config';
import { createRng, range, subSeed } from './rng';
import { floorKind, stageOf, type Floor, type TowerState } from './tower';

/**
 * Flowers are a separate meter (CONCEPT 7): a flower circle fills over time (faster with good care).
 * When full, the player picks a balcony (or the spot by the entrance) and places a pot there.
 */
export interface PlacedFlower {
  floor: number;
  side: number;
  /** Spot on the balcony 0..FLOWERS_PER_SPOT-1. */
  slot: number;
  hue: number;
  placedAt: number;
}

export interface FlowerState {
  /** Meter fill 0..1. */
  charge: number;
  placed: PlacedFlower[];
}

export function createFlowers(): FlowerState {
  return { charge: 0, placed: [] };
}

const BALCONY_STAGE = STAGES.findIndex(s => s.id === 'balcony');

/** Floor sides with flower spots: balconies, window rings; on the ground floor, by the entrance. Not the terrace. */
export function spotSides(floor: Floor, index: number): number[] {
  if (stageOf(floor.growth) < BALCONY_STAGE) return [];
  const kind = floorKind(floor, index);
  if (kind === 'floor.entrance') return [floor.balconySide % 4];
  const spots = FLOOR_KINDS.find(k => k.id === kind)?.spots ?? [];
  return spots.map(d => (floor.balconyAxis + d) % 4);
}

export function flowersAt(tower: TowerState, floor: number, side: number): PlacedFlower[] {
  return tower.flowers.placed.filter(f => f.floor === floor && f.side === side);
}

/** Spots where a flower can be placed now. */
export function freeSpots(tower: TowerState): { floor: number; side: number }[] {
  return tower.floors.flatMap((f, i) =>
    spotSides(f, i)
      .filter(side => flowersAt(tower, i, side).length < FLOWERS_PER_SPOT)
      .map(side => ({ floor: i, side })),
  );
}

export function canPlaceFlower(tower: TowerState): boolean {
  return tower.flowers.charge >= 1 && freeSpots(tower).length > 0;
}

/** The meter fills over time, faster with good care. */
export function chargeFlowers(tower: TowerState, dtMs: number): void {
  const f = tower.flowers;
  if (f.charge < 1) f.charge = Math.min(1, f.charge + (dtMs / FLOWER_CHARGE_MS) * tower.condition);
}

export function placeFlower(tower: TowerState, floor: number, side: number, now: number): boolean {
  if (tower.flowers.charge < 1) return false;
  if (!freeSpots(tower).some(s => s.floor === floor && s.side === side)) return false;
  const taken = new Set(flowersAt(tower, floor, side).map(f => f.slot));
  let slot = 0;
  while (taken.has(slot)) slot++;
  const rng = createRng(subSeed(tower.seed, 9000 + tower.flowers.placed.length));
  tower.flowers.placed.push({ floor, side, slot, hue: Math.round(range(rng, 0, 360)), placedAt: now });
  tower.flowers.charge = 0;
  return true;
}
