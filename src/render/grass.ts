import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Object3D,
  Vector4, type WebGLProgramParametersWithUniforms,
} from 'three';
import { FLOOR_SIZE, PLINTH_SIZE, PLINTH_TOP } from '@/core/config';
import { createRng, range, subSeed } from '@/core/rng';
import type { Tuft } from '@/core/care';
import { PATH_HALF, PATH_X } from './environment';
import { WIND_GLSL, windDriven, windUniforms } from './wind';

/**
 * Grass on the slab: a solid carpet of blades in one InstancedMesh (like train_station, but simpler).
 * Blade height follows the nearest tuft's growth (core/care.ts): the carpet thickens and grows over time.
 * Blades sway on the GPU and flatten under the finger (they aren't pulled out).
 */
/** Blades on the whole slab: a solid carpet around the house. */
const BLADES_TOTAL = 9000;
/** Finger flattening radius, m; seconds for grass to straighten back. */
const PRESS_RADIUS = 0.45;
const PRESS_FADE_S = 0.6;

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

interface Blade {
  x: number;
  z: number;
  /** Nearest tuft, which drives growth. */
  tuft: number;
  turn: number;
  height: number;
  width: number;
}

/** Grass patch (green terrace roofs): w × d, roots at y = 0, swayed by the shared wind. */
const patchMat = windDriven(
  new MeshStandardMaterial({ side: DoubleSide, roughness: 0.85, color: '#ffffff' }),
  { strength: 0.9, fromY: true },
);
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
  readonly mesh: InstancedMesh;
  /** Finger: x, z, radius, strength 0..1. */
  private readonly press = { value: new Vector4(0, 0, PRESS_RADIUS, 0) };
  private pressedAt = -10;
  private blades: Blade[] = [];
  private tufts: Tuft[] = [];
  private signature = '';
  private readonly m = new Matrix4();
  private readonly o = new Object3D();

  constructor() {
    const material = new MeshStandardMaterial({ side: DoubleSide, roughness: 0.85, color: '#ffffff' });
    material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
      Object.assign(shader.uniforms, windUniforms);
      shader.uniforms.uPress = this.press;
      shader.vertexShader = `${WIND_GLSL}\nuniform vec4 uPress;\n${shader.vertexShader}`.replace(
        '#include <project_vertex>',
        `vec4 mvPosition = vec4(transformed, 1.0);
        vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        mvPosition = instanceMatrix * mvPosition;
        float h = max(mvPosition.y - root.y, 0.0);
        // Wind with gust waves: blade tips move more.
        mvPosition.xz += windOffset(root.xyz, h * h * 2.2 + h * 0.15);
        // Under the finger: pushed outward from the center and bent down.
        vec2 d = root.xz - uPress.xy;
        float f = uPress.w * max(1.0 - dot(d, d) / (uPress.z * uPress.z), 0.0);
        mvPosition.xz += normalize(d + 1e-4) * f * h * 1.6;
        mvPosition.y -= f * h * 0.6;
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    };
    this.mesh = new InstancedMesh(bladeGeometry(), material, BLADES_TOTAL);
    // Grass casts no shadows (thousands of blades in the shadow pass are the main slowdown), only receives.
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** New tufts (new game / load): rebuild the blades. */
  setTufts(tufts: Tuft[], seed: number, entranceSide: number): void {
    this.tufts = tufts;
    this.signature = '';
    const rng = createRng(subSeed(seed, 3000));
    const color = new Color();
    const half = PLINTH_SIZE / 2 - 0.08;
    const house = FLOOR_SIZE / 2 + 0.04;
    this.blades = [];
    while (this.blades.length < BLADES_TOTAL) {
      const x = range(rng, -half, half);
      const z = range(rng, -half, half);
      if (Math.max(Math.abs(x), Math.abs(z)) < house) continue;
      // Path from the entrance to the pier has no grass (in entrance-side space).
      const a = (entranceSide * Math.PI) / 2;
      const lx = x * Math.cos(a) - z * Math.sin(a);
      const lz = x * Math.sin(a) + z * Math.cos(a);
      if (lz > 0 && Math.abs(lx - PATH_X) < PATH_HALF + 0.03) continue;
      let tuft = 0;
      let best = Infinity;
      tufts.forEach((t, i) => {
        const d = (t.x - x) ** 2 + (t.z - z) ** 2;
        if (d < best) {
          best = d;
          tuft = i;
        }
      });
      color.setHSL(range(rng, 0.22, 0.3), range(rng, 0.45, 0.65), range(rng, 0.28, 0.45));
      this.mesh.setColorAt(this.blades.length, color);
      this.blades.push({
        x,
        z,
        tuft,
        turn: rng() * Math.PI * 2,
        height: range(rng, 0.12, 0.26),
        width: range(rng, 0.028, 0.042),
      });
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Finger drags over grass (x, z on the slab). */
  pressAt(x: number, z: number, time: number): void {
    this.press.value.x = x;
    this.press.value.y = z;
    this.press.value.w = 1;
    this.pressedAt = time;
  }

  update(time: number): void {
    // Released: grass straightens back.
    const since = time - this.pressedAt;
    if (since > 0.08) this.press.value.w = Math.max(0, 1 - (since - 0.08) / PRESS_FADE_S);
    // Recompute matrices only when growth changed noticeably.
    const sig = this.tufts.map(t => Math.round(t.g * 50)).join(',');
    if (sig === this.signature) return;
    this.signature = sig;

    this.blades.forEach((b, i) => {
      // The carpet is always there; as tufts grow it gets taller and denser.
      const g = this.tufts[b.tuft]?.g ?? 0;
      const s = 0.55 + 0.45 * g;
      this.o.position.set(b.x, PLINTH_TOP + 0.06, b.z);
      this.o.rotation.set(0, b.turn, 0);
      this.o.scale.set(b.width, b.height * s, 1);
      this.o.updateMatrix();
      this.m.copy(this.o.matrix);
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
