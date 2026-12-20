import {
  type BufferGeometry, ConeGeometry, CylinderGeometry, Euler, ExtrudeGeometry, Group, Matrix4, Mesh,
  MeshStandardMaterial, Quaternion, Shape, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PLINTH_SIZE } from '@/core/config';
import { createRng, pick, range } from '@/core/rng';
import { addCaustics } from './caustics';
import { windDriven } from './wind';

/**
 * Underwater life (instead of boats): fish circle the slab; starfish and seaweed on the bottom.
 * Everything gets caustics and "water depth" so it reads as underwater.
 */
function waterMat(color: string, roughness = 0.6): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color, roughness, flatShading: true });
  addCaustics(m);
  return m;
}

interface Fish {
  group: Group;
  tail: Mesh;
  radius: number;
  speed: number;
  phase: number;
  depth: number;
}

export class SeaLife {
  readonly group = new Group();
  private readonly fish: Fish[] = [];

  constructor(bottomY: number) {
    const rng = createRng(21);
    const half = PLINTH_SIZE / 2;

    // Fish: body is a squashed sphere, tail is a cone.
    const body = new SphereGeometry(0.12, 10, 8);
    const tailGeo = new ConeGeometry(0.07, 0.12, 4);
    tailGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const m = waterMat(pick(rng, ['#F08A3C', '#F2C14E', '#5FA8D3', '#E8E1D5']), 0.4);
      const g = new Group();
      const b = new Mesh(body, m);
      b.scale.set(0.55, 0.75, 1.3);
      const tail = new Mesh(tailGeo, m);
      tail.position.z = -0.2;
      g.add(b, tail);
      g.scale.setScalar(range(rng, 0.7, 1.2));
      this.group.add(g);
      this.fish.push({
        group: g,
        tail,
        radius: range(rng, half + 0.8, half + 3.5),
        speed: range(rng, 0.15, 0.3) * (rng() < 0.5 ? 1 : -1),
        phase: rng() * Math.PI * 2,
        depth: range(rng, bottomY + 0.25, -0.35),
      });
    }

    // Starfish on the bottom.
    const star = new Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const r = i % 2 ? 0.07 : 0.2;
      if (i === 0) star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const starGeo = new ExtrudeGeometry(star, { depth: 0.03, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 });
    starGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const s = new Mesh(starGeo, waterMat(pick(rng, ['#E86A4A', '#F29E4C', '#D9576E'])));
      const a = rng() * Math.PI * 2;
      const r = range(rng, half + 0.5, half + 2.8);
      s.position.set(Math.cos(a) * r, bottomY + 0.02, Math.sin(a) * r);
      s.rotation.y = rng() * Math.PI;
      s.scale.setScalar(range(rng, 0.8, 1.3));
      this.group.add(s);
    }

    // Seaweed: all stalks share one geometry per color, swaying in the shader (like grass).
    const weedParts: BufferGeometry[][] = [[], [], []];
    const m4 = new Matrix4();
    const q = new Quaternion();
    const e = new Euler();
    for (let i = 0; i < 9; i++) {
      const a = rng() * Math.PI * 2;
      const r = range(rng, half + 0.3, half + 3.2);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const n = 3 + Math.floor(rng() * 3);
      for (let j = 0; j < n; j++) {
        const g = new CylinderGeometry(0.012, 0.03, 1, 5).translate(0, 0.5, 0);
        const h = range(rng, 0.35, 0.8);
        q.setFromEuler(e.set(range(rng, -0.15, 0.15), rng() * Math.PI, range(rng, -0.15, 0.15)));
        m4.compose(
          new Vector3(x + range(rng, -0.12, 0.12), 0, z + range(rng, -0.12, 0.12)), q, new Vector3(1, h, 1),
        );
        weedParts[Math.floor(rng() * 3)]!.push(g.applyMatrix4(m4));
      }
    }
    ['#4E8A4A', '#6FA05A', '#3F7A62'].forEach((c, k) => {
      if (weedParts[k]!.length === 0) return;
      const mat = windDriven(new MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true }), {
        strength: 0.12, fromY: true,
      });
      // Roots at mesh y = 0 (that's how the wind shader measures height); the mesh sits on the bottom.
      const weeds = new Mesh(mergeGeometries(weedParts[k]!)!, mat);
      weeds.position.y = bottomY;
      this.group.add(weeds);
    });
  }

  update(time: number): void {
    for (const f of this.fish) {
      const a = f.phase + time * f.speed;
      const r = f.radius + Math.sin(time * 0.3 + f.phase) * 0.4;
      f.group.position.set(Math.cos(a) * r, f.depth + Math.sin(time * 0.8 + f.phase) * 0.05, Math.sin(a) * r);
      // Nose points along the circle's tangent.
      const dir = Math.sign(f.speed);
      f.group.rotation.y = Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir);
      f.tail.rotation.y = Math.sin(time * 9 + f.phase) * 0.5;
    }
  }
}
