/** One floor: shell with openings, staged details, room, ivy, pots. */
import {
  BoxGeometry, type BufferGeometry, CylinderGeometry, DoubleSide, Euler, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial,
  type Object3D, PlaneGeometry, Quaternion, Shape, ShapeGeometry, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLOOR_SIZE as FS, PLINTH_SIZE } from '@/core/config';
import { createRng, subSeed } from '@/core/rng';
import { floorBottom, floorHeight, floorKind, stageOf, type Floor, type TowerState } from '@/core/tower';
import { grassPatch } from '../grass';
import { IvyView } from '../ivy';
import { mergeStatic } from '../merge';
import { stripeTexture } from '../textures';
import { BALCONY_PLANTS, makePlant, PALM, TRAILING } from '../plants';
import {
  armchair, bed, bookshelf, cat, chair, chandelier, floorLamp, picture, sunLounger, curtainMats, fireplace, sheerMat, desk, fishingRod, flowerPot, kitchen, nightstand, piano, roomMat, rug, sofa, table, tv,
} from '../furniture';
import {
  WALL_OUT, WALL_IN, HALF, INNER, BALCONY_W, BALCONY_D, BALCONY_SHIFT, TERRACE_D, TERRACE_WING, PLANT_MAX_SCALE, PLANT_FULL_DAYS, type SpotPlace, spotPlace, mat, geo, wallMat, mesh, RUG_STRIPES, RIBBON_COLORS, windowLight,
} from './shared';
import { type Opening, openings, wallGeometry } from './facade';

/** One floor: shell + staged details + pots. */
export class FloorView {
  readonly group = new Group();
  /** Invisible planes in front of walls on sides 0..3 — “tear off ivy” targets. */
  readonly walls: Mesh[] = [];
  /** Flower spot targets (balconies / entrance). */
  readonly spots: Mesh[] = [];
  private readonly spotMarks = new Map<number, Mesh>();
  private ivy: IvyView | null = null;
  private readonly pots = new Group();
  private boards: Group | null = null;
  private dirtSig = '';
  private potSig = '';
  private built = -1;
  private readonly h: number;
  private kind = 'floor.balcony';
  /** Wall fans — they spin. */
  readonly fans: Group[] = [];
  /** Floor cats — tail sways. */
  readonly cats: Group[] = [];
  /** Ribbons on air conditioners and rope ladders — they sway. */
  readonly ribbons: Group[] = [];
  readonly swingers: Group[] = [];
  /** Fishing rods — line sways. */
  readonly rods: Group[] = [];
  /** Floor plants — grow with floor age up to mega-bushes. */
  private readonly plants: Group[] = [];
  private placedAt = 0;
  /** Stages built since the last cross-stage merge. */
  private loose = false;

  constructor(
    private readonly index: number,
    private readonly seed: number,
    /** The floor below: balconies over a terrace make room for its wing. */
    private readonly below: Floor | undefined,
  ) {
    this.h = floorHeight(index);
    this.group.add(this.pots);
  }

  /** Grow details up to the current stage; returns new details (for animation). */
  sync(floor: Floor): Object3D[] {
    this.kind = floorKind(floor, this.index);
    this.placedAt = floor.placedAt;
    this.group.position.set(floor.x, floorBottom(this.index), floor.z);
    this.group.rotation.y = floor.turn;
    const stage = stageOf(floor.growth);
    const added: Object3D[] = [];
    if (stage < this.built) {
      this.group.clear();
      this.group.add(this.pots);
      this.disposeDirt();
      this.plants.length = 0;
      this.fans.length = 0;
      this.cats.length = 0;
      this.ribbons.length = 0;
      this.swingers.length = 0;
      this.rods.length = 0;
      this.spots.length = 0;
      this.spotMarks.clear();
      this.boards = null;
      this.built = -1;
    }
    while (this.built < stage) {
      this.built++;
      const part = this.part(this.built, floor);
      // Static stuff — merge by material (optimization); living stuff (fans, cats, plants…) — leave alone.
      mergeStatic(part, this.dynamicParts());
      this.group.add(part);
      added.push(part);
      this.loose = true;
    }
    return added;
  }

  /**
   * Merge static parts of all stages together (one draw call per material for the whole floor).
   * Only once grow animations are over: merging bakes the current scale in.
   */
  consolidate(): boolean {
    if (!this.loose) return false;
    this.loose = false;
    mergeStatic(this.group, new Set([...this.dynamicParts(), this.pots]), { transparent: true });
    return true;
  }

  /** Result of `consolidate`: the floor's static meshes (the tower bakes them all together). */
  merged(): Mesh[] {
    return this.group.children.filter((c): c is Mesh => !!c.userData.merged);
  }

  /** Pots — from flower meter state. Returns the new one (for animation). */
  syncPots(tower: TowerState): Object3D[] {
    const mine = tower.flowers.placed.filter(f => f.floor === this.index);
    const sig = mine.map(f => `${f.side}.${f.slot}`).join(',');
    if (sig === this.potSig) return [];
    const grew = mine.length > this.pots.children.length && this.potSig !== '';
    this.potSig = sig;
    this.pots.clear();
    for (const f of mine) {
      const side = new Group();
      side.rotation.y = (f.side * Math.PI) / 2;
      const pot = flowerPot(f.hue);
      const place = spotPlace(this.kind, this.h);
      pot.position.set((place.potX[f.slot] ?? 0) + this.shift(f.side), place.y, place.potZ);
      side.add(pot);
      this.pots.add(side);
    }
    return grew ? [this.pots.children.at(-1)!] : [];
  }

  /** Things that move or change on their own — don't merge. */
  private dynamicParts(): Set<Object3D> {
    const keep = new Set<Object3D>([
      ...this.fans, ...this.ribbons, ...this.cats, ...this.rods, ...this.swingers, ...this.plants, ...this.walls,
      ...this.spots, ...this.spotMarks.values(),
    ]);
    if (this.boards) keep.add(this.boards);
    if (this.ivy) keep.add(this.ivy.group);
    return keep;
  }

  /** Floor plants — sources of flying leaves. */
  get plantList(): readonly Group[] {
    return this.plants.filter(p => !p.userData.indoor);
  }

  /** Plant scale by floor age: ×1 at once → ×PLANT_MAX_SCALE after PLANT_FULL_DAYS. */
  growPlants(nowMs: number): void {
    const days = Math.max(0, nowMs - this.placedAt) / 86_400_000;
    const s = 1 + (PLANT_MAX_SCALE - 1) * Math.min(1, days / PLANT_FULL_DAYS);
    for (const p of this.plants) if (p.scale.x !== s && !p.userData.animating && !p.userData.indoor) p.scale.setScalar(s);
  }

