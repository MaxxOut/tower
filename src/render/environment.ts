import {
  BoxGeometry, CircleGeometry, Color, CylinderGeometry, DodecahedronGeometry, Group, IcosahedronGeometry,
  InstancedMesh, Mesh, MeshStandardMaterial, Object3D, type Texture,
} from 'three';
import { FLOOR_SIZE, PLINTH_SIZE, PLINTH_TOP } from '@/core/config';
import { createRng, pick, range } from '@/core/rng';
import { addCaustics, causticUniforms } from './caustics';
import { mergeStatic } from './merge';
import { radialFade, rippleNormalMap, stoneCladTexture, turfTexture } from './textures';

/** Path from the entrance to the pier (in entrance-side space): center x and half-width. */
export const PATH_X = -0.55;
export const PATH_HALF = 0.32;

/** Pebble-paved path: a dense scatter of flat stones of varying tone. */
function pebblePath(): InstancedMesh {
  const from = FLOOR_SIZE / 2 + 0.05;
  const to = PLINTH_SIZE / 2 - 0.04;
  const count = 520;
  const geo = new IcosahedronGeometry(1, 1);
  const pebbles = new InstancedMesh(geo, new MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.85 }), count);
  const rng = createRng(41);
  const o = new Object3D();
  const color = new Color();
  for (let i = 0; i < count; i++) {
    const r = range(rng, 0.035, 0.07);
    o.position.set(PATH_X + range(rng, -PATH_HALF, PATH_HALF), PLINTH_TOP + 0.06, range(rng, from, to));
    o.rotation.set(0, rng() * Math.PI, 0);
    o.scale.set(r * range(rng, 1, 1.5), r * 0.35, r);
    o.updateMatrix();
    pebbles.setMatrixAt(i, o.matrix);
    const v = range(rng, 0.68, 0.9);
    color.setRGB(v, v * range(rng, 0.96, 1), v * range(rng, 0.9, 0.98));
    pebbles.setColorAt(i, color);
  }
  pebbles.castShadow = true;
  pebbles.receiveShadow = true;
  return pebbles;
}

/** Seabed depth. */
export const BOTTOM_Y = -1.1;

/**
 * "Water" environment (CONCEPT 8–9): base slab on water, pier on piles, sandy bottom with caustics.
 * Water is translucent and fades out at the edge; behind it is only sky (page background).
 */
export class WaterEnvironment {
  readonly group = new Group();
  /** Slab top: finger target (grass). */
  readonly ground: Mesh;
  private readonly normal: Texture;
  private readonly water: MeshStandardMaterial;
  private readonly dayWater = new Color('#7DB3B5');
  private readonly nightWater = new Color('#2A3B52');
  private readonly deepDay = new Color('#5E9A9C');

  constructor() {
    // Large ripples with low repeat, otherwise the pattern visibly "tiles".
    this.normal = rippleNormalMap(512);
    this.normal.repeat.set(1.6, 1.6);
    this.water = new MeshStandardMaterial({
      color: this.dayWater.clone(),
      roughness: 0.42,
      metalness: 0,
      normalMap: this.normal,
      transparent: true,
      opacity: 0.85,
      alphaMap: radialFade(0.25),
      depthWrite: false,
    });
    this.water.normalScale.set(0.18, 0.18);
    const water = new Mesh(new CircleGeometry(11, 64), this.water);
    water.rotation.x = -Math.PI / 2;
    this.group.add(water);

    // Bottom: sand with caustics, also fading at the edge. Drawn before the water.
    const sand = new MeshStandardMaterial({
      color: '#CBC4A0',
      roughness: 1,
      transparent: true,
      alphaMap: radialFade(0.3),
      depthWrite: false,
    });
    addCaustics(sand);
    const bottom = new Mesh(new CircleGeometry(10.5, 64), sand);
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.y = BOTTOM_Y;
    bottom.receiveShadow = true;
    bottom.renderOrder = -1;
    this.group.add(bottom);
    const stones = this.stones();
    mergeStatic(stones, new Set());
    this.group.add(stones);

    // Slab: base stands on the bottom, sides clad in white stone; soil with grass on top.
    const clad = stoneCladTexture();
    clad.repeat.set(5, 1.6);
    const stone = new MeshStandardMaterial({ color: '#FFFFFF', map: clad, roughness: 0.9 });
    addCaustics(stone);
    const base = new Mesh(new BoxGeometry(PLINTH_SIZE, PLINTH_TOP - BOTTOM_Y, PLINTH_SIZE), stone);
    base.position.y = (PLINTH_TOP + BOTTOM_Y) / 2;
    base.castShadow = base.receiveShadow = true;
    this.group.add(base);

    // Slab top is soil under the grass (not concrete).
    const turf = turfTexture();
    turf.repeat.set(2.5, 2.5);
    const paving = new Mesh(
      new BoxGeometry(PLINTH_SIZE - 0.12, 0.06, PLINTH_SIZE - 0.12),
      new MeshStandardMaterial({ color: '#FFFFFF', map: turf, roughness: 1 }),
    );
    paving.position.y = PLINTH_TOP + 0.03;
    paving.receiveShadow = true;
    this.group.add(paving);
    this.ground = paving;

  }

