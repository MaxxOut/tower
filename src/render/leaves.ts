import {
  Color, DoubleSide, InstancedMesh, MeshStandardMaterial, Object3D, Shape, ShapeGeometry, Vector3,
} from 'three';
import { createRng, range } from '@/core/rng';

/**
 * Leaves the wind tears off plants (as in train_station): a leaf breaks off a random bush,
 * spins, flies downwind and descends; fades near the water. Stronger wind means more often.
 */
const COUNT = 40;
const LIFE = 6;
const WIND_DIR = new Vector3(1, 0, 0.45).normalize();

const leafGeo = (() => {
  const s = new Shape();
  s.moveTo(0, -0.5);
  s.quadraticCurveTo(0.45, -0.1, 0, 0.5);
  s.quadraticCurveTo(-0.45, -0.1, 0, -0.5);
  return new ShapeGeometry(s, 3);
})();

interface Flying {
  born: number;
  start: Vector3;
  spin: Vector3;
  phase: number;
  size: number;
}

export class FallingLeaves {
  readonly mesh: InstancedMesh;
  private readonly leaves: Flying[] = [];
  private readonly rng = createRng(73);
  private readonly o = new Object3D();
  private readonly tmp = new Vector3();
  private nextSpawn = 0;

  constructor() {
    this.mesh = new InstancedMesh(
      leafGeo,
      new MeshStandardMaterial({ side: DoubleSide, roughness: 0.8, color: '#ffffff' }),
      COUNT,
    );
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    const color = new Color();
    for (let i = 0; i < COUNT; i++) {
      this.leaves.push({ born: -100, start: new Vector3(), spin: new Vector3(), phase: 0, size: 0 });
      // Green, some yellowed.
      color.setHSL(range(this.rng, 0.12, 0.3), range(this.rng, 0.45, 0.7), range(this.rng, 0.32, 0.45));
      this.mesh.setColorAt(i, color);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(time: number, sources: readonly Object3D[], wind: number, day: number): void {
    if (sources.length > 0 && time > this.nextSpawn) {
      this.nextSpawn = time + range(this.rng, 0.6, 2.2) / Math.max(0.3, wind);
      const free = this.leaves.find(l => time - l.born > LIFE);
      const src = sources[Math.floor(this.rng() * sources.length)];
      if (free && src) {
        free.born = time;
        src.getWorldPosition(free.start);
        free.start.y += range(this.rng, 0.1, 0.3);
        free.spin.set(range(this.rng, 1, 4), range(this.rng, 1, 3), range(this.rng, 1, 4));
        free.phase = this.rng() * 6;
        free.size = range(this.rng, 0.05, 0.08);
      }
    }
    this.leaves.forEach((l, i) => {
      const age = time - l.born;
      if (age < 0 || age > LIFE || day < 0.1) {
        this.o.scale.setScalar(0.0001);
      } else {
        const k = age / LIFE;
        // Downwind and down, fluttering side to side.
        const drift = age * (0.6 + wind * 0.5);
        this.tmp.copy(l.start).addScaledVector(WIND_DIR, drift);
        this.tmp.x += Math.sin(age * 2.3 + l.phase) * 0.15;
        this.tmp.z += Math.cos(age * 1.7 + l.phase) * 0.15;
        this.tmp.y = Math.max(0.02, l.start.y - age * 0.45 + Math.sin(age * 3 + l.phase) * 0.05);
        this.o.position.copy(this.tmp);
        this.o.rotation.set(age * l.spin.x, age * l.spin.y, age * l.spin.z);
        // Fades in, then fades out at the end.
        const fade = Math.min(1, age * 4) * (1 - Math.max(0, k - 0.8) / 0.2);
        this.o.scale.setScalar(Math.max(0.0001, l.size * fade));
      }
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
