/** House roof: a flat slab before choosing; then the style the player picked. */
import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, CircleGeometry, CylinderGeometry, Path, TorusGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group,
  Mesh, MeshStandardMaterial, PlaneGeometry, Shape, SphereGeometry, Vector3,
} from 'three';
import { FLOOR_SIZE as FS } from '@/core/config';
import { createRng, subSeed } from '@/core/rng';
import { grassPatch } from '../grass';
import { mergeStatic } from '../merge';
import { chair, chandelier, roomMat, sunLounger } from '../furniture';
import { stripeTexture } from '../textures';
import { halo, lampMat, lightPool, mat, geo, mesh, wallMat, windowLight } from './shared';

/** Pitched roof: rise above the slab. */
const PITCH_RISE = 1.25;

/** Red beacon on masts and turbines (emissive, blinks at night). Warm lamps are in shared.ts. */
const beaconMat = new MeshStandardMaterial({ color: '#8A2020', emissive: '#FF2A2A', emissiveIntensity: 0, roughness: 0.4 });
export function setRoofNight(night: number, time: number): void {
  // Beacon blinks only at night: a short flash every 1.6 s.
  beaconMat.emissiveIntensity = night > 0.5 && time % 1.6 < 0.25 ? 3 : 0;
}

function beacon(x: number, y: number, z: number): Mesh {
  const m = new Mesh(new SphereGeometry(0.03, 8, 6), beaconMat);
  m.position.set(x, y, z);
  return m;
}

/** Lantern standing on a flat roof: base, glowing glass body, cap and a handle. */
function lantern(): Group {
  const g = new Group();
  const base = mesh(new BoxGeometry(0.11, 0.025, 0.11), mat.metal);
  base.position.y = 0.012;
  const body = new Mesh(new CylinderGeometry(0.04, 0.04, 0.12, 8), lampMat);
  body.position.y = 0.085;
  const cap = mesh(new CylinderGeometry(0.02, 0.06, 0.04, 8), mat.metal);
  cap.position.y = 0.165;
  const ring = mesh(new CylinderGeometry(0.004, 0.004, 0.05, 4), mat.metal);
  ring.position.y = 0.205;
  const pool = lightPool(0.7);
  pool.position.y = 0.006;
  const glow = halo(0.45);
  glow.position.y = 0.09;
  g.add(base, body, cap, ring, pool, glow);
  return g;
}

/**
 * Roof over the top floor. Before choosing — a flat slab; then a tall pitch with a dormer, or flat with
 * a camp cot (id `roof.hammock` from v0.1), with an antenna, with a wind turbine (spins with the wind) or a garden.
 */
/** `color`: the top floor's wall color — gables are painted to match. */
export function buildRoof(roof: Group, kind: string | null, seed: number, color = '#EDE6DA'): Group | null {
  const windmill = fillRoof(roof, kind, seed, color);
  // Dozens of small parts (frames, crates, rails) → a few draw calls; the turbine hub spins, keep it.
  mergeStatic(roof, new Set(windmill ? [windmill] : []), { transparent: true });
  return windmill;
}

