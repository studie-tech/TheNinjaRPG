import { Euler, MathUtils, type Mesh, type Object3D, Quaternion, Vector3 } from "three";
import type { FittedAttachment } from "@/libs/rendering/world3d/fittedAttachment";
import type { FittedPart } from "@/libs/rendering/world3d/fittedClothing";
import { bindFittedStow } from "@/libs/rendering/world3d/fittedStow";
import type {
  CharacterAnimationName,
  CharacterBody,
} from "@/validators/characterSprites";

/** Seat the blade behind the right arm before binding the fall to its rest pose. */
export const bindRightStow = (
  mesh: Mesh,
  body: CharacterBody,
  weapon: FittedAttachment,
  parts: readonly FittedPart[],
  throws = false,
) => {
  const male = body === "male";
  const sword = weapon.profile === "sword" || weapon.profile === "katana";
  const pin = new Vector3(sword ? 0.112 : 0.055, 0, 0).applyQuaternion(mesh.quaternion);
  const pivot = new Vector3();
  const turn = new Quaternion();
  const angles = new Euler();
  const tilt = (x: number, y: number, z: number) => {
    if (x === 0 && y === 0 && z === 0) return;
    const rad = MathUtils.DEG2RAD;
    turn.setFromEuler(angles.set(x * rad, y * rad, z * rad));
    mesh.position.add(pin).sub(pivot.copy(pin).applyQuaternion(turn));
    mesh.quaternion.premultiply(turn);
  };
  // The cloak lifts the scabbard behind the elbow. Limit its swing so the
  // tip does not cut back through the fabric on the throw.
  const overCloak =
    male && throws && weapon.profile === "katana" && parts.includes("hooded-cloak");
  if (male && sword) {
    if (overCloak) mesh.position.z -= 0.027;
    mesh.position.z -= weapon.profile === "katana" ? 0.005 : 0.003;
    if (throws && weapon.profile === "katana" && parts.includes("leather"))
      mesh.position.x += 0.003;
  }
  if (!male && sword) {
    if (throws && weapon.profile === "katana") {
      // Pivot the grip below the helmet rim, clear of the casting arm,
      // and the tip behind the spare projectile on the walking hips.
      mesh.position.x += 0.0015;
      mesh.position.y -= 0.016;
      mesh.position.z -= 0.0145;
      tilt(4.5, 0, -12);
    } else {
      mesh.position.y -= 0.008;
      if (throws) mesh.position.z += 0.0035;
    }
  }
  if (!male && !sword) {
    mesh.position.y -= 0.019;
    mesh.position.z -= 0.003;
    tilt(0, 0, -5);
  }
  const position = mesh.position.clone();
  const rotation = mesh.quaternion.clone();
  const recoil = overCloak
    ? undefined
    : bindFittedStow(mesh, body, weapon, "Hurt", parts);
  const cast = bindFittedStow(mesh, body, weapon, "Spellcast", parts);
  // Elbow depth is measured in the strap's frame, including during an
  // interrupted wind-up. The arm can still be behind the shoulder when
  // the displayed motion has already changed to recoil or a fall.
  const elbow = new Vector3();
  let forearm: Object3D | undefined;
  const elbowLift = (fallback: number) => {
    forearm ??= mesh.parent?.getObjectByName("RightForeArm");
    const arm = forearm?.parent;
    const shoulder = arm?.parent;
    if (!forearm || !arm || !shoulder) return fallback;
    elbow
      .copy(forearm.position)
      .applyQuaternion(arm.quaternion)
      .add(arm.position)
      .applyQuaternion(shoulder.quaternion)
      .add(shoulder.position);
    return MathUtils.smoothstep(-elbow.z, 0, 0.11) * (overCloak ? 0.5 : 1);
  };
  const bend = (x: number, y: number, z: number) => {
    const lift = elbowLift(1);
    tilt(x * lift, y * lift, z * lift);
  };
  return (phase: number, motion?: CharacterAnimationName) => {
    if (motion === "die" && (!throws || !sword || phase > 0)) return;
    mesh.position.copy(position);
    mesh.quaternion.copy(rotation);
    // Carry the spare along the inner edge of the quiver during the draw.
    if (male && motion === "shoot") {
      mesh.position.x += 0.03;
      mesh.position.z -= 0.012;
      tilt(-12, 0, sword ? -18 : 0);
    }
    if (motion === "hurt") recoil?.(phase);
    if (motion === "spellcast") {
      cast?.(phase);
      if (male && !sword)
        mesh.position.x -=
          0.0045 *
          MathUtils.smoothstep(phase, 0.035, 0.1) *
          (1 - MathUtils.smoothstep(phase, 0.62, 0.75));
    }
    if (!sword) {
      // Let the locks clear the hilt as the guard leans forward, then
      // carry the short sheath past the back buckle.
      if (!male && motion === "block" && parts.includes("belt"))
        mesh.position.z -= 0.009 * MathUtils.smoothstep(phase, 0, 0.06);
      return;
    }
    if (motion === "throw") turnThrowSword(body, phase, bend);
    else if (
      throws &&
      (motion === "combat" ||
        motion === "die" ||
        ((motion === "hurt" || motion === "spellcast") && phase < 0.1))
    )
      turnSword(body, elbowLift(0), tilt);
  };
};

/** Swing about the upper strap while the throwing elbow passes above the shoulder. */
export const turnThrowSword = (
  body: CharacterBody,
  phase: number,
  tilt: StrapTurn,
  amount = 1,
) => {
  const weight =
    MathUtils.smoothstep(phase, 0.12, 0.23) *
    (1 - MathUtils.smoothstep(phase, 0.35, 0.47));
  turnSword(body, weight * amount, tilt);
};

const turnSword = (body: CharacterBody, weight: number, tilt: StrapTurn) => {
  if (body === "male") tilt(-5 * weight, -16 * weight, -14 * weight);
  else tilt(0, 0, -8 * weight);
};

type StrapTurn = (x: number, y: number, z: number) => void;
