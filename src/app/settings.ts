import { reactive, watch } from 'vue';
import { DEV_TOOLS } from './devtools';

/**
 * Device settings (CONCEPT 12). Stored apart from the game save: graphics belong to the phone, not the house.
 * Each value is checked against allowed ones; unknown → default (new keys need no migrations).
 */
export const OPTIONS = {
  showFps: [true, false],
  /** 0 means no limit. */
  fpsLimit: [0, 60, 30, 24],
  resolutionScale: [1, 0.85, 0.75, 0.5],
  shadows: [true, false],
  caustics: [true, false],
  /** Grass on the slab and green roofs: the most fill-heavy thing on screen. */
  grass: [true, false],
  /** Length of a game day, in real-time minutes. */
  dayLengthMin: [20, 60, 180, 1440],
  /** Time acceleration, for development only. */
  timeScale: [1, 60, 600, 3600],
} as const;

type Options = typeof OPTIONS;
export type Settings = { -readonly [K in keyof Options]: Options[K][number] };

export const DEFAULTS: Settings = {
  showFps: true,
  fpsLimit: 24,
  resolutionScale: 1,
  shadows: true,
  caustics: true,
  grass: true,
  dayLengthMin: 60,
  // While the game is in development, the dev build runs ×600 out of the box (release builds force ×1 in `load`).
  timeScale: DEV_TOOLS ? 600 : 1,
};

const KEY = 'tower.settings';

function load(): Settings {
  const result: Settings = { ...DEFAULTS };
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    for (const key of Object.keys(OPTIONS) as (keyof Settings)[]) {
      const allowed = OPTIONS[key] as readonly unknown[];
      if (allowed.includes(stored[key])) (result as Record<string, unknown>)[key] = stored[key];
    }
  } catch {
    // Storage unavailable or corrupted: use defaults.
  }
  if (!DEV_TOOLS) result.timeScale = 1;
  return result;
}

export const settings = reactive(load());

watch(settings, value => {
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Storage unavailable: just do not persist.
  }
});

/** "Battery saver": 30 FPS and fewer pixels. */
export function batterySaver(): void {
  settings.fpsLimit = 30;
  settings.resolutionScale = 0.75;
  settings.caustics = false;
}
