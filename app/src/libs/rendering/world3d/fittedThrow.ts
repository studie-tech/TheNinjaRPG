import {
  type AnimationClip,
  AnimationMixer,
  Matrix4,
  type Mesh,
  type Object3D,
  Quaternion,
  type Skeleton,
  Vector3,
} from "three";
import { equippedProjectile, kunaiBalance } from "@/libs/rendering/world3d/combatStar";
import type { FittedAttachment } from "@/libs/rendering/world3d/fittedAttachment";
import type { CharacterBody } from "@/validators/characterSprites";

export const starRelease = 0.775;

const starGrip = {
  male: {
    position: [-0.032327007, -0.028888869, 0.013529849],
    quaternion: [0.327084822, 0.240194725, 0.185223041, 0.8949941],
  },
  female: {
    position: [-0.009769137, -0.041720478, 0.004159024],
    quaternion: [0.077237316, 0.11560783, 0.577774139, 0.804267537],
  },
};

const kunaiGrip = {
  male: {
    position: [-0.037386999, -0.021428984, -0.007385731],
    quaternion: [-0.288818793, 0.352574502, 0.883456832, -0.10853088],
  },
  female: {
    position: [-0.034218206, -0.003903873, -0.003653649],
    quaternion: [-0.09337267, -0.012201886, 0.971330567, 0.218287855],
  },
};

/** Follow the plane between the index and middle fingers even during guard blends.
 * A fixed wrist offset loses the blade as the hand opens. */
export const bindCombatStar = (skeleton: Skeleton, body: CharacterBody) => {
  const hips = skeleton.getBoneByName("Hips");
  const hand = skeleton.getBoneByName("RightHand");
  const index = skeleton.getBoneByName("RightHandIndex1");
  const middle = skeleton.getBoneByName("RightHandMiddle1");
  const indexEnd = skeleton.getBoneByName("RightHandIndex2");
  const middleEnd = skeleton.getBoneByName("RightHandMiddle2");
  if (
    !hips ||
    !hand ||
    index?.parent !== hand ||
    middle?.parent !== hand ||
    indexEnd?.parent !== index ||
    middleEnd?.parent !== middle
  )
    throw new Error("Missing throwing sockets");
  let holster: Object3D | undefined;
  const find = () => {
    const item = hips.children.find(
      (part) =>
        part.name === "Shuriken" ||
        part.name === "Kunai" ||
        part.name === "ThrownDagger",
    );
    if (!item) throw new Error("Missing equipped projectile");
    if (item.name === "ThrownDagger") {
      holster = hips.children.find((part) => part.name === "ThrownDaggerStowed");
      if (!holster) throw new Error("Missing throwing dagger holster");
    }
    return item;
  };
  let star = find();
  // Pinch the dagger's pommel ring between the opening fingers.
  const grip =
    star.name === "ThrownDagger"
      ? {
          position: [0.002, -0.061, 0],
          quaternion: [0, 0, -Math.SQRT1_2, Math.SQRT1_2],
        }
      : star.name === "Kunai"
        ? kunaiGrip[body]
        : starGrip[body];
  const beltPosition = star.position.clone();
  const beltRotation = star.quaternion.clone();
  const offset = new Vector3().fromArray(grip.position);
  const rotation = new Quaternion().fromArray(grip.quaternion);
  const first = new Vector3(),
    second = new Vector3();
  const x = new Vector3(),
    y = new Vector3(),
    z = new Vector3();
  const basis = new Matrix4(),
    orientation = new Quaternion();
  return (time: number | undefined, equipped: boolean) => {
    // A detail swap replaces attachment meshes under the same bones.
    if (!star.parent) star = find();
    // A recovering guard crosses the chest before the dagger clears the belt.
    const stowed = time === undefined || (!!holster && time < 0.1);
    if (holster) holster.visible = equipped && stowed;
    if (stowed) {
      if (star.parent !== hips) {
        hips.add(star);
        star.position.copy(beltPosition);
        star.quaternion.copy(beltRotation);
      }
      star.visible = equipped && !holster;
      return;
    }
    if (star.parent !== hand) hand.add(star);
    first.copy(indexEnd.position).applyQuaternion(index.quaternion);
    second.copy(middleEnd.position).applyQuaternion(middle.quaternion);
    y.addVectors(first, second).normalize().negate();
    z.subVectors(index.position, middle.position)
      .multiplyScalar(2)
      .add(first)
      .sub(second);
    x.crossVectors(y, z).normalize();
    z.crossVectors(x, y);
    orientation.setFromRotationMatrix(basis.makeBasis(x, y, z));
    star.quaternion.multiplyQuaternions(orientation, rotation);
    star.position
      .copy(offset)
      .applyQuaternion(orientation)
      .addScaledVector(index.position, 0.5)
      .addScaledVector(middle.position, 0.5);
    star.visible = time < starRelease - 1e-6;
  };
};