function fillRoof(roof: Group, kind: string | null, seed: number, color: string): Group | null {
  let windmill: Group | null = null;
  roof.clear();
  const base = mesh(geo.roof, mat.slab);
  base.position.y = 0.08;
  roof.add(base);
  const w = FS + 0.24;
  if (kind === 'roof.pitched') {
    roof.add(attic(w, seed, color));
    return windmill;
  }
  // Flat — with a parapet.
  const top = mesh(geo.roofTop, mat.roofTop);
  top.position.y = 0.17;
  roof.add(top);
  if (!kind) return windmill;
  for (let k = 0; k < 4; k++) {
    const p = mesh(new BoxGeometry(w, 0.16, 0.06), mat.slab);
    p.position.set(0, 0.24, w / 2 - 0.03);
    const s = new Group();
    s.rotation.y = (k * Math.PI) / 2;
    s.add(p);
    roof.add(s);
  }
  // A flat roof isn't empty: lounger with umbrella, radio (with a deck chair), or chair with newspaper.
  roofProp(roof, subSeed(seed, 990), kind);
  // Lantern in the front left corner: glows at night.
  const lamp = lantern();
  lamp.position.set(-w / 2 + 0.2, kind === 'roof.garden' ? 0.25 : 0.19, w / 2 - 0.2);
  roof.add(lamp);
  if (kind === 'roof.garden') {
    const soil = mesh(new BoxGeometry(w - 0.2, 0.04, w - 0.2), mat.soil);
    soil.position.y = 0.21;
    const grass = grassPatch(w - 0.26, w - 0.26, 2600, subSeed(seed, 991));
    grass.position.y = 0.23;
    roof.add(soil, grass);
  }
  if (kind === 'roof.hammock') {
    const c = campCot();
    c.position.set(-0.25, 0.19, -0.5);
    c.rotation.y = 0.15;
    roof.add(c);
  } else if (kind === 'roof.antenna') {
    // Tall mast in the back corner, the dish next to it.
    const mx = 0.7;
    const mz = -0.7;
    const mast = mesh(new CylinderGeometry(0.02, 0.03, 1.9, 6), mat.metal);
    mast.position.set(mx, 0.19 + 0.95, mz);
    roof.add(mast);
    for (const [y, len] of [[1.5, 0.6], [1.72, 0.46], [1.92, 0.32]] as const) {
      const bar = mesh(new BoxGeometry(len, 0.015, 0.015), mat.metal);
      bar.position.set(mx, y, mz);
      bar.rotation.y = 0.6;
      roof.add(bar);
    }
    roof.add(beacon(mx, 0.19 + 1.92, mz));
    const dish = mesh(new SphereGeometry(0.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 3), mat.frame);
    dish.rotation.set(-1.0, 0, 0.3);
    dish.position.set(0.2, 0.42, -0.85);
    const stand = mesh(new CylinderGeometry(0.012, 0.012, 0.22, 5), mat.metal);
    stand.position.set(0.2, 0.3, -0.85);
    roof.add(dish, stand);
  } else if (kind === 'roof.windmill') {
    // Turbine in the back corner, clear of the furniture.
    const px = -0.7;
    const pz = -0.7;
    const pole = mesh(new CylinderGeometry(0.03, 0.05, 2.1, 8), mat.frame);
    pole.position.set(px, 1.25, pz);
    const hub = new Group();
    hub.position.set(px, 2.3, pz + 0.07);
    for (let i = 0; i < 3; i++) {
      const blade = mesh(new BoxGeometry(0.08, 0.75, 0.015), mat.frame);
      blade.position.y = 0.38;
      const arm = new Group();
      arm.rotation.z = (i / 3) * Math.PI * 2;
      arm.add(blade);
      hub.add(arm);
    }
    const nose = mesh(new SphereGeometry(0.05, 8, 6), mat.metal);
    hub.add(nose);
    windmill = hub;
    // Beacon behind the hub, clear of the blades.
    roof.add(pole, hub, beacon(px, 2.36, pz - 0.06));
  }
  return windmill;
}

/** Dormer: front (window) plane, width; the slot below the window runs this far out on the slope. */
const DORMER = { front: 0.62, width: 0.62, slot: 0.3, above: 0.45 };
/** Roof tile thickness. */
const SHELL = 0.05;
/** Pitched roof surface height (above the roof group) at distance x from the ridge line. */
function slopeAt(x: number, half: number): number {
  return 0.16 + PITCH_RISE * (1 - Math.abs(x) / half);
}

/**
 * Pitched roof as a hollow shell over an attic: two tiled slopes, gable ends and a ridge. Each slope has a dormer
 * whose window opens straight into the attic, with a slot cut into the slope below it. Inside: a plank floor,
 * crates in the corners and a chandelier — lit at night like the rooms.
 */
