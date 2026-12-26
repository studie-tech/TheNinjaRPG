import {
  MathUtils,
  Matrix3,
  Matrix4,
  Mesh,
  type Object3D,
  Quaternion,
  Vector3,
} from "three";
import type { CharacterBody } from "@/validators/characterSprites";

export const kunaiBalance = { male: 0.022, female: 0.02002 };

/** Locate the carried mesh that gives a thrown weapon its starting point. */
export const equippedProjectile = (root: Object3D | undefined) => {
  const part =
    root?.getObjectByName("Shuriken") ??
    root?.getObjectByName("Kunai") ??
    root?.getObjectByName("ThrownDagger");
  return part instanceof Mesh ? part : undefined;
};

/** The actor retains its equipped detail until the flight is disposed. */
export const createCombatStar = (
  root: Object3D,
  target: Vector3,
  container: Object3D,
  start: number,
  duration: number,
  body: CharacterBody,
) => {
  const grip = equippedProjectile(root.getObjectByName("RightHand"));
  if (!grip || !Number.isFinite(duration) || duration <= 0) return;

  // Sample the hidden grip once. Later poses and camera changes cannot drag the shot.
  container.updateWorldMatrix(true, false);
  grip.updateWorldMatrix(true, false);
  const inverse = new Matrix4().copy(container.matrixWorld).invert();
  const basis = new Matrix3().setFromMatrix4(
    new Matrix4().multiplyMatrices(inverse, root.matrixWorld),
  );
  const origin = new Vector3(),
    orientation = new Quaternion(),
    destination = target.clone();
  const star = grip.clone(false);
  inverse.multiply(grip.matrixWorld).decompose(origin, orientation, star.scale);
  orientation.normalize();
  // Actor-space launch tangents clear the opening fingers at each level of detail.
  const kunai = grip.name === "Kunai";
  const velocity = (
    body === "male"
      ? new Vector3(-1.76, -1.9, 10.46)
      : kunai
        ? new Vector3(-2.28, -1.35, 9.12)
        : new Vector3(-0.76, -0.08, 12.23)
  ).applyMatrix3(basis);
  const axis = new Vector3(16.82, 10, 13.48);
  const spin = axis.length();
  axis.applyMatrix3(basis).normalize();
  const scale = new Vector3(0, 1, 0).applyMatrix3(basis).length();
  const halfGravity = 4.905 * scale;
  // A knife tumbles around the blade's balance point. Its pivot starts off-centre
  // so the world-space mesh stays exactly in the fingers at release.
  const balance = kunai ? kunaiBalance[body] * scale : 0;
  const offset = new Vector3(balance, 0, 0);
  if (balance) origin.add(offset.applyQuaternion(orientation));
  const update = (now: number) => {
    if (!star.parent) return false;
    const elapsed = MathUtils.clamp(now - start, 0, duration);
    const seconds = elapsed / 1000;
    // Leave the hand along the release tangent, then join the timed ballistic arc.
    const lead = 1 - MathUtils.smoothstep(elapsed, 0, Math.min(150, duration));
    star.position.lerpVectors(origin, destination, elapsed / duration);
    star.position.y += halfGravity * seconds * ((duration - elapsed) / 1000);
    star.position.lerp(origin, lead).addScaledVector(velocity, lead * seconds);
    star.quaternion.setFromAxisAngle(axis, spin * seconds).multiply(orientation);
    if (balance)
      star.position.sub(offset.set(balance, 0, 0).applyQuaternion(star.quaternion));
    star.visible = now >= start && elapsed < duration;
    return elapsed < duration;
  };
  container.add(star);
  update(start);
  return { update, dispose: () => star.removeFromParent() };
};
