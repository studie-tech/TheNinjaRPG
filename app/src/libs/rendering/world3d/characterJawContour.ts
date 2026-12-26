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

/** Ease the front hood seam around the rims. Leave the ear hooks,
 * back of the hood and neckline in their original bind positions. */
export const fitHoodFrames = (
  geometry: BufferGeometry,
  part: "glasses" | "hood-horned",
) => {
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    if (part === "glasses") {
      const front = MathUtils.smoothstep(z, 0.032, 0.082);
      position.setX(i, x * (1 - 0.12 * front));
      position.setY(i, y - (y - 1.607) * 0.08 * front);
    } else {
      const front = MathUtils.smoothstep(z, 0.018, 0.078);
      const temple = 1 - MathUtils.smoothstep(Math.abs(y - 1.605), 0.055, 0.145);
      position.setX(i, x * (1 + 0.28 * front * temple));
    }
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

/** Shorten the lower mask and tuck its cheek seams inside the raised hood.
 * The bridge and rear straps stay fixed so the mask follows the head. */
export const fitMaskUnderHood = (geometry: BufferGeometry) => {
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const cheek =
      MathUtils.clamp((Math.abs(x) - 0.038) / 0.03, 0, 1) *
      MathUtils.clamp((z - 0.035) / 0.027, 0, 1);
    const chin = MathUtils.clamp((1.565 - y) / 0.062, 0, 1);
    position.setXY(i, x - Math.sign(x) * 0.008 * cheek, y + 0.016 * chin);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

/** Fit the beard and its surrounding headwear in bind space. Keep the
 * roots on the cheeks and lift the free end above the collar or beads. */
export const fitBeardContour = (
  geometry: BufferGeometry,
  fit: "swept" | "raised" | "strap" | "hood",
) => {
  const position = geometry.getAttribute("position");
  const lift = fit === "raised" ? 0.42 : 0.28;
  const forward = fit === "raised" ? 0.12 : 0.08;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    if (fit === "strap" || fit === "hood") {
      const x = position.getX(i),
        z = position.getZ(i);
      if (fit === "strap") {
        // Leave the brim ribbons and rear ties anchored.
        if (Math.abs(x) > 0.15 || z < -0.02) continue;
        const jaw = 1 - MathUtils.smoothstep(y, 1.55, 1.65);
        const side = MathUtils.smoothstep(Math.abs(x), 0.025, 0.07);
        const chin = 1 - MathUtils.smoothstep(y, 1.515, 1.58);
        position.setXYZ(
          i,
          x * (1 + 0.17 * jaw * side),
          y,
          z + 0.046 * chin * MathUtils.smoothstep(z, 0.025, 0.075),
        );
      } else {
        const face = MathUtils.smoothstep(z, 0, 0.06);
        const chin = face * (1 - MathUtils.smoothstep(y, 1.53, 1.63));
        position.setXYZ(
          i,
          x * (1 + 0.25 * chin),
          y - 0.06 * face * (1 - MathUtils.smoothstep(y, 1.5, 1.6)),
          z,
        );
      }
      continue;
    }

    const length = 1.52 - y;
    if (length <= 0) continue;
    position.setY(i, y + length * lift);
    position.setZ(i, position.getZ(i) + length * forward);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

/** Leave space for the chin or mask during forward bends while keeping the shoulders fixed. */
export const lowerCharacterCollar = (geometry: BufferGeometry, drop: number) => {
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i);
    const neckline =
      MathUtils.smoothstep(y, 1.39, 1.48) *
      (1 - MathUtils.smoothstep(Math.abs(x), 0.09, 0.15));
    position.setY(i, y - drop * neckline);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

/** Ease the back of the hood below the hair without disturbing the clasp or lower drape. */
export const foldCharacterHood = (
  geometry: BufferGeometry,
  fit: "shoulders" | "tail" | "scarf" | "helmet",
) => {
  const raised = fit === "shoulders";
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i),
      z = position.getZ(i);
    if (fit === "scarf" || fit === "helmet") {
      // The helmet flares at the nape as the head tips back during a fall.
      const drop = fit === "helmet" ? 0.024 : 0.05;
      position.setY(i, y - drop * MathUtils.clamp((y - 1.28) / 0.18, 0, 1));
      continue;
    }
    const fold = raised
      ? MathUtils.clamp((y - 1.46) / 0.09, 0, 1) *
        MathUtils.clamp((0.06 - z) / 0.135, 0, 1)
      : MathUtils.clamp((y - 1.305) / 0.205, 0, 1) *
        MathUtils.clamp((-0.025 - z) / 0.1, 0, 1);
    position.setY(i, y - (raised ? 0.06 : 0.105) * fold);
    // Move the raised rim out as it rolls down, keeping the jacket beneath it.
    if (raised) position.setX(i, position.getX(i) * (1 + 0.2 * fold));
    position.setZ(i, z - (raised ? 0.03 : 0.012) * fold);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

/** Roll the top edge away from the jaw while keeping the cape below the shoulders fixed. */
export const rollCloakRim = (geometry: BufferGeometry) => {
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i),
      z = position.getZ(i);
    const rim = MathUtils.clamp((y - 1.407) / 0.13, 0, 1);
    const rear = 1 - MathUtils.clamp((z + 0.1) / 0.09, 0, 1);
    const front = MathUtils.clamp((z + 0.02) / 0.1, 0, 1);
    const edge = MathUtils.clamp((y - 1.335) / 0.115, 0, 1);
    position.setY(i, y - 0.085 * rim * (1 - 0.63 * front));
    position.setZ(i, z - 0.023 * rim * rear + 0.025 * edge * front);
    position.setX(i, position.getX(i) * (1 + 0.05 * edge));
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

/** Fit the hair once in bind space so every pose shares the same silhouette. */
export const tuckCharacterHair = (
  geometry: BufferGeometry,
  fit?: "glasses" | "ear" | "wrap",
  crownFit?: CharacterHairFit,
  collarTuck = false,
  sweepHair = false,
  shoulderFit?: "longLocks" | "shaggy" | "braids" | "singleBraid" | "jacket",
  scarfHair?: "field" | "low" | "short" | "long" | "brim",
  raisedNape?: "standard" | "braided" | "high" | "gathered",
) => {
  const position = geometry.getAttribute("position");
  const height = scarfHair === "field" ? 1.655 : fit === "ear" ? 1.602 : 1.638;
  // Some locks reach behind the ear, across the glasses arm or mask strap.
  const tucked = crownFit === "tuckedWrap" || crownFit === "ponytailWrap";
  const rear = fit === "wrap" ? -0.128 : -0.07;
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(position.getX(i)),
      y = position.getY(i),
      z = position.getZ(i);
    if (scarfHair === "brim") {
      // Turn up the outer brim where raised sleeves cross the face.
      const edge = MathUtils.smoothstep(Math.hypot(x, z), 0.13, 0.23);
      position.setY(i, y + edge * 0.063);
    }
    // Ease the hanging strands behind the raised neckline while keeping the roots fixed.
    if (collarTuck && y < 1.58 && z < -0.07) {
      const drape =
        MathUtils.smoothstep(-z, 0.07, 0.16) *
        (1 - MathUtils.smoothstep(y, 1.37, 1.58)) *
        MathUtils.smoothstep(y, 0.85, 1.16);
      position.setZ(i, z - 0.07 * drape);
    }
    // Lift only the nape so the ends stay clear of the circlet and tail.
    if (scarfHair && z < -0.02 && y < 1.66) {
      const lift =
        MathUtils.smoothstep(-z, 0.01, 0.06) *
        (1 - MathUtils.smoothstep(-z, 0.145, 0.23)) *
        MathUtils.smoothstep(y, 1.39, 1.51) *
        (1 - MathUtils.smoothstep(y, 1.56, 1.66));
      const napeY = y + lift * (scarfHair === "low" ? 0.045 : 0.048);
      position.setY(i, Math.max(position.getY(i), napeY));
      if (scarfHair === "field") {
        // Curve the lengths over the high collar while leaving the crown fixed.
        const fall =
          MathUtils.smoothstep(-z, 0.045, 0.14) *
          (1 - MathUtils.smoothstep(y, 1.47, 1.62));
        const shoulder = MathUtils.smoothstep(x, 0.055, 0.15);
        position.setZ(
          i,
          position.getZ(i) -
            (0.035 + 0.025 * MathUtils.smoothstep(y, 1.12, 1.3) + 0.026 * shoulder) *
              fall,
        );
      }
      if (scarfHair === "long") {
        const drape =
          MathUtils.smoothstep(-z, 0.06, 0.18) *
          MathUtils.smoothstep(y, 1.31, 1.42) *
          (1 - MathUtils.smoothstep(y, 1.43, 1.56));
        position.setZ(i, position.getZ(i) - 0.052 * drape);
      }
    }
    // Ease the side locks behind the padded shoulder without lifting the roots.
    if ((shoulderFit === "jacket" || shoulderFit === "longLocks") && y < 1.6 && z < 0) {
      const side =
        MathUtils.smoothstep(x, 0.095, 0.185) *
        MathUtils.smoothstep(-z, 0, 0.09) *
        MathUtils.smoothstep(y, 1.24, 1.43) *
        (1 - MathUtils.smoothstep(y, 1.49, 1.6));
      position.setZ(i, position.getZ(i) - 0.067 * side);
    }
    // Short nape tufts brush the hood rim. Long braids need space at the waist.
    if (shoulderFit === "shaggy" && z < -0.05 && y > 1.36 && y < 1.65) {
      const lift =
        MathUtils.smoothstep(-z, 0.05, 0.11) *
        MathUtils.smoothstep(y, 1.36, 1.5) *
        (1 - MathUtils.smoothstep(y, 1.54, 1.65));
      position.setY(i, y + lift * 0.024);
    }
    if (shoulderFit === "braids" && z < -0.16 && y < 1.24) {
      const drape =
        MathUtils.smoothstep(-z, 0.16, 0.24) *
        (1 - MathUtils.smoothstep(y, 1.07, 1.24));
      position.setZ(i, z - drape * 0.018);
    }
    // Gather the lower locks above the tail and leave the roots fixed.
    if (sweepHair && y < 1.55 && z < -0.07) {
      const fall = 1.55 - y;
      const weight = MathUtils.smoothstep(-z, 0.07, 0.16);
      position.setY(
        i,
        position.getY(i) + weight * fall * 0.32 * MathUtils.smoothstep(fall, 0, 0.62),
      );
      position.setX(
        i,
        position.getX(i) -
          weight *
            (0.32 + 0.64 * position.getX(i)) *
            MathUtils.smoothstep(fall, 0, 0.51),
      );
      // Draw the gathered lengths back toward the torso as they clear
      // the shoulders so they follow the body through a fall.
      const gather = 1 - MathUtils.smoothstep(position.getY(i), 0.95, 1.34);
      const clearance = 0.034 * MathUtils.smoothstep(fall, 0, 0.4);
      position.setZ(i, position.getZ(i) + weight * (0.115 * gather - clearance));
    }
    // Lift the nape over the hood and fan the ends behind the raised shoulders.
    if (raisedNape && y < 1.68) {
      const tuck =
        MathUtils.smoothstep(y, 1.4, 1.505) *
        (1 - MathUtils.smoothstep(-z, 0.18, 0.26)) *
        (1 - MathUtils.smoothstep(z, 0.055, 0.11));
      const lift =
        0.068 * (1 - MathUtils.smoothstep(y, 1.535, 1.68)) +
        0.42 * Math.max(0, 1.55 - y);
      position.setY(i, Math.max(position.getY(i), y + tuck * lift));
      const drape =
        MathUtils.smoothstep(-z, 0.143, 0.208) *
        MathUtils.smoothstep(y, 0.58, 1.05) *
        (1 -
          (raisedNape === "high" || raisedNape === "gathered"
            ? MathUtils.smoothstep(y, 1.54, 1.635)
            : MathUtils.smoothstep(y, 1.39, 1.55)));
      position.setZ(i, position.getZ(i) - 0.075 * drape);
    }
    // Keep the first segment inside the tie as the head turns. The
    // raised hood also lifts the tie above the collar.
    if (y < 1.68 && (raisedNape === "braided" || shoulderFit === "singleBraid")) {
      const tie =
        MathUtils.smoothstep(-z, 0.17, 0.205) * MathUtils.smoothstep(y, 1.45, 1.56);
      position.setZ(i, position.getZ(i) + 0.042 * tie);
      position.setY(
        i,
        position.getY(i) + (raisedNape === "braided" ? 0.028 : 0.009) * tie,
      );
    }
    // Gather the low ponytail behind the open band as the head tips back.
    if (raisedNape === "gathered" && z < -0.13) {
      const gather =
        MathUtils.smoothstep(-z, 0.13, 0.19) *
        MathUtils.smoothstep(y, 1.3, 1.47) *
        (1 - MathUtils.smoothstep(y, 1.62, 1.72));
      position.setX(i, position.getX(i) * (1 - 0.25 * gather));
    }
    if ((crownFit === "ponytail" || crownFit === "ponytailWrap") && z < -0.115) {
      // Lift the tie over the rear band and leave the hanging ends at full width.
      const rise =
        MathUtils.smoothstep(-z, 0.115, 0.14) *
        (1 - MathUtils.smoothstep(-z, 0.19, 0.255));
      const lift = Math.log1p(Math.exp((1.785 - y) * 60)) / 60;
      position.setY(i, y + rise * (lift + 0.018));
      continue;
    }
    // Route long locks under the raised rear seam while leaving their tips free.
    if (crownFit === "tuckedWrap" && z < -0.09) {
      const bend =
        MathUtils.smoothstep(-z, 0.09, 0.16) *
        MathUtils.smoothstep(y, 1.48, 1.6) *
        (1 - MathUtils.smoothstep(y, 1.69, 1.77));
      position.setY(i, position.getY(i) - 0.042 * bend);
    }
    const bandY = scarfHair || raisedNape ? position.getY(i) : y;
    if (crownFit && bandY > 1.53 && y < 1.858) {
      // The cloth wrap sits closer to the temples than the metal circlet.
      const radius =
        crownFit === "wrap" || tucked
          ? Math.hypot(x / 0.122, (z + 0.014) / (tucked && z < 0 ? 0.128 : 0.14))
          : Math.hypot(x / 0.131, (z + 0.01) / 0.15);
      if (radius > 0.88) {
        const weight =
          MathUtils.smoothstep(bandY, 1.53, 1.605) *
          (1 - MathUtils.smoothstep(y, 1.79, 1.858));
        // Taper toward the inside of the band without flattening adjacent strands together.
        const excess = radius - 0.88;
        const pressed = 0.88 + excess / (1 + excess / 0.081);
        // An open circlet leaves the tied locks at the back free to move.
        const band = crownFit === "open" ? MathUtils.smoothstep(z, -0.115, -0.055) : 1;
        const scale = 1 - band * weight * (1 - pressed / radius);
        position.setX(i, position.getX(i) * scale);
        const depth = raisedNape === "gathered" ? position.getZ(i) : z;
        position.setZ(i, (depth + 0.01) * scale - 0.01);
      }
    }
    if (!fit || x <= 0.025 || z <= rear || z >= 0.16 || y <= 1.42 || y >= height + 0.09)
      continue;
    const temple =
      MathUtils.smoothstep(x, 0.025, 0.067) *
      MathUtils.smoothstep(z, rear, fit === "wrap" ? -0.062 : -0.006) *
      (1 - MathUtils.smoothstep(z, 0.105, 0.16)) *
      MathUtils.smoothstep(y, 1.42, 1.52);
    // A soft floor preserves the shape of the ends as they approach the rim.
    const lift = (0.87 * Math.log1p(Math.exp((height - y) * 85))) / 85;
    position.setY(
      i,
      scarfHair || raisedNape
        ? Math.max(position.getY(i), y + temple * lift)
        : y + temple * lift,
    );
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

/** Fit the forehead band and sweep the free ends clear of a raised collar. */
export const fitCharacterBandana = (
  geometry: BufferGeometry,
  fit: "bare" | "hair" | "close",
) => {
  const bare = fit === "bare";
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    // Only the ribbons extend below the knot at 1.61 m in the bind pose.
    const drop = Math.max(0, 1.61 - y);
    const width = position.getX(i) * (bare ? 0.885 : 1.074) + drop * 0.36;
    const temple =
      fit === "close"
        ? Math.sign(width) *
          0.0075 *
          MathUtils.smoothstep(Math.abs(width), 0.075, 0.127)
        : 0;
    const depth = position.getZ(i) * (bare ? 0.915 : 1.075) + (bare ? -0.002 : 0.0008);
    const tuck = fit === "close" ? 0.018 * MathUtils.smoothstep(-depth, 0.05, 0.16) : 0;
    position.setXYZ(i, width - temple, y + drop * 0.5, depth + tuck);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

/** Let the ponytail follow the torso while retaining motion in the loose ends. */
export const settleLongLocks = (
  geometry: BufferGeometry,
  bones: readonly { name: string }[],
) => {
  const head = bones.findIndex((b) => b.name === "head");
  const chest = bones.findIndex((b) => b.name === "chest");
  const tail = bones.findIndex((b) => b.name === "tail");
  if (head < 0 || chest < 0 || tail < 0) return;
  const position = geometry.getAttribute("position"),
    joints = geometry.getAttribute("skinIndex"),
    weights = geometry.getAttribute("skinWeight");
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i),
      z = position.getZ(i);
    if (y > 1.745 || z > -0.06) continue;
    const fall =
      MathUtils.clamp((1.745 - y) / 0.53, 0, 1) *
      MathUtils.clamp((-z - 0.06) / 0.065, 0, 1);
    joints.setXYZW(i, head, tail, chest, 0);
    weights.setXYZW(i, 1 - fall, 0.22 * fall, 0.78 * fall, 0);
  }
};

/** Roll the front edge above jewelry that rests on a raised neckline. */
export const liftHoodEdge = (geometry: BufferGeometry, folded = false) => {
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const weight =
      MathUtils.smoothstep(position.getZ(i), -0.116, 0.005) *
      (1 - MathUtils.smoothstep(y, 1.412, 1.49));
    position.setY(i, y + 0.066 * weight);
    position.setZ(i, position.getZ(i) + 0.035 * weight);
    position.setX(i, position.getX(i) * (1 + 0.18 * weight));
    if (folded) {
      // The forward rim must also clear the raised wrist during a strike.
      const z = position.getZ(i),
        h = position.getY(i);
      const rim =
        MathUtils.clamp((z + 0.04) / 0.12, 0, 1) *
        MathUtils.clamp((1.64 - h) / 0.11, 0, 1);
      position.setXYZ(
        i,
        position.getX(i) * (1 - 0.17 * rim),
        h + 0.007 * rim,
        z - 0.032 * rim,
      );
    }
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

/** Keep the ends tucked into the plate collar. The solo chain follows
 * the raised chest panels. Paired beads sit above the longer pendant. */
export const fitPlateJewelry = (
  geometry: BufferGeometry,
  piece: "chain" | "strand",
) => {
  const position = geometry.getAttribute("position");
  if (piece === "strand") {
    // The plate strand has 27 individually indexed beads at every detail level.
    const stride = position.count / 27;
    if (stride !== 6 && stride !== 12) return;
    for (let bead = 0; bead < 27; bead++) {
      const weight = 1 - MathUtils.smoothstep(Math.abs(bead - 13), 0, 10);
      for (let i = bead * stride; i < (bead + 1) * stride; i++) {
        position.setY(i, position.getY(i) + 0.044 * weight);
        position.setZ(i, position.getZ(i) + 0.035 * weight);
      }
    }
  } else {
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      const forward = 1 - MathUtils.smoothstep(y, 1.34, 1.45);
      position.setZ(i, position.getZ(i) + 0.023 * forward);
    }
    geometry.computeVertexNormals();
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

/** Raise the centre of the bead strand over the pendant while keeping each bead rigid. */
export const liftBeadsOverPendant = (geometry: BufferGeometry) => {
  const position = geometry.getAttribute("position");
  // The fitted strand contains 30 consecutive beads at each detail level.
  const stride = position.count / 30;
  if (!Number.isInteger(stride)) return;
  for (let start = 0; start < position.count; start += stride) {
    let x = 0,
      z = 0;
    for (let i = start; i < start + stride; i++) {
      x += position.getX(i);
      z += position.getZ(i);
    }
    if (z / stride < 0.08) continue;
    const centre = x / stride;
    const side = Math.abs(centre);
    if (side >= 0.07) continue;
    // Bring the outer pair inward to keep the spacing even as the centre rises.
    const outer = side > 0.045;
    const weight = MathUtils.clamp((0.054 - side) / 0.032, 0, 1);
    const rise = outer ? 0.018 : 0.04 * weight;
    const forward = outer ? 0.008 : 0.038 * weight;
    for (let i = start; i < start + stride; i++) {
      if (outer) position.setX(i, position.getX(i) - Math.sign(centre) * 0.004);
      position.setY(i, position.getY(i) + rise);
      position.setZ(i, position.getZ(i) + forward);
    }
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

export type CharacterHairFit =
  | "band"
  | "ponytail"
  | "open"
  | "wrap"
  | "tuckedWrap"
  | "ponytailWrap";
