import {
  BufferAttribute,
  DynamicDrawUsage,
  MathUtils,
  Matrix4,
  type Mesh,
  type Object3D,
  Quaternion,
  Vector3,
} from "three";

// The bound coil precedes the straight grip and brass tie. Open the rings
// on the held copy only; the travel coil and a spare share the source.
const sections = {
  332: { first: 260, count: 52, sides: 4, segments: 20 },
  206: { first: 134, count: 52, sides: 3, segments: 13 },
  116: { first: 60, count: 36, sides: 3, segments: 8 },
} as const;

/** Prepare the whip mesh for bending relative to its handle. */
export const bindWhip = (mesh: Mesh, downward = false, lashDip = 0.95) => {
  const { geometry } = mesh;
  const index = geometry.getIndex();
  const part = index && sections[(index.count / 3) as keyof typeof sections];
  if (!index || !part) throw new Error("Missing whip grip");
  const { first, count, sides, segments } = part;
  const faces = Array.from(index.array.slice(first * 3, (first + count) * 3));
  for (let i = 0; i < segments; i++)
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j,
        b = i * sides + ((j + 1) % sides);
      faces.push(a, b, b + sides, a, b + sides, a + sides);
    }
  geometry.setIndex(faces);
  const position = geometry.getAttribute("position");
  if (!(position instanceof BufferAttribute)) throw new Error("Missing whip vertices");
  position.setUsage(DynamicDrawUsage);
  const throat = new Vector3();
  const end = index.getX((first + count - 2) * 3);
  for (let i = end; i < end + 4; i++)
    throat.add(new Vector3().fromBufferAttribute(position, i));
  throat.multiplyScalar(0.25);
  const local = new Matrix4(),
    inverse = new Matrix4();
  const current = new Vector3(),
    forward = new Vector3(),
    point = new Vector3();
  const cross = new Vector3(),
    up = new Vector3();
  // Once the tip turns past vertical, bend closer to the handle so
  // the lash can reach the lower guard without stretching the cord.
  const bend = downward ? MathUtils.smoothstep(lashDip, Math.PI / 2, 1.77) : 0;
  // Delay the stroke along the cord. Absolute clip time keeps the cast,
  // the return and the slack identical on a seek or a detail change.
  const sample = (root: Object3D, time: number) => {
    mesh.updateWorldMatrix(true, false);
    local.copy(root.matrixWorld).invert().multiply(mesh.matrixWorld);
    inverse.copy(local).invert();
    current.copy(throat).applyMatrix4(local);
    forward.set(1, 0, 0).transformDirection(local);
    const heading = Math.atan2(forward.x, forward.z);
    const angle = Math.asin(forward.y);
    const step = 0.806 / segments;
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const t = time - u * 0.095;
      const swing =
        MathUtils.smoothstep(t, 0.22, 0.47) * (1 - MathUtils.smoothstep(t, 0.62, 0.85));
      const back =
        MathUtils.smoothstep(t, 1.02, 1.17) * (1 - MathUtils.smoothstep(t, 1.25, 1.51));
      const yaw = heading + u * (-0.78 * swing + 1.05 * back);
      const slack = MathUtils.smoothstep(u, 0, 0.48 - 0.33 * (bend * swing));
      let pitch = MathUtils.lerp(angle, -1.47 + 0.12 * Math.sin(u * 4), slack);
      // Dip the lash through the outward sweep. The hand, handle and
      // return stroke follow the standing attack.
      const dip = downward ? lashDip * swing : 0;
      pitch = MathUtils.lerp(pitch, 0.2 - 0.18 * u - dip, (swing + back) * slack);
      const r = 0.0086 - 0.005 * u;
      const descent = Math.min(1, Math.max(0, (current.y - r) / step));
      pitch = Math.max(pitch, -Math.asin(descent));
      forward.set(
        Math.sin(yaw) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(yaw) * Math.cos(pitch),
      );
      cross.set(Math.cos(yaw), 0, -Math.sin(yaw));
      up.crossVectors(forward, cross);
      if (i) current.addScaledVector(forward, step);
      for (let j = 0; j < sides; j++) {
        const a = (j * 2 * Math.PI) / sides;
        point
          .copy(current)
          .addScaledVector(cross, r * Math.cos(a))
          .addScaledVector(up, r * Math.sin(a))
          .applyMatrix4(inverse);
        position.setXYZ(i * sides + j, point.x, point.y, point.z);
      }
    }
    position.needsUpdate = true;
    geometry.computeBoundingSphere();
  };
  return { gripIndices: count * 3, sample };
};

/** The links and weight swing from the last eye on the grip. Use the same
 * hinge at each detail level, including the single distant chain strip. */
export const bindFlail = (mesh: Mesh) => {
  const { geometry } = mesh;
  const position = geometry.getAttribute("position");
  const section = geometry.index && flailSections[geometry.index.count / 3];
  if (!section || !(position instanceof BufferAttribute))
    throw new Error("Missing flail links");
  position.setUsage(DynamicDrawUsage);
  const rest = position.clone();
  const local = new Matrix4();
  const forward = new Vector3();
  const hinge = new Vector3(-0.027, 0, 0);
  const axis = new Vector3(),
    point = new Vector3();
  const up = new Vector3(0, 1, 0);
  const rotation = new Quaternion();
  let angle = 0;
  const sample = (root: Object3D, time: number) => {
    mesh.updateWorldMatrix(true, false);
    local.copy(root.matrixWorld).invert().multiply(mesh.matrixWorld);
    const height = point.copy(hinge).applyMatrix4(local).y;
    forward.set(1, 0, 0).transformDirection(local);
    const swing =
      MathUtils.smoothstep(time, 0.18, 0.43) *
      (1 - MathUtils.smoothstep(time, 0.67, 0.94));
    const reverse =
      MathUtils.smoothstep(time, 0.94, 1.14) *
      (1 - MathUtils.smoothstep(time, 1.32, 1.6));
    const drop = MathUtils.smoothstep(height, 0.09, 0.38) * (1 - swing - reverse);
    up.set(-MathUtils.clamp(point.x * 2, -0.65, 0.65), 1, 0).normalize();
    const next =
      drop * Math.min(0.92, Math.acos(MathUtils.clamp(-forward.dot(up), -1, 1)));
    if (!next && !angle) return;
    angle = next;
    axis.crossVectors(forward, up).transformDirection(local.invert());
    if (axis.lengthSq() < 1e-8) axis.set(0, 0, 1);
    rotation.setFromAxisAngle(axis, -angle);
    for (let i = 0; i < section.end; i++) {
      if (i >= section.grip && i < section.head) continue;
      point
        .fromBufferAttribute(rest, i)
        .sub(hinge)
        .applyQuaternion(rotation)
        .add(hinge);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    position.needsUpdate = true;
    geometry.computeBoundingSphere();
  };
  return { gripIndices: undefined, sample };
};
const flailSections: Partial<
  Record<number, { grip: number; head: number; end: number }>
> = {
  298: { grip: 108, head: 124, end: 188 },
  214: { grip: 60, head: 76, end: 140 },
  86: { grip: 8, head: 24, end: 64 },
};
