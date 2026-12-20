/**
 * In-game time of day, separate from device time (CONCEPT 8): otherwise night-time players only see night.
 * Computed from absolute time, so it is the same live and after a restart.
 */

/** Fraction of day 0..1: 0 midnight, 0.25 dawn, 0.5 noon, 0.75 sunset. */
export function dayPhase(nowMs: number, dayLengthMs: number): number {
  return (((nowMs % dayLengthMs) + dayLengthMs) % dayLengthMs) / dayLengthMs;
}

/** Sun height −1..1: 0 at dawn and sunset, 1 at noon. */
export function sunHeight(phase: number): number {
  return Math.sin((phase - 0.25) * Math.PI * 2);
}

/** "Nightness" 0..1, smooth so windows light up at dusk. */
export function nightness(phase: number): number {
  const h = sunHeight(phase);
  return smoothstep(0.12, -0.12, h);
}

/** Game clock for the HUD: "14:05". */
export function clockText(phase: number): string {
  const minutes = Math.floor(phase * 24 * 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