  /** Highlight spots where a flower can go (in “place flower” mode). */
  showSpots(free: { floor: number; side: number }[] | null, time: number): void {
    for (const [side, mark] of this.spotMarks) {
      const on = !!free?.some(s => s.floor === this.index && s.side === side);
      mark.visible = on;
      if (on) mark.scale.setScalar(1 + 0.12 * Math.sin(time * 4));
    }
  }

  updateDirt(floor: Floor): void {
    const sig = floor.dirt.map(v => Math.round(v * 40)).join('');
    if (sig === this.dirtSig) return;
    this.dirtSig = sig;
    this.ivy?.update(floor.dirt);
  }

  disposeDirt(): void {
    this.ivy?.dispose();
    this.ivy = null;
    this.walls.length = 0;
    this.dirtSig = '';
  }

  private part(stage: number, floor: Floor): Group {
    const g = new Group();
    const h = this.h;
    const rng = createRng(subSeed(this.seed, this.index * 10 + stage));
    const side = (k: number) => {
      const s = new Group();
      s.rotation.y = ((k % 4) * Math.PI) / 2;
      g.add(s);
      return s;
    };
    const room = floor.room;
    const kind = this.kind;
    const place = spotPlace(kind, h);
    const spotSidesList =
      kind === 'floor.entrance'
        ? [floor.balconySide % 4]
        : kind === 'floor.terrace'
          ? [floor.balconyAxis % 4]
          : [floor.balconyAxis, floor.balconyAxis + 2];
    const furnitureWall = (floor.balconyAxis + 1) % 4;
    const open = (k: number) => openings(floor, this.index, k % 4, h, this.shift(k));

    switch (stage) {
      case 0: {
        // Walls with openings (outer layer — facade color, inner — wallpaper), floor, ceiling slab on top.
        const outer: BufferGeometry[] = [];
        const inner: BufferGeometry[] = [];
        for (let k = 0; k < 4; k++) {
          const rot = (k * Math.PI) / 2;
          const odd = k % 2 === 1;
          outer.push(
            wallGeometry(open(k), h, HALF - WALL_OUT / 2, WALL_OUT, odd ? HALF - WALL_OUT : HALF).rotateY(rot),
          );
          inner.push(
            wallGeometry(
              open(k), h, HALF - WALL_OUT - WALL_IN / 2, WALL_IN, odd ? INNER : HALF - WALL_OUT,
            ).rotateY(rot),
          );
        }
        g.add(mesh(mergeGeometries(outer)!, wallMat(floor.wallColor)));
        const paper = roomMat.wallpapers[subSeed(this.seed, 40 + this.index) % roomMat.wallpapers.length]!;
        g.add(mesh(mergeGeometries(inner)!, paper));
        const floorMat = roomMat.floors[subSeed(this.seed, 70 + this.index) % roomMat.floors.length]!;
        const floorPlate = mesh(new BoxGeometry(FS - 0.1, 0.03, FS - 0.1), floorMat);
        floorPlate.position.y = 0.015;
        const slab = mesh(geo.slab, mat.slab);
        slab.position.y = h - 0.01;
        g.add(floorPlate, slab);

        // Blank walls aren't empty: plinth strip and a detail — strip window, AC unit or fan.
        for (let k = 0; k < 4; k++) {
          const s = side(k);
          const band = mesh(new BoxGeometry(FS + 0.002, 0.08, 0.012), mat.sill);
          band.position.set(0, 0.04, HALF + 0.006);
          s.add(band);
          // The terrace wing and the bay window take their walls.
          const taken =
            (kind === 'floor.terrace' && k === (floor.balconyAxis + 1) % 4) ||
            (kind === 'floor.window' && k === (floor.balconyAxis + 3) % 4);
          if (open(k).every(o => o.narrow) && !taken) this.wallDetail(s, h, subSeed(this.seed, 600 + this.index * 4 + k));
        }

        // Openings boarded up until the floor is settled.
        const boards = new Group();
        for (let k = 0; k < 4; k++) {
          const s = new Group();
          s.rotation.y = (k * Math.PI) / 2;
          for (const o of open(k)) {
            const b = mesh(new BoxGeometry(o.w, o.y1 - o.y0, 0.025), mat.board);
            b.position.set(o.x, (o.y0 + o.y1) / 2, HALF - 0.02);
            s.add(b);
          }
          boards.add(s);
        }
        this.boards = boards;
        g.add(boards);

        // Ivy and invisible targets in front of walls (the finger tears ivy off via them).
        this.ivy = new IvyView(subSeed(this.seed, 5000 + this.index), h);
        g.add(this.ivy.group);
        for (let k = 0; k < 4; k++) {
          const wall = new Mesh(geo.wall, mat.pick);
          wall.scale.y = h;
          wall.position.set(0, h / 2, HALF + 0.04);
          wall.userData = { floor: this.index, side: k };
          side(k).add(wall);
          this.walls.push(wall);
        }
        this.dirtSig = '';
        break;
      }
      case 1: {
        this.boards?.removeFromParent();
        this.boards = null;
        for (let k = 0; k < 4; k++) {
          const s = side(k);
          for (const o of open(k)) {
            if (o.kind === 'door') {
              const door = mesh(new BoxGeometry(o.w - 0.04, o.y1 - o.y0, 0.04), mat.door);
              door.position.set(o.x, (o.y0 + o.y1) / 2, HALF - WALL_OUT - 0.01);
              s.add(door);
              continue;
            }
            const glass = new Mesh(new PlaneGeometry(o.w, o.y1 - o.y0), mat.glass);
            glass.position.set(o.x, (o.y0 + o.y1) / 2, HALF - WALL_OUT / 2);
            s.add(glass);
            // Frame: large glazing gets a door (narrow leaf with handle) and fixed sections.
            const hgt = o.y1 - o.y0;
            const frame = (x: number) => {
              const m = mesh(new BoxGeometry(0.03, hgt, 0.03), mat.frame);
              m.position.set(x, (o.y0 + o.y1) / 2, HALF - WALL_OUT / 2);
              s.add(m);
            };
            if (o.kind === 'glassDoor' && o.w > 1) {
              const doorW = 0.5;
              const doorX = o.x - o.w / 2 + doorW;
              frame(doorX);
              frame(o.x + (o.w / 2 - doorW) / 2 + doorW / 4);
              const transom = mesh(new BoxGeometry(doorW, 0.03, 0.03), mat.frame);
              transom.position.set(doorX - doorW / 2, Math.min(o.y1 - 0.02, 1.3), HALF - WALL_OUT / 2);
              const handle = mesh(new BoxGeometry(0.015, 0.12, 0.03), mat.metal);
              handle.position.set(doorX - 0.06, 0.7, HALF - WALL_OUT / 2 + 0.02);
              s.add(transom, handle);
            } else {
              frame(o.x);
            }
            if (!o.narrow) this.dressWindow(s, o, rng);
            if (o.kind === 'window' && o.y0 > 0.2 && !o.narrow) {
              const sill = mesh(new BoxGeometry(o.w + 0.06, 0.035, 0.09), mat.sill);
              sill.position.set(o.x, o.y0 - 0.02, HALF + 0.03);
              s.add(sill);
            }
          }
        }
        const r = rug(Math.floor(rng() * 4), 0.9, 0.7);
        r.position.y = 0.03;
        r.rotation.y = floor.balconyAxis * (Math.PI / 2);
        const lamp = chandelier();
        lamp.position.y = h - 0.05;
        g.add(r, lamp);
        break;
      }
      case 2: {
        // Balconies (a pair on opposite sides) or the entrance on the ground floor.
        if (kind === 'floor.entrance') this.entrance(side(floor.balconySide));
        else if (kind === 'floor.terrace') this.terrace(side(floor.balconyAxis), floor.wallColor, h);
        else if (kind === 'floor.window') {
          for (const k of spotSidesList) this.windowPots(side(k), place);
          this.bayWindow(side(floor.balconyAxis + 3), floor.wallColor, h);
        } else for (const k of spotSidesList) this.balcony(side(k), this.shift(k));
        // Flower spots (core/flowers.ts) — everywhere but the terrace.
        if (kind !== 'floor.terrace') for (const k of spotSidesList) this.spotTarget(side(k), k % 4);
        // Main furniture — by the wall without a balcony, facing into the room.
        this.furnish(room, 'main', side, furnitureWall, floor, place, rng);
        // Cats: 1–2 per house, on floors by seed — on a balcony/terrace or on the room rug.
        const catRng = createRng(subSeed(this.seed, 900 + this.index));
        if (this.index > 0 && catRng() < 0.35) {
          const outside = kind !== 'floor.window' && catRng() < 0.6;
          const c = cat(Math.floor(catRng() * 4), catRng() < 0.5 ? 'sit' : 'lie');
          if (outside) {
            c.position.set(0.3 + this.shift(spotSidesList[0]!), place.y, HALF + place.depth * 0.45);
            c.rotation.y = catRng() * 1.2 - 0.6;
            side(spotSidesList[0]!).add(c);
          } else {
            c.position.set(-0.2, 0.045, 0.1);
            c.rotation.y = catRng() * Math.PI * 2;
            g.add(c);
          }
          this.cats.push(c);
        }
        break;
      }
      case 3: {
        // Greenery in boxes along balcony edges / by the entrance.
        for (const k of spotSidesList) {
          const s = side(k);
          const fishing = room === 'room.fishing' && k === floor.balconyAxis;
          const xs =
            kind === 'floor.entrance' ? [-1.0, 0.98] : kind === 'floor.window' ? [] : fishing ? [] : [-0.55];
          const dx = this.shift(k);
          for (const x of xs) {
            const y = place.y;
            const z = kind === 'floor.entrance' ? HALF + 0.12 : HALF + place.depth - 0.12;
            const box = mesh(geo.planter, mat.planter);
            box.position.set(x + dx, y + 0.06, z);
            const plantSeed = subSeed(this.seed, this.index * 100 + k * 10 + Math.round(x * 10));
            const bush = makePlant(plantSeed, BALCONY_PLANTS[plantSeed % BALCONY_PLANTS.length]!);
            bush.position.set(x + dx, y + 0.12, z);
            this.plants.push(bush);
            // Hangs over the edge — toward the water, as in the reference.
            const trail = makePlant(subSeed(this.seed, this.index * 100 + k * 10 + 7), TRAILING);
            trail.position.set(x + dx + 0.1, y + 0.1, z + 0.08);
            this.plants.push(trail);
            s.add(box, bush, trail);
          }
        }
        this.furnish(room, 'second', side, furnitureWall, floor, place, rng);
        this.furnish(room, 'third', side, furnitureWall, floor, place, rng);
        this.furnish(room, 'fourth', side, furnitureWall, floor, place, rng);
        break;
      }
    }
    return g;
  }

