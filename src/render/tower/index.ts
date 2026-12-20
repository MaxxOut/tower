/**
 * Building (CONCEPT 4): floors with openings and a room inside, balconies (two each, rotated 90° every other floor),
 * the ground floor has an entrance. Details appear by stage:
 *   0 — walls, openings boarded up; 1 — glass, chandelier, rug; 2 — balconies/entrance and main furniture;
 *   3 — greenery boxes and secondary furniture (fishing rod).
 * Flower pots are placed by the player (flower meter). Rendering only reads state.
 */
import {
  BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, type Object3D, type Raycaster,
} from 'three';
import { FLOOR_HEIGHT, FLOOR_SIZE as FS } from '@/core/config';
import { freeSpots } from '@/core/flowers';
import { canAddRoof, floorBottom, type Floor, type TowerState } from '@/core/tower';
import { flickerFires, setInteriorNight, swayCat, swayRod } from '../furniture';
import {
  type TowerHit, type WindowStyle, GROW_ANIM_S, DROP_ANIM_S, mat, type Anim, easeOutBack, easeOutBounce,
} from './shared';
import { FloorView, flutter } from './floor';
import { buildRoof } from './roof';

export type { TowerHit, WindowStyle } from './shared';

export class TowerView {
  readonly group = new Group();
  private readonly floors: FloorView[] = [];
  private readonly roof = new Group();
  private readonly ghost = new Group();
  private readonly ghostFill: Mesh;
  private readonly ghostMat: MeshStandardMaterial;
  private readonly ghostLines: LineBasicMaterial;
  private readonly anims: Anim[] = [];
  private free: { floor: number; side: number }[] | null = null;
  private seed = 0;
  private first = true;
  private style: WindowStyle = 'glass';
  private roofKind: string | null = null;
  private roofPreview: string | null = null;
  private windmill: Group | null = null;
  private plantsAt = -1;

  constructor() {
    this.windmill = buildRoof(this.roof, null, 0);
    this.group.add(this.roof);

    const ghostGeo = new BoxGeometry(FS, FLOOR_HEIGHT - 0.05, FS);
    this.ghostMat = new MeshStandardMaterial({
      color: '#C8643B', transparent: true, opacity: 0.18, depthWrite: false, emissive: '#C8643B', emissiveIntensity: 0.3,
    });
    this.ghostFill = new Mesh(ghostGeo, this.ghostMat);
    this.ghostFill.position.y = FLOOR_HEIGHT / 2;
    this.ghostLines = new LineBasicMaterial({ color: '#C8643B', transparent: true, opacity: 0.9 });
    const edges = new LineSegments(new EdgesGeometry(ghostGeo), this.ghostLines);
    edges.position.y = FLOOR_HEIGHT / 2;
    this.ghost.add(this.ghostFill, edges);
    this.ghost.visible = false;
    this.group.add(this.ghost);
  }

/** Roof preview in the picker (null — show the real one). */
  setRoofPreview(kind: string | null): void {
    this.roofPreview = kind;
  }

  /** Change window style — floors rebuild on the next sync (no animation). */
  setWindowStyle(style: WindowStyle): void {
    if (style === this.style) return;
    this.style = style;
    this.clear(this.seed);
  }

  /** Sync with state. `next` — next floor for the outline, or null. */
  sync(tower: TowerState, next: Floor | null, now: number): void {
    if (tower.seed !== this.seed || tower.floors.length < this.floors.length) this.clear(tower.seed);
    let roofDrops = false;
    tower.floors.forEach((floor, i) => {
      let view = this.floors[i];
      const isNew = !view;
      if (!view) {
        view = new FloorView(i, tower.seed, this.style);
        this.floors.push(view);
        this.group.add(view.group);
      }
      const added = view.sync(floor);
      const pots = view.syncPots(tower);
      if (this.first) return;
      if (isNew) {
        // The fall is measured from the floor's base height.
        view.group.userData.baseY = view.group.position.y;
        this.anims.push({ obj: view.group, start: now, kind: 'drop' });
        roofDrops = true;
      }
      // The new floor's shell drops as a whole; details and pots grow one by one.
      for (const part of [...added, ...pots]) {
        if (!isNew || part !== added[0]) this.anims.push({ obj: part, start: now, kind: 'grow' });
      }
    });
    this.first = false;

    const n = tower.floors.length;
    const top = tower.floors.at(-1);
    if (top) {
      this.roof.position.set(top.x, floorBottom(n), top.z);
      this.roof.rotation.y = top.turn;
      if (roofDrops) {
        // The roof rides down with the new floor instead of jumping into place early.
        this.roof.userData.baseY = this.roof.position.y;
        this.anims.push({ obj: this.roof, start: now, kind: 'drop' });
      }
    }

    const wantRoof = this.roofPreview ?? tower.roof;
    if (wantRoof !== this.roofKind) {
      this.roofKind = wantRoof;
      this.windmill = buildRoof(this.roof, wantRoof, this.seed);
    }
    // Outline — the next floor or (once all floors are built) the roof.
    const roofReady = canAddRoof(tower);
    this.ghost.visible = next !== null || (roofReady && !this.roofPreview);
    if (next) {
      this.ghost.position.set(next.x, floorBottom(n) + 0.22, next.z);
      this.ghost.rotation.y = next.turn;
    } else if (roofReady && top) {
      this.ghost.position.set(top.x, floorBottom(n) + 0.22, top.z);
      this.ghost.rotation.y = top.turn;
    }
  }

