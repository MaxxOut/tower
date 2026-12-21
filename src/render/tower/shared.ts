/** Shared house rendering bits: sizes, materials, geometries, flower spots, animations. */
import {
  BoxGeometry, BufferGeometry, CylinderGeometry, DoubleSide, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D, PlaneGeometry, RingGeometry, type Texture, AdditiveBlending, CircleGeometry, Sprite, SpriteMaterial, Float32BufferAttribute,
} from 'three';
import { FLOOR_SIZE as FS } from '@/core/config';
import { plasterTexture, radialFade, roofTileTexture, skyReflection } from '../textures';

/** What the finger hit. */
export type TowerHit =
  | { kind: 'ghost' }
  | { kind: 'wall'; floor: number; side: number; u: number; v: number }
  | { kind: 'spot'; floor: number; side: number };

export const GROW_ANIM_S = 0.7;
export const DROP_ANIM_S = 0.9;
/** Wall thickness: outer layer (facade color) + inner layer (wallpaper). */
export const WALL_OUT = 0.06;
export const WALL_IN = 0.04;
export const HALF = FS / 2;
export const INNER = HALF - WALL_OUT - WALL_IN;
export const BALCONY_W = 1.5;
export const BALCONY_D = 0.5;
export const TERRACE_D = 0.95;
/** Terrace wing around the corner: how far it runs along the next side. */
export const TERRACE_WING = 1.0;
/** Balconies above a terrace move along the wall away from its wing. */
export const BALCONY_SHIFT = 0.3;
/** Plants grow into mega-bushes: by how much and over how many days. */
export const PLANT_MAX_SCALE = 3;
export const PLANT_FULL_DAYS = 10;

/** Where flowers stand on a floor side: the platform (for the target) and pot spots. */
export interface SpotPlace {
  width: number;
  depth: number;
  /** Platform floor height above the bottom of the floor. */
  y: number;
  potZ: number;
  potX: number[];
}

export function spotPlace(kind: string, h: number): SpotPlace {
  switch (kind) {
    case 'floor.entrance':
      return { width: FS, depth: 0.6, y: 0, potZ: HALF + 0.12, potX: [-1.0, 0.1, 0.95] };
    case 'floor.terrace':
      return { width: FS + 0.1, depth: TERRACE_D, y: 0.075, potZ: HALF + TERRACE_D - 0.14, potX: [-0.1, 0.2, 0.5] };
    case 'floor.window':
      // Window box: flowers stand in it.
      return { width: FS - 0.5, depth: 0.3, y: h * 0.3 - 0.06, potZ: HALF + 0.12, potX: [-0.4, 0, 0.4] };
    default:
      return { width: BALCONY_W, depth: BALCONY_D, y: 0.075, potZ: HALF + BALCONY_D - 0.12, potX: [0.1, 0.33, 0.56] };
  }
}

export const mat = {
  slab: new MeshStandardMaterial({ color: '#D8D2C8', roughness: 0.9 }),
  glass: new MeshStandardMaterial({
    color: '#A8C8D8', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.35, depthWrite: false,
    emissive: '#FFB93A', emissiveIntensity: 0, envMap: skyReflection(), envMapIntensity: 1.3,
  }),
  frame: new MeshStandardMaterial({ color: '#EDE8E0', roughness: 0.6 }),
  board: new MeshStandardMaterial({ color: '#B08A5E', roughness: 1 }),
  sill: new MeshStandardMaterial({ color: '#E9E3DA', roughness: 0.8 }),
  metal: new MeshStandardMaterial({ color: '#3A3A3C', roughness: 0.5, metalness: 0.6 }),
  planter: new MeshStandardMaterial({ color: '#7A5A44', roughness: 0.9 }),
  roofTop: new MeshStandardMaterial({ color: '#9B958C', roughness: 0.95 }),
  tiles: new MeshStandardMaterial({ color: '#FFFFFF', map: roofTileTexture(), roughness: 0.85 }),
  hammock: new MeshStandardMaterial({ color: '#E7C9A0', roughness: 1 }),
  rope: new MeshStandardMaterial({ color: '#B89A6E', roughness: 1 }),
  umbrella: new MeshStandardMaterial({ color: '#E46F5B', roughness: 0.8, side: DoubleSide }),
  radio: new MeshStandardMaterial({ color: '#C2483D', roughness: 0.6 }),
  fanBack: new MeshStandardMaterial({ color: '#8E9296', roughness: 0.7 }),
  cot: new MeshStandardMaterial({ color: '#6E8B5E', roughness: 1 }),
  paper: new MeshStandardMaterial({ color: '#EDEAE2', roughness: 1 }),
  blindWood: new MeshStandardMaterial({ color: '#B88A5E', roughness: 0.7 }),
  soil: new MeshStandardMaterial({ color: '#5F6E3A', roughness: 1 }),
  step: new MeshStandardMaterial({ color: '#BDB4A8', roughness: 0.9 }),
  door: new MeshStandardMaterial({ color: '#5A3E2B', roughness: 0.7 }),
  pick: new MeshBasicMaterial({ visible: false }),
  spot: new MeshBasicMaterial({ color: '#C8643B', transparent: true, opacity: 0.7, depthWrite: false }),
};