  /** Stones on the bottom near the slab so the bottom reads as a bottom. */
  private stones(): Group {
    const g = new Group();
    const mat = new MeshStandardMaterial({ color: '#9C9787', roughness: 1, flatShading: true });
    addCaustics(mat);
    const geo = new DodecahedronGeometry(1, 0);
    const rng = createRng(11);
    for (let i = 0; i < 14; i++) {
      const a = rng() * Math.PI * 2;
      const r = range(rng, PLINTH_SIZE / 2 + 0.6, 6.5);
      const s = range(rng, 0.12, 0.4);
      const m = new Mesh(geo, mat);
      m.position.set(Math.cos(a) * r, BOTTOM_Y + s * 0.4, Math.sin(a) * r);
      m.scale.set(s * range(rng, 1, 1.6), s * 0.7, s);
      m.rotation.set(rng(), rng() * 6, rng());
      g.add(m);
    }
    return g;
  }

  /** Pier is on the entrance side; rebuilt if the side changes (new game). */
  setEntrance(side: number): void {
    if (side === this.dockSide) return;
    this.dockSide = side;
    if (this.dockGroup) this.group.remove(this.dockGroup);
    this.dockGroup = this.dock(side);
    mergeStatic(this.dockGroup, new Set());
    this.group.add(this.dockGroup);
  }

  private dockSide = -1;
  private dockGroup: Group | null = null;

  /**
   * Pier: separate cross planks with gaps (uneven in height and tone), two lengthwise beams below
   * and log piles down to the bottom. Faces the entrance door.
   */
  private dock(side: number): Group {
    const g = new Group();
    g.rotation.y = (side * Math.PI) / 2;
    g.add(pebblePath());
    const rng = createRng(31);
    const length = 2.4;
    const width = 1.1;
    const deckY = PLINTH_TOP - 0.12;
    const x0 = -0.55; // facing the door
    const z0 = PLINTH_SIZE / 2;
    const plankW = 0.17;
    const gap = 0.035;
    const tones = ['#9A7550', '#8C6845', '#A47E57', '#7F5E3F'].map(c => {
      const m = new MeshStandardMaterial({ color: c, roughness: 0.95 });
      addCaustics(m);
      return m;
    });
    const plankGeo = new BoxGeometry(width, 0.05, plankW);
    for (let z = z0 + plankW / 2; z < z0 + length; z += plankW + gap) {
      const p = new Mesh(plankGeo, pick(rng, tones));
      p.position.set(x0 + range(rng, -0.02, 0.02), deckY + range(rng, -0.008, 0.008), z);
      p.rotation.set(range(rng, -0.015, 0.015), range(rng, -0.03, 0.03), range(rng, -0.02, 0.02));
      p.castShadow = p.receiveShadow = true;
      g.add(p);
    }
    // Beams under the planks.
    const beamGeo = new BoxGeometry(0.08, 0.09, length);
    for (const dx of [-width / 2 + 0.12, width / 2 - 0.12]) {
      const b = new Mesh(beamGeo, tones[3]!);
      b.position.set(x0 + dx, deckY - 0.07, z0 + length / 2);
      b.castShadow = true;
      g.add(b);
    }
    // Log piles to the bottom, slightly varying thickness and tilt.
    const logMat = new MeshStandardMaterial({ color: '#6B4E36', roughness: 1 });
    addCaustics(logMat);
    for (const dz of [0.5, 1.45, length - 0.08]) {
      for (const dx of [-width / 2 + 0.06, width / 2 - 0.06]) {
        const r = range(rng, 0.055, 0.075);
        const top = deckY + (dz > length - 0.2 ? 0.18 : -0.02);
        const log = new Mesh(new CylinderGeometry(r, r * 1.1, top - BOTTOM_Y, 9), logMat);
        log.position.set(x0 + dx, (top + BOTTOM_Y) / 2, z0 + dz);
        log.rotation.set(range(rng, -0.03, 0.03), 0, range(rng, -0.03, 0.03));
        log.castShadow = true;
        g.add(log);
      }
    }
    return g;
  }

  /** Caustics enabled (graphics setting). */
  caustics = true;

  update(time: number, night: number): void {
    this.normal.offset.set(time * 0.004, time * 0.0025);
    this.water.color.copy(this.dayWater).lerp(this.nightWater, night);
    causticUniforms.uCausticTime.value = time;
    causticUniforms.uCausticStrength.value = this.caustics ? 1 - night : 0;
    causticUniforms.uDeepColor.value.copy(this.deepDay).lerp(this.nightWater, night);
  }
}
