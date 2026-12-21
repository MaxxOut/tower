import {
  type BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh,
  MeshStandardMaterial, Object3D, Quaternion, Shape, ShapeGeometry, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRng, range } from '@/core/rng';
import { windDriven } from './wind';

/**
 * Plants based on the train_station trees: trunk → branches → twigs, ending in a crown of separate
 * leaves (not a ball). Leaves sway with the shared wind (wind.ts): the higher above the root, the stronger.
 * One generator for both the box bush and the slab sapling — different parameters.
 */
export interface PlantShape {
  /** Trunk/stem height up to the first fork. */
  height: number;
  /** How many stems from the root (bush — several, tree — one). */
  stems: number;
  /** Branches per level and branching levels. */
  branches: number;
  levels: number;
  /** Branch deviation from the parent, rad. */
  spread: number;
  /** Leaves per cluster at a branch tip, cluster size and leaf size. */
  leavesPerTip: number;
  clump: number;
  leaf: number;
  /** Trunk thickness at the root. */
  radius: number;
  bark: string;
  /** Foliage hue (HSL hue 0..1), saturation and lightness. */
  hue: number;
  sat?: number;
  light?: number;
  /** Palm: long leaves fanning from the top and drooping. */
  fronds?: boolean;
  /** Flowers at branch tips: how many per branch (0 — none). Hue by seed. */
  blossoms?: number;
}

export const BUSH: PlantShape = {
  height: 0.2, stems: 6, branches: 2, levels: 1, spread: 0.8,
  leavesPerTip: 18, clump: 0.15, leaf: 0.1, radius: 0.014, bark: '#5C6B3A', hue: 0.27,
};

/** Trailing greenery: stems hang down over the box edge. */
export const TRAILING: PlantShape = {
  height: 0.28, stems: 5, branches: 2, levels: 1, spread: 2.4,
  leavesPerTip: 14, clump: 0.12, leaf: 0.085, radius: 0.01, bark: '#4E6B34', hue: 0.29,
};

export const BUSH_DARK: PlantShape = { ...BUSH, hue: 0.33, light: 0.24 };
/** Colored foliage (like coleus): burgundy-purple. */
export const BUSH_RED: PlantShape = { ...BUSH, hue: 0.93, sat: 0.55, light: 0.35 };
export const BUSH_FLOWERING: PlantShape = { ...BUSH, blossoms: 3 };
export const PALM: PlantShape = {
  height: 0.45, stems: 1, branches: 0, levels: 0, spread: 0,
  leavesPerTip: 18, clump: 0.02, leaf: 0.11, radius: 0.025, bark: '#8B7355', hue: 0.28, fronds: true,
};
/** Variants for balcony boxes: chosen by seed. */
export const BALCONY_PLANTS = [BUSH, BUSH_DARK, BUSH_RED, BUSH_FLOWERING, PALM, BUSH_FLOWERING];


/** Leaf: pointed oval, base at the origin. */
const leafGeo = (() => {
  const s = new Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.5, 0.35, 0, 1);
  s.quadraticCurveTo(-0.5, 0.35, 0, 0);
  return new ShapeGeometry(s, 3);
})();

/** Palm frond: a long narrow leaf bent along its length, so it arcs out and hangs down. */
const frondGeo = (() => {
  const s = new Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.42, 0.3, 0, 1);
  s.quadraticCurveTo(-0.42, 0.3, 0, 0);
  const g = new ShapeGeometry(s, 8);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i);
    // Bend out of the leaf plane (toward +Z, which the frond's tilt turns outward and down).
    pos.setXYZ(i, pos.getX(i), t - 0.25 * t * t * t, 0.55 * t * t);
  }
  g.computeVertexNormals();
  return g;
})();

const leafMat = windDriven(
  new MeshStandardMaterial({ side: DoubleSide, roughness: 0.8, color: '#ffffff' }),
  { strength: 0.06, fromY: true },
);

const barkMats = new Map<string, MeshStandardMaterial>();
function barkMat(color: string): MeshStandardMaterial {
  let m = barkMats.get(color);
  if (!m) {
    m = new MeshStandardMaterial({ color, roughness: 1 });
    barkMats.set(color, m);
  }
  return m;
}

const UP = new Vector3(0, 1, 0);

