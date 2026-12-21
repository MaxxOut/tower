import { reactive } from 'vue';
import { type GameState, serialize } from '@/core/save';

/**
 * Other houses kept on this device (localStorage): starting over or importing doesn't lose the current house,
 * and settings switch between them. The active house itself lives in the main save (storage.ts).
 * Entries are whole saves, so they load like any save (migrations included).
 */
export interface HouseEntry {
  seed: number;
  floors: number;
  roof: string | null;
  savedAt: number;
  save: string;
}

const KEY = 'tower.houses';
/** Oldest houses beyond this are dropped (a save is tens of KB; localStorage holds a few MB). */
const MAX_HOUSES = 20;

export const houses = reactive<{ list: HouseEntry[] }>({ list: load() });

function load(): HouseEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (e): e is HouseEntry => typeof e === 'object' && e !== null && typeof e.save === 'string' && typeof e.seed === 'number',
    );
  } catch {
    return [];
  }
}

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(houses.list));
  } catch {
    // Storage full or unavailable: the list just isn't kept.
  }
}

/** Put a house on the shelf (newest first; the same house — same seed — is replaced). */
export function shelve(state: GameState): void {
  const entry: HouseEntry = {
    seed: state.tower.seed,
    floors: state.tower.floors.length,
    roof: state.tower.roof,
    savedAt: Date.now(),
    save: serialize(state),
  };
  houses.list = [entry, ...houses.list.filter(h => h.seed !== entry.seed)].slice(0, MAX_HOUSES);
  persist();
}

export function shelved(seed: number): HouseEntry | undefined {
  return houses.list.find(h => h.seed === seed);
}

export function forget(seed: number): void {
  houses.list = houses.list.filter(h => h.seed !== seed);
  persist();
}
