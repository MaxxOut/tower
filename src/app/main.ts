import { createApp, watch } from 'vue';
import { conditionOf, neglectLevels, wipe } from '@/core/care';
import { canPlaceFlower, freeSpots, placeFlower } from '@/core/flowers';
import { advance } from '@/core/game';
import { deserialize, newGame, serialize, type GameState } from '@/core/save';
import { clockText, dayPhase, nightness } from '@/core/time';
import {
  addFloor, addRoof, canAddFloor, canAddRoof, type FloorChoice, floorHeight, nextFloor, stageOf,
} from '@/core/tower';
import { MAX_FLOORS, type RoofKind } from '@/core/config';
import { type Hit, View } from '@/render/view';
import App from '@/ui/App.vue';
import InstallView from '@/ui/InstallView.vue';
import '@/ui/styles.css';
import { DEV_TOOLS } from './devtools';
import { actions, controls, hud } from './hud';
import { isStandalone, webAllowed } from './install';
import { settings } from './settings';
import { persistStorage, readSave, writeSave } from './storage';
import { initUpdates } from './update';

/** Cap longer frames (tab was hidden): enough for animations. The world catches up by clock separately. */
const MAX_FRAME_MS = 250;
const AUTOSAVE_MS = 15_000;
const HUD_MS = 200;

/** Dev only: `?phase=0.5` pins the time of day (0 = midnight, 0.5 = noon) for checking visuals. */
const forcedPhase = DEV_TOOLS ? Number(new URLSearchParams(location.search).get('phase') ?? NaN) : NaN;

function hideLoading(): void {
  const el = document.getElementById('loading');
  el?.classList.add('hidden');
  setTimeout(() => el?.remove(), 600);
}

async function loadState(): Promise<GameState> {
  try {
    const json = await readSave();
    if (json) return deserialize(json);
  } catch (e) {
    // Save is unreadable; do not silently overwrite it: the new game lives in memory until the player resets.
    console.error('Save failed to load', e);
    alert(`Could not load the save: ${(e as Error).message}`);
    saveBlocked = true;
  }
  return newGame(Date.now());
}

let saveBlocked = false;

