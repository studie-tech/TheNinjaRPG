import { Bone, type BufferGeometry, type Skeleton, Vector3 } from "three";
import type { CharacterBody } from "@/validators/characterSprites";

const sizes = [
  {
    height: 171,
    hipY: 91.76,
    knee: 52.32,
    ankle: 7.621,
    shoulder: 137.423,
    width: 15.281,
    neck: 143.858,
    head: 150.091,
    hip: 9.766,
    rib: 125.14,
    mid: 112.963,
    waist: 102.405,
    elbow: 111.438,
    wrist: 86.663,
  },
  {
    height: 181,
    hipY: 97.554,
    knee: 54.9,
    ankle: 9.55,
    shoulder: 145.729,
    width: 18.173,
    neck: 152.195,
    head: 160.083,
    hip: 10.347,
    rib: 131.345,
    mid: 118.105,
    waist: 107.581,
    elbow: 117.193,
    wrist: 91.966,
  },
] as const;
const { sign, min, max } = Math;
const ease = (lo: number, hi: number, x: number) => {
  const t = min(1, max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function map(y: number, landmarks: [number, number][]) {
  let start = landmarks[0];
  if (!start) throw new Error("Missing fitting landmarks");
  for (let i = 1; i < landmarks.length; i++) {
    const end = landmarks[i];
    if (!end) break;
    if (y <= end[0] || i === landmarks.length - 1)
      return mix(start[1], end[1], (y - start[0]) / (end[0] - start[0]));
    start = end;
  }
  return start[1];
}
/** The jacket ends at 92 cm in the bind pose, between the hip and waist. */
export const jacketHemHeight = (body: CharacterBody) => {
  const { hipY, waist } = sizes[body === "female" ? 0 : 1];
  return mix(hipY, waist, (92 - 88) / (98 - 88)) / 100;
};

// The same piecewise anatomical cage maps both seams of every garment and the bones beneath it.
function createFit(female: boolean) {
  const f = female,
    m = sizes[f ? 0 : 1],
    W = f ? 16.2 : 18.05,
    H = f ? 10 : 10.4;
  const headScale = f ? 0.942 : 0.959,
    headBottom = m.height - 25.8 * headScale;
  const bodyY: [number, number][] = [
    [0, 0],
    [9, m.ankle],
    [48, m.knee],
    [88, m.hipY],
    [98, m.waist],
    [113, m.mid],
    [130, m.rib + 3],
    [142, m.shoulder],
    [147, m.neck - 1],
    [151, headBottom + 0.9 * headScale],
    [176, m.height],
  ];
  const armY: [number, number][] = [
    [78, m.wrist - (f ? 11.2 : 12.4)],
    [89, m.wrist],
    [113, m.elbow],
    [142, m.shoulder],
    [148, m.neck],
  ];
  const armCentre: [number, number][] = [
    [75, 8],
    [89, 8],
    [113, 5],
    [142, 0],
  ];
  const bodyX: [number, number][] = f
    ? [
        [0, 1],
        [72, 1.05],
        [87, 1.085],
        [96, 1.07],
        [108, 1.0],
        [115, 1.008],
        [128, 1.005],
        [140, 0.97],
        [148, 0.98],
      ]
    : [
        [0, 1],
        [68, 1.02],
        [84, 1.013],
        [100, 1],
        [109, 1.04],
        [117, 1.06],
        [131, 1.08],
        [140, 1.044],
        [148, 1.04],
      ];
  const torsoZ: [number, number][] = [
    [0, 1],
    [48, 1],
    [76, 1.05],
    [89, f ? 1.098 : 1.04],
    [99, 1.025],
    [110, f ? 1 : 1.066],
    [130, f ? 0.999 : 1.045],
    [145, 1],
    [155, 0.976],
  ];
  // Shape the bind pose and skeleton together. The upper arm hangs just behind
  // the shoulder and the forearm returns forward with a soft carrying angle.
  function rest(
    x: number,
    y: number,
    z: number,
    arm: number,
    suit: boolean,
  ): [number, number, number] {
    const a = Math.abs(x),
      s = sign(x);
    if (!f && a > 6 && y > m.shoulder - 20 && y < m.neck + 2) {
      const t = ease(m.shoulder - 20, m.shoulder - 2, y);
      const inset = ease(6, 19, a) * t;
      x -= s * 0.86 * inset;
      const cap = ease(m.shoulder - 9, m.shoulder + 1, y) * ease(7.5, 15, a);
      // Carry the slope of the clavicle into the sleeve without a dip
      // between the collar and the top of the deltoid.
      const crest = ease(132, 147, y) * ease(9, 14, a) * ease(20, 14, a);
      y += (suit ? 1.41 : 0.77) * crest;
      if (suit && a < 28 && y < m.shoulder + 7 && Math.abs(z) < 12) {
        y -= cap * (0.16 + 0.78 * ease(14.5, 20.5, a));
        const side = ease(13, 19, a),
          rim =
            side *
            ease(130, 142, y) *
            ease(27, 21, a) *
            ease(11, 6, Math.abs(z)) *
            ease(153, 147, y);
        const dx = Math.abs(x) - 16.9,
          dy = y - 139.12,
          dz = z + 2.35;
        const radius = Math.hypot(dx / 5.85, dy / 7.45, dz / 6.17);
        const amount = rim * (0.68 / Math.max(0.67, radius) - 0.68);
        x += s * dx * amount;
        y += dy * amount;
        z += dz * amount + 0.47 * rim;
      }
    }
    if (suit && f && arm > 0.1) {
      x += s * 0.59 * arm * ease(108, 119, y) * ease(131, 124, y) * ease(19, 15, a);
    }
    if (arm > 0) {
      const blend = ease(m.shoulder - 2, m.elbow, y);
      const fore = ease(m.elbow, m.wrist, y);
      x -= s * arm * blend * ((f ? 0.58 : 0.76) + (f ? 0.36 : 1.08) * fore);
      x += s * arm * (f ? 0.35 : 0.48) * ease(m.shoulder, m.elbow, y) * (1 - fore);
      z += arm * (-2.95 * blend + 7.07 * fore);
    }
    return [x, y, z];
  }
  function warp(
    x: number,
    y: number,
    z: number,
    head: boolean,
    arm: number,
    leg: number,
    surface = false,
  ): [number, number, number] {
    if (head) {
      // Keep the pivot fixed while the face, hair and headwear scale as one.
      const scale = surface ? (f ? 0.876 : 0.859) : headScale;
      return [
        x * scale,
        m.height + (y - 176) * scale - (surface ? 1.38 : 0),
        z * scale + (surface ? 1.08 : f ? 1.74 : 2),
      ];
    }
    const side = sign(x);
    let u = x * map(y, bodyX),
      v = map(y, bodyY),
      w = z * map(y, torsoZ);
    // Taper the outer contour around the existing joint centres. Inner and
    // outer layers share these offsets, including at a mixed torso/arm seam.
    if (surface && !f) u *= 1 - 0.04 * ease(100, 114, y) - 0.025 * ease(138, 148, y);
    if (leg > 0) {
      const lateral = Math.min(1, Math.max(0, (86 - y) / 40)),
        k = H + Math.min(1, Math.max(0, (89 - y) / 80)) * 2;
      let shank = map(y, [
        [0, f ? 0.945 : 1.024],
        [15, f ? 0.953 : 1.04],
        [32, f ? 1.073 : 1.115],
        [48, f ? 1.045 : 1.121],
        [65, f ? 1.116 : 1.163],
        [82, f ? 1.089 : 1.11],
        [97, 1],
      ]);
      if (surface) shank *= 1 - (f ? 0.02 : 0.048) * ease(82, 62, y) * ease(8, 24, y);
      const a = leg * min(1, max(0, (87 - y) / 16));
      u = mix(u, side * (m.hip + 1.23 * lateral) + (x - side * k) * shank, a);
      w = mix(
        w,
        z * shank +
          map(y, [
            [0, -2.9],
            [10, -2.9],
            [31, -1.7],
            [48, 0],
            [75, 0],
          ]),
        a,
      );
    }
    if (arm > 0) {
      const c = map(y, armCentre);
      let factor = map(y, [
        [75, f ? 1 : 1.063],
        [90, 1],
        [113, f ? 0.955 : 1.055],
        [130, f ? 0.986 : 1.05],
        [142, 1],
      ]);
      if (surface)
        factor *= 1 - (f ? 0.017 : 0.073) * ease(90, 113, y) * ease(142, 128, y);
      u = mix(u, side * (m.width + c) + (x - side * (W + c)) * factor, arm);
      // Taper the inside of the sleeve where it passes the chest.
      if (f && y > 110 && y < 134)
        u +=
          side *
          arm *
          1.16 *
          ease(110, 120, y) *
          ease(134, 127, y) *
          ease(1, -4, Math.abs(x) - W - c);
      v = mix(v, map(y, armY), arm);
      w = mix(w, z * factor - 0.9 * min(1, Math.max(0, (y - 113) / 22)), arm);
    }
    if (f && y > 110 && y < 139 && !leg) {
      const compression =
        ease(113, 125, y) *
        ease(139, 131, y) *
        ease(8, 15, Math.abs(x)) *
        ease(9, 3, Math.abs(z));
      u -= side * 1.35 * (1 - arm) * compression;
    }
    // Slope from the base of the neck into the clavicle. Leave a rounded deltoid at the arm insertion.
    if (y > 126 && y < 151) {
      const curve = Math.exp(
        -(((Math.abs(x) - 13) / 5.5) ** 2 + ((y - 142) / 5.8) ** 2),
      );
      v -= curve * (surface ? (f ? 1.05 : 1.15) : f ? 1.3 : 1.6);
    }
    return rest(u, v, w, arm, surface);
  }
  return warp;
}
const fits = { female: createFit(true), male: createFit(false) };
/** Resting pelvis height in metres, used for body-relative action translations. */
export const humanPelvisHeight = (body: CharacterBody) =>
  fits[body](0, 89, 0, false, 0, 0)[1] / 100;
const classify = (name: string) =>
  name === "head" || name === "tail"
    ? 1
    : /^(arm|elbow|hand|digit|thumb|tip)/.test(name)
      ? 2
      : /^(leg|knee|foot|toe)/.test(name)
        ? 3
        : 0;

/** Fit the entire decoded outfit in a common bind space before compacting the skin.
 * All dimensions in the landmark tables are centimetres. World units are metres.
 */
export const fitHumanRig = (
  skeleton: Skeleton,
  geometry: readonly BufferGeometry[],
  body: CharacterBody,
  used: Set<number>,
) => {
  const warp = fits[body],
    bones = skeleton.bones;
  const joint = (name: string) => {
    const bone = skeleton.getBoneByName(name);
    if (!bone) throw new Error(`Missing humanoid joint ${name}`);
    return bone;
  };
  const root = joint("base").parent;
  if (!root) throw new Error("Missing humanoid root");
  const add = (
    name: string,
    parent: string,
    x: number,
    y: number,
    z: number,
    child?: string,
  ) => {
    const bone = new Bone();
    bone.name = name;
    const p = joint(parent);
    bone.position.copy(
      p.worldToLocal(root.localToWorld(new Vector3(x / 100, y / 100, z / 100))),
    );
    p.add(bone);
    if (child) bone.attach(joint(child));
    bones.push(bone);
    return bones.length - 1;
  };
  add("spine", "base", 0, 100, 0, "chest");
  const toes: number[] = [];
  for (const side of [-1, 1]) {
    add(`collar${side}`, "chest", side * 4, 141, 0, `arm${side}`);
    toes.push(
      add(
        `toe${side}`,
        `foot${side}`,
        side * (body === "female" ? 12 : 12.4),
        1.6,
        10.6,
      ),
    );
  }
  root.updateWorldMatrix(true, true);
  const kinds = bones.map((bone) => classify(bone.name));
  const positions = new Map<Bone, Vector3>();
  for (const bone of bones) {
    if (
      bone.userData.characterCloth ||
      !/^(?:base|spine|chest|head|tail|wind|ribbon|charm|arm|collar|elbow|hand|digit|thumb|tip|leg|knee|foot|toe)(?:-?\d+)?$/.test(
        bone.name,
      )
    )
      continue;
    const k = classify(bone.name);
    const { x, y, z } = root
      .worldToLocal(bone.getWorldPosition(new Vector3()))
      .multiplyScalar(100);
    if (bone.name.startsWith("foot"))
      bone.userData.soleHeight = sizes[body === "female" ? 0 : 1].ankle / 100;
    positions.set(
      bone,
      new Vector3(
        ...warp(x, y, z, k === 1, Number(k === 2), Number(k === 3)),
      ).multiplyScalar(0.01),
    );
  }
  for (const [bone, p] of positions)
    bone.position.copy(p).sub(positions.get(bone.parent as Bone) ?? new Vector3());
  root.updateWorldMatrix(true, true);
  skeleton.calculateInverses();
  skeleton.init();
  for (const g of geometry) {
    const p = g.getAttribute("position"),
      ids = g.getAttribute("skinIndex"),
      weights = g.getAttribute("skinWeight");
    const sets = [{ ids, weights }];
    if (g.hasAttribute("skinIndex1"))
      sets.push({
        ids: g.getAttribute("skinIndex1"),
        weights: g.getAttribute("skinWeight1"),
      });
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) * 100,
        y = p.getY(i) * 100,
        z = p.getZ(i) * 100;
      let head = 0,
        arm = 0,
        leg = 0;
      for (const set of sets)
        for (let j = 0; j < 4; j++) {
          const weight = set.weights.getComponent(i, j);
          if (!weight) continue;
          const k = kinds[set.ids.getComponent(i, j)];
          if (k === 1) head += weight;
          if (k === 2) arm += weight;
          if (k === 3) leg += weight;
        }
      const [u, v, w] = warp(x, y, z, head > 0.5, arm, leg, true);
      p.setXYZ(i, u / 100, v / 100, w / 100);
      if (
        y < 8 &&
        z > 7 &&
        leg > 0.999 &&
        weights.getX(i) > 0.999 &&
        bones[ids.getX(i)]?.name.startsWith("foot")
      ) {
        const toe = toes[x > 0 ? 1 : 0];
        if (toe === undefined) throw new Error("Missing toe joint");
        const roll = min(1, (z - 7) / 6);
        used.add(toe);
        ids.setY(i, toe);
        weights.setXY(i, 1 - roll, roll);
      }
    }
    g.boundingBox = null;
    g.boundingSphere = null;
  }
};
