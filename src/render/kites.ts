import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Line, LineBasicMaterial, Mesh, MeshStandardMaterial,
} from 'three';
import { FLOOR_SIZE } from '@/core/config';
import { createRng, pick, range } from '@/core/rng';

/**
 * Kites: 2–3 on strings from different floors, in different directions, below the birds.
 * A kite is a diamond with a bow tail, hovering and swaying; the string sags.
 */
const STRING_POINTS = 16;
const TAIL_BOWS = 5;

interface Kite {
  group: Group;
  tail: Group[];
  line: Line;
  /** Direction (angle around the house), string length, height above the anchor. */
  angle: number;
  reach: number;
  rise: number;
  phase: number;
  /** Floor (fraction of house height) it's flown from. */
  from: number;
}

export class Kites {
  readonly group = new Group();
  private readonly kites: Kite[] = [];
  private readonly lineMat = new LineBasicMaterial({ color: '#F4F1EA', transparent: true, opacity: 0.7 });

  constructor(seed: number) {
    const rng = createRng(seed);
    const count = 2 + (rng() < 0.5 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const color = pick(rng, ['#E86A6A', '#F2C14E', '#5FA8D3', '#7BC47F', '#C38BD9']);
      const sail = new MeshStandardMaterial({ color, roughness: 0.8, side: DoubleSide });
      const g = new Group();
      // Diamond: two pairs of triangles.
      const geo = new BufferGeometry();
      geo.setAttribute('position', new Float32BufferAttribute([
        0, 0.32, 0, -0.2, 0.05, 0, 0, -0.22, 0,
        0, 0.32, 0, 0, -0.22, 0, 0.2, 0.05, 0,
      ], 3));
      geo.computeVertexNormals();
      g.add(new Mesh(geo, sail));
      const tail: Group[] = [];
      let parent: Group = g;
      for (let b = 0; b < TAIL_BOWS; b++) {
        const seg = new Group();
        seg.position.y = b === 0 ? -0.22 : -0.12;
        const bow = new Mesh(new BufferGeometry().setAttribute('position', new Float32BufferAttribute([
          -0.04, 0.02, 0, 0.04, -0.02, 0, 0.04, 0.02, 0, -0.04, 0.02, 0, -0.04, -0.02, 0, 0.04, -0.02, 0,
        ], 3)), sail);
        bow.position.y = -0.06;
        seg.add(bow);
        parent.add(seg);
        parent = seg;
        tail.push(seg);
      }
      const line = new Line(
        new BufferGeometry().setAttribute('position', new Float32BufferAttribute(new Float32Array(STRING_POINTS * 3), 3)),
        this.lineMat,
      );
      line.frustumCulled = false;
      this.group.add(g, line);
      this.kites.push({
        group: g,
        tail,
        line,
        angle: (i / count) * Math.PI * 2 + range(rng, -0.5, 0.5),
        reach: range(rng, 3.5, 5.5),
        rise: range(rng, 1.5, 3),
        phase: rng() * Math.PI * 2,
        from: range(rng, 0.35, 0.85),
      });
    }
  }

  /** `towerHeight`: house height; `day`: visible by day; `wind`: strength (stronger = higher and jerkier). */
  update(time: number, towerHeight: number, day: number, wind: number): void {
    this.group.visible = day > 0.3;
    if (!this.group.visible) return;
    for (const k of this.kites) {
      const ax = Math.cos(k.angle);
      const az = Math.sin(k.angle);
      const anchor = { x: ax * (FLOOR_SIZE / 2 + 0.4), y: towerHeight * k.from, z: az * (FLOOR_SIZE / 2 + 0.4) };
      const sway = Math.sin(time * 0.7 + k.phase) * 0.5;
      const reach = k.reach + Math.sin(time * 0.3 + k.phase) * 0.3;
      const kx = anchor.x + ax * reach - az * sway;
      const kz = anchor.z + az * reach + ax * sway;
      const ky = anchor.y + k.rise * (0.7 + 0.3 * Math.min(1.5, wind)) + Math.sin(time * 1.1 + k.phase) * 0.25;
      k.group.position.set(kx, ky, kz);
      // Faces the house, tilted by the wind, swaying.
      k.group.lookAt(anchor.x, ky, anchor.z);
      k.group.rotateX(-0.5);
      k.group.rotateZ(Math.sin(time * 1.6 + k.phase) * 0.25);
      k.tail.forEach((seg, i) => {
        seg.rotation.z = Math.sin(time * 4 + k.phase - i * 0.8) * 0.35;
      });
      // String sags from the floor to the kite.
      const pos = k.line.geometry.getAttribute('position') as Float32BufferAttribute;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < STRING_POINTS; i++) {
        const t = i / (STRING_POINTS - 1);
        arr[i * 3] = anchor.x + (kx - anchor.x) * t;
        arr[i * 3 + 1] = anchor.y + (ky - 0.2 - anchor.y) * t - Math.sin(Math.PI * t) * 0.5;
        arr[i * 3 + 2] = anchor.z + (kz - anchor.z) * t;
      }
      pos.needsUpdate = true;
    }
  }
}
