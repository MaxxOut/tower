import {
  BoxGeometry, CircleGeometry, Color, DodecahedronGeometry, Group, IcosahedronGeometry,
  InstancedMesh, Mesh, MeshLambertMaterial, MeshStandardMaterial, Object3D, type Texture,
} from 'three';
import { DECK_WIDTH, FLOOR_SIZE, HOUSE_DECK, PLINTH_SIZE, PLINTH_TOP } from '@/core/config';
import { createRng, pick, range } from '@/core/rng';
import { addCaustics, causticUniforms } from './caustics';
import { mergeStatic } from './merge';
import { radialFade, rippleNormalMap, skyReflection, stoneCladTexture, turfTexture } from './textures';

/** Path from the entrance to the boardwalk (in entrance-side space): center x and half-width. */
export const PATH_X = -0.55;
export const PATH_HALF = 0.32;

/** Pebble-paved path: a dense scatter of flat stones of varying tone. */
function pebblePath(): InstancedMesh {
  const from = FLOOR_SIZE / 2 + HOUSE_DECK;
  const to = PLINTH_SIZE / 2 - DECK_WIDTH;
  const count = 520;
  // Flat stones: the lowest-detail icosahedron is enough (and 4× fewer triangles).
  const geo = new IcosahedronGeometry(1, 0);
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

/** Boardwalk plank tones. */
const DECK_TONES = ['#B08A62', '#A07B55', '#BA956C', '#957150'].map(c => new MeshStandardMaterial({ color: c, roughness: 0.95 }));

/** Seabed depth. */
export const BOTTOM_Y = -1.1;

/**
 * "Water" environment (CONCEPT 8–9): base slab on water with a boardwalk around, sandy bottom with caustics.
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
      // Sky reflection: glints on the ripples that move as the view turns.
      envMap: skyReflection(),
      envMapIntensity: 0.55,
    });
    this.water.normalScale.set(0.18, 0.18);
    const water = new Mesh(new CircleGeometry(11, 64), this.water);
    water.rotation.x = -Math.PI / 2;
    this.group.add(water);

    // Bottom: sand with caustics, also fading at the edge. Drawn before the water.
    // Lambert: matte anyway, and it covers half the screen.
    const sand = new MeshLambertMaterial({
      color: '#CBC4A0',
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
    const deck = this.deck(PLINTH_SIZE / 2, DECK_WIDTH, 3, 31);
    deck.add(this.deck(FLOOR_SIZE / 2 + HOUSE_DECK, HOUSE_DECK, 2, 32));
    mergeStatic(deck, new Set());
    this.group.add(deck);

  }

  /** Stones on the bottom near the slab so the bottom reads as a bottom. */
  private stones(): Group {
    const g = new Group();
    const mat = new MeshLambertMaterial({ color: '#9C9787', flatShading: true });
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

  /** Pebble path from the entrance door to the boardwalk; rebuilt if the side changes (new game). */
  setEntrance(side: number): void {
    if (side === this.pathSide) return;
    this.pathSide = side;
    if (this.path) this.group.remove(this.path);
    this.path = new Group();
    this.path.rotation.y = (side * Math.PI) / 2;
    this.path.add(pebblePath());
    this.group.add(this.path);
  }

  private pathSide = -1;
  private path: Group | null = null;

  /**
   * Boardwalk: a square ring of boards between `half - width` and `half` from the center. On each side `rows` long
   * boards with gaps, uneven in tone and height, laid pinwheel-style (each side covers one corner).
   * Along the slab edge, and a narrower one around the house walls.
   */
  private deck(half: number, width: number, rows: number, seed: number): Group {
    const g = new Group();
    const rng = createRng(seed);
    const gap = 0.025;
    const boardW = (width - gap * rows) / rows;
    const length = 2 * half - width;
    for (let k = 0; k < 4; k++) {
      const side = new Group();
      side.rotation.y = (k * Math.PI) / 2;
      for (let r = 0; r < rows; r++) {
        // Boards are shorter than the side: two pieces per row with a seam at a random place.
        const seam = range(rng, 0.3, 0.7) * length;
        for (const [from, to] of [[0, seam], [seam, length]] as const) {
          const board = new Mesh(new BoxGeometry(to - from - 0.01, 0.05, boardW), pick(rng, DECK_TONES));
          board.position.set(-half + (from + to) / 2, PLINTH_TOP + 0.075 + range(rng, -0.006, 0.006), half - gap - boardW / 2 - r * (boardW + gap));
          board.rotation.set(0, range(rng, -0.004, 0.004), range(rng, -0.01, 0.01));
          board.castShadow = board.receiveShadow = true;
          side.add(board);
        }
      }
      g.add(side);
    }
    return g;
  }

  /** Caustics enabled (graphics setting). */
  caustics = true;

  update(time: number, night: number): void {
    this.normal.offset.set(time * 0.004, time * 0.0025);
    this.water.color.copy(this.dayWater).lerp(this.nightWater, night);
    this.water.envMapIntensity = 0.55 * (1 - night * 0.8);
    causticUniforms.uCausticTime.value = time;
    causticUniforms.uCausticStrength.value = this.caustics ? 1 - night : 0;
    causticUniforms.uDeepColor.value.copy(this.deepDay).lerp(this.nightWater, night);
  }
}
