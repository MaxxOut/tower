import {
  BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, Group, Line,
  LineBasicMaterial, Mesh, MeshStandardMaterial, SphereGeometry, type Texture, TubeGeometry, CatmullRomCurve3,
  Vector3,
} from 'three';
import { mergeStatic } from './merge';
import { floorTexture } from './textures';

/**
 * Interior (CONCEPT 4): furniture from simple boxes. Models face +Z, bottom at y = 0.
 * At night the interior glows by itself (material emissive, no lights — cheap for phones).
 */

/** Interior materials: glow turns on at night (`setInteriorNight`). */
const lit: MeshStandardMaterial[] = [];
function interior(color: string, roughness = 0.8, map?: Texture): MeshStandardMaterial {
  // At night the chandelier floods the room yellow: emissive is the item color shifted to warm yellow.
  const glow = new Color(color).lerp(new Color('#FFD27A'), 0.3);
  const m = new MeshStandardMaterial({ color, roughness, emissive: glow, map: map ?? null, emissiveMap: map ?? null });
  m.emissiveIntensity = 0;
  lit.push(m);
  return m;
}

export const roomMat = {
  /** Floor wallpapers — each has its own. */
  wallpapers: ['#EADCC6', '#DCE6DF', '#E9D7DA', '#D9DFEA', '#EFE6CF', '#E3DCEB'].map(c => interior(c, 0.95)),
  linen: interior('#F4EFE6', 1),
  white: interior('#EDEDEA', 0.4),
  books: ['#9C3D2F', '#2F5C7A', '#C9A13B', '#3E6B47', '#6D4C7D'].map(c => interior(c, 0.8)),
  /** Floors: dark parquet, light planks, light and warm tile. */
  floors: [
    interior('#A9774E', 0.7, floorTexture('planks')),
    interior('#D9BC94', 0.7, floorTexture('planks')),
    interior('#F0ECE4', 0.35, floorTexture('tiles')),
    interior('#E2C9B4', 0.4, floorTexture('tiles')),
  ],
  rugs: ['#B5523B', '#3F6E8C', '#7C8A4A', '#8E5A86'].map(c => interior(c, 1)),
  wood: interior('#6B4630', 0.6),
  dark: interior('#2C2A2A', 0.4),
  ivory: interior('#F2EBDD', 0.5),
  fabric: ['#5F7F95', '#B07A4F', '#6E8F5E', '#A35D5D'].map(c => interior(c, 1)),
  metal: interior('#8C8A86', 0.4),
};

/** Chandelier bulbs and TV screen — glow brighter than the rest. */
const bulb = new MeshStandardMaterial({ color: '#FFF0C2', emissive: '#FFC23D', emissiveIntensity: 0 });
const screen = new MeshStandardMaterial({ color: '#1C2630', emissive: '#7FB4E0', emissiveIntensity: 0, roughness: 0.2 });
const rodLine = new LineBasicMaterial({ color: '#E8E4DA', transparent: true, opacity: 0.8 });

/** 0 by day … 1 at night. */
export function setInteriorNight(night: number, time: number): void {
  for (const m of lit) m.emissiveIntensity = night * 0.26;
  bulb.emissiveIntensity = 0.3 + night * 1.6;
  // TV flickers.
  screen.emissiveIntensity = 0.2 + night * (0.9 + 0.25 * Math.sin(time * 7) * Math.sin(time * 2.3));
}

function box(w: number, h: number, d: number, m: MeshStandardMaterial, x = 0, y = 0, z = 0): Mesh {
  const mesh = new Mesh(new BoxGeometry(w, h, d), m);
  mesh.position.set(x, y + h / 2, z);
  // Furniture stands indoors: no shadows cast (they'd only fall on the room floor, costly and barely seen).
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

export function rug(color: number, w: number, d: number): Mesh {
  const m = box(w, 0.012, d, roomMat.rugs[color % roomMat.rugs.length]!);
  m.castShadow = false;
  return m;
}

/** Chandelier: hangs from its mount point (y = 0 — ceiling, hangs down). */
export function chandelier(): Group {
  const g = new Group();
  const rod = new Mesh(new CylinderGeometry(0.008, 0.008, 0.22, 5), roomMat.metal);
  rod.position.y = -0.11;
  const shade = new Mesh(new ConeGeometry(0.13, 0.1, 8, 1, true), roomMat.metal);
  shade.position.y = -0.25;
  g.add(rod, shade);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const b = new Mesh(new SphereGeometry(0.03, 8, 6), bulb);
    b.position.set(Math.cos(a) * 0.1, -0.3, Math.sin(a) * 0.1);
    g.add(b);
  }
  const center = new Mesh(new SphereGeometry(0.045, 8, 6), bulb);
  center.position.y = -0.31;
  g.add(center);
  return g;
}

