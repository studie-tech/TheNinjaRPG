import { BufferAttribute, type BufferGeometry, type SkinnedMesh } from "three";
import { retainSkinBounds } from "@/libs/rendering/world3d/shadowBounds";

/** Remove covered triangles while retaining each primitive's material and all skin/colour attributes. */
export const maskCharacterRegions = (
  geometry: BufferGeometry,
  hidden: ReadonlySet<number> | undefined,
  hideFringe = false,
  openCrown = false,
  hiddenBeads = 0,
) => {
  const regions = geometry.getAttribute("_body_region");
  const positions = geometry.getAttribute("position");
  if (!regions || !positions || regions.count !== positions.count)
    throw new Error("Character model body coverage labels are missing");
  const surface = hideFringe ? geometry.getAttribute("_surface") : undefined;
  if (hideFringe && surface?.count !== positions.count)
    throw new Error("Character model surface labels are missing");
  const source = geometry.index;
  const count = source?.count ?? positions.count;
  if (count % 3) throw new Error("Character body coverage requires triangles");
  // Each collar strand is indexed from end to end. A bead has 20 faces
  // at full detail and 8 in the coarser meshes. Keep whole beads at every zoom.
  const end = hiddenBeads * (count === positions.count * 5 ? 60 : 24);
  const groups = geometry.groups.length
    ? [...geometry.groups]
    : [{ start: 0, count, materialIndex: 0 }];
  const indices: number[] = [];
  geometry.clearGroups();
  for (const group of groups) {
    const start = indices.length;
    for (let at = group.start; at < group.start + group.count; at += 3) {
      if (at < end || at >= count - end) continue;
      const triangle = [0, 1, 2].map(
        (offset) => source?.getX(at + offset) ?? at + offset,
      );
      if (hidden && triangle.every((vertex) => hidden.has(regions.getX(vertex))))
        continue;
      if (surface && triangle.every((vertex) => surface.getX(vertex) === 2)) continue;
      // End the circlet behind the ears so the hair tie can pass through the back.
      if (openCrown && triangle.some((vertex) => positions.getZ(vertex) < -0.055))
        continue;
      indices.push(...triangle);
    }
    geometry.addGroup(start, indices.length - start, group.materialIndex);
  }
  geometry.setIndex(indices);
};

/** Coverage and dye selection have already been baked into the index and vertex colors. */
export const discardCharacterLabels = (geometry: BufferGeometry) => {
  for (const label of ["_body_region", "_dye_region", "_dye_channel", "_dye_shade"])
    geometry.deleteAttribute(label);
};

/** Compact actor-owned masked geometry after batching. Preserve triangle order and group ranges. */
export const compactMaskedVertices = (mesh: SkinnedMesh) => {
  const geometry = mesh.geometry;
  const index = geometry.index;
  if (!index?.count) return;
  const count = geometry.getAttribute("position").count;
  const attributes = Object.entries(geometry.attributes);
  // Only rewrite independent vertex streams. Packed or shared buffers require their own layout.
  if (
    attributes.some(
      ([, a]) =>
        !(a instanceof BufferAttribute) ||
        a.count !== count ||
        "isFloat16BufferAttribute" in a ||
        "isInstancedBufferAttribute" in a,
    )
  )
    return;
  const remap = new Int32Array(count).fill(-1);
  for (const vertex of index.array) {
    if (vertex >= count) throw new Error("Missing character vertex");
    remap[vertex] = 0;
  }
  let kept = 0;
  for (let vertex = 0; vertex < count; vertex++)
    if (remap[vertex] === 0) remap[vertex] = kept++;
  if (kept === count) return;
  retainSkinBounds(mesh);
  for (const [name, attribute] of attributes) {
    const { array, itemSize, normalized } = attribute;
    const values = array.slice(0, kept * itemSize);
    for (let vertex = 0; vertex < count; vertex++) {
      const target = remap[vertex] ?? -1;
      if (target < 0 || target === vertex) continue;
      for (let c = 0; c < itemSize; c++)
        values[target * itemSize + c] = array[vertex * itemSize + c] ?? 0;
    }
    const compact = new BufferAttribute(values, itemSize, normalized);
    compact.name = attribute.name;
    if (attribute instanceof BufferAttribute) compact.gpuType = attribute.gpuType;
    geometry.setAttribute(name, compact);
  }
  for (let i = 0; i < index.count; i++) index.setX(i, remap[index.getX(i)] ?? 0);
};
