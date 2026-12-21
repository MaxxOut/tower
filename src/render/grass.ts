import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, MeshLambertMaterial, MeshStandardMaterial,
  Object3D, type WebGLProgramParametersWithUniforms,
} from 'three';
import { DECK_WIDTH, FLOOR_SIZE, HOUSE_DECK, PLINTH_SIZE, PLINTH_TOP } from '@/core/config';
import { createRng, range, subSeed } from '@/core/rng';
import type { Tuft } from '@/core/care';
import { PATH_HALF, PATH_X } from './environment';
import { WIND_GLSL, windDriven, windUniforms } from './wind';

/**
 * Grass on the slab: clumps of blades around tufts (core/care.ts) plus a sparse scatter between them,
 * rare tall stems and meadow flowers on thin stalks. Height follows the nearest tuft's growth.
 * All of it sways on the GPU with the shared wind; the finger doesn't touch it.
 */
const CLUMP_BLADES = 2600;
const SCATTER_BLADES = 900;
const TALL_STEMS = 60;
const FLOWERS = 140;
const BLADES_TOTAL = CLUMP_BLADES + SCATTER_BLADES + TALL_STEMS + FLOWERS;
/** Clump radius around a tuft, m. */
const CLUMP_RADIUS = 0.32;
const FLOWER_COLORS = ['#FFFFFF', '#FFF3B0', '#F7C6D9', '#C9B6F2', '#FFD27A', '#F4A3A3'];

/** Blade: a tapering curved strip of height 1, base at origin. */
function bladeGeometry(): BufferGeometry {
  const segs = 3;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const w = 0.5 * (1 - t);
    const bend = t * t * 0.25;
    pos.push(-w, t, bend, w, t, bend);
    if (i < segs) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Flower head: a flat ring of five petals at the top of a unit-height stalk (y = 1), center darker. */
function flowerGeometry(): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const petals = 5;
  for (let k = 0; k < petals; k++) {
    const a = (k / petals) * Math.PI * 2;
    const b = a + Math.PI / petals;
    const c = a - Math.PI / petals;
    // Petal: a rhombus from the center outward.
    const p = [[0, 0], [Math.cos(c) * 0.45, Math.sin(c) * 0.45], [Math.cos(a), Math.sin(a)], [Math.cos(b) * 0.45, Math.sin(b) * 0.45]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(p[i]![0]!, 1, p[i]![1]!);
      const v = i === 0 ? 0.55 : 1;
      col.push(v, v * 0.95, v * 0.7);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Slab grass shader: wind grows with height above the instance root (instances stand at their root).
 * Lambert, not Standard: thousands of overlapping blades are the most fill-heavy thing on screen.
 */
function grassMaterial(vertexColors: boolean): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ side: DoubleSide, color: '#ffffff', vertexColors });
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, windUniforms);
    shader.vertexShader = `${WIND_GLSL}\n${shader.vertexShader}`.replace(
      '#include <project_vertex>',
      `vec4 mvPosition = vec4(transformed, 1.0);
      vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      mvPosition = instanceMatrix * mvPosition;
      float h = max(mvPosition.y - root.y, 0.0);
      // Wind with gust waves: blade tips move more.
      mvPosition.xz += windOffset(root.xyz, h * h * 1.6 + h * 0.12);
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`,
    );
  };
  material.customProgramCacheKey = () => `grass-${vertexColors}`;
  return material;
}

interface Blade {
  kind: 'blade' | 'tall' | 'flower';
  x: number;
  z: number;
  /** Nearest tuft, which drives growth. */
  tuft: number;
  turn: number;
  height: number;
  width: number;
  /** Flower head radius (flowers only). */
  head: number;
}

/** Grass patch (green terrace roofs): w × d, roots at y = 0, swayed by the shared wind. */
const patchMat = windDriven(
  new MeshStandardMaterial({ side: DoubleSide, roughness: 0.85, color: '#ffffff' }),
  { strength: 0.9, fromY: true },
);
/** Show or hide the green-roof patches (graphics setting). */
export function setGrassPatches(on: boolean): void {
  patchMat.visible = on;
}

export function grassPatch(w: number, d: number, count: number, seed: number): InstancedMesh {
  const mesh = new InstancedMesh(patchGeometry, patchMat, count);
  const rng = createRng(seed);
  const o = new Object3D();
  const color = new Color();
  for (let i = 0; i < count; i++) {
    o.position.set(range(rng, -w / 2, w / 2), 0, range(rng, -d / 2, d / 2));
    o.rotation.set(0, rng() * Math.PI * 2, 0);
    o.scale.set(range(rng, 0.028, 0.04), range(rng, 0.1, 0.2), 1);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    color.setHSL(range(rng, 0.22, 0.3), range(rng, 0.45, 0.65), range(rng, 0.28, 0.45));
    mesh.setColorAt(i, color);
  }
  mesh.receiveShadow = true;
  return mesh;
}
const patchGeometry = bladeGeometry();

export class GrassView {
  readonly group = new Group();
  private readonly mesh: InstancedMesh;
  private readonly heads: InstancedMesh;
  private blades: Blade[] = [];
  private tufts: Tuft[] = [];
  private signature = '';
  private readonly o = new Object3D();