export function piano(): Group {
  const g = new Group();
  g.add(box(0.72, 0.56, 0.26, roomMat.dark));
  // Keyboard — protrudes at the front.
  g.add(box(0.7, 0.04, 0.14, roomMat.dark, 0, 0.32, 0.18));
  g.add(box(0.64, 0.015, 0.1, roomMat.ivory, 0, 0.36, 0.19));
  return g;
}

export function chair(fabric: number): Group {
  const g = new Group();
  const m = roomMat.fabric[fabric % roomMat.fabric.length]!;
  for (const [x, z] of [[-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1], [0.1, 0.1]] as const) {
    g.add(box(0.025, 0.22, 0.025, roomMat.wood, x, 0, z));
  }
  g.add(box(0.25, 0.04, 0.25, m, 0, 0.22, 0));
  g.add(box(0.25, 0.26, 0.035, roomMat.wood, 0, 0.26, -0.11));
  return g;
}

export function sofa(fabric: number): Group {
  const g = new Group();
  const m = roomMat.fabric[fabric % roomMat.fabric.length]!;
  g.add(box(0.9, 0.18, 0.36, m));
  g.add(box(0.9, 0.24, 0.1, m, 0, 0.12, -0.15));
  g.add(box(0.09, 0.14, 0.36, m, -0.43, 0.12, 0));
  g.add(box(0.09, 0.14, 0.36, m, 0.43, 0.12, 0));
  return g;
}

export function armchair(fabric: number): Group {
  const g = new Group();
  const m = roomMat.fabric[fabric % roomMat.fabric.length]!;
  g.add(box(0.34, 0.16, 0.32, m));
  g.add(box(0.34, 0.24, 0.08, m, 0, 0.1, -0.13));
  g.add(box(0.06, 0.12, 0.32, m, -0.16, 0.12, 0));
  g.add(box(0.06, 0.12, 0.32, m, 0.16, 0.12, 0));
  return g;
}

export function tv(): Group {
  const g = new Group();
  g.add(box(0.6, 0.22, 0.2, roomMat.wood));
  g.add(box(0.05, 0.05, 0.05, roomMat.dark, 0, 0.22, -0.02));
  g.add(box(0.5, 0.3, 0.03, roomMat.dark, 0, 0.27, -0.04));
  const s = new Mesh(new BoxGeometry(0.46, 0.26, 0.005), screen);
  s.position.set(0, 0.42, -0.022);
  g.add(s);
  return g;
}

export function bed(fabric: number): Group {
  const g = new Group();
  g.add(box(0.62, 0.16, 0.95, roomMat.wood));
  g.add(box(0.58, 0.08, 0.9, roomMat.linen, 0, 0.16, 0.02));
  g.add(box(0.58, 0.04, 0.55, roomMat.fabric[fabric % roomMat.fabric.length]!, 0, 0.24, 0.17));
  g.add(box(0.22, 0.06, 0.14, roomMat.white, -0.15, 0.24, -0.33));
  g.add(box(0.22, 0.06, 0.14, roomMat.white, 0.15, 0.24, -0.33));
  g.add(box(0.62, 0.36, 0.05, roomMat.wood, 0, 0, -0.47));
  return g;
}

export function nightstand(): Group {
  const g = new Group();
  g.add(box(0.2, 0.22, 0.2, roomMat.wood));
  const lamp = new Mesh(new ConeGeometry(0.06, 0.08, 8, 1, true), roomMat.ivory);
  lamp.position.set(0, 0.32, 0);
  const b = new Mesh(new SphereGeometry(0.025, 6, 4), bulb);
  b.position.set(0, 0.29, 0);
  g.add(lamp, b);
  return g;
}

