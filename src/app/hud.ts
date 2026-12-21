import { reactive } from 'vue';
import type { RoofKind } from '@/core/config';
import type { FloorChoice } from '@/core/tower';
import type { Weather } from '@/render/weather';

/**
 * Game → UI bridge: a snapshot of what the interface shows. The loop refreshes it several times a second;
 * the world itself is not reactive (like the bridge in station-2d, but simpler). UI → game commands are in `actions`.
 */
export const hud = reactive({
  fps: 0,
  clock: '00:00',
  night: false,
  floors: 1,
  maxFloors: 1,
  canAdd: false,
  /** All floors are built, so the roof can be placed. */
  canRoof: false,
  /** Top floor growth 0..1 and its stage. */
  topGrowth: 0,
  topStage: 0,
  /** Neglect 0..1 and the growth multiplier from care. */
  dirt: 0,
  grass: 0,
  condition: 1,
  /** Flower meter 0..1 and whether there is a spot for it. */
  flowerCharge: 0,
  flowerSpots: 0,
});

/** Modes toggled by the UI. */
export const controls = reactive({
  /** Finger rotates the house (otherwise it tends it). */
  rotate: false,
  /** Choosing a balcony for the flower: finger rotates, tap a spot to place. */
  placing: false,
  /** New floor picker is open (style and color). */
  picking: false,
  /** Roof selected in the picker (previewed on the house). */
  roofPreview: null as string | null,
  /**
   * Dev only: jump the day to this time (fraction of day) and let it run on from there; 'auto' — back to real time.
   * A request: the frame loop applies it and clears it. `timeShifted` — the day runs off real time.
   */
  timeJump: null as number | 'auto' | null,
  timeShifted: false,
  weather: 'clear' as Weather,
});

export interface Actions {
  addFloor(choice?: FloorChoice): void;
  addRoof(kind: RoofKind): void;
  exportSave(): void;
  importSave(file: File): Promise<void>;
  /** Start a new house; the current one is kept on the shelf. */
  resetGame(): Promise<void>;
  /** Make a shelved house (by seed) the active one; the current goes to the shelf. */
  switchHouse(seed: number): Promise<void>;
  forgetHouse(seed: number): void;
  saveNow(): Promise<void>;
  resetView(): void;
  /** Dev only: "away for N hours" and clear ivy. */
  devSkip(hours: number): void;
  devClearIvy(): void;
}

export const actions: Actions = {
  addFloor: () => {},
  addRoof: () => {},
  exportSave: () => {},
  importSave: async () => {},
  resetGame: async () => {},
  switchHouse: async () => {},
  forgetHouse: () => {},
  saveNow: async () => {},
  resetView: () => {},
  devSkip: () => {},
  devClearIvy: () => {},
};
