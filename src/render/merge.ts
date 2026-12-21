import { BufferAttribute, type BufferGeometry, type Material, Matrix4, Mesh, type Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Merging static parts (optimization): all regular meshes inside `root` (except `keep` and their descendants,
 * InstancedMesh and lines) merge into one mesh per material. Hundreds of small floor details (railings, frames,
 * furniture, slats) become a few draw calls (and as many in the shadow pass).
 * Merging the same root again folds earlier results together too.
 */
export function mergeStatic(root: Object3D, keep: ReadonlySet<Object3D>, opts: { transparent?: boolean } = {}): void {
  root.updateMatrixWorld(true);
  const inv = new Matrix4().copy(root.matrixWorld).invert();
  const byMaterial = new Map<Material, { geos: BufferGeometry[]; cast: boolean; receive: boolean }>();
  const remove: Mesh[] = [];

  const visit = (o: Object3D) => {
    // `noMerge`: meshes relying on attributes merging drops (vertex colors).
    if (keep.has(o) || o.userData.noMerge) return;
    if (o instanceof Mesh && !(o as { isInstancedMesh?: boolean }).isInstancedMesh && !Array.isArray(o.material)) {
      const mat = o.material as Material;
      // Skip invisible (raycast) targets; transparent objects only on request (they have their own draw order,
      // fine to merge within one floor: same glass, panes barely overlap).
      if (mat.visible && (!mat.transparent || opts.transparent)) {
        const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        for (const name of Object.keys(g.attributes)) {
          if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
        }
        if (!g.attributes.uv) {
          g.setAttribute('uv', new BufferAttribute(new Float32Array(g.attributes.position!.count * 2), 2));
        }
        if (!g.attributes.normal) g.computeVertexNormals();
        g.applyMatrix4(new Matrix4().multiplyMatrices(inv, o.matrixWorld));
        let bucket = byMaterial.get(mat);
        if (!bucket) {
          bucket = { geos: [], cast: false, receive: false };
          byMaterial.set(mat, bucket);
        }
        bucket.geos.push(g);
        bucket.cast ||= o.castShadow;
        bucket.receive ||= o.receiveShadow;
        remove.push(o);
      }
    }
    for (const c of o.children) visit(c);
  };
  for (const c of root.children) visit(c);

  for (const m of remove) {
    m.removeFromParent();
    // Results of an earlier merge are ours alone; source geometries may be shared.
    if (m.userData.merged) m.geometry.dispose();
  }
  // Groups left empty are harmless; there are few of them.
  for (const [mat, { geos, cast, receive }] of byMaterial) {
    const merged = mergeGeometries(geos);
    if (!merged) continue;
    const mesh = new Mesh(merged, mat);
    mesh.userData.merged = true;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    root.add(mesh);
  }
}