export function kitchen(): Group {
  const g = new Group();
  // Countertop with drawers and a fridge.
  g.add(box(0.9, 0.34, 0.24, roomMat.white));
  g.add(box(0.9, 0.03, 0.26, roomMat.wood, 0, 0.34, 0));
  g.add(box(0.26, 0.72, 0.26, roomMat.white, 0.62, 0, 0));
  g.add(box(0.02, 0.2, 0.01, roomMat.metal, 0.52, 0.4, 0.13));
  return g;
}

export function table(fabric: number): Group {
  const g = new Group();
  g.add(box(0.5, 0.03, 0.5, roomMat.wood, 0, 0.3, 0));
  for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]] as const) {
    g.add(box(0.03, 0.3, 0.03, roomMat.wood, x, 0, z));
  }
  const c1 = chair(fabric);
  c1.position.z = 0.35;
  c1.rotation.y = Math.PI;
  const c2 = chair(fabric);
  c2.position.z = -0.35;
  g.add(c1, c2);
  return g;
}

export function desk(): Group {
  const g = new Group();
  g.add(box(0.7, 0.03, 0.32, roomMat.wood, 0, 0.32, 0));
  g.add(box(0.03, 0.32, 0.3, roomMat.wood, -0.33, 0, 0));
  g.add(box(0.2, 0.32, 0.3, roomMat.wood, 0.25, 0, 0));
  // Monitor and desk lamp.
  g.add(box(0.3, 0.18, 0.02, roomMat.dark, -0.05, 0.4, -0.08));
  const lamp = new Mesh(new SphereGeometry(0.03, 6, 4), bulb);
  lamp.position.set(0.26, 0.48, 0);
  g.add(lamp);
  return g;
}

export function bookshelf(rngSeed: number): Group {
  const g = new Group();
  g.add(box(0.7, 1.0, 0.2, roomMat.wood));
  let r = rngSeed;
  for (let shelf = 0; shelf < 4; shelf++) {
    let x = -0.31;
    while (x < 0.3) {
      r = (r * 9301 + 49297) % 233280;
      const w = 0.03 + (r / 233280) * 0.04;
      const h = 0.14 + ((r * 7) % 100) / 1000;
      g.add(box(w, h, 0.14, roomMat.books[r % roomMat.books.length]!, x + w / 2, 0.05 + shelf * 0.24, 0.04));
      x += w + 0.006;
    }
  }
  return g;
}

/**
 * Fishing rod from a balcony: out from the railing and up; line sags in an arc to a float on the water.
 * `waterY` — water level relative to the mount point (negative). Sway — `swayRod`.
 */
const LINE_POINTS = 14;
/** `reach`: how far out (from the rod's base, along +Z) the float lands — past the slab, in the water. */
export function fishingRod(waterY: number, reach = 0): Group {
  const g = new Group();
  const len = 1.3;
  const tilt = 0.75; // from vertical
  const rod = new Mesh(new CylinderGeometry(0.006, 0.014, len, 5), roomMat.wood);
  rod.position.set(0, (Math.cos(tilt) * len) / 2, (Math.sin(tilt) * len) / 2);
  rod.rotation.x = tilt;
  rod.castShadow = true;
  g.add(rod);
  const line = new Line(
    new BufferGeometry().setAttribute('position', new Float32BufferAttribute(new Float32Array(LINE_POINTS * 3), 3)),
    rodLine,
  );
  line.frustumCulled = false;
  g.add(line);
  // Float: red top, white bottom.
  const float = new Group();
  const top = new Mesh(new SphereGeometry(0.03, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), floatRed);
  const bottom = new Mesh(new SphereGeometry(0.03, 8, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), floatWhite);
  float.add(top, bottom);
  g.add(float);
  g.userData.rod = { line, float, tipY: Math.cos(tilt) * len, tipZ: Math.sin(tilt) * len, waterY, reach };
  swayRod(g, 0);
  return g;
}

const floatRed = new MeshStandardMaterial({ color: '#D9452B', roughness: 0.5 });
const floatWhite = new MeshStandardMaterial({ color: '#F2EFE8', roughness: 0.5 });

