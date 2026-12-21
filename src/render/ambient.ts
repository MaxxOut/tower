import {
  BufferGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Line, LineBasicMaterial,
  Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry,
} from 'three';
import { stripeTexture } from './textures';
import { createRng, range } from '@/core/rng';

/** Wing plate: from root (x = 0) of length `len`, width `w0` at root, `w1` at tip; slightly curved. */
function wingGeometry(len: number, w0: number, w1: number): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([
    0, 0, w0 / 2, len, 0.01, w1 / 2, len, 0.01, -w1 / 2,
    0, 0, w0 / 2, len, 0.01, -w1 / 2, 0, 0, -w0 / 2,
  ], 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Life in the air (daytime): white wind-gust streaks and birds circling over the house.
 * Visual only; doesn't affect gameplay.
 */
const STREAKS = 10;
const STREAK_POINTS = 16;
const STREAK_LIFE = 3.2;
const WIND_DIR = { x: 1 / Math.hypot(1, 0.45), z: 0.45 / Math.hypot(1, 0.45) };

interface Streak {
  line: Line;
  mat: LineBasicMaterial;
  born: number;
  x: number;
  y: number;
  z: number;
  curl: number;
}

interface Bird {
  group: Group;
  wings: { inner: Group; outer: Group }[];
  radius: number;
  height: number;
  speed: number;
  phase: number;
}

/**
 * Windsock: a short pole on the roof corner with a striped open fabric cone. Turns with the wind,
 * nearly horizontal in strong wind, droops in light wind; the tip flutters.
 */
class WindSock {
  readonly group = new Group();
  private readonly sock = new Group();
  private readonly cone: Mesh;

  constructor() {
    const pole = new Mesh(new CylinderGeometry(0.015, 0.02, 1.1, 6), new MeshStandardMaterial({ color: '#D9D4CB' }));
    pole.position.y = 0.55;
    pole.castShadow = true;
    const ring = new Mesh(new TorusGeometry(0.06, 0.008, 6, 16), new MeshStandardMaterial({ color: '#3A3A3C' }));
    ring.rotation.y = Math.PI / 2;
    // Cone: open at both ends, wide at the pole, tapering to the tail (along +X).
    const geo = new CylinderGeometry(0.06, 0.03, 0.42, 14, 4, true);
    geo.rotateZ(-Math.PI / 2);
    geo.translate(0.21, 0, 0);
    this.cone = new Mesh(geo, new MeshStandardMaterial({
      map: stripeTexture('#E5533D', '#F5F2EA', 5), side: DoubleSide, roughness: 0.9,
    }));
    this.cone.castShadow = true;
    this.sock.add(ring, this.cone);
    this.sock.position.y = 1.07;
    this.group.add(pole, this.sock);
  }

  update(time: number, wind: number): void {
    // Downwind (world diagonal), with slight yaw.
    this.sock.rotation.y = -Math.atan2(WIND_DIR.z, WIND_DIR.x) + Math.sin(time * 0.9) * 0.15;
    // Stronger wind lifts it higher; weak wind lets it droop.
    const lift = Math.min(1, wind / 1.6);
    this.sock.rotation.z = -1.2 + lift * 1.1 + Math.sin(time * 6) * 0.04 * lift;
    // Tail flutters: "breathes" in thickness.
    const flap = 1 + Math.sin(time * 11) * 0.06 * lift;
    this.cone.scale.set(0.85 + 0.15 * lift, flap, flap);
  }
}

export class AmbientLife {
  readonly group = new Group();
  private readonly streaks: Streak[] = [];
  private readonly birds: Bird[] = [];
  private readonly rng = createRng(99);
  private readonly sock = new WindSock();

  constructor() {
    // Shorter than on the ground: it stands on the roof.
    this.sock.group.scale.setScalar(0.7);
    this.group.add(this.sock.group);
    for (let i = 0; i < STREAKS; i++) {
      const geo = new BufferGeometry();
      geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(STREAK_POINTS * 3), 3));
      // Light sky and light wind blend together, so streaks are slightly darker than the background.
      const mat = new LineBasicMaterial({ color: '#6F8AA3', transparent: true, opacity: 0, depthWrite: false });
      const line = new Line(geo, mat);
      line.frustumCulled = false;
      this.group.add(line);
      this.streaks.push({ line, mat, born: -i * (STREAK_LIFE / STREAKS), x: 0, y: 0, z: 0, curl: 0 });
    }

    const white = new MeshStandardMaterial({ color: '#F4F3EF', roughness: 0.7, side: DoubleSide });
    const grey = new MeshStandardMaterial({ color: '#8E949C', roughness: 0.7, side: DoubleSide });
    const beakMat = new MeshStandardMaterial({ color: '#E8A93A', roughness: 0.6 });
    const bodyGeo = new SphereGeometry(0.06, 10, 8);
    const headGeo = new SphereGeometry(0.035, 8, 6);
    const beakGeo = new ConeGeometry(0.012, 0.05, 5).rotateX(Math.PI / 2);
    // Wing is a tapering plate: inner part wider, outer part toward the tip.
    const innerGeo = wingGeometry(0.16, 0.08, 0.06);
    const outerGeo = wingGeometry(0.18, 0.06, 0.015);
    const tailGeo = wingGeometry(0.07, 0.05, 0.02).rotateY(Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const g = new Group();
      const body = new Mesh(bodyGeo, white);
      body.scale.set(0.75, 0.7, 1.7);
      const head = new Mesh(headGeo, white);
      head.position.set(0, 0.03, 0.11);
      const beak = new Mesh(beakGeo, beakMat);
      beak.position.set(0, 0.025, 0.155);
      const tail = new Mesh(tailGeo, white);
      tail.position.set(0, 0, -0.1);
      tail.rotation.x = Math.PI / 2;
      g.add(body, head, beak, tail);
      const wings: { inner: Group; outer: Group }[] = [];
      for (const sideSign of [1, -1]) {
        const inner = new Group();
        inner.scale.x = sideSign;
        inner.add(new Mesh(innerGeo, white));
        const outer = new Group();
        outer.position.x = 0.16;
        outer.add(new Mesh(outerGeo, grey));
        inner.add(outer);
        g.add(inner);
        wings.push({ inner, outer });
      }
      this.group.add(g);
      this.birds.push({
        group: g,
        wings,
        radius: range(this.rng, 4, 7),
        height: range(this.rng, 6, 10),
        speed: range(this.rng, 0.25, 0.4) * (i % 2 ? 1 : -1),
        phase: this.rng() * Math.PI * 2,
      });
    }
  }

  /** `day`: 0 at night … 1 by day; `wind`: wind strength (more = more frequent, brighter gusts). */
  /** Where the windsock stands (the roof corner, see TowerView.sockAnchor). */
  setSockAt(p: { x: number; y: number; z: number }): void {
    this.sock.group.position.set(p.x, p.y, p.z);
  }

  update(time: number, day: number, wind: number, towerHeight: number): void {
    this.sock.update(time, wind);
    for (const s of this.streaks) {
      let age = time - s.born;
      if (age > STREAK_LIFE || age < 0) {
        // New gust: from the windward side, at house height.
        s.born = time;
        age = 0;
        const side = range(this.rng, -4, 4);
        s.x = -WIND_DIR.x * 6 - WIND_DIR.z * side;
        s.z = -WIND_DIR.z * 6 + WIND_DIR.x * side;
        s.y = range(this.rng, 0.6, towerHeight + 1);
        s.curl = this.rng() < 0.5 ? range(this.rng, 0.15, 0.3) : 0;
      }
      const k = age / STREAK_LIFE;
      const travel = k * 12;
      const pos = s.line.geometry.getAttribute('position') as Float32BufferAttribute;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < STREAK_POINTS; i++) {
        const t = i / (STREAK_POINTS - 1);
        const along = travel - (1 - t) * 1.4;
        // Gentle wave, some with a curl at the end.
        const wave = Math.sin(along * 2.2 + s.born) * 0.06;
        const loop = s.curl * Math.max(0, t - 0.7) * 3.3;
        arr[i * 3] = s.x + WIND_DIR.x * along - WIND_DIR.z * (wave + Math.sin(loop * 6) * loop * 0.3);
        arr[i * 3 + 1] = s.y + Math.cos(loop * 6) * loop * 0.15 - loop * 0.15;
        arr[i * 3 + 2] = s.z + WIND_DIR.z * along + WIND_DIR.x * (wave + Math.sin(loop * 6) * loop * 0.3);
      }
      pos.needsUpdate = true;
      s.mat.opacity = Math.sin(Math.PI * k) * 0.45 * day * Math.min(1, 0.4 + wind * 0.6);
    }

    for (const b of this.birds) {
      const a = b.phase + time * b.speed;
      b.group.visible = day > 0.2;
      b.group.position.set(Math.cos(a) * b.radius, b.height + towerHeight * 0.3 + Math.sin(time + b.phase), Math.sin(a) * b.radius);
      b.group.rotation.y = Math.atan2(-Math.sin(a) * Math.sign(b.speed), Math.cos(a) * Math.sign(b.speed));
      // Wave-like flaps (tip lags), sometimes gliding with wings slightly raised.
      const gliding = Math.sin(time * 0.6 + b.phase) < -0.2;
      const amp = gliding ? 0.08 : 0.6;
      const t = time * 7 + b.phase;
      for (const w of b.wings) {
        w.inner.rotation.z = Math.sin(t) * amp + (gliding ? 0.12 : 0);
        w.outer.rotation.z = Math.sin(t - 0.9) * amp * 0.8;
      }
      b.group.rotation.z = Math.sin(time * 0.5 + b.phase) * 0.25;
    }
  }
}