/** Walls are smooth, no brick (plaster as an “upgrade” — maybe later). */
const wallMats = new Map<string, MeshStandardMaterial>();
let plaster: Texture | null = null;
export function wallMat(color: string): MeshStandardMaterial {
  let m = wallMats.get(color);
  if (!m) {
    plaster ??= plasterTexture();
    m = new MeshStandardMaterial({ color, roughness: 0.9, map: plaster });
    wallMats.set(color, m);
  }
  return m;
}

export const geo = {
  slab: new BoxGeometry(FS + 0.1, 0.07, FS + 0.1),
  balcony: new BoxGeometry(BALCONY_W, 0.07, BALCONY_D),
  rail: new BoxGeometry(BALCONY_W, 0.03, 0.03),
  railSide: new BoxGeometry(0.03, 0.03, BALCONY_D),
  post: new CylinderGeometry(0.012, 0.012, 0.34, 5),
  planter: new BoxGeometry(0.2, 0.12, 0.14),
  roof: new BoxGeometry(FS + 0.14, 0.16, FS + 0.14),
  roofTop: new BoxGeometry(FS - 0.1, 0.04, FS - 0.1),
  wall: new PlaneGeometry(FS, 1),
  spot: new RingGeometry(0.16, 0.22, 24),
};


/**
 * Night lamps without real lights (cheap): a glowing lamp material, an additive warm pool on the floor
 * (unit circle — scale it to the floor it lies on) and a halo sprite around the lamp.
 */
export const lampMat = new MeshStandardMaterial({ color: '#FFF4D6', emissive: '#FFC56B', emissiveIntensity: 0, roughness: 0.5 });
const glowTex = radialFade(0);
const poolMat = new MeshBasicMaterial({
  color: '#FFB75E', alphaMap: glowTex, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending,
});
const haloMat = new SpriteMaterial({
  color: '#FFD08A', map: glowTex, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending,
});
export function lightPool(radius: number): Mesh {
  const m = new Mesh(new CircleGeometry(radius, 24), poolMat);
  m.rotation.x = -Math.PI / 2;
  return m;
}
/**
 * Light falling out of a window onto the floor in front of it: a trapezoid from the wall (width `near`) outward
 * (`far` wide, `depth` long), fading toward the far edge. Lies at y = 0, near edge at z = 0, grows toward +Z.
 */
const windowLightMat = new MeshBasicMaterial({
  vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending,
});
export function windowLight(near: number, far: number, depth: number): Mesh {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([
    -near / 2, 0, 0, near / 2, 0, 0, far / 2, 0, depth, -far / 2, 0, depth,
  ], 3));
  // Additive: color is the light added; black at the far edge means it fades out.
  g.setAttribute('color', new Float32BufferAttribute([1, 0.72, 0.4, 1, 0.72, 0.4, 0.15, 0.1, 0.05, 0.15, 0.1, 0.05], 3));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  const m = new Mesh(g, windowLightMat);
  m.userData.noMerge = true;
  return m;
}

export function halo(size: number): Sprite {
  const h = new Sprite(haloMat);
  h.scale.setScalar(size);
  return h;
}
export function setLampsNight(night: number): void {
  lampMat.emissiveIntensity = night * 1.6;
  poolMat.opacity = night * 0.55;
  haloMat.opacity = night * 0.7;
  windowLightMat.opacity = night * 0.6;
}

export function mesh(g: BufferGeometry, m: MeshStandardMaterial | MeshBasicMaterial): Mesh {
  const out = new Mesh(g, m);
  out.castShadow = true;
  out.receiveShadow = true;
  return out;
}


export interface Anim {
  obj: Object3D;
  start: number;
  kind: 'grow' | 'drop';
}


export const RUG_STRIPES: [string, string][] = [
  ['#C8643B', '#F2E6D0'], ['#3F6E8C', '#E9E2D2'], ['#7C8A4A', '#F0D9A8'], ['#8E5A86', '#F3D9C6'],
];

export const RIBBON_COLORS = ['#E86A6A', '#F2C14E', '#5FA8D3', '#7BC47F', '#C38BD9'];


export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export function easeOutBounce(t: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
}
