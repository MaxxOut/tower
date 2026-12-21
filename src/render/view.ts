import {
  ACESFilmicToneMapping, Color, DirectionalLight, FogExp2, HemisphereLight, type InstancedMesh, type Mesh, type Object3D, PCFShadowMap, Raycaster, Scene, Vector2,
  WebGLRenderer,
} from 'three';
import { FLOOR_SIZE, PLINTH_SIZE } from '@/core/config';
import type { Tuft } from '@/core/care';
import { nightness, sunHeight } from '@/core/time';
import { canAddRoof, type Floor, type TowerState } from '@/core/tower';
import { CameraRig, type Insets } from './camera';
import { BOTTOM_Y, WaterEnvironment } from './environment';
import { GrassView, setGrassPatches } from './grass';
import { setWindStrength, updateWind, windUniforms } from './wind';
import { SeaLife } from './sealife';
import { AmbientLife } from './ambient';
import { Kites } from './kites';
import { FallingLeaves } from './leaves';
import { type TowerHit, TowerView } from './tower';
import { type Weather, WeatherView } from './weather';

/** What the finger hit: floor outline, wall (u, v 0..1), flower spot, or slab (x, z in meters). */
export type Hit = TowerHit | { kind: 'ground'; x: number; z: number };

/** The app (main.ts) decides what to do with touches; the scene only maps screen to "what was hit". */
export interface SceneInput {
  tap(hit: Hit | null): void;
  /** Finger drags across the scene in care mode; `start` is the first touch. */
  care(hit: Hit | null, start: boolean): void;
}

/**
 * Cap on screen pixel density. Phones are fill-bound (measured: 15–18 FPS at ×2, 50 at ×1): ×1.5 looks nearly
 * the same on a phone screen with ~45% fewer pixels than ×2. The resolution setting scales on top of it.
 */
const MAX_PIXEL_RATIO = 1.5;

/** Sky colors (top/bottom) by sun height: the page background behind the transparent canvas. */
const SKY = [
  { h: -0.35, top: '#141B33', bottom: '#33405F' },
  { h: -0.05, top: '#3B3F6B', bottom: '#C98A7A' },
  { h: 0.08, top: '#8FB0D6', bottom: '#F2C9A6' },
  { h: 0.35, top: '#A9CBE6', bottom: '#F3EEE8' },
] as const;