  /** Balcony on side group `s`, moved by `x0` along the wall. Sometimes a rug on the railing or a clothesline. */
  private balcony(s: Group, x0 = 0): void {
    const rugRng = createRng(subSeed(this.seed, 1200 + this.index * 4 + s.rotation.y * 10));
    const extra = rugRng();
    if (extra < 0.4) {
      // Rug drying on the railing: long part outside, short part inside, fold on top.
      const pair = RUG_STRIPES[Math.floor(rugRng() * RUG_STRIPES.length)]!;
      const m = new MeshStandardMaterial({ map: stripeTexture(pair[0], pair[1], 7), roughness: 1, side: DoubleSide });
      const x = x0 + (rugRng() - 0.5) * 0.5;
      const outside = mesh(new BoxGeometry(0.42, 0.34, 0.01), m);
      outside.position.set(x, 0.27, HALF + BALCONY_D + 0.005);
      const inside = mesh(new BoxGeometry(0.42, 0.16, 0.01), m);
      inside.position.set(x, 0.36, HALF + BALCONY_D - 0.035);
      const fold = mesh(new BoxGeometry(0.42, 0.012, 0.05), m);
      fold.position.set(x, 0.44, HALF + BALCONY_D - 0.015);
      s.add(outside, inside, fold);
    } else if (extra < 0.7) {
      s.add(clothesline(x0, rugRng));
    }
    const slab = mesh(geo.balcony, mat.slab);
    slab.position.set(x0, 0.04, HALF + BALCONY_D / 2);
    // At night: light from the window falls on the balcony floor.
    const light = windowLight(BALCONY_W - 0.2, BALCONY_W - 0.06, BALCONY_D - 0.04);
    light.position.set(x0, 0.082, HALF);
    s.add(light);
    const rail = mesh(geo.rail, mat.metal);
    rail.position.set(x0, 0.42, HALF + BALCONY_D - 0.015);
    s.add(slab, rail);
    for (const x of [-BALCONY_W / 2 + 0.015, BALCONY_W / 2 - 0.015]) {
      const r = mesh(geo.railSide, mat.metal);
      r.position.set(x0 + x, 0.42, HALF + BALCONY_D / 2);
      s.add(r);
    }
    for (let i = 0; i <= 10; i++) {
      const p = mesh(geo.post, mat.metal);
      p.position.set(x0 - BALCONY_W / 2 + 0.02 + i * ((BALCONY_W - 0.04) / 10), 0.25, HALF + BALCONY_D - 0.015);
      s.add(p);
    }
  }

