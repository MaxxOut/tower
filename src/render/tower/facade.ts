/** Facade: openings on floor sides and walls with openings. */
import { BoxGeometry, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLOOR_SIZE as FS } from '@/core/config';
import { floorKind, type Floor } from '@/core/tower';
import { HALF, BALCONY_W } from './shared';

export interface Opening {
  x: number;
  w: number;
  y0: number;
  y1: number;
  /** Entrance door (solid); balcony door is glass. */
  kind: 'window' | 'glassDoor' | 'door';
  /** Narrow vertical window at the edge of a blank wall. */
  narrow?: boolean;
}

/**
 * Openings of side `k` of floor `index`. Windows only on balcony sides (ground floor — the entrance side
 * and the opposite one); other walls are blank. `shift`: the balcony on this side is moved along the wall.
 */
export function openings(floor: Floor, index: number, k: number, h: number, shift = 0): Opening[] {
  const top = h - 0.22;
  /** Large glazing: narrower than the balcony (balcony doesn't hit the glass), top 10% below the ceiling. */
  const glassW = BALCONY_W - 0.2;
  const glassTop = h * 0.9 - 0.05;
  if (index === 0) {
    if (k === floor.balconySide % 4) {
      return [
        { x: -0.55, w: 0.6, y0: 0.07, y1: 1.42, kind: 'door' },
        { x: 0.45, w: 0.95, y0: 0.07, y1: top, kind: 'window' },
      ];
    }
    if (k === (floor.balconySide + 2) % 4) return [{ x: 0, w: FS - 0.4, y0: 0.07, y1: top, kind: 'window' }];
    return sideSlits(h);
  }
  if (k % 2 !== floor.balconyAxis % 2) return sideSlits(h);
  const kind = floorKind(floor, index);
  if (kind === 'floor.window') return [{ x: 0, w: FS - 0.5, y0: h * 0.3, y1: top, kind: 'window' }];
  if (kind === 'floor.terrace') {
    return k === floor.balconyAxis % 4
      ? [{ x: 0, w: glassW, y0: 0.07, y1: glassTop, kind: 'glassDoor' }]
      : [{ x: 0, w: FS - 0.5, y0: h * 0.36, y1: top, kind: 'window' }];
  }
  if (floor.glazing !== 'door') return [{ x: shift, w: glassW, y0: 0.07, y1: glassTop, kind: 'glassDoor' }];
  // Door and window, kept inside the wall when the balcony is shifted.
  const dx = Math.max(-0.12, Math.min(0.12, shift));
  return [
    { x: -0.45 + dx, w: 0.6, y0: 0.07, y1: top, kind: 'glassDoor' },
    { x: 0.55 + dx, w: 0.8, y0: h * 0.36, y1: top, kind: 'window' },
  ];
}

/** Side “blank” wall: two narrow vertical windows at the edges. */
export function sideSlits(h: number): Opening[] {
  const y0 = h * 0.22;
  const y1 = h * 0.82;
  return [-1, 1].map(s => ({ x: s * (HALF - 0.3), w: 0.16, y0, y1, kind: 'window' as const, narrow: true }));
}

/** Wall with openings built from boxes: full-height piers, lintels above and below openings. */
export function wallGeometry(list: Opening[], h: number, z: number, depth: number, edge = HALF): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const add = (x0: number, x1: number, y0: number, y1: number) => {
    if (x1 - x0 < 0.001 || y1 - y0 < 0.001) return;
    const g = new BoxGeometry(x1 - x0, y1 - y0, depth);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
    parts.push(g);
  };
  // Wall spans −edge to edge: shorter on the sides so corners don't overlap (otherwise they flicker).
  let cursor = -edge;
  for (const o of [...list].sort((a, b) => a.x - b.x)) {
    add(cursor, o.x - o.w / 2, 0, h);
    add(o.x - o.w / 2, o.x + o.w / 2, 0, o.y0);
    add(o.x - o.w / 2, o.x + o.w / 2, o.y1, h);
    cursor = o.x + o.w / 2;
  }
  add(cursor, edge, 0, h);
  return mergeGeometries(parts)!;
}
