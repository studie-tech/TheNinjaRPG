import { Mesh, type Object3D } from "three";

/** A single index buffer serves each size of a projectile batch, including after capacity changes. */
export const projectileDetail = (source: Object3D) => {
  const model = source.clone(true);
  let part: Mesh | undefined;
  model.traverse((node) => {
    if (node instanceof Mesh && node.geometry.userData.flight) part = node;
  });
  if (!part) return;
  const levels: unknown = part.geometry.userData.flight;
  const index = part.geometry.getIndex();
  const vertices = part.geometry.getAttribute("position").count;
  if (
    !index ||
    !Array.isArray(levels) ||
    levels.length !== 2 ||
    !levels.every(
      (indices) =>
        Array.isArray(indices) &&
        indices.length > 0 &&
        indices.length % 3 === 0 &&
        indices.length < index.count &&
        indices.every((i) => Number.isSafeInteger(i) && i >= 0 && i < vertices),
    )
  )
    return;
  const [small, medium] = levels as [number[], number[]];
  const geometry = part.geometry.clone();
  part.geometry = geometry;
  const full = small.length + medium.length;
  geometry.setIndex([...small, ...medium, ...index.array]);
  const update = (pixels: number) => {
    if (pixels <= 8) geometry.setDrawRange(0, small.length);
    else if (pixels <= 20) geometry.setDrawRange(small.length, medium.length);
    else geometry.setDrawRange(full, index.count);
  };
  update(Infinity);
  return { model, update, dispose: () => geometry.dispose() };
};
