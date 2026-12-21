import { emptyDirt, generateGrass, type Tuft } from './care';
import { DIRT_CELLS } from './config';
import type { FlowerState } from './flowers';
import { createTower, type Floor, type TowerState } from './tower';

/**
 * Save format (CONCEPT 13). Rules:
 * - schema change → SAVE_VERSION++ and a migration from the old version in `migrations`;
 * - new field → default value in `withDefaults`, no migration needed;
 * - unknown fields and ids are not dropped, kept as is (a newer version may have written them).
 */
export const SAVE_VERSION = 1;

export interface GameState {
  /** When the game started and when the world was last caught up (ms, real time). */
  createdAt: number;
  lastSeen: number;
  tower: TowerState;
}

interface SaveData extends GameState {
  version: number;
}

/** Key is the version being migrated from. */
const migrations: Record<number, (data: Record<string, unknown>) => Record<string, unknown>> = {};

export function newGame(now: number, seed = randomSeed()): GameState {
  return { createdAt: now, lastSeen: now, tower: createTower(seed, now) };
}

export function serialize(state: GameState): string {
  const data: SaveData = { version: SAVE_VERSION, ...state };
  assertSerializable(data, 'save');
  return JSON.stringify(data);
}

export function deserialize(json: string): GameState {
  let data = JSON.parse(json) as Record<string, unknown>;
  if (!isObject(data) || typeof data.version !== 'number') throw new Error('This is not a Tower save');
  while ((data.version as number) < SAVE_VERSION) {
    const from = data.version as number;
    const migrate = migrations[from];
    if (!migrate) throw new Error(`No save migration from version ${from}`);
    data = { ...migrate(data), version: from + 1 };
  }
  if (data.version !== SAVE_VERSION) {
    throw new Error(`Save is from a newer game version (${String(data.version)}) — please update the app`);
  }
  const { version: _version, ...state } = data;
  return withDefaults(state);
}

/** Missing fields get defaults; extra ones are kept as is. */
function withDefaults(raw: Record<string, unknown>): GameState {
  const now = Date.now();
  const base = newGame(now, 1);
  const tower = isObject(raw.tower) ? raw.tower : {};
  const floors = Array.isArray(tower.floors) ? tower.floors.filter(isObject) : [];
  const seed = typeof tower.seed === 'number' ? tower.seed : randomSeed();
  return {
    ...raw,
    createdAt: num(raw.createdAt, now),
    lastSeen: num(raw.lastSeen, now),
    tower: {
      ...tower,
      seed,
      condition: num(tower.condition, base.tower.condition),
      floors: floors.length > 0 ? alternateAxes(floors, floors.map(floorDefaults)) : createTower(seed, now).floors,
      grass: Array.isArray(tower.grass) ? tower.grass.filter(isObject).map(tuftDefaults) : generateGrass(seed),
      flowers: flowerDefaults(isObject(tower.flowers) ? tower.flowers : {}),
      roof: typeof tower.roof === 'string' ? tower.roof : null,
    },
  };
}

function floorDefaults(raw: Record<string, unknown>): Floor {
  return {
    ...raw,
    kind: typeof raw.kind === 'string' ? raw.kind : 'floor.cube',
    placedAt: num(raw.placedAt, Date.now()),
    growth: Math.max(0, Math.min(1, num(raw.growth, 0))),
    x: num(raw.x, 0),
    z: num(raw.z, 0),
    turn: num(raw.turn, 0),
    windows: num(raw.windows, 2),
    glazing: typeof raw.glazing === 'string' ? raw.glazing : 'glass',
    balconySide: num(raw.balconySide, 0),
    balconyAxis: num(raw.balconyAxis, num(raw.balconySide, 0) % 2),
    room: typeof raw.room === 'string' ? raw.room : 'room.living',
    wallColor: typeof raw.wallColor === 'string' ? raw.wallColor : '#C9744E',
    flowerHue: num(raw.flowerHue, 0),
    dirt:
      Array.isArray(raw.dirt) && raw.dirt.length === DIRT_CELLS
        ? raw.dirt.map(v => Math.max(0, Math.min(1, num(v, 0))))
        : emptyDirt(),
  };
}

function flowerDefaults(raw: Record<string, unknown>): FlowerState {
  const placed = Array.isArray(raw.placed) ? raw.placed.filter(isObject) : [];
  return {
    ...raw,
    charge: Math.max(0, Math.min(1, num(raw.charge, 0))),
    placed: placed.map(p => ({
      ...p,
      floor: num(p.floor, 0),
      side: num(p.side, 0),
      slot: num(p.slot, 0),
      hue: num(p.hue, 0),
      placedAt: num(p.placedAt, 0),
    })),
  };
}

/** Saves predating balcony axes: axis not stored, so alternate every other floor, like new houses. */
function alternateAxes(raw: Record<string, unknown>[], floors: Floor[]): Floor[] {
  floors.forEach((f, i) => {
    const prev = floors[i - 1];
    if (i >= 2 && prev && typeof raw[i]!.balconyAxis !== 'number') f.balconyAxis = (prev.balconyAxis + 1) % 2;
  });
  return floors;
}

function tuftDefaults(raw: Record<string, unknown>): Tuft {
  return { ...raw, x: num(raw.x, 0), z: num(raw.z, 0), g: num(raw.g, 0), rate: num(raw.rate, 1) };
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}

/** A save is plain data: no classes, functions, undefined, NaN. */
export function assertSerializable(value: unknown, path: string): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${path}: number ${value} is not serializable`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertSerializable(item, `${path}[${i}]`));
    return;
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value) as unknown;
    if (proto !== Object.prototype && proto !== null) {
      throw new Error(`${path}: class instance, a plain object is required`);
    }
    for (const [key, item] of Object.entries(value)) assertSerializable(item, `${path}.${key}`);
    return;
  }
  throw new Error(`${path}: value of type ${typeof value} is not serializable`);
}
