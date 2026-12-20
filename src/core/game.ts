import { conditionOf, neglect } from './care';
import { MAX_CATCHUP_MS, SIM_STEP_MS } from './config';
import { chargeFlowers } from './flowers';
import type { GameState } from './save';
import { grow } from './tower';

/**
 * Advance the world to `now`. Called every frame and also after a long absence:
 * the world does not tick while the app is closed, it catches up here (CONCEPT 5).
 *
 * The world is simulated in whole SIM_STEP_MS steps: growth depends on care, and care on accumulated dirt,
 * so only a fixed step gives the same result for one big catch-up and for live play.
 * A remainder smaller than a step waits for the next call (lastSeen lags behind now by it).
 * `timeScale` is time acceleration for development.
 */
export function advance(state: GameState, now: number, timeScale = 1): void {
  const elapsed = now - state.lastSeen;
  if (elapsed <= 0) return;
  const gameElapsed = elapsed * timeScale;
  let steps = Math.floor(gameElapsed / SIM_STEP_MS);
  if (steps === 0) return;
  const maxSteps = Math.ceil(MAX_CATCHUP_MS / SIM_STEP_MS);
  if (steps > maxSteps) {
    // Away for very long: everything is maxed anyway, so simulate up to the cap and skip the rest.
    steps = maxSteps;
    state.lastSeen = now;
  } else {
    state.lastSeen += (steps * SIM_STEP_MS) / timeScale;
  }
  for (let i = 0; i < steps; i++) step(state);
}

function step(state: GameState): void {
  const tower = state.tower;
  tower.condition = conditionOf(tower);
  grow(tower, SIM_STEP_MS);
  chargeFlowers(tower, SIM_STEP_MS);
  neglect(tower, SIM_STEP_MS);
}