/** Line sways and sags in an arc; float bobs on the water. */
export function swayRod(g: Group, time: number): void {
  const r = g.userData.rod as
    | { line: Line; float: Group; tipY: number; tipZ: number; waterY: number; reach: number }
    | undefined;
  if (!r) return;
  const fz = Math.max(r.tipZ + 0.35, r.reach) + Math.sin(time * 0.4) * 0.05;
  const fx = Math.sin(time * 0.6) * 0.06;
  const fy = r.waterY + 0.01 + Math.sin(time * 2.2) * 0.012;
  r.float.position.set(fx, fy, fz);
  const pos = r.line.geometry.getAttribute('position') as Float32BufferAttribute;
  const arr = pos.array as Float32Array;
  for (let i = 0; i < LINE_POINTS; i++) {
    const t = i / (LINE_POINTS - 1);
    // Arc: from rod tip to float, sag in the middle, slight wind sway.
    const sag = Math.sin(Math.PI * t) * (0.25 + 0.05 * Math.sin(time * 0.9));
    arr[i * 3] = fx * t + Math.sin(Math.PI * t) * Math.sin(time * 1.3) * 0.04;
    arr[i * 3 + 1] = r.tipY + (fy + 0.03 - r.tipY) * t - sag * 0.4;
    arr[i * 3 + 2] = r.tipZ + (fz - r.tipZ) * t + sag;
  }
  pos.needsUpdate = true;
}

/** Cat: sitting (`sit`) or curled up; tail is a separate group that sways (`swayCat`). */
const catColors = ['#E8A15C', '#4A4744', '#D9D3C9', '#9A8F86'].map(
  c => new MeshStandardMaterial({ color: c, roughness: 0.9 }),
);
const catEye = new MeshStandardMaterial({ color: '#2A3A1F', emissive: '#9BD05A', emissiveIntensity: 0.3 });
export function cat(color: number, pose: 'sit' | 'lie'): Group {
  const m = catColors[color % catColors.length]!;
  const g = new Group();
  const body = new Mesh(new SphereGeometry(0.07, 10, 8), m);
  const head = new Mesh(new SphereGeometry(0.045, 10, 8), m);
  if (pose === 'sit') {
    body.scale.set(0.85, 1.15, 1);
    body.position.y = 0.075;
    head.position.set(0, 0.17, 0.03);
  } else {
    body.scale.set(1.3, 0.6, 0.85);
    body.position.y = 0.04;
    head.position.set(0.08, 0.06, 0.02);
  }
  g.add(body, head);
  for (const s of [-1, 1]) {
    const ear = new Mesh(new ConeGeometry(0.016, 0.035, 4), m);
    ear.position.set(head.position.x + s * 0.025, head.position.y + 0.04, head.position.z);
    const eye = new Mesh(new SphereGeometry(0.008, 6, 4), catEye);
    eye.position.set(head.position.x + s * 0.017, head.position.y + 0.008, head.position.z + 0.04);
    g.add(ear, eye);
  }
  const tail = new Group();
  tail.position.set(pose === 'sit' ? 0 : -0.08, 0.03, pose === 'sit' ? -0.06 : 0);
  const curve = new CatmullRomCurve3([
    new Vector3(0, 0, 0), new Vector3(0.03, 0.02, -0.06), new Vector3(0.07, 0.06, -0.08), new Vector3(0.09, 0.1, -0.05),
  ]);
  tail.add(new Mesh(new TubeGeometry(curve, 10, 0.012, 5), m));
  g.add(tail);
  g.userData.tail = tail;
  g.traverse(o => (o.castShadow = true));
  // Everything but the swaying tail is one piece.
  mergeStatic(g, new Set([tail]));
  return g;
}

export function swayCat(c: Group, time: number, phase: number): void {
  const tail = c.userData.tail as Group | undefined;
  if (tail) tail.rotation.y = Math.sin(time * 1.6 + phase) * 0.5;
}

/**
 * Sun lounger, feet toward +Z: frame on four legs, a cushioned seat and a raised back hinged to it;
 * optionally an umbrella beside it.
 */