  /**
   * How far the balcony on side `k` moves along the wall: above a terrace, away from its wing
   * (the wing lies along side axis+1 of the floor below, at that side's corner with the terrace side).
   */
  private shift(k: number): number {
    if (this.kind !== 'floor.balcony' || !this.below || floorKind(this.below, this.index - 1) !== 'floor.terrace') return 0;
    const wing = (this.below.balconyAxis + 1) % 4;
    if (k % 4 === wing) return BALCONY_SHIFT;
    if (k % 4 === (wing + 2) % 4) return -BALCONY_SHIFT;
    return 0;
  }

  /** Bay window ("window" floor): a box sticking out of a blank wall with a big window in front. */
  private bayWindow(s: Group, color: string, h: number): void {
    const w = 1.1;
    const d = 0.36;
    const y0 = h * 0.22;
    const y1 = h * 0.82;
    const wall = wallMat(color);
    const z = HALF + d / 2;
    for (const x of [-w / 2 + 0.03, w / 2 - 0.03]) {
      const cheek = mesh(new BoxGeometry(0.06, y1 - y0, d), wall);
      cheek.position.set(x, (y0 + y1) / 2, z);
      s.add(cheek);
    }
    const bottom = mesh(new BoxGeometry(w + 0.06, 0.07, d + 0.05), mat.sill);
    bottom.position.set(0, y0 - 0.035, z + 0.02);
    const top = mesh(new BoxGeometry(w + 0.08, 0.06, d + 0.07), mat.slab);
    top.position.set(0, y1 + 0.03, z + 0.03);
    // Inside of the bay: a lit nook (wallpaper-like), so the glass isn't against bare wall.
    const nook = mesh(new BoxGeometry(w - 0.1, y1 - y0, 0.02), roomMat.wallpapers[subSeed(this.seed, 40 + this.index) % roomMat.wallpapers.length]!);
    nook.position.set(0, (y0 + y1) / 2, HALF + 0.01);
    const seat = mesh(new BoxGeometry(w - 0.14, 0.05, d - 0.06), roomMat.wood);
    seat.position.set(0, y0 + 0.04, z - 0.02);
    // A small door from the room into the nook, at its right end.
    const doorX = w / 2 - 0.25;
    const doorTop = y1 - 0.06;
    const doorBottom = y0 + 0.1;
    const door = mesh(new BoxGeometry(0.3, doorTop - doorBottom, 0.02), mat.door);
    door.position.set(doorX, (doorBottom + doorTop) / 2, HALF + 0.03);
    const doorFrame = mesh(new BoxGeometry(0.36, doorTop - doorBottom + 0.04, 0.015), mat.frame);
    doorFrame.position.set(doorX, (doorBottom + doorTop) / 2 + 0.01, HALF + 0.022);
    const knob = mesh(new SphereGeometry(0.012, 6, 4), mat.metal);
    knob.position.set(doorX - 0.1, (doorBottom + doorTop) / 2, HALF + 0.05);
    s.add(doorFrame, door, knob);
    // A reading nook: cushions against the back, a pile of books and a mug.
    const fabric = roomMat.fabric[subSeed(this.seed, 60 + this.index) % roomMat.fabric.length]!;
    const pad = mesh(new BoxGeometry(w - 0.16, 0.03, d - 0.08), roomMat.linen);
    pad.position.set(0, y0 + 0.08, z - 0.02);
    s.add(pad);
    for (const [x, turn] of [[-0.38, 0.2], [-0.18, -0.15]] as const) {
      const cushion = mesh(new BoxGeometry(0.17, 0.15, 0.05), fabric);
      cushion.position.set(x, y0 + 0.17, HALF + 0.06);
      cushion.rotation.set(-0.25, turn, 0);
      s.add(cushion);
    }
    let by = y0 + 0.095;
    for (let i = 0; i < 3; i++) {
      const book = mesh(new BoxGeometry(0.14 - i * 0.01, 0.025, 0.1), roomMat.books[(this.index + i) % roomMat.books.length]!);
      book.position.set(0.0, by + 0.0125, z + 0.02);
      book.rotation.y = (i - 1) * 0.2;
      by += 0.025;
      s.add(book);
    }
    const mug = mesh(new CylinderGeometry(0.018, 0.018, 0.04, 8), roomMat.white);
    mug.position.set(0.1, y0 + 0.115, z + 0.06);
    s.add(mug);
    // Frame as four bars and a mullion; glass in between.
    const bars: [number, number, number, number][] = [
      [0, y1 - 0.025, w - 0.06, 0.05], [0, y0 + 0.025, w - 0.06, 0.05], [0, (y0 + y1) / 2, 0.04, y1 - y0],
    ];
    for (const [x, y, bw, bh] of bars) {
      const bar = mesh(new BoxGeometry(bw, bh, 0.035), mat.frame);
      bar.position.set(x, y, HALF + d - 0.01);
      s.add(bar);
    }
    const glass = new Mesh(new PlaneGeometry(w - 0.1, y1 - y0 - 0.06), mat.glass);
    glass.position.set(0, (y0 + y1) / 2, HALF + d - 0.012);
    s.add(bottom, top, nook, seat, glass);
  }

  /**
   * Window from inside: curtains at the edges (slightly visible at glass edges); sometimes short tulle on top (20% height);
   * rarely blinds 20–25% wide — white or wood-look, slats open horizontally.
   */
  private dressWindow(s: Group, o: Opening, rng: () => number): void {
    const hgt = o.y1 - o.y0;
    const z = HALF - WALL_OUT - WALL_IN - 0.03;
    const fabric = curtainMats[Math.floor(rng() * curtainMats.length)]!;
    for (const side of [-1, 1]) {
      const c = mesh(new BoxGeometry(0.13, hgt * 0.97, 0.025), fabric);
      c.position.set(o.x + side * (o.w / 2 - 0.05), o.y0 + hgt / 2, z);
      // Folds — a slight rotation.
      c.rotation.y = side * 0.25;
      s.add(c);
    }
    if (rng() < 0.4) {
      const valance = new Mesh(new PlaneGeometry(o.w, hgt * 0.2), sheerMat);
      valance.position.set(o.x, o.y1 - hgt * 0.1, z + 0.012);
      valance.rotation.y = Math.PI;
      s.add(valance);
    }
    if (rng() < 0.22) {
      const w = o.w * (0.2 + rng() * 0.05);
      const left = rng() < 0.5;
      const x = o.x + (left ? -1 : 1) * (o.w / 2 - w / 2 - 0.02);
      const slatMat = rng() < 0.5 ? mat.frame : mat.blindWood;
      const slats = Math.floor(hgt / 0.05);
      for (let i = 0; i < slats; i++) {
        const slat = mesh(new BoxGeometry(w, 0.006, 0.035), slatMat);
        slat.position.set(x, o.y0 + 0.03 + i * 0.05, z + 0.02);
        slat.rotation.x = 0.25;
        s.add(slat);
      }
    }
  }

