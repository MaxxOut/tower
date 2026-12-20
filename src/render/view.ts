import {
  ACESFilmicToneMapping, Color, DirectionalLight, FogExp2, HemisphereLight, PCFShadowMap, Raycaster, Scene, Vector2,
  WebGLRenderer,
} from 'three';
import { FLOOR_SIZE, PLINTH_SIZE, PLINTH_TOP } from '@/core/config';
import type { Tuft } from '@/core/care';
import { nightness, sunHeight } from '@/core/time';
import { canAddRoof, type Floor, floorBottom, type TowerState } from '@/core/tower';
import { CameraRig, type Insets } from './camera';
import { BOTTOM_Y, WaterEnvironment } from './environment';
import { GrassView } from './grass';
import { setWindStrength, updateWind, windUniforms } from './wind';
import { SeaLife } from './sealife';
import { AmbientLife } from './ambient';
import { Kites } from './kites';
import { FallingLeaves } from './leaves';
import { type TowerHit, TowerView, type WindowStyle } from './tower';
import { type Weather, WeatherView } from './weather';

/** What the finger hit: floor outline, wall (u, v 0..1), flower spot, or slab (x, z in meters). */
export type Hit = TowerHit | { kind: 'ground'; x: number; z: number };

/** The app (main.ts) decides what to do with touches; the scene only maps screen to "what was hit". */
export interface SceneInput {
  tap(hit: Hit | null): void;
  /** Finger drags across the scene in care mode; `start` is the first touch. */
  care(hit: Hit | null, start: boolean): void;
}

/** Cap screen pixel ratio at 2: no visible difference, but heavy on the GPU. */
const MAX_PIXEL_RATIO = 2;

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
  private readonly ambient = new AmbientLife({ x: PLINTH_SIZE / 2 - 0.3, y: PLINTH_TOP + 0.06, z: PLINTH_SIZE / 2 - 0.3 });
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
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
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
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 3;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -8;
    sc.right = sc.top = 8;
    sc.near = 1;
    sc.far = 40;

    this.scene.add(
      this.hemi, this.sun, this.sun.target, this.env.group, this.tower.group, this.grass.mesh, this.sea.group,
      this.weather.rain, this.weather.ripples, this.weather.streams, this.ambient.group, this.kites.group, this.fallingLeaves.mesh,
    );
  }

  setQuality(resolutionScale: number, shadows: boolean, caustics: boolean): void {
    this.resolutionScale = resolutionScale;
    this.env.caustics = caustics;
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
    // Streams come from two roof corners (diagonally) down to the ground.
    const top = tower.floors.at(-1);
    if (top) {
      const y = floorBottom(tower.floors.length) + 0.1;
      const c = FLOOR_SIZE / 2 + 0.06;
      const corners = [[c, c], [-c, -c]].map(([lx, lz]) => {
        const cos = Math.cos(top.turn);
        const sin = Math.sin(top.turn);
        return { x: top.x + lx! * cos + lz! * sin, y, z: top.z - lx! * sin + lz! * cos };
      });
      this.weather.setStreams(corners, PLINTH_TOP + 0.08);
    }
    this.rig.fit(b.height, PLINTH_SIZE / 2, FLOOR_SIZE * 0.75);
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

  setWindowStyle(style: WindowStyle): void {
    this.tower.setWindowStyle(style);
  }

  /** Finger drags over the slab: grass flattens. */
  pressGrass(x: number, z: number): void {
    this.grass.pressAt(x, z, this.time);
  }

  set rotateMode(on: boolean) {
    this.rig.rotateMode = on;
  }

  resetView(): void {
    this.rig.reset();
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
    this.grass.update(time);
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
