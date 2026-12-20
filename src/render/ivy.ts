import { Color, DoubleSide, InstancedMesh, MeshStandardMaterial, Object3D, Shape, ShapeGeometry } from 'three';
import { dirtIndex } from '@/core/care';
import { DIRT_COLS, DIRT_ROWS, FLOOR_SIZE as FS } from '@/core/config';
import { createRng, range, subSeed } from '@/core/rng';
import { windDriven } from './wind';

/**
 * Ivy on floor walls (CONCEPT 5): a solid carpet of leaves growing from the bottom up.
 * Each `Floor.dirt` cell is a scatter of leaves; a leaf appears once the cell's growth exceeds its threshold
 * (lower in the cell the threshold is lower, so the carpet "rises"). The denser the cell, the farther leaves sit from the wall,
 * giving the carpet volume. One InstancedMesh per floor; leaves sway in the wind.
 */
/** Leaves per cell: underlayer (small, dark, flush with the wall) and top layer. */
const UNDER_PER_CELL = 8;
const LEAVES_PER_CELL = 14;

/** Ivy leaf: three lobes, base at origin, size ~1. */
const leafGeometry = (() => {
  const s = new Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.35, 0.05, 0.6, 0.35, 0.42, 0.55);
  s.bezierCurveTo(0.35, 0.65, 0.18, 0.62, 0.12, 0.7);
  s.bezierCurveTo(0.1, 0.9, 0.02, 1, 0, 1);
  s.bezierCurveTo(-0.02, 1, -0.1, 0.9, -0.12, 0.7);
  s.bezierCurveTo(-0.18, 0.62, -0.35, 0.65, -0.42, 0.55);
  s.bezierCurveTo(-0.6, 0.35, -0.35, 0.05, 0, 0);
  return new ShapeGeometry(s, 1);
})();

const leafMat = windDriven(
  new MeshStandardMaterial({ side: DoubleSide, roughness: 0.7, color: '#ffffff' }),
  { strength: 0.012, fromY: false },
);

interface Leaf {
  /** Underlayer: a dark layer at the wall so the carpet isn't see-through. */
  under: boolean;
  cell: number;
  from: number;
  /** Position on the side's wall (x along, y up) and offset from the wall at full growth. */
  lx: number;
  ly: number;
  out: number;
  turn: number;
  roll: number;
  tilt: number;
  size: number;
}

export class IvyView {
  readonly group = new Object3D();
  private readonly mesh: InstancedMesh;
  private readonly leaves: Leaf[] = [];
  private readonly o = new Object3D();

  constructor(seed: number, height: number) {
    const rng = createRng(subSeed(seed, 7000));
    const color = new Color();
    for (let side = 0; side < 4; side++) {
      for (let row = 0; row < DIRT_ROWS; row++) {
        for (let col = 0; col < DIRT_COLS; col++) {
          for (let l = 0; l < UNDER_PER_CELL + LEAVES_PER_CELL; l++) {
            const under = l < UNDER_PER_CELL;
            const fy = rng();
            this.leaves.push({
              under,
              cell: dirtIndex(side, col, row),
              // Lower leaves of a cell come first; some randomness keeps the carpet edge ragged.
              from: Math.min(0.92, fy * 0.6 + rng() * 0.3),
              lx: -FS / 2 + ((col + rng()) / DIRT_COLS) * FS,
              ly: ((row + fy) / DIRT_ROWS) * height,
              out: under ? range(rng, 0.002, 0.012) : range(rng, 0.02, 0.1),
              turn: (side * Math.PI) / 2,
              roll: range(rng, -0.9, 0.9),
              tilt: under ? range(rng, -0.15, 0) : range(rng, -0.9, -0.2),
              size: under ? range(rng, 0.12, 0.17) : range(rng, 0.1, 0.17),
            });
          }
        }
      }
    }
    this.mesh = new InstancedMesh(leafGeometry, leafMat, this.leaves.length);
    // Shadows from thousands of leaves are costly and barely visible: receive only.
    this.mesh.receiveShadow = true;
    for (let i = 0; i < this.leaves.length; i++) {
      const under = this.leaves[i]!.under;
      color.setHSL(range(rng, 0.24, 0.31), range(rng, 0.45, 0.65), under ? range(rng, 0.13, 0.2) : range(rng, 0.24, 0.4));
      this.mesh.setColorAt(i, color);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.group.add(this.mesh);
    this.update(new Array<number>(4 * DIRT_COLS * DIRT_ROWS).fill(0));
  }

  /** Rebuild from cell overgrowth (0..1). */
  update(cells: readonly number[]): void {
    // No ivy: don't draw at all.
    this.mesh.visible = cells.some(v => v > 0.01);
    if (!this.mesh.visible) return;
    const half = FS / 2;
    this.leaves.forEach((l, i) => {
      const v = cells[l.cell] ?? 0;
      // Underlayer appears slightly before the top layer.
      const k = Math.max(0, Math.min(1, (v - l.from + (l.under ? 0.08 : 0)) / 0.15));
      // Denser means farther from the wall (carpet volume).
      const z = half + 0.01 + l.out * v;
      const cos = Math.cos(l.turn);
      const sin = Math.sin(l.turn);
      this.o.position.set(l.lx * cos + z * sin, l.ly, -l.lx * sin + z * cos);
      this.o.rotation.set(0, l.turn, 0);
      this.o.rotateZ(l.roll);
      this.o.rotateX(l.tilt);
      this.o.scale.setScalar(Math.max(0.0001, l.size * k));
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.dispose();
  }
}
