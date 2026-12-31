import { type BufferGeometry, MathUtils, type Matrix4, Vector3 } from "three";
import type { CharacterBody, SpriteAppearance } from "@/validators/characterSprites";

// Per-side jaw and cheek offsets, chin drop and chin projection in centimetres.
// Values are relative to the common head sculpt for each rig.
const contours = {
  male: {
    "head-sharp": [-0.45, -0.12, 0.22, 0.07],
    "head-soft": [-0.08, 0.24, -0.26, -0.04],
    "head-round": [0.32, 0.37, -0.43, -0.11],
    "head-small": [-0.38, -0.29, -0.45, -0.15],
    "head-elderly": [0.28, -0.16, 0.21, 0.23],
  },
  female: {
    "head-sharp": [-0.32, -0.24, 0.25, 0.07],
    "head-hard": [0.36, -0.08, 0.19, 0.17],
    "head-round": [0.28, 0.32, -0.26, -0.04],
    "head-small": [-0.3, -0.24, -0.43, -0.08],
    "head-elderly": [0.24, -0.18, 0.27, 0.25],
  },
} as const;
type Contour = readonly [number, number, number, number];
export type FittedFace = { body: CharacterBody; contour: Contour; visor?: boolean };

/** Select the head surface and colours for the active body. */
export const wornFittedFace = ({
  body,
  layers,
}: SpriteAppearance): FittedFace | undefined => {
  const id = layers.find((layer) => layer.slot === "head")?.profile;
  const shapes: Readonly<Record<string, Contour>> = contours[body];
  const contour = id && Object.hasOwn(shapes, id) && shapes[id];
  return contour ? { body, contour } : undefined;
};

const step = MathUtils.smoothstep;

/** Shape a private surface in rest space. A rigid face accessory first enters
 * the same coordinates as the skin, so its fit follows the selected contour. */
export const applyFittedFace = (
  geometry: BufferGeometry,
  { body, contour, visor }: FittedFace,
  count: number,
  toBody?: Matrix4,
) => {
  const [jaw, cheek, drop, shelf] = contour;
  const height = body === "male" ? 181 : 171,
    eye = body === "male" ? 168.65 : 156.9;
  const fromBody = toBody?.clone().invert();
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  // Bake the brow shadow into the wearer's private face colours once per fit.
  const shadow = visor && !toBody ? geometry.getAttribute("color") : undefined;
  const shape = (v: Vector3) => {
    if (toBody) v.applyMatrix4(toBody);
    const x = v.x * height,
      y = eye - v.y * height,
      z = v.z * height;
    const side = Math.abs(x);
    const front =
      (step(z, 1.3, 4.6) *
        (1 - step(side, 6.1, 7.6)) *
        step(y, -4.4, -2.35) *
        (1 - step(y, 10.7, 12.5))) /
      height;
    if (!front) {
      if (fromBody) v.applyMatrix4(fromBody);
      return false;
    }
    // Open the painted lids around their centre without shifting the gaze.
    const sockets =
      step(side, 0.45, 1.8) *
      (1 - step(side, 4.2, 6.2)) *
      (1 - step(Math.abs(y), 1.2, 3.8));
    v.y -= front * sockets * y * (body === "male" ? 0.19 : 0.115);
    // Ease the nose tip into the bridge and round the transition into the chin.
    const nose = (1 - step(side, 0, 1.3)) * step(z, 9.7, 11.3) * step(y, 0, 2.1);
    v.z -= front * 0.15 * nose;
    // Give the cheekbone some depth below the outer eye and let the lips
    // break the straight line between the base of the nose and the chin.
    const cheekbone = step(side, 0.8, 3.4) * (1 - step(Math.abs(y - 2), 0, 3.1));
    const lips = (1 - step(side, 0, 2.8)) * (1 - step(Math.abs(y - 5), 0, 1.9));
    v.z += front * (0.32 * cheekbone + 0.17 * lips);
    const weight = front * step(y, 1.45, 3.8);
    const lower = step(y, 3.25, 7.3);
    const tip = step(y, 5.6, 10.15) * step(z, 3.1, 6.8);
    v.x +=
      weight *
      Math.sign(x) *
      step(side, 0, 3.75) *
      MathUtils.lerp(cheek + 0.1, jaw - 0.18, lower);
    // Taper the jaw behind the chin, lifting the underside towards the neck.
    const jawline = step(y, 4.6, 8.7) * (1 - step(z, 4.2, 8.5));
    v.y += weight * (tip * (0.82 - drop) + 0.33 * jawline);
    v.z +=
      weight * tip * (shelf + 0.14) - weight * 0.52 * step(y, 8, 9.65) * step(z, 5, 8);
    if (fromBody) v.applyMatrix4(fromBody);
    return true;
  };
  const original = new Vector3(),
    point = new Vector3(),
    n = new Vector3(),
    u = new Vector3(),
    v = new Vector3();
  for (let i = 0; i < count; i++) {
    original.fromBufferAttribute(position, i);
    if (!toBody && original.y < 0.84) continue;
    if (!shape(point.copy(original))) continue;
    position.setXYZ(i, point.x, point.y, point.z);
    if (shadow) {
      const light = 0.14 + 0.36 * MathUtils.clamp((0.935 - point.y) * 80, 0, 1);
      shadow.setXYZ(i, light, light * 0.88, light * 0.77);
    }
    if (!normal) continue;
    // Transport the authored normal with two local tangents. Recomputing normals
    // from the triangle index would expose UV splits on the chin and cheeks.
    n.fromBufferAttribute(normal, i);
    if (Math.abs(n.y) < 0.9) u.set(0, 1, 0);
    else u.set(1, 0, 0);
    u.cross(n).setLength(0.00005);
    v.crossVectors(n, u).setLength(0.00005);
    u.add(original);
    v.add(original);
    shape(u);
    shape(v);
    n.crossVectors(u.sub(point), v.sub(point)).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
};
