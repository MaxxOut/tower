import {
  BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial,
  RingGeometry,
} from 'three';
import { PLINTH_SIZE } from '@/core/config';
import { createRng } from '@/core/rng';

/**
 * Weather is visual only for now (CONCEPT 8; weather logic is stage 4): clouds dim the sun,
 * fog adds haze, rain and downpour add slanted streaks, ripples on water and streams from roof corners.
 * No snow, since we have grass. In clear weather fish occasionally make ripples.
 */
export type Weather = 'clear' | 'cloudy' | 'fog' | 'rain' | 'storm';

const RADIUS = 10;
/** Height rain falls from: above the top of the frame even for a tall house. */
const TOP = 26;
const RAIN = 2800;
/** Roof streams: drops per stream. */
const DRIPS = 24;
const RINGS = 40;
const RING_LIFE = 1.4;

interface Ripple {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  born: number;
}

export class WeatherView {
  readonly rain: LineSegments;
  /** Ripples on the water. */
  readonly ripples = new Group();
  private readonly rainBase: Float32Array;
  private readonly rings: Ripple[] = [];
  private readonly rng = createRng(5);
  private weather: Weather = 'clear';
  /** Streams: where they flow from (roof corners) and to (ground). */
  readonly streams: LineSegments;
  private sources: { x: number; y: number; z: number }[] = [];
  private groundY = 0.6;
  /** Smooth rain strength transition 0..1. */
  private amount = 0;
  private nextCalm = 0;

  constructor() {
    this.rainBase = new Float32Array(RAIN * 3);
    for (let i = 0; i < RAIN; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * RADIUS;
      this.rainBase.set([Math.cos(a) * r, this.rng() * TOP, Math.sin(a) * r], i * 3);
    }
    const rainGeo = new BufferGeometry();
    rainGeo.setAttribute('position', new Float32BufferAttribute(new Float32Array(RAIN * 6), 3));
    this.rain = new LineSegments(
      rainGeo,
      new LineBasicMaterial({ color: '#CFE0EE', transparent: true, opacity: 0.45, depthWrite: false }),
    );
    this.rain.frustumCulled = false;
    this.rain.visible = false;

    const streamGeo = new BufferGeometry();
    streamGeo.setAttribute('position', new Float32BufferAttribute(new Float32Array(4 * DRIPS * 6), 3));
    this.streams = new LineSegments(
      streamGeo,
      new LineBasicMaterial({ color: '#DDEBF5', transparent: true, opacity: 0.7, depthWrite: false }),
    );
    this.streams.frustumCulled = false;
    this.streams.visible = false;

    const ringGeo = new RingGeometry(0.9, 1, 32).rotateX(-Math.PI / 2);
    for (let i = 0; i < RINGS; i++) {
      const mat = new MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0, depthWrite: false });
      const mesh = new Mesh(ringGeo, mat);
      mesh.position.y = 0.012;
      mesh.visible = false;
      this.ripples.add(mesh);
      this.rings.push({ mesh, mat, born: -10 });
    }
  }

  set(weather: Weather): void {
    this.weather = weather;
  }

  /** How overcast 0..1, for lighting and sky. */
  get overcast(): number {
    return { clear: 0, cloudy: 0.6, fog: 0.7, rain: 0.8, storm: 0.95 }[this.weather];
  }

  /** How foggy 0..1. */
  get fog(): number {
    return this.weather === 'fog' ? 1 : this.weather === 'storm' ? 0.35 : 0;
  }

  /** Where streams flow from (roof corners) and where the ground is. */
  setStreams(sources: { x: number; y: number; z: number }[], groundY: number): void {
    this.sources = sources.slice(0, 4);
    this.groundY = groundY;
  }

  update(time: number, dt: number): void {
    const raining = this.weather === 'rain' || this.weather === 'storm';
    const storm = this.weather === 'storm';
    this.amount += ((storm ? 1 : raining ? 0.5 : 0) - this.amount) * Math.min(1, dt * 1.5);

    this.rain.visible = this.amount > 0.01;
    if (this.rain.visible) {
      const pos = this.rain.geometry.getAttribute('position') as Float32BufferAttribute;
      const arr = pos.array as Float32Array;
      // Downpour uses all drops, faster and more slanted; rain uses half.
      const shown = Math.round(RAIN * Math.min(1, this.amount));
      const speed = 8 + this.amount * 6;
      const slant = 0.04 + this.amount * 0.12;
      for (let i = 0; i < RAIN; i++) {
        const x = this.rainBase[i * 3]!;
        const z = this.rainBase[i * 3 + 2]!;
        const y = i < shown ? ((((this.rainBase[i * 3 + 1]! - time * speed) % TOP) + TOP) % TOP) - 1 : -100;
        arr.set([x, y, z, x + slant, y + 0.35, z + slant * 0.5], i * 6);
      }
      pos.needsUpdate = true;
      (this.rain.material as LineBasicMaterial).opacity = 0.35 + 0.2 * this.amount;
    }

    // Streams from roof corners: streak drops run down to the ground.
    this.streams.visible = this.amount > 0.05 && this.sources.length > 0;
    if (this.streams.visible) {
      const pos = this.streams.geometry.getAttribute('position') as Float32BufferAttribute;
      const arr = pos.array as Float32Array;
      arr.fill(0);
      this.sources.forEach((src, s) => {
        const fall = src.y - this.groundY;
        for (let d = 0; d < DRIPS; d++) {
          const k = (time * (1.6 + this.amount) + d / DRIPS + s * 0.13) % 1;
          // Accelerates toward the ground, slightly deflected by wind.
          const y = src.y - fall * k * k;
          const off = k * 0.08;
          const o = (s * DRIPS + d) * 6;
          arr.set([src.x + off, y, src.z, src.x + off, y - 0.12 - k * 0.1, src.z], o);
        }
      });
      pos.needsUpdate = true;
      (this.streams.material as LineBasicMaterial).opacity = 0.75 * Math.min(1, this.amount * 2);
    }

    // Ripples: frequent in rain, occasional in clear weather (fish).
    const perSecond = 40 * this.amount;
    let spawn = Math.floor(perSecond * dt + this.rng());
    if (!raining && time > this.nextCalm) {
      spawn = 1;
      this.nextCalm = time + 2 + this.rng() * 4;
    }
    for (const r of this.rings) {
      if (spawn > 0 && time - r.born > RING_LIFE) {
        spawn--;
        r.born = time;
        // On the water, not on the slab.
        let x = 0;
        let z = 0;
        do {
          const a = this.rng() * Math.PI * 2;
          const d = PLINTH_SIZE / 2 + 0.3 + this.rng() * 6;
          x = Math.cos(a) * d;
          z = Math.sin(a) * d;
        } while (Math.max(Math.abs(x), Math.abs(z)) < PLINTH_SIZE / 2 + 0.2);
        r.mesh.position.x = x;
        r.mesh.position.z = z;
      }
      const k = (time - r.born) / RING_LIFE;
      r.mesh.visible = k >= 0 && k < 1;
      if (r.mesh.visible) {
        r.mesh.scale.setScalar(0.05 + k * (raining ? 0.35 : 0.6));
        r.mat.opacity = (1 - k) * 0.55;
      }
    }
  }
}
