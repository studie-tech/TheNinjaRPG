import { DataTexture, LinearFilter, RedFormat, Vector4 } from "three";
import {
  type StructureSite,
  structureFootprint,
} from "@/libs/rendering/world3d/structureLayout";

/** Soft contact beneath eaves, independent of sun direction and shadow quality.
 * Only rasterize the occupied rectangle of a village, once per sector load. */
export const createFoundationShade = (sites: readonly StructureSite[]) => {
  const boxes = sites.flatMap(({ definition, yaw, point }) => {
    if (!definition) return [];
    const box = structureFootprint(point, definition, yaw);
    const radius = Math.hypot(box.halfWidth, box.halfDepth) + 2;
    return [{ ...box, radius }];
  });
  if (!boxes.length) return;
  const left = Math.min(...boxes.map((b) => b.x - b.radius)),
    top = Math.min(...boxes.map((b) => b.z - b.radius)),
    spanX = Math.max(...boxes.map((b) => b.x + b.radius)) - left,
    spanZ = Math.max(...boxes.map((b) => b.z + b.radius)) - top;
  const width = Math.min(512, Math.ceil(spanX * 5)),
    height = Math.min(512, Math.ceil(spanZ * 5)),
    sx = width / spanX,
    sz = height / spanZ;
  const pixels = new Uint8Array(width * height);
  for (const box of boxes) {
    const minX = Math.floor((box.x - box.radius - left) * sx),
      minZ = Math.floor((box.z - box.radius - top) * sz),
      maxX = Math.min(width, Math.ceil((box.x + box.radius - left) * sx)),
      maxZ = Math.min(height, Math.ceil((box.z + box.radius - top) * sz));
    for (let j = minZ; j < maxZ; j++) {
      const z = top + (j + 0.5) / sz - box.z;
      for (let i = minX; i < maxX; i++) {
        const x = left + (i + 0.5) / sx - box.x;
        const u = Math.max(0, Math.abs(x * box.dz - z * box.dx) - box.halfWidth + 0.42),
          v = Math.max(0, Math.abs(x * box.dx + z * box.dz) - box.halfDepth + 0.42);
        const strength = Math.max(0, 1 - Math.sqrt(u * u + v * v) / 1.95);
        const index = j * width + i;
        pixels[index] = Math.max(
          pixels[index] ?? 0,
          Math.round(142 * strength * strength),
        );
      }
    }
  }
  const texture = new DataTexture(pixels, width, height, RedFormat);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return { texture, bounds: new Vector4(left, top, 1 / spanX, 1 / spanZ) };
};