  /** Detail on a blank wall, by seed: narrow window under the ceiling, AC unit or wall fan. */
  private wallDetail(s: Group, h: number, seed: number): void {
    const rng = createRng(seed);
    const kind = Math.floor(rng() * 6);
    const x = (rng() - 0.5) * 0.5;
    if (kind === 0 || kind === 3) {
      // Strip window under the ceiling.
      const w = 0.6 + rng() * 0.3;
      const frame = mesh(new BoxGeometry(w + 0.06, 0.24, 0.04), mat.frame);
      frame.position.set(x, h - 0.38, HALF + 0.01);
      const glass = new Mesh(new PlaneGeometry(w, 0.16), mat.glass);
      glass.position.set(x, h - 0.38, HALF + 0.032);
      s.add(frame, glass);
    }
    if (kind === 1 || kind === 3) {
      // Air conditioner: body, grille, brackets.
      const ax = kind === 3 ? -x * 0.6 : x;
      const ac = mesh(new BoxGeometry(0.46, 0.3, 0.2), mat.frame);
      ac.position.set(ax, h * 0.42, HALF + 0.12);
      const grill = mesh(new CylinderGeometry(0.1, 0.1, 0.01, 16), mat.metal);
      grill.rotation.x = Math.PI / 2;
      grill.position.set(ax + 0.09, h * 0.42, HALF + 0.225);
      const bracket = mesh(new BoxGeometry(0.4, 0.03, 0.22), mat.metal);
      bracket.position.set(ax, h * 0.42 - 0.17, HALF + 0.11);
      s.add(ac, grill, bracket);
      // Colored ribbons on the grille — flutter from the AC “breeze” and the wind.
      for (let i = 0; i < 2; i++) {
        const ribbon = this.ribbon(RIBBON_COLORS[Math.floor(rng() * RIBBON_COLORS.length)]!);
        ribbon.position.set(ax + 0.04 + i * 0.1, h * 0.42 + 0.08, HALF + 0.23);
        s.add(ribbon);
      }
    }
    if (kind === 2) {
      // Wall fan: round frame and blades, spins.
      const ring = mesh(new TorusGeometry(0.17, 0.03, 8, 24), mat.frame);
      ring.position.set(x, h * 0.6, HALF + 0.02);
      // Grey housing behind the blades, so they don't spin over bare wall.
      const back = mesh(new CylinderGeometry(0.17, 0.17, 0.02, 24), mat.fanBack);
      back.rotation.x = Math.PI / 2;
      back.position.set(x, h * 0.6, HALF + 0.01);
      s.add(back);
      const fan = new Group();
      fan.position.set(x, h * 0.6, HALF + 0.03);
      for (let i = 0; i < 4; i++) {
        const blade = mesh(new BoxGeometry(0.05, 0.14, 0.01), mat.metal);
        blade.position.y = 0.07;
        blade.rotation.y = 0.4;
        const arm = new Group();
        arm.rotation.z = (i / 4) * Math.PI * 2;
        arm.add(blade);
        fan.add(arm);
      }
      // Blades spin as one: merge them inside the rotating group.
      mergeStatic(fan, new Set());
      s.add(ring, fan);
      this.fans.push(fan);
    }
    if (kind === 4) {
      // Thin metal ladder on the wall.
      const ladder = new Group();
      const len = h * 0.85;
      for (const dx of [-0.11, 0.11]) {
        const rail = mesh(new CylinderGeometry(0.012, 0.012, len, 5), mat.metal);
        rail.position.set(dx, -len / 2, 0);
        ladder.add(rail);
      }
      for (let y = 0.12; y < len; y += 0.2) {
        const rung = mesh(new CylinderGeometry(0.01, 0.01, 0.22, 5), mat.metal);
        rung.rotation.z = Math.PI / 2;
        rung.position.set(0, -y, 0);
        ladder.add(rung);
      }
      ladder.position.set(x, h - 0.04, HALF + 0.06);
      s.add(ladder);
    }
    if (kind === 5) {
      // Rope ladder hanging off a board that sticks out of the floor; something left on the board's edge.
      const out = 0.48;
      const board = mesh(new BoxGeometry(0.3, 0.035, out + 0.1), mat.door);
      board.position.set(x, h + 0.02, HALF + out / 2 - 0.05);
      s.add(board);
      const thing = this.boardThing(rng);
      thing.position.set(x + 0.07, h + 0.038, HALF + out - 0.06);
      s.add(thing);
      const ladder = new Group();
      const len = h * 0.92;
      for (const dx of [-0.11, 0.11]) {
        const rail = mesh(new CylinderGeometry(0.008, 0.008, len, 5), mat.rope);
        rail.position.set(dx, -len / 2, 0);
        ladder.add(rail);
        // The ropes are tied around the board's end.
        const tie = mesh(new TorusGeometry(0.022, 0.008, 5, 8), mat.rope);
        tie.rotation.y = Math.PI / 2;
        tie.position.set(dx, 0.02, 0);
        ladder.add(tie);
      }
      for (let y = 0.14; y < len; y += 0.2) {
        const rung = mesh(new CylinderGeometry(0.01, 0.01, 0.22, 5), mat.door);
        rung.rotation.z = Math.PI / 2;
        rung.position.set(0, -y, 0);
        ladder.add(rung);
        // Knots where the rungs are tied to the ropes.
        for (const dx of [-0.11, 0.11]) {
          const knot = mesh(new SphereGeometry(0.017, 6, 4), mat.rope);
          knot.scale.y = 1.4;
          knot.position.set(dx, -y, 0);
          ladder.add(knot);
        }
      }
      ladder.position.set(x, h + 0.01, HALF + out - 0.07);
      mergeStatic(ladder, new Set());
      s.add(ladder);
      this.swingers.push(ladder);
    }
  }