function attic(w: number, seed: number, color: string): Group {
  const g = new Group();
  const half = w / 2;
  for (const turn of [0, Math.PI]) {
    const side = new Group();
    side.rotation.y = turn;
    side.add(slope(w), dormer(w));
    g.add(side);
  }
  // Gable ends in the wall color, each with a round window (a hole through the wall and the wallpaper).
  // The triangle sits a tile thickness under the slopes, so it doesn't show through them.
  const inset = SHELL / Math.cos(Math.atan2(PITCH_RISE, half)) + 0.005;
  const top = PITCH_RISE - inset;
  const base = half * (top / PITCH_RISE);
  const end = new Shape();
  end.moveTo(-base, 0);
  end.lineTo(base, 0);
  end.lineTo(0, top);
  end.closePath();
  const hole = new Path();
  hole.absarc(0, OCULUS.y, OCULUS.r, 0, Math.PI * 2, true);
  end.holes.push(hole);
  for (const [z, inner] of [[w / 2 - 0.04, -0.012], [-w / 2, 0.04]] as const) {
    const wall = mesh(new ExtrudeGeometry(end, { depth: 0.04, bevelEnabled: false }), wallMat(color));
    wall.position.set(0, 0.16, z);
    // Wallpaper on the inside of the gable.
    const paper = mesh(new ExtrudeGeometry(end, { depth: 0.01, bevelEnabled: false }), roomMat.wallpapers[seed % roomMat.wallpapers.length]!);
    paper.scale.set(0.94, 0.94, 1);
    paper.position.set(0, 0.17, z + inner + (inner < 0 ? 0 : 0.002));
    g.add(wall, paper, oculus(z < 0 ? -w / 2 : w / 2, z < 0 ? -1 : 1));
  }
  const ridge = mesh(meterUV(new BoxGeometry(0.09, 0.06, w + 0.1), 0.09, w + 0.1), mat.tiles);
  ridge.position.y = 0.16 + PITCH_RISE + 0.01;
  // Attic inside: floor, crates and boxes in the corners, a chandelier under the ridge.
  const floor = mesh(new BoxGeometry(w - 0.12, 0.012, w - 0.12), roomMat.floors[1]!);
  floor.position.y = 0.166;
  const lamp = chandelier();
  lamp.position.y = 0.16 + PITCH_RISE - 0.08;
  g.add(ridge, floor, lamp);
  const rng = createRng(subSeed(seed, 995));
  for (const [cx, cz] of [[0.7, 0.85], [-0.7, 0.85], [0.7, -0.85], [-0.7, -0.85]] as const) {
    let y = 0.172;
    const n = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const sz = 0.12 + rng() * 0.08;
      const crate = mesh(new BoxGeometry(sz, sz * 0.8, sz), rng() < 0.5 ? roomMat.wood : roomMat.ivory);
      crate.position.set(cx + (rng() - 0.5) * 0.1, y + sz * 0.4, cz + (rng() - 0.5) * 0.1);
      crate.rotation.y = (rng() - 0.5) * 0.6;
      y += sz * 0.8;
      g.add(crate);
    }
  }
  return g;
}

/** Box UVs in meters (the tile texture repeats by size): `u` spans `su`, `v` spans `sv`. */
function meterUV(g: BoxGeometry, su: number, sv: number): BoxGeometry {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}

/** Round gable window: center height above the gable base and radius. */
const OCULUS = { y: 0.55, r: 0.16 };

/** Round window in a gable at `z`, facing `dir` (±Z): frame ring, a cross of bars, glass. */
function oculus(z: number, dir: number): Group {
  const g = new Group();
  g.position.set(0, 0.16 + OCULUS.y, z + dir * 0.005);
  const ring = mesh(new TorusGeometry(OCULUS.r, 0.025, 6, 24), mat.frame);
  const glass = new Mesh(new CircleGeometry(OCULUS.r, 24), mat.glass);
  glass.position.z = -dir * 0.02;
  if (dir < 0) glass.rotation.y = Math.PI;
  for (const turn of [0, Math.PI / 2]) {
    const bar = mesh(new BoxGeometry(OCULUS.r * 2, 0.025, 0.025), mat.frame);
    bar.rotation.z = turn;
    g.add(bar);
  }
  g.add(ring, glass);
  return g;
}