const loungerCushion = new MeshStandardMaterial({ color: '#F1E4CC', roughness: 1 });
const umbrellaCloth = new MeshStandardMaterial({ color: '#E46F5B', roughness: 0.8, side: 2 });
export function sunLounger(umbrella = false): Group {
  const g = new Group();
  const w = 0.3;
  const y = 0.15;
  for (const x of [-w / 2 + 0.015, w / 2 - 0.015]) {
    const rail = box(0.03, 0.03, 0.62, roomMat.wood, x, y - 0.03, 0.02);
    g.add(rail);
    for (const z of [-0.24, 0.28]) {
      const leg = new Mesh(new CylinderGeometry(0.01, 0.01, y - 0.02, 5), roomMat.metal);
      leg.position.set(x, (y - 0.02) / 2, z);
      leg.castShadow = false;
      g.add(leg);
    }
  }
  g.add(box(w, 0.035, 0.4, loungerCushion, 0, y, 0.1));
  // Back: hinged at the seat's rear edge, raised by `tilt`.
  const tilt = 0.85;
  const len = 0.3;
  const back = box(w, 0.035, len, loungerCushion);
  back.position.set(0, y + 0.02 + Math.sin(tilt) * len / 2, -0.1 - Math.cos(tilt) * len / 2);
  back.rotation.x = tilt;
  g.add(back);
  // Side table with a cocktail.
  const table = new Group();
  table.add(box(0.12, 0.012, 0.12, roomMat.wood, 0, 0.17, 0));
  table.add(box(0.02, 0.17, 0.02, roomMat.wood));
  table.add(cocktail().translateY(0.182));
  table.position.set(-w / 2 - 0.1, 0, 0.05);
  g.add(table);
  if (umbrella) {
    const pole = new Mesh(new CylinderGeometry(0.012, 0.012, 1.0, 6), roomMat.metal);
    pole.position.set(0.3, 0.5, -0.1);
    const canopy = new Mesh(new ConeGeometry(0.45, 0.18, 8, 1, true), umbrellaCloth);
    canopy.position.set(0.3, 1.0, -0.1);
    // The umbrella is outdoors and big: its shadow reads on the roof.
    pole.castShadow = canopy.castShadow = true;
    g.add(pole, canopy);
  }
  return g;
}

/** Framed picture, hanging from y = 0 at its center, facing +Z: frame, a "painting" in two color blocks. */
const paintings = ['#C96F4A', '#4F7FA6', '#7FA05A', '#D9B44A', '#9A6BA0'].map(c => interior(c, 0.9));
export function picture(seed: number): Group {
  const g = new Group();
  const w = 0.26 + (seed % 3) * 0.05;
  const h = 0.2 + (seed % 2) * 0.06;
  const frame = new Mesh(new BoxGeometry(w, h, 0.02), roomMat.wood);
  const canvas = new Mesh(new BoxGeometry(w - 0.04, h - 0.04, 0.005), roomMat.ivory);
  canvas.position.z = 0.011;
  const block = new Mesh(new BoxGeometry((w - 0.04) * 0.55, (h - 0.04) * 0.6, 0.004), paintings[seed % paintings.length]!);
  block.position.set(-(w - 0.04) * 0.12, -(h - 0.04) * 0.1, 0.015);
  const sun = new Mesh(new CylinderGeometry(0.025, 0.025, 0.004, 10), paintings[(seed + 2) % paintings.length]!);
  sun.rotation.x = Math.PI / 2;
  sun.position.set((w - 0.04) * 0.28, (h - 0.04) * 0.25, 0.015);
  g.add(frame, canvas, block, sun);
  return g;
}

/** Floor lamp: round base, thin stem, a fabric shade with a bulb glowing at night. */
export function floorLamp(): Group {
  const g = new Group();
  const base = new Mesh(new CylinderGeometry(0.06, 0.07, 0.02, 10), roomMat.dark);
  base.position.y = 0.01;
  const stem = new Mesh(new CylinderGeometry(0.008, 0.008, 0.7, 5), roomMat.metal);
  stem.position.y = 0.37;
  const shade = new Mesh(new CylinderGeometry(0.07, 0.1, 0.13, 10, 1, true), roomMat.linen);
  shade.position.y = 0.76;
  const light = new Mesh(new SphereGeometry(0.03, 6, 4), bulb);
  light.position.y = 0.73;
  g.add(base, stem, shade, light);
  return g;
}

