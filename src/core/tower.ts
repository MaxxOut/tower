import {
  FLOOR_GROW_MS, FLOOR_HEIGHT, FLOOR_KINDS, GLAZINGS, type Glazing, type FloorKind, FLOOR_SHIFT_MAX, FLOOR_SHIFT_STEP, FLOOR_TURN_MAX,
  FLOOR_TURN_STEP, GROUND_FLOOR_HEIGHT, MAX_FLOORS, PLINTH_TOP, TURF, ROOF_KINDS, type RoofKind, ROOMS, STAGES,
  WALL_COLORS,
} from './config';
import { emptyDirt, generateGrass, type Tuft } from './care';
import { createFlowers, type FlowerState } from './flowers';
import { createRng, pick, range, subSeed } from './rng';

/**
 * A floor in the save. Everything the generator rolled is stored here in full, so generator changes
 * in updates will not rebuild already grown houses (CONCEPT 4).
 */
export interface Floor {
  /**
   * Floor kind (FLOOR_KINDS): balcony / terrace / window; the ground floor is `floor.entrance`.
   * `floor.cube` from v0.1 is read as balcony.
   */
  kind: string;
  /** When placed (ms, real time). */
  placedAt: number;
  /** Accumulated growth 0..1, which drives stages (windows → balcony → boxes → flowers). */
  growth: number;
  /** Offset from the building axis and rotation (rad). */
  x: number;
  z: number;
  turn: number;
  /** Windows per side. */
  windows: number;
  /** Balcony-side glazing (GLAZINGS); floors from before it was a choice are 'glass'. */
  glazing: string;
  /** Ground floor: entrance side 0..3 (clockwise from +Z). Unused on other floors (v0.1 legacy). */
  balconySide: number;
  /** Axis of the balcony pair: 0 is sides 0 and 2, 1 is sides 1 and 3. Alternates every other floor. */
  balconyAxis: number;
  /** What is inside: id from ROOMS. */
  room: string;
  wallColor: string;
  /** Hue of greenery/flowers in boxes, degrees. */
  flowerHue: number;
  /** Dirt/mold on walls 0..1 per cell (care.ts: dirtIndex). */
  dirt: number[];
}

export interface TowerState {
  seed: number;
  floors: Floor[];
  /** Grass on the slab. */
  grass: Tuft[];
  /** Flower meter and placed pots. */
  flowers: FlowerState;
  /** Roof (id from ROOF_KINDS), after all floors; null means a flat top for now. */
  roof: string | null;
  /** Care condition 0..1: growth rate multiplier (care.ts: conditionOf). */
  condition: number;
}

/** Parameters of floor number `index`, deterministic from the seed and the floor below. */
export function generateFloor(
  seed: number, index: number, below: Floor | undefined, now: number, usedRooms: readonly string[] = [],
): Floor {
  const rng = createRng(subSeed(seed, index));
  const shift = below ? FLOOR_SHIFT_STEP : 0;
  const turn = below ? FLOOR_TURN_STEP : 0;
  // Rooms do not repeat within a house (there are more kinds than floors).
  const rooms = ROOMS.filter(r => (index > 0 || !r.balcony) && !usedRooms.includes(r.id) && r.id !== below?.room);
  return {
    kind: index === 0 ? 'floor.entrance' : 'floor.balcony',
    placedAt: now,
    growth: 0,
    x: clamp((below?.x ?? 0) + range(rng, -shift, shift), FLOOR_SHIFT_MAX),
    z: clamp((below?.z ?? 0) + range(rng, -shift, shift), FLOOR_SHIFT_MAX),
    turn: clamp((below?.turn ?? 0) + range(rng, -turn, turn), FLOOR_TURN_MAX),
    windows: rng() < 0.5 ? 2 : 3,
    glazing: 'glass',
    balconySide: Math.floor(rng() * 4),
    // The next floor's balconies are rotated 90° relative to the one below.
    balconyAxis: below && index > 1 ? (below.balconyAxis + 1) % 2 : Math.floor(rng() * 2),
    room: pick(rng, rooms).id,
    wallColor: pick(rng, WALL_COLORS),
    flowerHue: Math.round(range(rng, 0, 360)),
    dirt: emptyDirt(),
  };
}