/** The +X slope: tiles laid in four pieces around the opening under the dormer. */
function slope(w: number): Group {
  const half = w / 2;
  const tilt = Math.atan2(PITCH_RISE, half);
  const length = Math.hypot(half, PITCH_RISE);
  const { front, width, slot, above } = DORMER;
  // Distance up the slope (from the eave) for a point at x.
  const up = (x: number) => (half - x) / Math.cos(tilt);
  const y1 = slopeAt(front, half) + above;
  const back = half * (1 - (y1 - 0.16) / PITCH_RISE);
  const u0 = up(front + slot);
  const u1 = up(back);
  const hw = width / 2;
  const g = new Group();
  // Local X runs up the slope, local Y points inward (down under the tiles).
  g.position.set(half, 0.16, 0);
  g.rotation.z = Math.PI - tilt;
  const pieces: [number, number, number, number][] = [
    [-0.08, length, -w / 2 - 0.05, -hw], [-0.08, length, hw, w / 2 + 0.05], [-0.08, u0, -hw, hw], [u1, length, -hw, hw],
  ];
  for (const [ua, ub, va, vb] of pieces) {
    const tile = mesh(meterUV(new BoxGeometry(ub - ua, SHELL, vb - va), ub - ua, vb - va), mat.tiles);
    tile.position.set((ua + ub) / 2, SHELL / 2, (va + vb) / 2);
    // Plank lining inside: the attic glows at night like the rooms.
    const lining = mesh(new BoxGeometry(ub - ua, 0.01, vb - va), roomMat.floors[1]!);
    lining.position.set((ua + ub) / 2, SHELL + 0.006, (va + vb) / 2);
    g.add(tile, lining);
  }
  return g;
}

/**
 * Dormer on the +X slope: window wall, side cheeks, a little gable roof back to the slope and a ledge in the slot
 * below the window. Open at the back — the window looks straight into the attic.
 */
function dormer(w: number): Group {
  const g = new Group();
  const half = w / 2;
  const { front, width, slot, above } = DORMER;
  const y0 = slopeAt(front + slot, half);
  const y1 = slopeAt(front, half) + above;
  const back = half * (1 - (y1 - 0.16) / PITCH_RISE);
  const hw = width / 2;
  const ledge = mesh(new BoxGeometry(slot + 0.02, 0.03, width), mat.slab);
  ledge.position.set(front + slot / 2, y0 - 0.015, 0);
  g.add(ledge);
  // Cheeks: the dormer's sides, plus triangles closing the slot between the ledge and the slope.
  const cheekShape = new Shape();
  cheekShape.moveTo(back, y1);
  cheekShape.lineTo(front, y1);
  cheekShape.lineTo(front, y0);
  cheekShape.lineTo(front + slot, y0);
  cheekShape.lineTo(back, slopeAt(back, half));
  cheekShape.closePath();
  for (const z of [-hw - 0.04, hw]) {
    const cheek = mesh(new ExtrudeGeometry(cheekShape, { depth: 0.04, bevelEnabled: false }), mat.slab);
    cheek.position.z = z;
    g.add(cheek);
  }
  // Gable roof over it, ridge running out from the slope.
  const capShape = new Shape();
  capShape.moveTo(-hw - 0.08, 0);
  capShape.lineTo(hw + 0.08, 0);
  capShape.lineTo(0, 0.2);
  capShape.closePath();
  const cap = mesh(new ExtrudeGeometry(capShape, { depth: front - back + 0.1, bevelEnabled: false }), mat.tiles);
  cap.rotation.y = Math.PI / 2;
  cap.position.set(back - 0.04, y1, 0);
  g.add(cap);
  // Window: frame with a cross, and glass.
  const fx = front + 0.005;
  const mid = (y0 + y1) / 2;
  const bars: [number, number, number, number][] = [
    [y1 - 0.02, 0, 0.04, width], [y0 + 0.02, 0, 0.04, width], [mid, 0, 0.03, width],
    [mid, -hw + 0.02, y1 - y0, 0.04], [mid, hw - 0.02, y1 - y0, 0.04], [mid, 0, y1 - y0, 0.03],
  ];
  for (const [y, z, h, bw] of bars) {
    const bar = mesh(new BoxGeometry(0.035, h, bw), mat.frame);
    bar.position.set(fx, y, z);
    g.add(bar);
  }
  const glass = new Mesh(new PlaneGeometry(width - 0.04, y1 - y0 - 0.04), mat.glass);
  glass.rotation.y = Math.PI / 2;
  glass.position.set(fx + 0.002, mid, 0);
  // Light from the attic falls on the ledge at night.
  const light = windowLight(width - 0.06, width - 0.02, slot);
  light.rotation.y = Math.PI / 2;
  light.position.set(front, y0 + 0.003, 0);
  g.add(glass, light);
  return g;
}