export class View {
  readonly renderer: WebGLRenderer;
  readonly rig: CameraRig;
  private readonly scene = new Scene();
  private readonly sun = new DirectionalLight('#FFF1DC', 2.4);
  /**
   * Lighting as in train_station ("juicier"): ACES + boosted sun and sky, dark hemisphere "ground" color,
   * so shadows and object undersides are deeper and colors richer.
   */
  private readonly hemi = new HemisphereLight('#B8CCE4', '#2E2A22', 1.6);
  private readonly env = new WaterEnvironment();
  private readonly tower = new TowerView();
  private readonly grass = new GrassView();
  private grassSource: Tuft[] | null = null;
  private readonly sea = new SeaLife(BOTTOM_Y);
  private readonly weather = new WeatherView();
  private readonly ambient = new AmbientLife();
  private readonly kites = new Kites(17);
  private readonly fallingLeaves = new FallingLeaves();
  private towerHeight = 3;
  private fogAmount = 0;
  private shadowAt = -1;
  private readonly overcastSky = new Color('#B7BEC6');
  private time = 0;
  private readonly raycaster = new Raycaster();
  private readonly skyTop = new Color();
  private readonly skyBottom = new Color();
  private skyUpdatedAt = -1;
  private resolutionScale = 1;
  private insets: Insets = { top: 0, bottom: 0 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    input: SceneInput,
  ) {
    // MSAA only on low-density screens: at 2× and up edges are fine without it, and it costs a lot of fill.
    const antialias = devicePixelRatio < 1.5;
    this.renderer = new WebGLRenderer({ canvas, antialias, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.type = PCFShadowMap;
    // Shadows aren't recomputed every frame: the sun moves slowly (see draw).
    this.renderer.shadowMap.autoUpdate = false;

    this.rig = new CameraRig(canvas, {
      tap: (x, y) => input.tap(this.pick(x, y)),
      careStart: (x, y) => input.care(this.pick(x, y), true),
      careMove: (x, y) => input.care(this.pick(x, y), false),
    });

    this.sun.castShadow = true;
    // 512 is plenty for a soft PCF shadow of a small diorama, and 4× cheaper to render and sample than 1024.
    this.sun.shadow.mapSize.set(512, 512);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 3;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -8;
    sc.right = sc.top = 8;
    sc.near = 1;
    sc.far = 40;

    this.scene.add(
      this.hemi, this.sun, this.sun.target, this.env.group, this.tower.group, this.grass.group, this.sea.group,
      this.weather.rain, this.weather.ripples, this.ambient.group, this.kites.group, this.fallingLeaves.mesh,
    );
  }

  setQuality(resolutionScale: number, shadows: boolean, caustics: boolean, grass: boolean): void {
    this.resolutionScale = resolutionScale;
    this.env.caustics = caustics;
    this.grass.group.visible = grass;
    setGrassPatches(grass);
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      // Toggling shadows recompiles shaders.
      this.scene.traverse(o => {
        const m = (o as { material?: { needsUpdate: boolean } }).material;
        if (m) m.needsUpdate = true;
      });
    }
    this.resize(this.insets);
  }

  resize(insets: Insets): void {
    this.insets = insets;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, MAX_PIXEL_RATIO) * this.resolutionScale);
    this.renderer.setSize(w, h, false);
    this.rig.resize(w, h, insets);
  }

  syncTower(tower: TowerState, next: Floor | null, time: number): void {
    this.tower.sync(tower, next, time);
    this.env.setEntrance(tower.floors[0]?.balconySide ?? 0);
    this.syncCare(tower);
    const b = this.tower.bounds(tower.floors.length, next !== null || canAddRoof(tower), tower.roof);
    this.towerHeight = b.height;
    this.ambient.setSockAt(this.tower.sockAnchor(tower.roof));
    // Bottom ring through the slab corners: a low house must fit with its whole base.
    const start = this.tower.bounds(1, true, null).height;
    this.rig.fit(b.height, PLINTH_SIZE * 0.72, FLOOR_SIZE * 0.75, start);
  }

  /** Ivy, grass and pots: after care and periodically; cheap if nothing changed. */
  syncCare(tower: TowerState): void {
    if (tower.grass !== this.grassSource) {
      this.grassSource = tower.grass;
      this.grass.setTufts(tower.grass, tower.seed, tower.floors[0]?.balconySide ?? 0);
    }
    this.tower.syncCare(tower, this.time);
  }

  /** "Place a flower" mode: highlight free spots, taps target spots (null turns it off). */
  setPlacing(tower: TowerState | null): void {
    this.tower.setPlacing(tower);
  }

  setWeather(weather: Weather): void {
    this.weather.set(weather);
    // Bad weather means stronger wind.
    setWindStrength({ clear: 0.5, cloudy: 0.9, fog: 0.3, rain: 1.6, storm: 2.4 }[weather]);
  }

  setRoofPreview(kind: string | null): void {
    this.tower.setRoofPreview(kind);
  }

  set rotateMode(on: boolean) {
    this.rig.rotateMode = on;
  }

  resetView(): void {
    this.rig.reset();
  }

  /** Dev: visible meshes, triangles and shadow casters per top-level scene part (where draw calls go). */
  breakdown(): Record<string, { meshes: number; tris: number; casters: number }> {
    const out: Record<string, { meshes: number; tris: number; casters: number }> = {};
    const names = new Map<Object3D, string>([
      [this.env.group, 'environment'], [this.grass.group, 'grass'], [this.sea.group, 'sea'], [this.ambient.group, 'ambient'],
      [this.kites.group, 'kites'], [this.fallingLeaves.mesh, 'leaves'], [this.tower.group, 'tower'],
    ]);
    for (const top of this.scene.children) {
      const name = names.get(top) ?? top.type;
      top.traverseVisible(o => {
        const m = o as Mesh;
        if (!m.isMesh || !(m.material as { visible: boolean }).visible) return;
        const sub = top === this.tower.group && o.parent !== top ? `tower:${kindOf(o)}` : name;
        const e = (out[sub] ??= { meshes: 0, tris: 0, casters: 0 });
        const g = m.geometry;
        const count = (g.index?.count ?? g.attributes.position?.count ?? 0) / 3;
        const instances = (m as InstancedMesh).isInstancedMesh ? (m as InstancedMesh).count : 1;
        e.meshes++;
        e.tris += Math.round(count * instances);
        if (m.castShadow) e.casters++;
      });
    }
    return out;
  }

  private pick(x: number, y: number): Hit | null {
    this.raycaster.setFromCamera(new Vector2(x, y), this.rig.camera);
    const onTower = this.tower.pick(this.raycaster);
    if (this.tower.placing) return onTower?.hit ?? null;
    const ground = this.raycaster.intersectObject(this.env.ground, false)[0];
    if (ground && (!onTower || ground.distance < onTower.distance)) {
      return { kind: 'ground', x: ground.point.x, z: ground.point.z };
    }
    return onTower?.hit ?? null;
  }

  /** `time`: seconds since start (animations); `phase`: fraction of the game day. */
  draw(dt: number, time: number, phase: number): void {
    this.time = time;
    const night = nightness(phase);
    this.light(phase, night, time);
    this.env.update(time, night);
    this.tower.update(time, night);
    this.grass.update();
    updateWind(time, dt);
    this.sea.update(time);
    this.weather.update(time, dt);
    this.ambient.update(time, 1 - night, windUniforms.uWindStrength.value, this.towerHeight);
    this.kites.update(time, this.towerHeight, 1 - night, windUniforms.uWindStrength.value);
    this.fallingLeaves.update(time, this.tower.plants(), windUniforms.uWindStrength.value, 1 - night);
    this.rig.update(dt);
    if (time - this.shadowAt > 0.25) {
      this.shadowAt = time;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.render(this.scene, this.rig.camera);
  }

  private light(phase: number, night: number, time: number): void {
    const h = sunHeight(phase);
    // The sun moves in a circle; at night the same light is a dim blue "moon" on the other side.
    const az = phase * Math.PI * 2;
    const elev = night > 0.5 ? 0.6 : Math.max(0.12, h);
    const r = 20;
    const dir = night > 0.5 ? -1 : 1;
    this.sun.position.set(Math.cos(az) * r * dir, elev * r, Math.sin(az) * r * dir);
    this.sun.color.set(night > 0.5 ? '#9DB2E0' : h < 0.25 ? '#FFC48A' : '#FFF1DC');
    const overcast = this.weather.overcast;
    const fogK = this.weather.fog;
    this.fogAmount += (fogK - this.fogAmount) * 0.03;
    if (this.fogAmount > 0.01) {
      this.scene.fog ??= new FogExp2('#C9CED3', 0);
      (this.scene.fog as FogExp2).density = this.fogAmount * 0.07;
      (this.scene.fog as FogExp2).color.copy(this.skyBottom);
    } else this.scene.fog = null;
    const boost = { sun: 1.5, hemi: 1.6 };
    this.sun.intensity = (night > 0.5 ? 0.5 : (0.6 + 2 * Math.min(1, h * 2 + 0.2)) * boost.sun) * (1 - overcast * 0.75);
    this.hemi.intensity = (boost.hemi - night * 1.15) * (1 + overcast * 0.1);

    // Background is redrawn a couple of times per second: it's a CSS gradient, not the scene.
    if (time - this.skyUpdatedAt < 0.5) return;
    this.skyUpdatedAt = time;
    skyColors(h, this.skyTop, this.skyBottom);
    // Overcast makes the sky grayer (barely noticeable at night).
    const grey = Math.min(1, this.weather.overcast + this.fogAmount * 0.3) * (1 - night) * 0.8;
    this.skyTop.lerp(this.overcastSky, grey);
    this.skyBottom.lerp(this.overcastSky, grey * 0.8);
    const s = document.documentElement.style;
    s.setProperty('--sky-top', `#${this.skyTop.getHexString()}`);
    s.setProperty('--sky-bottom', `#${this.skyBottom.getHexString()}`);
  }
}

/** Dev: rough kind of a tower mesh for `breakdown`. */
function kindOf(o: Object3D): string {
  if ((o as InstancedMesh).isInstancedMesh) return 'instanced';
  for (let p: Object3D | null = o; p; p = p.parent) if (p.userData.plant) return 'plant';
  return 'static';
}

function skyColors(h: number, top: Color, bottom: Color): void {
  const first = SKY[0];
  const last = SKY[SKY.length - 1]!;
  if (h <= first.h) {
    top.set(first.top);
    bottom.set(first.bottom);
    return;
  }
  for (let i = 1; i < SKY.length; i++) {
    const a = SKY[i - 1]!;
    const b = SKY[i]!;
    if (h <= b.h) {
      const t = (h - a.h) / (b.h - a.h);
      top.set(a.top).lerp(new Color(b.top), t);
      bottom.set(a.bottom).lerp(new Color(b.bottom), t);
      return;
    }
  }
  top.set(last.top);
  bottom.set(last.bottom);
}