/** Cocktail glass: tall glass with an orange drink, a straw and a lemon slice on the rim. */
const glassMat = new MeshStandardMaterial({ color: '#E8F3F6', roughness: 0.1, metalness: 0.1 });
const drinkMat = new MeshStandardMaterial({ color: '#F28C38', roughness: 0.3, emissive: '#F28C38', emissiveIntensity: 0.15 });
const strawMat = new MeshStandardMaterial({ color: '#E8475F', roughness: 0.5 });
const lemonMat = new MeshStandardMaterial({ color: '#F6D84A', roughness: 0.6 });
function cocktail(): Group {
  const g = new Group();
  const glass = new Mesh(new CylinderGeometry(0.022, 0.016, 0.07, 10), glassMat);
  glass.position.y = 0.035;
  const drink = new Mesh(new CylinderGeometry(0.023, 0.017, 0.05, 10), drinkMat);
  drink.position.y = 0.03;
  const straw = new Mesh(new CylinderGeometry(0.003, 0.003, 0.1, 4), strawMat);
  straw.position.set(0.008, 0.075, 0);
  straw.rotation.z = -0.25;
  const lemon = new Mesh(new CylinderGeometry(0.016, 0.016, 0.004, 10), lemonMat);
  lemon.rotation.x = Math.PI / 2;
  lemon.position.set(-0.02, 0.068, 0);
  g.add(glass, drink, straw, lemon);
  return g;
}

/** Fireplace: brick surround, dark firebox and live fire (flickers — `flickerFires`). */
const fireMat = new MeshStandardMaterial({ color: '#FF9A3C', emissive: '#FF7A1A', emissiveIntensity: 1.2 });
export function fireplace(): Group {
  const g = new Group();
  g.add(box(0.6, 0.5, 0.2, roomMat.ivory));
  g.add(box(0.66, 0.04, 0.24, roomMat.wood, 0, 0.5, 0));
  g.add(box(0.34, 0.26, 0.05, roomMat.dark, 0, 0.04, 0.08));
  for (let i = 0; i < 3; i++) {
    const flame = new Mesh(new ConeGeometry(0.035, 0.12, 6), fireMat);
    flame.position.set(-0.08 + i * 0.08, 0.1, 0.09);
    g.add(flame);
  }
  return g;
}

export function flickerFires(time: number): void {
  fireMat.emissiveIntensity = 1 + 0.35 * Math.sin(time * 13) * Math.sin(time * 7.3);
}

/** Curtains: heavy (window edges) with night glow; tulle on top — translucent. */
export const curtainMats = ['#E9D8C4', '#C9D6C2', '#E5C3C3', '#C8D2E2', '#EFE3B8'].map(c => interior(c, 1));
export const sheerMat = new MeshStandardMaterial({
  color: '#FFFFFF', roughness: 1, transparent: true, opacity: 0.55, depthWrite: false, side: 2,
});

/** Flower pot (flower meter). */
const potMat = new MeshStandardMaterial({ color: '#B4643E', roughness: 0.9 });
const stemMat = new MeshStandardMaterial({ color: '#4F7D35', roughness: 0.8 });
const bloomMats = new Map<number, MeshStandardMaterial>();
export function flowerPot(hue: number): Group {
  const h = Math.round(hue / 15) * 15;
  let bloom = bloomMats.get(h);
  if (!bloom) {
    bloom = new MeshStandardMaterial({ color: new Color().setHSL(h / 360, 0.75, 0.6), roughness: 0.6 });
    bloomMats.set(h, bloom);
  }
  const g = new Group();
  const pot = new Mesh(new CylinderGeometry(0.06, 0.045, 0.09, 10), potMat);
  pot.position.y = 0.045;
  pot.castShadow = true;
  const stem = new Mesh(new CylinderGeometry(0.006, 0.006, 0.14, 4), stemMat);
  stem.position.y = 0.16;
  const leaf = new Mesh(new SphereGeometry(0.035, 6, 4), stemMat);
  leaf.scale.set(1.4, 0.5, 0.8);
  leaf.position.set(0.03, 0.15, 0);
  g.add(pot, stem, leaf);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const p = new Mesh(new SphereGeometry(0.028, 6, 4), bloom);
    p.position.set(Math.cos(a) * 0.035, 0.24, Math.sin(a) * 0.035);
    p.castShadow = true;
    g.add(p);
  }
  const center = new Mesh(new SphereGeometry(0.022, 6, 4), new MeshStandardMaterial({ color: '#F2C94C' }));
  center.position.y = 0.25;
  g.add(center);
  return g;
}