/** Folding camp cot: X-legs, two rails, taut canvas, a pillow at one end. Long along X. */
function campCot(): Group {
  const g = new Group();
  const len = 0.78;
  const w = 0.3;
  const top = 0.2;
  for (const z of [-w / 2, w / 2]) {
    const rail = mesh(new CylinderGeometry(0.012, 0.012, len, 5), mat.metal);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, top, z);
    g.add(rail);
  }
  // Legs: an X across the width at both ends and in the middle.
  const legLen = Math.hypot(top, w);
  const tilt = Math.atan2(w, top);
  for (const x of [-len / 2 + 0.06, 0, len / 2 - 0.06]) {
    for (const sgn of [-1, 1]) {
      const leg = mesh(new CylinderGeometry(0.008, 0.008, legLen, 4), mat.metal);
      leg.rotation.x = sgn * tilt;
      leg.position.set(x, top / 2, 0);
      g.add(leg);
    }
  }
  const canvas = mesh(new BoxGeometry(len - 0.02, 0.012, w - 0.01), mat.cot);
  canvas.position.y = top - 0.005;
  const pillow = mesh(new BoxGeometry(0.14, 0.05, w - 0.06), mat.hammock);
  pillow.position.set(-len / 2 + 0.1, top + 0.025, 0);
  const blanket = mesh(new BoxGeometry(0.3, 0.02, w - 0.02), mat.umbrella);
  blanket.position.set(len / 2 - 0.2, top + 0.012, 0);
  g.add(canvas, pillow, blanket);
  return g;
}

/** A roof item and where it may stand: x, z on the roof, turn. */
type Prop = 'lounger' | 'radio' | 'radioAlone' | 'paper';
interface PropSpot {
  prop: Prop;
  x: number;
  z: number;
  turn: number;
}

/**
 * Items per roof kind, placed clear of the roof's own equipment (cot, mast and dish, windmill pole — all in the back).
 * The house seed picks one of the kind's options.
 */
const ROOF_PROPS: Record<string, PropSpot[][]> = {
  // The garden is just grass: only a radio on the parapet.
  'roof.garden': [[{ prop: 'radioAlone', x: 0.5, z: 0.85, turn: 0 }]],
  // Cot at the back (around z −0.5).
  'roof.hammock': [
    [{ prop: 'radio', x: 0.3, z: 0.85, turn: 0 }],
    [{ prop: 'paper', x: 0.5, z: 0.25, turn: -0.6 }],
  ],
  // Mast and dish in the back right corner.
  'roof.antenna': [
    [{ prop: 'radio', x: -0.3, z: 0.85, turn: 0 }],
    [{ prop: 'paper', x: -0.5, z: 0.2, turn: 0.7 }],
    [{ prop: 'lounger', x: -0.35, z: 0.3, turn: 0.5 }],
  ],
  // Turbine in the back left corner.
  'roof.windmill': [
    [{ prop: 'radio', x: 0.2, z: 0.85, turn: 0 }],
    [{ prop: 'paper', x: 0.5, z: 0.25, turn: -0.7 }],
    [{ prop: 'lounger', x: 0.35, z: 0.3, turn: -0.5 }],
  ],
};

function roofProp(roof: Group, seed: number, kind: string): void {
  const options = ROOF_PROPS[kind];
  if (!options) return;
  const rng = createRng(seed);
  const set = options[Math.floor(rng() * options.length)]!;
  const y = kind === 'roof.garden' ? 0.25 : 0.19;
  for (const spot of set) {
    const g = new Group();
    if (spot.prop === 'lounger') g.add(sunLounger(true));
    else if (spot.prop === 'radio' || spot.prop === 'radioAlone') {
      // Radio on the parapet edge; usually a folding chair next to it facing out to sea.
      const radio = radioSet();
      radio.position.set(0, 0.39 - y, (FS + 0.24) / 2 - 0.03 - spot.z);
      g.add(radio);
      if (spot.prop === 'radio') {
        const deck = deckChair(Math.floor(rng() * DECK_FABRICS.length));
        deck.position.set(0.32, 0, -0.32);
        deck.rotation.y = 0.25;
        g.add(deck);
      }
    } else {
      // Chair with a newspaper.
      const c = chair(Math.floor(rng() * 4));
      const paper = mesh(new BoxGeometry(0.2, 0.005, 0.15), mat.paper);
      paper.position.set(0, 0.26, 0.02);
      paper.rotation.y = 0.3;
      c.add(paper);
      g.add(c);
    }
    g.position.set(spot.x, y, spot.z);
    g.rotation.y = spot.turn;
    roof.add(g);
  }
}