/** Floor kind, accounting for old saves. */
export function floorKind(floor: Floor, index: number): FloorKind | 'floor.entrance' {
  if (index === 0) return 'floor.entrance';
  return FLOOR_KINDS.some(k => k.id === floor.kind) ? (floor.kind as FloorKind) : 'floor.balcony';
}

/** Roof can be placed: all floors built, top one mature, no roof yet. */
export function canAddRoof(tower: TowerState): boolean {
  const top = tower.floors.at(-1);
  return tower.floors.length >= MAX_FLOORS && !!top && top.growth >= 1 && tower.roof === null;
}

export function addRoof(tower: TowerState, kind: RoofKind): boolean {
  if (!canAddRoof(tower) || !ROOF_KINDS.some(r => r.id === kind)) return false;
  tower.roof = kind;
  return true;
}

/** Floor height: the ground floor (with entrance) is taller than the rest. */
export function floorHeight(index: number): number {
  return index === 0 ? GROUND_FLOOR_HEIGHT : FLOOR_HEIGHT;
}

/** Bottom of the floor above the water. */
export function floorBottom(index: number): number {
  return PLINTH_TOP + TURF + (index > 0 ? GROUND_FLOOR_HEIGHT + (index - 1) * FLOOR_HEIGHT : 0);
}

export function createTower(seed: number, now: number): TowerState {
  return { seed, floors: [generateFloor(seed, 0, undefined, now)], grass: generateGrass(seed), flowers: createFlowers(), roof: null, condition: 1 };
}

/** The next floor as it will be placed; also used to draw the hint outline. */
export function nextFloor(tower: TowerState, now: number): Floor | null {
  if (tower.floors.length >= MAX_FLOORS) return null;
  return generateFloor(tower.seed, tower.floors.length, tower.floors.at(-1), now, tower.floors.map(f => f.room));
}

/** A floor can be placed: the top one is "mature" (passed all stages) and there is room to grow. */
export function canAddFloor(tower: TowerState): boolean {
  const top = tower.floors.at(-1);
  return tower.floors.length < MAX_FLOORS && (!top || top.growth >= 1);
}

/** What the player chose for the new floor. */
export interface FloorChoice {
  color?: string;
  kind?: FloorKind;
  glazing?: Glazing;
}

/** Place the next floor with the player's choice (color, kind, glazing); otherwise from the seed. */
export function addFloor(tower: TowerState, now: number, choice: FloorChoice = {}): boolean {
  if (!canAddFloor(tower)) return false;
  const floor = nextFloor(tower, now);
  if (!floor) return false;
  if (choice.color && (WALL_COLORS as readonly string[]).includes(choice.color)) floor.wallColor = choice.color;
  if (choice.kind && FLOOR_KINDS.some(k => k.id === choice.kind)) floor.kind = choice.kind;
  if (choice.glazing && GLAZINGS.includes(choice.glazing)) floor.glazing = choice.glazing;
  // The fishing rod needs a balcony or terrace.
  if (floor.kind === 'floor.window' && floor.room === 'room.fishing') floor.room = 'room.living';
  tower.floors.push(floor);
  return true;
}

/** Growth over `dtMs` with current care. Called step by step from `advance` (game.ts). */
export function grow(tower: TowerState, dtMs: number): void {
  if (dtMs <= 0) return;
  const step = (dtMs / FLOOR_GROW_MS) * tower.condition;
  for (const floor of tower.floors) floor.growth = Math.min(1, floor.growth + step);
}

/** Stage number by growth: 0 is a bare cube … STAGES.length-1 is flowers. */
export function stageOf(growth: number): number {
  let stage = 0;
  STAGES.forEach((s, i) => {
    if (growth >= s.from) stage = i;
  });
  return stage;
}

function clamp(v: number, max: number): number {
  return Math.max(-max, Math.min(max, v));
}