  /** “Place flower” mode: highlight free spots (null — turn off). */
  setPlacing(tower: TowerState | null): void {
    this.free = tower ? freeSpots(tower) : null;
  }

  get placing(): boolean {
    return this.free !== null;
  }

  update(time: number, night: number): void {
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i]!;
      const t = Math.min(1, (time - a.start) / (a.kind === 'drop' ? DROP_ANIM_S : GROW_ANIM_S));
      if (a.kind === 'grow') a.obj.scale.setScalar(Math.max(0.001, easeOutBack(t)));
      else a.obj.position.y = (a.obj.userData.baseY as number) + (1 - easeOutBounce(t)) * 3;
      if (t >= 1) this.anims.splice(i, 1);
    }
    const pulse = 0.5 + 0.5 * Math.sin(time * 3);
    this.ghostMat.opacity = 0.1 + 0.15 * pulse;
    this.ghostLines.opacity = 0.5 + 0.5 * pulse;
    this.ghostFill.position.y = FLOOR_HEIGHT / 2 + Math.sin(time * 1.5) * 0.04;
    for (const f of this.floors) f.showSpots(this.free, time);
    // Plant growth is slow; once per second is enough.
    if (time - this.plantsAt > 1 || this.plantsAt < 0) {
      this.plantsAt = time;
      const now = Date.now();
      for (const f of this.floors) f.growPlants(now);
    }
    // At night glass is almost transparent and warm — rooms are visible.
    mat.glass.opacity = 0.35 - night * 0.25;
    mat.glass.emissiveIntensity = night * 0.18;
    setInteriorNight(night, time);
    flickerFires(time);
    if (this.windmill) this.windmill.rotation.z = -time * 2.2;
    for (const f of this.floors) {
      for (const fan of f.fans) fan.rotation.z = -time * 6;
      f.cats.forEach((c, i) => swayCat(c, time, i * 2.1 + f.group.position.y));
      f.ribbons.forEach((r, i) => flutter(r, time, i * 1.7 + f.group.position.y));
      for (const l of f.swingers) l.rotation.x = Math.sin(time * 1.1 + f.group.position.y) * 0.035;
      for (const r of f.rods) swayRod(r, time);
    }
  }

  /** Where the ray hit: in flower mode a pot spot, otherwise the new floor outline or a wall. */
  pick(raycaster: Raycaster): { hit: TowerHit; distance: number } | null {
    const placing = this.placing;
    const targets: Object3D[] = placing ? this.floors.flatMap(f => f.spots) : this.floors.flatMap(f => f.walls);
    if (!placing && this.ghost.visible) targets.push(this.ghostFill);
    const first = raycaster.intersectObjects(targets, false)[0];
    if (!first) return null;
    if (first.object === this.ghostFill) return { hit: { kind: 'ghost' }, distance: first.distance };
    const { floor, side } = first.object.userData as { floor: number; side: number };
    if (placing) return { hit: { kind: 'spot', floor, side }, distance: first.distance };
    const uv = first.uv;
    if (!uv) return null;
    return { hit: { kind: 'wall', floor, side, u: uv.x, v: uv.y }, distance: first.distance };
  }

  /** Wall dirt and pots — from state (cheap if nothing changed). */
  syncCare(tower: TowerState, time: number): void {
    tower.floors.forEach((f, i) => {
      const view = this.floors[i];
      if (!view) return;
      view.updateDirt(f);
      for (const pot of view.syncPots(tower)) this.anims.push({ obj: pot, start: time, kind: 'grow' });
    });
  }

  /** All plants of the house — where wind tears leaves from. */
  plants(): Group[] {
    return this.floors.flatMap(f => [...f.plantList]);
  }

  /** Bounds for the camera: height above water and horizontal radius. */
  bounds(floors: number, withGhost: boolean, roof: string | null): { height: number; radius: number } {
    const roofH = roof === 'roof.windmill' ? 2.5 : roof === 'roof.pitched' ? 1.4 : roof ? 1.2 : 0.3;
    return { height: floorBottom(floors) + (withGhost ? FLOOR_HEIGHT : roofH), radius: FS * 1.6 };
  }

  private clear(seed: number): void {
    for (const f of this.floors) {
      this.group.remove(f.group);
      f.disposeDirt();
    }
    this.floors.length = 0;
    this.anims.length = 0;
    this.seed = seed;
    this.first = true;
  }
}