  /** Palm in a tub in a room corner. Indoors it stays its size (no mega-bush) and drops no leaves. */
  private cornerPalm(): Group {
    const g = new Group();
    const tub = mesh(new CylinderGeometry(0.12, 0.09, 0.17, 12), mat.planter);
    tub.position.y = 0.085;
    const soil = mesh(new CylinderGeometry(0.11, 0.11, 0.01, 12), mat.soil);
    soil.position.y = 0.165;
    const p = makePlant(subSeed(this.seed, this.index * 7 + 3), PALM);
    p.scale.setScalar(1.45);
    p.position.y = 0.17;
    p.userData.indoor = true;
    this.plants.push(p);
    g.add(tub, soil, p);
    g.position.set(0.5, 0.03, INNER - 0.45);
    return g;
  }

  /** Left on the ladder board: a tin bucket, a coil of rope or a watering can. */
  private boardThing(rng: () => number): Group {
    const g = new Group();
    const pick = Math.floor(rng() * 3);
    if (pick === 0) {
      const bucket = mesh(new CylinderGeometry(0.05, 0.04, 0.08, 10), mat.metal);
      bucket.position.y = 0.04;
      const handle = mesh(new TorusGeometry(0.045, 0.004, 4, 12, Math.PI), mat.metal);
      handle.position.y = 0.08;
      g.add(bucket, handle);
    } else if (pick === 1) {
      for (let i = 0; i < 3; i++) {
        const loop = mesh(new TorusGeometry(0.05 - i * 0.004, 0.01, 5, 14), mat.rope);
        loop.rotation.x = Math.PI / 2;
        loop.position.y = 0.01 + i * 0.016;
        g.add(loop);
      }
    } else {
      const can = mesh(new CylinderGeometry(0.04, 0.045, 0.08, 10), mat.radio);
      can.position.y = 0.04;
      const spout = mesh(new CylinderGeometry(0.006, 0.01, 0.1, 5), mat.radio);
      spout.position.set(0.06, 0.07, 0);
      spout.rotation.z = -0.9;
      g.add(can, spout);
    }
    g.rotation.y = rng() * Math.PI * 2;
    return g;
  }

  /** Ribbon: one strip of RIBBON_LINKS links, bent link by link on the CPU (`flutter`). */
  private ribbon(color: string): Group {
    let m = ribbonMats.get(color);
    if (!m) {
      m = new MeshStandardMaterial({ color, roughness: 0.8, side: DoubleSide });
      ribbonMats.set(color, m);
    }
    const root = new Group();
    root.add(new Mesh(new PlaneGeometry(0.022, RIBBON_LINK * RIBBON_LINKS, 1, RIBBON_LINKS), m));
    this.ribbons.push(root);
    return root;
  }

  /** Room furniture: `main` at the “balcony” stage, `second` at the “greenery” stage. */
  private furnish(
    room: string, part: 'main' | 'second' | 'third' | 'fourth', side: (k: number) => Group, wall: number, floor: Floor,
    place: SpotPlace, rng: () => number,
  ): void {
    const fabric = Math.floor(rng() * 4);
    // Place an item by wall `k` (facing the room), offset x along the wall and depth from it.
    /** Against wall `k`, facing into the room — or, `facingWall`, toward the wall (a chair at a desk). */
    const atWall = (obj: Group, k: number, x: number, depth: number, facingWall = false) => {
      obj.rotation.y = facingWall ? 0 : Math.PI;
      obj.position.set(x, 0.03, INNER - depth);
      side(k).add(obj);
    };
    const opposite = wall + 2;
    if (part === 'fourth') {
      // So rooms don't look bare: a picture on the wall opposite the main furniture, a floor lamp in the corner.
      if (room !== 'room.greenhouse') {
        const pic = picture(subSeed(this.seed, 300 + this.index));
        atWall(pic, opposite, 0.5, 0.01);
        pic.position.y = 0.95;
      }
      atWall(floorLamp(), wall, 0.85, 0.15);
      return;
    }
    if (part === 'third') {
      // Third item so the room isn't empty: armchair, corner palm, fireplace or bookcase.
      const options = ['armchair', 'palm', 'fireplace', 'bookshelf'].filter(
        o => !(room === 'room.library' && (o === 'bookshelf' || o === 'armchair')) &&
          !(room === 'room.fishing' && o === 'armchair') && !(room === 'room.greenhouse' && o === 'palm'),
      );
      const pickThird = options[Math.floor(rng() * options.length)]!;
      if (pickThird === 'armchair') atWall(armchair(fabric), opposite, -0.6, 0.3);
      else if (pickThird === 'fireplace') atWall(fireplace(), opposite, -0.6, 0.12);
      else if (pickThird === 'bookshelf') atWall(bookshelf(subSeed(this.seed, this.index + 90)), opposite, -0.6, 0.1);
      else side(opposite).add(this.cornerPalm());
      return;
    }
    switch (`${room}:${part}`) {
      case 'room.piano:main': atWall(piano(), wall, 0.4, 0.15); break;
      case 'room.piano:second': atWall(chair(fabric), wall, 0.4, 0.52, true); break;
      case 'room.living:main': atWall(sofa(fabric), wall, 0, 0.2); break;
      case 'room.living:second': atWall(tv(), opposite, 0, 0.12); break;
      case 'room.bedroom:main': atWall(bed(fabric), wall, 0.1, 0.5); break;
      case 'room.bedroom:second': atWall(nightstand(), wall, -0.45, 0.12); break;
      case 'room.kitchen:main': atWall(kitchen(), wall, -0.2, 0.13); break;
      case 'room.kitchen:second': {
        const t = table(fabric);
        t.position.set(0.1, 0.03, 0);
        side(wall).add(t);
        break;
      }
      case 'room.study:main': atWall(desk(), wall, 0, 0.17); break;
      case 'room.study:second': atWall(chair(fabric), wall, 0, 0.45, true); break;
      case 'room.library:main': {
        atWall(bookshelf(subSeed(this.seed, this.index)), wall, -0.45, 0.1);
        atWall(bookshelf(subSeed(this.seed, this.index + 50)), wall, 0.35, 0.1);
        break;
      }
      case 'room.library:second': atWall(armchair(fabric), opposite, 0.2, 0.3); break;
      // Plant room: one big palm in a corner and a chair to sit by it.
      case 'room.greenhouse:main': side(opposite).add(this.cornerPalm()); break;
      case 'room.greenhouse:second': atWall(armchair(fabric), wall, 0.3, 0.3); break;
      case 'room.fishing:main': {
        // Armchair — on the balcony, facing the water.
        const a = armchair(fabric);
        a.position.set(-0.35 + this.shift(floor.balconyAxis), 0.075, HALF + Math.min(0.24, place.depth / 2));
        side(floor.balconyAxis).add(a);
        break;
      }
      case 'room.fishing:second': {
        const x = -0.35 + this.shift(floor.balconyAxis);
        const z = HALF + place.depth - 0.02;
        const rod = fishingRod(-floorBottom(this.index) - 0.5, castReach(floor, floor.balconyAxis, x, z));
        rod.position.set(x, 0.5, z);
        side(floor.balconyAxis).add(rod);
        this.rods.push(rod);
        break;
      }
    }
  }