/** Portable radio: body, speaker, aerial. */
function radioSet(): Group {
  const g = new Group();
  const radio = mesh(new BoxGeometry(0.24, 0.14, 0.08), mat.radio);
  const speaker = mesh(new CylinderGeometry(0.04, 0.04, 0.01, 12), mat.metal);
  speaker.rotation.x = Math.PI / 2;
  speaker.position.set(-0.05, 0, 0.045);
  const aerial = mesh(new CylinderGeometry(0.004, 0.004, 0.3, 4), mat.metal);
  aerial.position.set(0.08, 0.2, 0);
  aerial.rotation.z = -0.4;
  g.add(radio, speaker, aerial);
  return g;
}

const DECK_FABRICS = [['#E46F5B', '#F4EBDD'], ['#4F8FBF', '#F4EBDD'], ['#7FB069', '#F7F1E3'], ['#E8B04B', '#F4EBDD']] as const;
const deckFabricMats = new Map<number, MeshStandardMaterial>();

/**
 * Folding deck chair, facing +Z: a wooden frame (back rails leaning back, front legs crossing them)
 * and a striped canvas sagging between the top of the back and the front of the seat.
 */
function deckChair(fabric: number): Group {
  const g = new Group();
  const wood = mat.door;
  const w = 0.42;
  // Frame side: back rail from the floor at the front up to the top behind; leg from the floor behind up to the seat front.
  const backBottom = new Vector3(0, 0, 0.2);
  const backTop = new Vector3(0, 0.62, -0.28);
  const legBottom = new Vector3(0, 0, -0.18);
  const seatFront = new Vector3(0, 0.3, 0.3);
  const bar = (a: Vector3, b: Vector3, r = 0.012) => {
    const len = a.distanceTo(b);
    const m = mesh(new CylinderGeometry(r, r, len, 5), wood);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
    return m;
  };
  for (const x of [-w / 2, w / 2]) {
    const o = new Vector3(x, 0, 0);
    g.add(bar(backBottom.clone().add(o), backTop.clone().add(o)), bar(legBottom.clone().add(o), seatFront.clone().add(o)));
  }
  // Cross bars: top of the back, seat front, between the legs at the bottom.
  for (const p of [backTop, seatFront, legBottom]) {
    const c = mesh(new CylinderGeometry(0.012, 0.012, w, 5), wood);
    c.rotation.z = Math.PI / 2;
    c.position.copy(p);
    g.add(c);
  }
  // Canvas: a strip through a sagging curve.
  const curve = new CatmullRomCurve3([
    backTop.clone(), new Vector3(0, 0.36, -0.12), new Vector3(0, 0.2, 0.08), seatFront.clone(),
  ]);
  const pts = curve.getPoints(10);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const half = w / 2 - 0.02;
  pts.forEach((p, i) => {
    pos.push(-half, p.y, p.z, half, p.y, p.z);
    uv.push(0, i / 10, 1, i / 10);
    if (i < pts.length - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  let cloth = deckFabricMats.get(fabric);
  if (!cloth) {
    const [a, b] = DECK_FABRICS[fabric % DECK_FABRICS.length]!;
    const tex = stripeTexture(a, b, 7);
    // Stripes run along the canvas, from the back down to the seat.
    tex.rotation = Math.PI / 2;
    tex.center.set(0.5, 0.5);
    cloth = new MeshStandardMaterial({ map: tex, roughness: 1, side: DoubleSide });
    deckFabricMats.set(fabric, cloth);
  }
  g.add(mesh(geo, cloth));
  return g;
}