  constructor() {
    this.mesh = new InstancedMesh(bladeGeometry(), grassMaterial(false), BLADES_TOTAL);
    this.heads = new InstancedMesh(flowerGeometry(), grassMaterial(true), FLOWERS);
    // Grass casts no shadows (thousands of blades in the shadow pass are the main slowdown), only receives.
    for (const m of [this.mesh, this.heads]) {
      m.receiveShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
    }
  }

  /** New tufts (new game / load): rebuild the blades. */
  setTufts(tufts: Tuft[], seed: number, entranceSide: number): void {
    this.tufts = tufts;
    this.signature = '';
    const rng = createRng(subSeed(seed, 3000));
    const color = new Color();
    const half = PLINTH_SIZE / 2 - DECK_WIDTH + 0.02;
    // Blades lean ~0.25 m, so they keep clear of the boardwalk around the house.
    const house = FLOOR_SIZE / 2 + HOUSE_DECK + 0.2;
    const a = (entranceSide * Math.PI) / 2;
    const free = (x: number, z: number) => {
      const r = Math.max(Math.abs(x), Math.abs(z));
      if (r < house || r > half) return false;
      // Path from the entrance to the boardwalk has no grass (in entrance-side space).
      const lx = x * Math.cos(a) - z * Math.sin(a);
      const lz = x * Math.sin(a) + z * Math.cos(a);
      return !(lz > 0 && Math.abs(lx - PATH_X) < PATH_HALF + 0.03);
    };
    const nearest = (x: number, z: number) => {
      let tuft = 0;
      let best = Infinity;
      tufts.forEach((t, i) => {
        const d = (t.x - x) ** 2 + (t.z - z) ** 2;
        if (d < best) {
          best = d;
          tuft = i;
        }
      });
      return tuft;
    };
    this.blades = [];
    let flowers = 0;
    for (let guard = 0; this.blades.length < BLADES_TOTAL && guard < BLADES_TOTAL * 20 && tufts.length; guard++) {
      const n = this.blades.length;
      const kind: Blade['kind'] =
        n < CLUMP_BLADES + SCATTER_BLADES ? 'blade' : n < CLUMP_BLADES + SCATTER_BLADES + TALL_STEMS ? 'tall' : 'flower';
      let x: number;
      let z: number;
      if (n < CLUMP_BLADES || kind === 'flower') {
        // Clumps: denser toward the tuft center; flowers grow in and around them.
        const t = tufts[Math.floor(rng() * tufts.length)]!;
        const r = CLUMP_RADIUS * Math.sqrt(rng()) * (kind === 'flower' ? 1.2 : 1);
        const ang = rng() * Math.PI * 2;
        x = t.x + Math.cos(ang) * r;
        z = t.z + Math.sin(ang) * r;
      } else {
        x = range(rng, -half, half);
        z = range(rng, -half, half);
      }
      if (!free(x, z)) continue;
      if (kind === 'flower') {
        color.set(FLOWER_COLORS[Math.floor(rng() * FLOWER_COLORS.length)]!);
        this.heads.setColorAt(flowers++, color);
        color.setHSL(range(rng, 0.25, 0.3), 0.5, range(rng, 0.3, 0.38));
      } else if (kind === 'tall') {
        // Tall stems are paler, drier.
        color.setHSL(range(rng, 0.17, 0.24), range(rng, 0.35, 0.5), range(rng, 0.42, 0.55));
      } else {
        color.setHSL(range(rng, 0.22, 0.3), range(rng, 0.45, 0.65), range(rng, 0.28, 0.45));
      }
      this.mesh.setColorAt(n, color);
      this.blades.push({
        kind,
        x,
        z,
        tuft: nearest(x, z),
        turn: rng() * Math.PI * 2,
        // Lower next to the house boardwalk, so it stays in sight.
        height: (kind === 'tall' ? range(rng, 0.7, 1.05) : kind === 'flower' ? range(rng, 0.3, 0.48) : range(rng, 0.2, 0.4)) *
          Math.min(1, 0.45 + (Math.max(Math.abs(x), Math.abs(z)) - house) * 1.5),
        width: kind === 'tall' ? range(rng, 0.025, 0.035) : kind === 'flower' ? 0.014 : range(rng, 0.05, 0.075),
        head: kind === 'flower' ? range(rng, 0.05, 0.075) : 0,
      });
    }
    this.mesh.count = this.blades.length;
    this.heads.count = flowers;
    for (const m of [this.mesh, this.heads]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  update(): void {
    // Recompute matrices only when growth changed noticeably.
    const sig = this.tufts.map(t => Math.round(t.g * 50)).join(',');
    if (sig === this.signature) return;
    this.signature = sig;

    let flower = 0;
    this.blades.forEach((b, i) => {
      // The grass is always there; as tufts grow it gets taller. Flowers open on grown grass.
      const g = this.tufts[b.tuft]?.g ?? 0;
      const s = 0.45 + 0.55 * g;
      this.o.position.set(b.x, PLINTH_TOP + 0.06, b.z);
      this.o.rotation.set(0, b.turn, 0);
      // Flower stalks stay almost straight, so the head sits right on top.
      this.o.scale.set(b.width, b.height * s, b.kind === 'flower' ? 0.1 : 1);
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
      if (b.kind === 'flower') {
        const open = Math.max(0.0001, Math.min(1, (g - 0.3) / 0.4)) * b.head;
        this.o.scale.set(open, b.height * s, open);
        this.o.updateMatrix();
        this.heads.setMatrixAt(flower++, this.o.matrix);
      }
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
  }
}