const launches = {
  Shuriken: {
    male: {
      velocity: [-0.74914, 0.22004, 9.92989],
      spin: [23.04236, -2.54725, -2.38444],
      balance: 0,
      radius: 0.07,
    },
    female: {
      velocity: [-0.37438, 0.16641, 8.13154],
      spin: [25.28749, -2.32968, 0.98236],
      balance: 0,
      radius: 0.07,
    },
  },
  Kunai: {
    male: {
      velocity: [-0.694616044, 0.340165076, 9.512964785],
      spin: [20.3538487, -0.6495069, -1.4372383],
      balance: kunaiBalance.male,
      radius: 0.094,
    },
    female: {
      velocity: [-0.71868566, 0.90482582, 8.01270579],
      spin: [18.7280015, -2.255344, -1.3110109],
      balance: kunaiBalance.female,
      radius: 0.086,
    },
  },
} as const;

/** Switch a supported belt projectile to its throwing socket. */
export const drawFittedProjectile = (item: FittedAttachment): FittedAttachment =>
  item.socket === "Hips" &&
  (item.profile === "shuriken" || item.profile === "weapon-c8b41947d7")
    ? { ...item, socket: "RightHand" }
    : item;

/** Rotate the sheath around the jacket loop so the raised elbow clears its guard. */
export const turnThrowSheath = (mesh: Mesh) => {
  const turn = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    (-8 * Math.PI) / 180,
  );
  const pivot = new Vector3(0.112, 0, 0).applyQuaternion(mesh.quaternion);
  mesh.position.add(pivot).sub(pivot.applyQuaternion(turn));
  mesh.quaternion.premultiply(turn);
};

/** Measure the release on the equipped, grounded pose before mounting the actor.
 * The launch stays in actor space when the portrait turns or seeks backwards. */
export const bindFittedThrow = (
  root: Object3D,
  body: CharacterBody,
  clip: AnimationClip,
  ground: () => void,
) => {
  const hand = root.getObjectByName("RightHand");
  const item = equippedProjectile(hand);
  if (!hand || !item || (item.name !== "Shuriken" && item.name !== "Kunai"))
    throw new Error("Missing fitted projectile");
  let mesh = item;
  const launch = launches[item.name][body];
  const grip = mesh.position.clone(),
    grasp = mesh.quaternion.clone();
  const axis = new Vector3(...launch.spin);
  const rate = axis.length();
  axis.normalize();
  const velocity = new Vector3(...launch.velocity);
  const offset = new Vector3();
  const mixer = new AnimationMixer(root);
  let origin: Vector3, rotation: Quaternion;
  try {
    mixer.clipAction(clip).play();
    mixer.setTime(starRelease);
    ground();
    rotation = mesh.getWorldQuaternion(new Quaternion());
    origin = mesh
      .getWorldPosition(new Vector3())
      .add(offset.set(launch.balance, 0, 0).applyQuaternion(rotation));
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
  }

  return (time: number) => {
    // A portrait detail change remounts the projectile on the hand, even in flight.
    if (!mesh.parent) {
      const replacement = equippedProjectile(hand);
      if (!replacement) return;
      mesh = replacement;
    }
    const dt = time - starRelease;
    if (dt <= 0) {
      if (mesh.parent !== hand) hand.add(mesh);
      mesh.position.copy(grip);
      mesh.quaternion.copy(grasp);
      mesh.visible = true;
      return;
    }
    if (mesh.parent !== root) root.add(mesh);
    // The kunai tumbles about the blade's balance point, not the pommel.
    mesh.quaternion.setFromAxisAngle(axis, rate * dt).multiply(rotation);
    mesh.position.copy(origin).addScaledVector(velocity, dt);
    mesh.position.y -= 4.905 * dt * dt;
    mesh.visible = mesh.position.y > launch.radius;
    mesh.position.sub(
      offset.set(launch.balance, 0, 0).applyQuaternion(mesh.quaternion),
    );
    mesh.position.y -= root.position.y;
    mesh.position.divideScalar(root.scale.y);
  };
};