  /**
   * Terrace: a deep platform shifted toward one corner and wrapping around it onto the next side (an L),
   * solid floor-colored rails with a white edge, a green canopy over the far part, a lounger in the wing.
   */
  private terrace(s: Group, color: string, h: number): void {
    const d = TERRACE_D;
    const wing = TERRACE_WING;
    const x0 = -HALF + 0.15;
    const x1 = HALF + d;
    const wall = wallMat(color);
    const main = mesh(new BoxGeometry(x1 - x0, 0.08, d), mat.slab);
    main.position.set((x0 + x1) / 2, 0.04, HALF + d / 2);
    const wingDeck = mesh(new BoxGeometry(d, 0.08, wing), mat.slab);
    wingDeck.position.set(HALF + d / 2, 0.04, HALF - wing / 2);
    s.add(main, wingDeck);
    // At night: light from the glass door falls on the deck.
    const light = windowLight(BALCONY_W - 0.2, BALCONY_W + 0.3, d - 0.08);
    light.position.set(0, 0.082, HALF);
    // ...and up the inner face of the rail opposite the door, fading toward its top.
    const onRail = windowLight(BALCONY_W + 0.3, BALCONY_W + 0.1, 0.36);
    onRail.rotation.x = -Math.PI / 2;
    onRail.position.set(0, 0.085, HALF + d - 0.083);
    s.add(light, onRail);
    const t = 0.08;
    const rail = (cx: number, cz: number, lx: number, lz: number) => {
      const r = mesh(new BoxGeometry(lx, 0.38, lz), wall);
      r.position.set(cx, 0.27, cz);
      const c = mesh(new BoxGeometry(lx + 0.03, 0.03, lz + 0.03), mat.sill);
      c.position.set(cx, 0.475, cz);
      s.add(r, c);
    };
    rail((x0 + x1) / 2, HALF + d - t / 2, x1 - x0, t);
    rail(x0 + t / 2, HALF + d / 2, t, d);
    rail(x1 - t / 2, HALF + (d - wing) / 2, t, d + wing);
    rail(HALF + d / 2, HALF - wing + t / 2, d, t);
    // Canopy over the far part: slab on two posts, green on top like down below.
    const roofW = 1.25;
    const roofX = x0 + roofW / 2;
    const roof = mesh(new BoxGeometry(roofW, 0.06, d + 0.05), mat.slab);
    roof.position.set(roofX, h - 0.05, HALF + d / 2);
    const soil = mesh(new BoxGeometry(roofW - 0.06, 0.03, d - 0.01), mat.soil);
    soil.position.set(roofX, h - 0.005, HALF + d / 2);
    const grass = grassPatch(roofW - 0.1, d - 0.06, 600, subSeed(this.seed, 800 + this.index));
    grass.position.set(roofX, h + 0.01, HALF + d / 2);
    s.add(roof, soil, grass);
    for (const x of [roofX - roofW / 2 + 0.06, roofX + roofW / 2 - 0.06]) {
      const post = mesh(new BoxGeometry(0.06, h - 0.55, 0.06), wall);
      post.position.set(x, 0.49 + (h - 0.55) / 2, HALF + d - 0.04);
      s.add(post);
    }
    // Lounger in the wing, along the next side.
    const lounger = sunLounger();
    lounger.position.set(HALF + d / 2, 0.075, HALF - wing / 2 + 0.05);
    s.add(lounger);
  }

  /**
   * "Window" floor: no sill box — a row of ring holders on wall arms under the window. The middle ones wait for
   * the player's flower pots; the two at the window sides hold pots with trailing greenery.
   */
  private windowPots(s: Group, place: SpotPlace): void {
    const sides = [-HALF + 0.16, HALF - 0.16];
    for (const x of [...place.potX, ...sides]) {
      const arm = mesh(new BoxGeometry(0.015, 0.015, place.potZ - HALF), mat.metal);
      arm.position.set(x, place.y - 0.01, (HALF + place.potZ) / 2);
      const ring = mesh(new TorusGeometry(0.055, 0.007, 4, 14), mat.metal);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, place.y - 0.005, place.potZ);
      s.add(arm, ring);
    }
    for (const x of sides) {
      const pot = mesh(new CylinderGeometry(0.055, 0.04, 0.08, 10), mat.planter);
      pot.position.set(x, place.y + 0.03, place.potZ);
      s.add(pot);
      const plantSeed = subSeed(this.seed, this.index * 100 + Math.round(x * 10) + 50);
      const trail = makePlant(plantSeed, TRAILING);
      trail.position.set(x, place.y + 0.07, place.potZ);
      this.plants.push(trail);
      s.add(trail);
    }
  }

  /** Entrance: canopy on posts and steps in front of the door. */
  private entrance(s: Group): void {
    const x = -0.55;
    const canopy = mesh(new BoxGeometry(0.95, 0.06, 0.5), mat.slab);
    canopy.position.set(x, 1.55, HALF + 0.25);
    s.add(canopy);
    for (const dx of [-0.42, 0.42]) {
      const post = mesh(new CylinderGeometry(0.02, 0.02, 1.52, 6), mat.metal);
      post.position.set(x + dx, 0.78, HALF + 0.45);
      s.add(post);
    }
    for (let i = 0; i < 2; i++) {
      const step = mesh(new BoxGeometry(0.8, 0.05, 0.22 - i * 0.1), mat.step);
      step.position.set(x, 0.025 + i * 0.05, HALF + 0.11 - i * 0.05);
      s.add(step);
    }
  }

  /** Invisible flower spot target + highlight ring (visible in “place flower” mode). */
  private spotTarget(s: Group, k: number): void {
    const place = spotPlace(this.kind, this.h);
    const target = new Mesh(new BoxGeometry(place.width, 0.8, place.depth + 0.15), mat.pick);
    target.position.set(this.shift(k), place.y + 0.3, HALF + place.depth / 2);
    target.userData = { floor: this.index, side: k };
    const mark = new Mesh(geo.spot, mat.spot);
    mark.rotation.x = -Math.PI / 2;
    mark.position.set((place.potX[1] ?? 0) + this.shift(k), place.y + 0.06, place.potZ);
    mark.visible = false;
    s.add(target, mark);
    this.spots.push(target);
    this.spotMarks.set(k, mark);
  }
}