async function boot(): Promise<void> {
  // The install screen needs the service worker too; without it the browser will not offer install.
  initUpdates();

  if (!isStandalone && !webAllowed) {
    createApp(InstallView).mount('#ui');
    hideLoading();
    return;
  }
  persistStorage();

  let state = await loadState();
  // Catch-up for time away, without acceleration.
  advance(state, Date.now());

  const save = async () => {
    if (saveBlocked) return;
    await writeSave(serialize(state));
  };

  const start = performance.now();

  // Haptic feedback (Android), at most once per 120 ms.
  let lastBuzz = 0;
  const buzz = (ms: number) => {
    const t = performance.now();
    if (t - lastBuzz < 120) return;
    lastBuzz = t;
    navigator.vibrate?.(ms);
  };

  /** Finger care (CONCEPT 6): on a wall it pulls ivy, on the slab it flattens grass. */
  const care = (hit: Hit | null) => {
    if (!hit) return;
    if (hit.kind === 'wall') {
      const floor = state.tower.floors[hit.floor];
      if (floor && wipe(floor, hit.side, hit.u, hit.v, floorHeight(hit.floor)) > 0.01) {
        view.syncCare(state.tower);
        buzz(4);
      }
    } else if (hit.kind === 'ground') {
      view.pressGrass(hit.x, hit.z);
    }
  };

  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const view = new View(canvas, {
    tap: hit => {
      if (hit?.kind === 'ghost') controls.picking = true;
      if (hit?.kind === 'spot' && controls.placing) {
        if (placeFlower(state.tower, hit.floor, hit.side, Date.now())) {
          controls.placing = false;
          view.syncCare(state.tower);
          buzz(15);
          void save();
        }
      }
    },
    care: hit => care(hit),
  });
  watch(() => controls.rotate || controls.placing, on => (view.rotateMode = on), { immediate: true });
  watch(() => controls.weather, w => view.setWeather(w), { immediate: true });
  watch(
    () => (controls.picking ? controls.roofPreview : null),
    kind => {
      view.setRoofPreview(kind);
      signature = '';
    },
  );
  watch(
    () => controls.placing,
    on => view.setPlacing(on && canPlaceFlower(state.tower) ? state.tower : null),
  );

  // Rebuild the scene only when something changed: floors, stages, outline.
  let signature = '';
  const syncTower = (time: number) => {
    const t = state.tower;
    const sig = `${t.seed}|${t.floors.map(f => stageOf(f.growth)).join('')}|${canAddFloor(t)}|${canAddRoof(t)}|${t.roof}`;
    if (sig === signature) return;
    signature = sig;
    view.syncTower(t, canAddFloor(t) ? nextFloor(t, Date.now()) : null, time);
  };

  // Window type is visual only: rebuild the floors.
  watch(
    () => settings.windowStyle,
    style => {
      view.setWindowStyle(style);
      signature = '';
    },
    { immediate: true },
  );

  const replaceState = async (next: GameState) => {
    state = next;
    advance(state, Date.now());
    saveBlocked = false;
    await save();
    view.resetView();
  };

  Object.assign(actions, {
    addFloor(choice?: FloorChoice) {
      controls.picking = false;
      if (addFloor(state.tower, Date.now(), choice)) void save();
    },
    addRoof(kind: RoofKind) {
      controls.picking = false;
      if (addRoof(state.tower, kind)) void save();
    },
    exportSave() {
      const blob = new Blob([serialize(state)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `tower-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
    async importSave(file: File) {
      await replaceState(deserialize(await file.text()));
    },
    async resetGame() {
      await replaceState(newGame(Date.now()));
    },
    saveNow: save,
    resetView: () => view.resetView(),
    devSkip(hours: number) {
      state.lastSeen -= hours * 3600 * 1000;
    },
    devClearIvy() {
      for (const f of state.tower.floors) f.dirt.fill(0);
      view.syncCare(state.tower);
    },
  });

  createApp(App).mount('#ui');
  if (DEV_TOOLS) {
    Object.assign(window, {
      tower: {
        actions,
        state: () => state,
        /** Draw calls and triangles per frame, for optimization. */
        info: () => ({ ...view.renderer.info.render }),
        /** Neglect check: "away" for N hours. */
        skip: (hours: number) => (state.lastSeen -= hours * 3600 * 1000),
      },
    });
  }

  // Insets for panels; the camera fits the building into the free area between them.
  const measure = () => {
    const top = document.querySelector('[data-inset="top"]')?.getBoundingClientRect().bottom ?? 0;
    const bottomEl = document.querySelector('[data-inset="bottom"]')?.getBoundingClientRect().top;
    const bottom = bottomEl === undefined ? 0 : innerHeight - bottomEl;
    view.resize({ top: top + 8, bottom: bottom + 8 });
  };
  addEventListener('resize', measure);
  new ResizeObserver(measure).observe(document.getElementById('ui')!);
  measure();

  watch(
    () => [settings.resolutionScale, settings.shadows, settings.caustics] as const,
    ([scale, shadows, caustics]) => view.setQuality(scale, shadows, caustics),
    { immediate: true },
  );

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void save();
  });
  addEventListener('pagehide', () => void save());
  setInterval(() => void save(), AUTOSAVE_MS);

  // Frame loop with FPS cap (from train_station): carry the remainder so the average rate matches exactly.
  let last = performance.now();
  let lastDrawn = last;
  let frames = 0;
  let fpsTime = 0;
  let hudTime = 0;
  let firstFrame = true;

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const limit = settings.fpsLimit;
    if (limit) {
      const interval = 1000 / limit;
      const elapsed = now - last;
      if (elapsed < interval - 1) return;
      const rest = elapsed % interval;
      last = elapsed > interval * 2 || rest > interval - 1 ? now : now - rest;
    }
    const dtMs = Math.min(now - lastDrawn, MAX_FRAME_MS);
    lastDrawn = now;
    const time = (now - start) / 1000;

    const clock = Date.now();
    advance(state, clock, settings.timeScale);
    syncTower(time);
    const phase =
      controls.devPhase ?? (Number.isFinite(forcedPhase) ? forcedPhase : dayPhase(clock, settings.dayLengthMin * 60 * 1000));
    view.draw(dtMs / 1000, time, phase);

    if (firstFrame) {
      firstFrame = false;
      hideLoading();
    }

    frames++;
    fpsTime += dtMs;
    if (fpsTime >= 1000) {
      hud.fps = Math.round((frames * 1000) / fpsTime);
      frames = 0;
      fpsTime = 0;
    }
    hudTime += dtMs;
    if (hudTime >= HUD_MS) {
      hudTime = 0;
      const top = state.tower.floors.at(-1);
      hud.clock = clockText(phase);
      hud.night = nightness(phase) > 0.5;
      hud.floors = state.tower.floors.length;
      hud.maxFloors = MAX_FLOORS;
      hud.canAdd = canAddFloor(state.tower);
      hud.canRoof = canAddRoof(state.tower);
      hud.topGrowth = top?.growth ?? 0;
      hud.topStage = top ? stageOf(top.growth) : 0;
      const levels = neglectLevels(state.tower);
      hud.dirt = levels.dirt;
      hud.grass = levels.grass;
      hud.condition = conditionOf(state.tower);
      hud.flowerCharge = state.tower.flowers.charge;
      hud.flowerSpots = freeSpots(state.tower).length;
      view.syncCare(state.tower);
    }
  };
  requestAnimationFrame(frame);
}

void boot();
