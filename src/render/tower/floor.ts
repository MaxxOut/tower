/** One floor: shell with openings, staged details, room, ivy, pots. */
import {
  BoxGeometry, type BufferGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, type Object3D, PlaneGeometry, TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLOOR_SIZE as FS } from '@/core/config';
import { createRng, subSeed } from '@/core/rng';
import { floorBottom, floorHeight, floorKind, stageOf, type Floor, type TowerState } from '@/core/tower';
import { grassPatch } from '../grass';
import { IvyView } from '../ivy';
import { mergeStatic } from '../merge';
import { stripeTexture } from '../textures';
import { BALCONY_PLANTS, makePlant, PALM, TRAILING } from '../plants';
import {
  armchair, bed, bookshelf, cat, chair, chandelier, curtainMats, fireplace, sheerMat, desk, fishingRod, flowerPot, kitchen, nightstand, piano, roomMat, rug, sofa, table, tv,
} from '../furniture';
import {
  type WindowStyle, WALL_OUT, WALL_IN, HALF, INNER, BALCONY_W, BALCONY_D, TERRACE_D, PLANT_MAX_SCALE, PLANT_FULL_DAYS, type SpotPlace, spotPlace, mat, geo, wallMat, mesh, RUG_STRIPES, RIBBON_COLORS,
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

  constructor(
    private readonly index: number,
    private readonly seed: number,
    private readonly style: WindowStyle,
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
    }
    return added;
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
      pot.position.set(place.potX[f.slot] ?? 0, place.y, place.potZ);
      side.add(pot);
      this.pots.add(side);
    }
    return grew ? [this.pots.children.at(-1)!] : [];
  }

  /** Things that move or change on their own — don't merge. */
  private dynamicParts(): Set<Object3D> {
    const keep = new Set<Object3D>([
      ...this.fans, ...this.ribbons, ...this.cats, ...this.rods, ...this.swingers, ...this.plants, ...this.walls,
      ...this.spots,
    ]);
    if (this.boards) keep.add(this.boards);
    if (this.ivy) keep.add(this.ivy.group);
    return keep;
  }

  /** Floor plants — sources of flying leaves. */
  get plantList(): readonly Group[] {
    return this.plants;
  }

  /** Plant scale by floor age: ×1 at once → ×PLANT_MAX_SCALE after PLANT_FULL_DAYS. */
  growPlants(nowMs: number): void {
    const days = Math.max(0, nowMs - this.placedAt) / 86_400_000;
    const s = 1 + (PLANT_MAX_SCALE - 1) * Math.min(1, days / PLANT_FULL_DAYS);
    for (const p of this.plants) if (p.scale.x !== s && !p.userData.animating) p.scale.setScalar(s);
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
    const open = (k: number) => openings(floor, this.index, k % 4, h, this.style);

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
          if (open(k).every(o => o.narrow)) this.wallDetail(s, h, subSeed(this.seed, 600 + this.index * 4 + k));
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
        else if (kind === 'floor.window') for (const k of spotSidesList) this.windowBox(side(k), place);
        else for (const k of spotSidesList) this.balcony(side(k));
        for (const k of spotSidesList) this.spotTarget(side(k), k % 4);
        // Main furniture — by the wall without a balcony, facing into the room.
        this.furnish(room, 'main', side, furnitureWall, floor, place, rng);
        // Cats: 1–2 per house, on floors by seed — on a balcony/terrace or on the room rug.
        const catRng = createRng(subSeed(this.seed, 900 + this.index));
        if (this.index > 0 && catRng() < 0.35) {
          const outside = kind !== 'floor.window' && catRng() < 0.6;
          const c = cat(Math.floor(catRng() * 4), catRng() < 0.5 ? 'sit' : 'lie');
          if (outside) {
            c.position.set(0.3, place.y, HALF + place.depth * 0.45);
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
          for (const x of xs) {
            const y = place.y;
            const z = kind === 'floor.entrance' ? HALF + 0.12 : HALF + place.depth - 0.12;
            const box = mesh(geo.planter, mat.planter);
            box.position.set(x, y + 0.06, z);
            const plantSeed = subSeed(this.seed, this.index * 100 + k * 10 + Math.round(x * 10));
            const bush = makePlant(plantSeed, BALCONY_PLANTS[plantSeed % BALCONY_PLANTS.length]!);
            bush.position.set(x, y + 0.12, z);
            this.plants.push(bush);
            // Hangs over the edge — toward the water, as in the reference.
            const trail = makePlant(subSeed(this.seed, this.index * 100 + k * 10 + 7), TRAILING);
            trail.position.set(x + 0.1, y + 0.1, z + 0.08);
            this.plants.push(trail);
            s.add(box, bush, trail);
          }
        }
        this.furnish(room, 'second', side, furnitureWall, floor, place, rng);
        this.furnish(room, 'third', side, furnitureWall, floor, place, rng);
        break;
      }
    }
    return g;
  }

  private balcony(s: Group): void {
    const rugRng = createRng(subSeed(this.seed, 1200 + this.index * 4 + s.rotation.y * 10));
    if (rugRng() < 0.45) {
      // Rug drying on the railing: long part outside, short part inside, fold on top.
      const pair = RUG_STRIPES[Math.floor(rugRng() * RUG_STRIPES.length)]!;
      const m = new MeshStandardMaterial({ map: stripeTexture(pair[0], pair[1], 7), roughness: 1, side: DoubleSide });
      const x = (rugRng() - 0.5) * 0.5;
      const outside = mesh(new BoxGeometry(0.42, 0.34, 0.01), m);
      outside.position.set(x, 0.27, HALF + BALCONY_D + 0.005);
      const inside = mesh(new BoxGeometry(0.42, 0.16, 0.01), m);
      inside.position.set(x, 0.36, HALF + BALCONY_D - 0.035);
      const fold = mesh(new BoxGeometry(0.42, 0.012, 0.05), m);
      fold.position.set(x, 0.44, HALF + BALCONY_D - 0.015);
      s.add(outside, inside, fold);
    }
    const slab = mesh(geo.balcony, mat.slab);
    slab.position.set(0, 0.04, HALF + BALCONY_D / 2);
    const rail = mesh(geo.rail, mat.metal);
    rail.position.set(0, 0.42, HALF + BALCONY_D - 0.015);
    s.add(slab, rail);
    for (const x of [-BALCONY_W / 2 + 0.015, BALCONY_W / 2 - 0.015]) {
      const r = mesh(geo.railSide, mat.metal);
      r.position.set(x, 0.42, HALF + BALCONY_D / 2);
      s.add(r);
    }
    for (let i = 0; i <= 10; i++) {
      const p = mesh(geo.post, mat.metal);
      p.position.set(-BALCONY_W / 2 + 0.02 + i * ((BALCONY_W - 0.04) / 10), 0.25, HALF + BALCONY_D - 0.015);
      s.add(p);
    }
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
      s.add(ring, fan);
      this.fans.push(fan);
    }
    if (kind === 4 || kind === 5) {
      // Ladder: thin metal or rope (sways).
      const rope = kind === 5;
      const ladder = new Group();
      const len = h * 0.85;
      const railMat = rope ? mat.rope : mat.metal;
      for (const dx of [-0.11, 0.11]) {
        const rail = mesh(new CylinderGeometry(rope ? 0.008 : 0.012, rope ? 0.008 : 0.012, len, 5), railMat);
        rail.position.set(dx, -len / 2, 0);
        ladder.add(rail);
      }
      for (let y = 0.12; y < len; y += 0.2) {
        const rung = mesh(new CylinderGeometry(0.01, 0.01, 0.22, 5), rope ? mat.door : mat.metal);
        rung.rotation.z = Math.PI / 2;
        rung.position.set(0, -y, 0);
        ladder.add(rung);
      }
      ladder.position.set(x, h - 0.04, HALF + (rope ? 0.04 : 0.06));
      s.add(ladder);
      if (rope) this.swingers.push(ladder);
    }
  }

  /** Ribbon: a chain of links — each deflects more than the previous one (`flutter`). */
  private ribbon(color: string): Group {
    const m = new MeshStandardMaterial({ color, roughness: 0.8, side: DoubleSide });
    const root = new Group();
    let parent = root;
    for (let i = 0; i < 5; i++) {
      const seg = new Group();
      seg.position.y = i === 0 ? 0 : -0.045;
      const piece = new Mesh(new PlaneGeometry(0.022, 0.05), m);
      piece.position.y = -0.022;
      seg.add(piece);
      parent.add(seg);
      parent = seg;
    }
    this.ribbons.push(root);
    return root;
  }

  /** Room furniture: `main` at the “balcony” stage, `second` at the “greenery” stage. */
  private furnish(
    room: string, part: 'main' | 'second' | 'third', side: (k: number) => Group, wall: number, floor: Floor,
    place: SpotPlace, rng: () => number,
  ): void {
    const fabric = Math.floor(rng() * 4);
    // Place an item by wall `k` (facing the room), offset x along the wall and depth from it.
    const atWall = (obj: Group, k: number, x: number, depth: number) => {
      obj.rotation.y = Math.PI;
      obj.position.set(x, 0.03, INNER - depth);
      side(k).add(obj);
    };
    const opposite = wall + 2;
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
      else {
        const p = makePlant(subSeed(this.seed, this.index * 7 + 3), PALM);
        p.scale.setScalar(1.8);
        p.position.set(0.78, 0.03, INNER - 0.22);
        side(opposite).add(p);
        this.plants.push(p);
      }
      return;
    }
    switch (`${room}:${part}`) {
      case 'room.piano:main': atWall(piano(), wall, 0.4, 0.15); break;
      case 'room.piano:second': atWall(chair(fabric), wall, 0.4, 0.55); break;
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
      case 'room.study:second': atWall(chair(fabric), wall, 0, 0.45); break;
      case 'room.library:main': {
        atWall(bookshelf(subSeed(this.seed, this.index)), wall, -0.45, 0.1);
        atWall(bookshelf(subSeed(this.seed, this.index + 50)), wall, 0.35, 0.1);
        break;
      }
      case 'room.library:second': atWall(armchair(fabric), opposite, 0.2, 0.3); break;
      case 'room.greenhouse:main':
      case 'room.greenhouse:second': {
        // Plant room: tubs in the corners.
        const n = part === 'main' ? 3 : 4;
        for (let i = 0; i < n; i++) {
          const ps = subSeed(this.seed, this.index * 31 + i + (part === 'main' ? 0 : 10));
          const p = makePlant(ps, BALCONY_PLANTS[ps % BALCONY_PLANTS.length]!);
          const a = (i / n) * Math.PI * 2 + (part === 'main' ? 0.4 : 1.2);
          p.position.set(Math.cos(a) * 0.6, 0.03, Math.sin(a) * 0.6);
          p.scale.setScalar(1.6);
          side(0).add(p);
        }
        break;
      }
      case 'room.fishing:main': {
        // Armchair — on the balcony, facing the water.
        const a = armchair(fabric);
        a.position.set(-0.35, 0.075, HALF + Math.min(0.24, place.depth / 2));
        side(floor.balconyAxis).add(a);
        break;
      }
      case 'room.fishing:second': {
        const rod = fishingRod(-floorBottom(this.index) - 0.5);
        rod.position.set(-0.35, 0.5, HALF + place.depth - 0.02);
        side(floor.balconyAxis).add(rod);
        this.rods.push(rod);
        break;
      }
    }
  }

  /** Terrace: deep full-side platform, floor-colored rails, partial canopy roof, lounger. */
  private terrace(s: Group, color: string, h: number): void {
    const w = FS + 0.1;
    const d = TERRACE_D;
    const wall = wallMat(color);
    const deck = mesh(new BoxGeometry(w, 0.08, d), mat.slab);
    deck.position.set(0, 0.04, HALF + d / 2);
    s.add(deck);
    // Rails — solid, floor-colored, with a white edge.
    const front = mesh(new BoxGeometry(w, 0.38, 0.08), wall);
    front.position.set(0, 0.27, HALF + d - 0.04);
    const cap = mesh(new BoxGeometry(w + 0.02, 0.03, 0.11), mat.sill);
    cap.position.set(0, 0.475, HALF + d - 0.04);
    s.add(front, cap);
    for (const x of [-w / 2 + 0.04, w / 2 - 0.04]) {
      const r = mesh(new BoxGeometry(0.08, 0.38, d), wall);
      r.position.set(x, 0.27, HALF + d / 2);
      const c = mesh(new BoxGeometry(0.11, 0.03, d), mat.sill);
      c.position.set(x, 0.475, HALF + d / 2);
      s.add(r, c);
    }
    // Canopy over half the terrace: slab on two posts.
    const roofW = w * 0.55;
    const roofX = -w / 2 + roofW / 2;
    const roof = mesh(new BoxGeometry(roofW, 0.06, d + 0.05), mat.slab);
    roof.position.set(roofX, h - 0.05, HALF + d / 2);
    // Green canopy roof: soil and grass, like down below.
    const soil = mesh(new BoxGeometry(roofW - 0.06, 0.03, d - 0.01), mat.soil);
    soil.position.set(roofX, h - 0.005, HALF + d / 2);
    const grass = grassPatch(roofW - 0.1, d - 0.06, 700, subSeed(this.seed, 800 + this.index));
    grass.position.set(roofX, h + 0.01, HALF + d / 2);
    s.add(roof, soil, grass);
    for (const x of [roofX - roofW / 2 + 0.06, roofX + roofW / 2 - 0.06]) {
      const post = mesh(new BoxGeometry(0.06, h - 0.55, 0.06), wall);
      post.position.set(x, 0.49 + (h - 0.55) / 2, HALF + d - 0.04);
      s.add(post);
    }
    // Lounger.
    const lounger = new Group();
    const seat = mesh(new BoxGeometry(0.3, 0.05, 0.55), mat.frame);
    seat.position.y = 0.16;
    const back = mesh(new BoxGeometry(0.3, 0.05, 0.3), mat.frame);
    back.position.set(0, 0.28, -0.3);
    back.rotation.x = -0.9;
    lounger.add(seat, back);
    lounger.rotation.y = Math.PI / 2;
    lounger.position.set(0.85, 0.075, HALF + 0.5);
    s.add(lounger);
  }

  /** Window box (“window” floor): greenery and flowers in it. */
  private windowBox(s: Group, place: SpotPlace): void {
    const box = mesh(new BoxGeometry(place.width, 0.12, 0.2), mat.planter);
    box.position.set(0, place.y - 0.06, HALF + 0.12);
    const bracket = mesh(new BoxGeometry(place.width * 0.8, 0.04, 0.16), mat.metal);
    bracket.position.set(0, place.y - 0.14, HALF + 0.09);
    s.add(box, bracket);
    for (const x of [-place.width / 2 + 0.12, place.width / 2 - 0.12]) {
      const plantSeed = subSeed(this.seed, this.index * 100 + Math.round(x * 10) + 50);
      const bush = makePlant(plantSeed, BALCONY_PLANTS[plantSeed % BALCONY_PLANTS.length]!);
      bush.position.set(x, place.y, HALF + 0.12);
      this.plants.push(bush);
      const trail = makePlant(subSeed(this.seed, this.index * 100 + Math.round(x * 10) + 51), TRAILING);
      trail.position.set(x * 0.6, place.y, HALF + 0.16);
      this.plants.push(trail);
      s.add(bush, trail);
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
    target.position.set(0, place.y + 0.3, HALF + place.depth / 2);
    target.userData = { floor: this.index, side: k };
    const mark = new Mesh(geo.spot, mat.spot);
    mark.rotation.x = -Math.PI / 2;
    mark.position.set(place.potX[1] ?? 0, place.y + 0.06, place.potZ);
    mark.visible = false;
    s.add(target, mark);
    this.spots.push(target);
    this.spotMarks.set(k, mark);
  }
}

/** Ribbon: links sway in a wave, deflecting outward from the wall. */
export function flutter(root: Group, time: number, phase: number): void {
  let seg: Object3D | undefined = root.children[0];
  let i = 0;
  while (seg) {
    seg.rotation.x = -0.35 - 0.25 * Math.sin(time * 9 + phase - i * 0.9);
    seg.rotation.z = 0.25 * Math.sin(time * 5 + phase - i * 0.7);
    seg = seg.children.find(c => c instanceof Group);
    i++;
  }
}