/**
 * Clothesline over a balcony at head height: two thin posts rising from the side rails (clear of the door and
 * window glass), a line between them and laundry — a striped T-shirt and a pair of socks.
 */
function clothesline(x0: number, rng: () => number): Group {
  const g = new Group();
  const z = HALF + BALCONY_D * 0.6;
  const top = 1.2;
  const span = BALCONY_W - 0.03;
  for (const x of [-span / 2, span / 2]) {
    const post = mesh(new CylinderGeometry(0.008, 0.008, top - 0.42 + 0.02, 4), mat.metal);
    post.position.set(x0 + x, (top + 0.42) / 2, z);
    g.add(post);
  }
  const line = mesh(new CylinderGeometry(0.003, 0.003, span, 3), mat.frame);
  line.rotation.z = Math.PI / 2;
  line.position.set(x0, top, z);
  g.add(line);
  const shirtX = x0 + (rng() - 0.5) * 0.3 - 0.15;
  const shirt = new Mesh(laundry.shirt, laundryMat('shirt', Math.floor(rng() * SHIRT_STRIPES.length)));
  shirt.position.set(shirtX, top, z);
  shirt.castShadow = true;
  const sockMat = laundryMat('sock', Math.floor(rng() * SOCK_COLORS.length));
  g.add(shirt);
  for (let i = 0; i < 2; i++) {
    const sock = new Mesh(laundry.sock, sockMat);
    sock.position.set(shirtX + 0.24 + i * 0.09, top, z);
    sock.rotation.z = (rng() - 0.5) * 0.15;
    g.add(sock);
  }
  return g;
}

const SHIRT_STRIPES = [['#F4F1EA', '#3E6FA8'], ['#F4F1EA', '#D0533F'], ['#FBE7A1', '#4F8A5B'], ['#F4F1EA', '#2F3640']] as const;
const SOCK_COLORS = ['#E8B04B', '#D0533F', '#F4F1EA', '#6C8FBF'] as const;
const laundryMats = new Map<string, MeshStandardMaterial>();
function laundryMat(kind: 'shirt' | 'sock', i: number): MeshStandardMaterial {
  const key = `${kind}${i}`;
  let m = laundryMats.get(key);
  if (!m) {
    const [a, b] = SHIRT_STRIPES[i % SHIRT_STRIPES.length]!;
    m = kind === 'shirt'
      ? new MeshStandardMaterial({ map: stripeTexture(a, b, 9), roughness: 1, side: DoubleSide })
      : new MeshStandardMaterial({ color: SOCK_COLORS[i % SOCK_COLORS.length]!, roughness: 1, side: DoubleSide });
    laundryMats.set(key, m);
  }
  return m;
}

/** Laundry shapes, hanging from y = 0 (the line); UV spans the shape so stripes run across it. */
const laundry = (() => {
  const flat = (pts: [number, number][]) => {
    const shape = new Shape(pts.map(([x, y]) => new Vector2(x, y)));
    const g = new ShapeGeometry(shape);
    const pos = g.getAttribute('position');
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const uv: number[] = [];
    for (let i = 0; i < pos.count; i++) uv.push((pos.getX(i) - minX) / (maxX - minX), (pos.getY(i) - minY) / (maxY - minY));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    return g;
  };
  return {
    shirt: flat([
      [-0.05, 0], [-0.11, -0.02], [-0.135, -0.08], [-0.088, -0.095], [-0.082, -0.25], [0.082, -0.25],
      [0.088, -0.095], [0.135, -0.08], [0.11, -0.02], [0.05, 0], [0, -0.025],
    ]),
    sock: flat([[-0.018, 0], [0.018, 0], [0.018, -0.085], [0.05, -0.105], [0.05, -0.13], [-0.018, -0.13]]),
  };
})();

/**
 * How far out from a point (x, z) on side `k` of `floor` (side frame, facing +Z) the slab ends, plus a margin:
 * a fishing line cast that far lands in the water, not on the grass.
 */
function castReach(floor: Floor, k: number, x: number, z: number): number {
  const a = floor.turn + (k * Math.PI) / 2;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  // Side frame → world: rotate by the side and floor turn, then offset by the floor position.
  const px = floor.x + x * cos + z * sin;
  const pz = floor.z - x * sin + z * cos;
  const dx = sin;
  const dz = cos;
  const edge = PLINTH_SIZE / 2 + 0.35;
  let t = Infinity;
  if (Math.abs(dx) > 1e-3) t = Math.min(t, ((dx > 0 ? edge : -edge) - px) / dx);
  if (Math.abs(dz) > 1e-3) t = Math.min(t, ((dz > 0 ? edge : -edge) - pz) / dz);
  return Math.max(0, t);
}

/** Ribbon: links sway in a wave, deflecting outward from the wall. */
export function flutter(root: Group, time: number, phase: number): void {
  const strip = root.children[0] as Mesh | undefined;
  if (!strip) return;
  const pos = strip.geometry.getAttribute('position') as Float32BufferAttribute;
  // Each link deflects more than the previous one: accumulate rotations down the chain.
  ribbonQ.identity();
  ribbonP.set(0, 0, 0);
  for (let i = 0; i <= RIBBON_LINKS; i++) {
    ribbonSide.set(0.011, 0, 0).applyQuaternion(ribbonQ);
    pos.setXYZ(i * 2, ribbonP.x - ribbonSide.x, ribbonP.y - ribbonSide.y, ribbonP.z - ribbonSide.z);
    pos.setXYZ(i * 2 + 1, ribbonP.x + ribbonSide.x, ribbonP.y + ribbonSide.y, ribbonP.z + ribbonSide.z);
    if (i === RIBBON_LINKS) break;
    ribbonE.set(-0.35 - 0.25 * Math.sin(time * 9 + phase - i * 0.9), 0, 0.25 * Math.sin(time * 5 + phase - i * 0.7));
    ribbonQ.multiply(ribbonStep.setFromEuler(ribbonE));
    ribbonP.add(ribbonSide.set(0, -RIBBON_LINK, 0).applyQuaternion(ribbonQ));
  }
  pos.needsUpdate = true;
  strip.geometry.computeBoundingSphere();
}

const RIBBON_LINKS = 5;
const RIBBON_LINK = 0.045;
const ribbonMats = new Map<string, MeshStandardMaterial>();
const ribbonQ = new Quaternion();
const ribbonStep = new Quaternion();
const ribbonE = new Euler();
const ribbonP = new Vector3();
const ribbonSide = new Vector3();