/** Plant with its root at the origin. Same seed — same plant. */
export function makePlant(seed: number, shape: PlantShape): Group {
  const rng = createRng(seed);
  const parts: BufferGeometry[] = [];
  const tips: Vector3[] = [];

  const branch = (from: Vector3, dir: Vector3, length: number, radius: number, level: number) => {
    const to = from.clone().addScaledVector(dir, length);
    const g = new CylinderGeometry(radius * 0.7, radius, length, 5);
    g.translate(0, length / 2, 0);
    g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, dir));
    g.translate(from.x, from.y, from.z);
    parts.push(g);
    if (level >= shape.levels) {
      tips.push(to);
      return;
    }
    for (let i = 0; i < shape.branches; i++) {
      const a = (i / shape.branches) * Math.PI * 2 + rng() * 1.2;
      const tilt = shape.spread * range(rng, 0.7, 1.2);
      const child = new Vector3(Math.sin(tilt) * Math.cos(a), Math.cos(tilt), Math.sin(tilt) * Math.sin(a));
      child.lerp(dir, 0.3).normalize();
      const start = from.clone().addScaledVector(dir, length * range(rng, 0.6, 1));
      branch(start, child, length * range(rng, 0.5, 0.7), radius * 0.6, level + 1);
    }
    if (rng() < 0.6) tips.push(to);
  };

  for (let s = 0; s < shape.stems; s++) {
    const a = rng() * Math.PI * 2;
    const tilt = shape.stems > 1 ? range(rng, 0.15, 0.5) : range(rng, 0, 0.08);
    const dir = new Vector3(Math.sin(tilt) * Math.cos(a), Math.cos(tilt), Math.sin(tilt) * Math.sin(a));
    branch(new Vector3(), dir, shape.height * range(rng, 0.85, 1.15), shape.radius, 0);
  }

  const group = new Group();
  const wood = new Mesh(mergeGeometries(parts)!, barkMat(shape.bark));
  wood.castShadow = true;
  group.add(wood);

  // Crown: leaves around branch tips, pointing outward and up.
  const count = tips.length * shape.leavesPerTip;
  const leaves = new InstancedMesh(shape.fronds ? frondGeo : leafGeo, leafMat, count);
  leaves.castShadow = true;
  leaves.receiveShadow = true;
  const o = new Object3D();
  const m = new Matrix4();
  const color = new Color();
  let i = 0;
  for (const tip of tips) {
    for (let j = 0; j < shape.leavesPerTip; j++) {
      const off = new Vector3(rng() - 0.5, (rng() - 0.3) * 0.8, rng() - 0.5).normalize().multiplyScalar(
        shape.clump * Math.sqrt(rng()),
      );
      o.position.copy(tip).add(off);
      if (shape.fronds) {
        // Palm: fronds fan out from the top, rising a little and arcing down (the bend is in the geometry).
        o.position.copy(tip);
        o.rotation.set(0, (j / shape.leavesPerTip) * Math.PI * 2 + rng() * 0.3, 0);
        o.rotateX(j % 3 === 0 ? range(rng, 0.25, 0.6) : range(rng, 0.6, 1.1));
        const len = shape.leaf * range(rng, 3.4, 4.4);
        o.scale.set(shape.leaf * 1.1, len, len);
      } else {
        o.lookAt(o.position.clone().add(off).add(new Vector3(0, 0.4, 0)));
        o.rotateX(Math.PI / 2 + range(rng, -0.4, 0.4));
        o.rotateY(rng() * Math.PI);
        o.scale.setScalar(shape.leaf * range(rng, 0.7, 1.2));
      }
      o.updateMatrix();
      m.copy(o.matrix);
      leaves.setMatrixAt(i, m);
      const light = shape.light ?? 0.35;
      color.setHSL(
        (shape.hue + range(rng, -0.03, 0.04) + 1) % 1,
        (shape.sat ?? 0.5) + range(rng, -0.1, 0.1),
        light + range(rng, -0.07, 0.07),
      );
      leaves.setColorAt(i, color);
      i++;
    }
  }
  leaves.computeBoundingSphere();
  group.add(leaves);

  // Flowers at branch tips.
  if (shape.blossoms) {
    const hue = rng();
    const bloom = new MeshStandardMaterial({ color: new Color().setHSL(hue, 0.7, 0.65), roughness: 0.6 });
    const center = new MeshStandardMaterial({ color: '#F2C94C', roughness: 0.6 });
    // All petals of a plant share one geometry, all centers another (optimization).
    const petals: BufferGeometry[] = [];
    const centers: BufferGeometry[] = [];
    const m4 = new Matrix4();
    for (const tip of tips) {
      for (let b = 0; b < shape.blossoms; b++) {
        const p = tip.clone().add(new Vector3(range(rng, -1, 1), range(rng, 0, 1), range(rng, -1, 1)).multiplyScalar(shape.clump));
        o.position.copy(p);
        o.rotation.set(range(rng, -0.4, 0.4), 0, range(rng, -0.4, 0.4));
        o.scale.set(1, 1, 1);
        o.updateMatrix();
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          const petal = new SphereGeometry(0.022, 5, 3).scale(1, 0.5, 1).translate(Math.cos(a) * 0.022, 0, Math.sin(a) * 0.022);
          petals.push(petal.applyMatrix4(m4.copy(o.matrix)));
        }
        centers.push(new SphereGeometry(0.014, 5, 3).applyMatrix4(m4.copy(o.matrix)));
      }
    }
    group.add(new Mesh(mergeGeometries(petals)!, bloom), new Mesh(mergeGeometries(centers)!, center));
  }
  group.userData.leafHue = shape.hue;
  group.userData.plant = true;
  return group;
}
