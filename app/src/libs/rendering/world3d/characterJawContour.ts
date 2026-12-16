import type { BufferGeometry } from "three";
import { MathUtils } from "three";

// Offsets from the neutral jaw used to author each body's close-fitting face layers.
// Width is proportional, while chin length and nose projection are in metres.
const contours = new Map<string, readonly [number, number, number, number]>([
  ["head-sharp", [-0.068, 0.036, 0.002, 0.003]],
  ["head-hard", [0.106, 0.02, 0.004, 0.002]],
  ["head-soft", [-0.034, 0.035, -0.003, -0.002]],
  ["head-small", [-0.068, -0.047, -0.007, -0.004]],
  ["head-elderly", [0.062, -0.026, 0.007, 0.004]],
  ["head-round", [0.124, 0.068, -0.006, -0.003]],
]);

/** Apply the head's bind-pose contour once to the actor's private geometry. */
export const fitCharacterJawContour = (geometry: BufferGeometry, head: string) => {
  const shape = contours.get(head);
  if (!shape) return;
  const [jaw, cheek, length, nose] = shape;
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const front = MathUtils.smoothstep(z, -0.015, 0.065);
    const lower = 1 - MathUtils.smoothstep(y, 1.525, 1.605);
    const side = MathUtils.smoothstep(Math.abs(x), 0.008, 0.066);
    const width = jaw * lower + cheek * Math.exp(-(((y - 1.583) / 0.033) ** 2));
    const bridge = Math.exp(-(((y - 1.571) / 0.022) ** 2) - (x / 0.019) ** 2);
    position.setXYZ(
      i,
      x * (1 + width * side * front),
      y - length * lower * front,
      z + nose * front * bridge,
    );
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

/** Leave space for the longer chin during forward bends while keeping the shoulders fixed. */
export const lowerCharacterCollar = (geometry: BufferGeometry) => {
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i);
    const neckline =
      MathUtils.smoothstep(y, 1.39, 1.48) *
      (1 - MathUtils.smoothstep(Math.abs(x), 0.09, 0.15));
    position.setY(i, y - 0.008 * neckline);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};
