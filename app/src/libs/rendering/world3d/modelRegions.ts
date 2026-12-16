import type { BufferGeometry } from "three";

/** Remove covered triangles while retaining each primitive's material and all skin/colour attributes. */
export const maskCharacterRegions = (
  geometry: BufferGeometry,
  hidden: ReadonlySet<number> | undefined,
  hideFringe = false,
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
  const groups = geometry.groups.length
    ? [...geometry.groups]
    : [{ start: 0, count, materialIndex: 0 }];
  const indices: number[] = [];
  geometry.clearGroups();
  for (const group of groups) {
    const start = indices.length;
    for (let at = group.start; at < group.start + group.count; at += 3) {
      const triangle = [0, 1, 2].map(
        (offset) => source?.getX(at + offset) ?? at + offset,
      );
      if (hidden && triangle.every((vertex) => hidden.has(regions.getX(vertex))))
        continue;
      if (surface && triangle.every((vertex) => surface.getX(vertex) === 2)) continue;
      indices.push(...triangle);
    }
    geometry.addGroup(start, indices.length - start, group.materialIndex);
  }
  geometry.setIndex(indices);
};
