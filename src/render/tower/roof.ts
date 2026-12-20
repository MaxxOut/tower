/** House roof: a flat slab before choosing; then the style the player picked. */
import {
  BoxGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, PlaneGeometry, Shape, SphereGeometry, TubeGeometry, CatmullRomCurve3, Vector3,
} from 'three';
import { FLOOR_SIZE as FS } from '@/core/config';
import { createRng, subSeed } from '@/core/rng';
import { grassPatch } from '../grass';
import { chair } from '../furniture';
import { mat, geo, mesh } from './shared';

/**
 * Roof over the top floor. Before choosing — a flat slab; then a tall pitch with a gable window,
 * flat with a hammock, with an antenna or with a wind turbine (spins with the wind).
 */
export function buildRoof(roof: Group, kind: string | null, seed: number): Group | null {
  let windmill: Group | null = null;
  roof.clear();
  const base = mesh(geo.roof, mat.slab);
  base.position.y = 0.08;
  roof.add(base);
  const w = FS + 0.24;
  if (kind === 'roof.pitched') {
    const shape = new Shape();
    shape.moveTo(-w / 2, 0);
    shape.lineTo(w / 2, 0);
    shape.lineTo(0, 1.25);
    shape.closePath();
    const g = new ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
    g.translate(0, 0, -w / 2);
    const r = mesh(g, mat.tiles);
    r.position.y = 0.16;
    // Gable window: frame and glass, also glows at night.
    const frame = mesh(new BoxGeometry(0.42, 0.42, 0.04), mat.frame);
    frame.position.set(0, 0.16 + 0.42, w / 2 + 0.01);
    const glass = new Mesh(new PlaneGeometry(0.34, 0.34), mat.glass);
    glass.position.set(0, 0.16 + 0.42, w / 2 + 0.035);
    roof.add(r, frame, glass);
    return windmill;
  }
  // Flat — with a parapet.
  const top = mesh(geo.roofTop, mat.roofTop);
  top.position.y = 0.17;
  roof.add(top);
  if (!kind) return windmill;
  for (let k = 0; k < 4; k++) {
    const p = mesh(new BoxGeometry(w, 0.16, 0.06), mat.slab);
    p.position.set(0, 0.24, w / 2 - 0.03);
    const s = new Group();
    s.rotation.y = (k * Math.PI) / 2;
    s.add(p);
    roof.add(s);
  }
  // A flat roof isn't empty: lounger with umbrella, radio on the edge, or chair with newspaper (by house seed).
  roofProp(roof, subSeed(seed, 990), kind);
  if (kind === 'roof.garden') {
    const soil = mesh(new BoxGeometry(w - 0.2, 0.04, w - 0.2), mat.soil);
    soil.position.y = 0.21;
    const grass = grassPatch(w - 0.26, w - 0.26, 2600, subSeed(seed, 991));
    grass.position.y = 0.23;
    roof.add(soil, grass);
  }
  if (kind === 'roof.hammock') {
    for (const x of [-0.75, 0.75]) {
      const post = mesh(new CylinderGeometry(0.03, 0.03, 0.8, 6), mat.door);
      post.position.set(x, 0.58, 0);
      roof.add(post);
    }
    // Hammock — sagging fabric between posts.
    const pts: Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      pts.push(new Vector3(-0.72 + 1.44 * t, 0.85 - Math.sin(Math.PI * t) * 0.35, 0));
    }
    const cloth = mesh(new TubeGeometry(new CatmullRomCurve3(pts), 24, 0.08, 6), mat.hammock);
    cloth.scale.z = 2.2;
    roof.add(cloth);
  } else if (kind === 'roof.antenna') {
    const mast = mesh(new CylinderGeometry(0.02, 0.025, 1.1, 6), mat.metal);
    mast.position.set(0.5, 0.75, -0.4);
    roof.add(mast);
    for (const [y, len] of [[0.95, 0.5], [1.1, 0.38], [1.22, 0.26]] as const) {
      const bar = mesh(new BoxGeometry(len, 0.015, 0.015), mat.metal);
      bar.position.set(0.5, y, -0.4);
      roof.add(bar);
    }
    const dish = mesh(new SphereGeometry(0.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 3), mat.frame);
    dish.rotation.x = -1.1;
    dish.position.set(-0.5, 0.45, 0.4);
    roof.add(dish);
  } else if (kind === 'roof.windmill') {
    const pole = mesh(new CylinderGeometry(0.03, 0.05, 2.1, 8), mat.frame);
    pole.position.set(0, 1.25, 0);
    const hub = new Group();
    hub.position.set(0, 2.3, 0.07);
    for (let i = 0; i < 3; i++) {
      const blade = mesh(new BoxGeometry(0.08, 0.75, 0.015), mat.frame);
      blade.position.y = 0.38;
      const arm = new Group();
      arm.rotation.z = (i / 3) * Math.PI * 2;
      arm.add(blade);
      hub.add(arm);
    }
    const nose = mesh(new SphereGeometry(0.05, 8, 6), mat.metal);
    hub.add(nose);
    windmill = hub;
    roof.add(pole, hub);
  }
  return windmill;
}

/** Item on a flat roof. The “garden” always gets a lounger with umbrella. */
function roofProp(roof: Group, seed: number, kind: string): void {
  const rng = createRng(seed);
  const pick = kind === 'roof.garden' ? 0 : Math.floor(rng() * 3);
  const y = kind === 'roof.garden' ? 0.25 : 0.19;
  const g = new Group();
  if (pick === 0) {
    // Lounger under an umbrella.
    const seat = mesh(new BoxGeometry(0.3, 0.04, 0.55), mat.frame);
    seat.position.set(0, 0.14, 0);
    const back = mesh(new BoxGeometry(0.3, 0.04, 0.3), mat.frame);
    back.position.set(0, 0.26, -0.3);
    back.rotation.x = -0.9;
    const pole = mesh(new CylinderGeometry(0.012, 0.012, 1.0, 6), mat.metal);
    pole.position.set(0.28, 0.5, -0.1);
    const canopy = mesh(new ConeGeometry(0.45, 0.18, 8, 1, true), mat.umbrella);
    canopy.position.set(0.28, 1.0, -0.1);
    g.add(seat, back, pole, canopy);
    g.position.set(-0.35, y, 0.3);
    g.rotation.y = 0.6;
  } else if (pick === 1) {
    // Radio on the parapet edge.
    const radio = mesh(new BoxGeometry(0.24, 0.14, 0.08), mat.radio);
    const speaker = mesh(new CylinderGeometry(0.04, 0.04, 0.01, 12), mat.metal);
    speaker.rotation.x = Math.PI / 2;
    speaker.position.set(-0.05, 0, 0.045);
    const aerial = mesh(new CylinderGeometry(0.004, 0.004, 0.3, 4), mat.metal);
    aerial.position.set(0.08, 0.2, 0);
    aerial.rotation.z = -0.4;
    g.add(radio, speaker, aerial);
    g.position.set(0.5, 0.39, (FS + 0.24) / 2 - 0.03);
  } else {
    // Chair with a newspaper.
    const c = chair(Math.floor(rng() * 4));
    const paper = mesh(new BoxGeometry(0.2, 0.005, 0.15), mat.paper);
    paper.position.set(0, 0.26, 0.02);
    paper.rotation.y = 0.3;
    c.add(paper);
    c.position.set(0.3, 0, -0.2);
    c.rotation.y = -0.7;
    g.add(c);
    g.position.y = y;
  }
  roof.add(g);
}
