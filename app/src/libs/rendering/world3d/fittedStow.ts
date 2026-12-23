import { Euler, MathUtils, Matrix4, type Mesh, Quaternion, Vector3 } from "three";
import { setSilhouetteIndexCount } from "@/libs/rendering/world3d/characterSilhouette";
import type { FittedAttachment } from "@/libs/rendering/world3d/fittedAttachment";
import items from "@/libs/rendering/world3d/fittedAttachments.json";
import type { FittedPart } from "@/libs/rendering/world3d/fittedClothing";
import type { CharacterBody } from "@/validators/characterSprites";

export type StowMotion = "Hurt" | "Spellcast";

/** The strap yields under the raised shoulder until the hand opens. */
export const daggerThrowShift = (phase: number) =>
  0.003 *
  MathUtils.smoothstep(phase, 0.025, 0.08) *
  (1 - MathUtils.smoothstep(phase, 0.265, 0.35));

// The two falls roll toward opposite shoulders. Land beside the hip, clear of
// the moving forearm. Distances are in metres, times in fractions of the fall.
const landing = {
  LeftStow: {
    male: {
      broad: {
        x: -0.525,
        z: -1.405,
        yaw: -1.99,
        release: 0.455,
        settle: 0.588,
        lead: 0.009,
        lift: 0,
        tilt: 0,
      },
      sword: {
        x: -0.488,
        z: -1.26,
        yaw: -1.99,
        release: 0.455,
        settle: 0.59,
        lead: 0.005,
        lift: 0,
        tilt: 0.18,
      },
      dagger: {
        x: -0.36,
        z: -1.24,
        yaw: -1.92,
        release: 0.47,
        settle: 0.59,
        lead: 0.005,
        lift: 0,
        tilt: 0,
      },
    },
    female: {
      broad: {
        x: 0.84,
        z: -1.08,
        yaw: 1.56,
        release: 0.32,
        settle: 0.451,
        lead: 0.022,
        lift: 0.056,
        tilt: 0,
      },
      sword: {
        x: 0.801,
        z: -1.015,
        yaw: 1.56,
        release: 0.325,
        settle: 0.454,
        lead: 0.012,
        lift: 0.028,
        tilt: 0,
      },
      dagger: {
        x: 0.69,
        z: -1.18,
        yaw: 1.33,
        release: 0.306,
        settle: 0.445,
        lead: 0.012,
        lift: 0.028,
        tilt: 0,
      },
    },
  },
  RightStow: {
    male: {
      broad: {
        x: -0.55,
        z: -1.49,
        yaw: -1.75,
        release: 0.44,
        settle: 0.552,
        lead: 0.012,
        lift: 0.024,
        tilt: 0,
      },
      sword: {
        x: -0.55,
        z: -1.49,
        yaw: -1.75,
        release: 0.44,
        settle: 0.552,
        lead: 0.012,
        lift: 0.024,
        tilt: 0.14,
      },
      dagger: {
        x: -0.4,
        z: -1.4,
        yaw: -2.14,
        release: 0.483,
        settle: 0.609,
        lead: 0.004,
        lift: 0.01,
        tilt: 0.094,
      },
    },
    female: {
      broad: {
        x: -0.35,
        z: -1.34,
        yaw: -2.14,
        release: 0.29,
        settle: 0.422,
        lead: 0.015,
        lift: 0.035,
        tilt: 0,
      },
      sword: {
        x: -0.29,
        z: -1.29,
        yaw: -1.93,
        release: 0.285,
        settle: 0.412,
        lead: 0.022,
        lift: 0.021,
        tilt: 0,
      },
      dagger: {
        x: -0.205,
        z: -1.23,
        yaw: -1.7,
        release: 0.31,
        settle: 0.435,
        lead: 0.01,
        lift: 0.02,
        tilt: 0,
      },
    },
  },
};

const socketLanding = {
  maleHooks: { release: 0.39, land: 0.565, x: -1.02, z: -0.88, yaw: 0 },
  maleBow: { release: 0.46, land: 0.61, x: 0.72, z: -0.6, yaw: 0 },
  maleQuiver: { release: 0.36, land: 0.525, x: 0.96, z: -1.04, yaw: 0 },
  outerSling: { release: 0.378, land: 0.55, x: 1.28, z: -0.68, yaw: 0 },
  maleSling: { release: 0.465, land: 0.61, x: 0.88, z: -0.86, yaw: 0 },
  maleFrame: { release: 0.481, land: 0.608, x: 1.035, z: -1.08, yaw: -0.705 },
  femaleWheel: { release: 0.201, land: 0.392, x: -0.83, z: -1.61, yaw: -0.705 },
  femaleFrame: { release: 0.266, land: 0.403, x: 1.03, z: -1.56, yaw: -0.705 },
  malePack: { release: 0.481, land: 0.608, x: 0.835, z: -0.78, yaw: -0.705 },
  maleOffhand: { release: 0.591, land: 0.67, x: 0.765, z: -1.705, yaw: -0.5 },
  // Land outside the fingertips as the wrist turns palm up.
  maleBuckler: { release: 0.635, land: 0.704, x: 0.675, z: -2.07, yaw: 0.65 },
  maleShield: { release: 0.646, land: 0.69, x: -0.56, z: -2.07, yaw: 0.65 },
  femaleShield: { release: 0.48, land: 0.545, x: -0.37, z: -1.87, yaw: 0.12 },
  femaleStaff: { release: 0.238, land: 0.417, x: 1.08, z: -1.51, yaw: 1.52 },
  femaleMirror: { release: 0.492, land: 0.544, x: 0.614, z: -2.09, yaw: -0.5 },
};

/** Sample from the mount so replay seeks and detail changes use the same release. */
export const bindSocketFall = (
  mesh: Mesh,
  gear: keyof typeof socketLanding | "femaleFan" | "maleScythe" | "maleFan",
  height: number,
  landing?: readonly [number, number, number],
) => {
  const landingKey =
    gear === "maleFan"
      ? "maleBow"
      : gear === "femaleFan"
        ? "femaleFrame"
        : gear === "maleScythe"
          ? "maleSling"
          : gear;
  const { release, land, x, z, yaw } = socketLanding[landingKey];
  const rest = mesh.position.clone();
  const mount = mesh.quaternion.clone();
  const toSocket = new Matrix4();
  const index = mesh.geometry.index;
  const outerPost: Partial<Record<number, number>> =
    items["back-polearm"].heldTriangles;
  const shaft = gear === "outerSling" && index && outerPost[index.count / 3];
  if (shaft) setSilhouetteIndexCount(mesh.geometry, shaft * 3);
  const target = new Vector3();
  const turn = new Quaternion();
  // Back frames rest on their broad outer face, leaving the mount on top.
  const frame =
    landingKey === "maleFrame" ||
    landingKey === "femaleFrame" ||
    landingKey === "femaleWheel";
  const ground = new Quaternion().setFromEuler(
    landing
      ? new Euler(...landing, "YXZ")
      : new Euler(
          gear === "femaleStaff" ? 0 : frame ? -Math.PI / 2 : Math.PI / 2,
          yaw,
          0,
          "YXZ",
        ),
  );
  const points = mesh.geometry.getAttribute("position");
  let clearance = landing ? -Infinity : 0;
  for (let i = 0; i < points.count; i++)
    clearance = Math.max(
      clearance,
      landing
        ? -target
            .fromBufferAttribute(points, i)
            .multiply(mesh.scale)
            .applyQuaternion(ground).y
        : gear === "femaleStaff"
          ? -points.getY(i) * mesh.scale.y
          : points.getZ(i) * mesh.scale.z * (frame ? -1 : 1),
    );

  return (phase: number, bodyMatrix: Matrix4, floor: number) => {
    mesh.position.copy(rest);
    mesh.quaternion.copy(mount);
    if (shaft) mesh.geometry.setDrawRange(0, phase > release ? shaft * 3 : Infinity);
    if (!mesh.parent || phase <= release) return;
    toSocket.copy(mesh.parent.matrixWorld).invert().multiply(bodyMatrix);
    const progress = MathUtils.smoothstep(phase, release, land);
    // The far edge sweeps below the pivot as the frame turns over.
    // The scythe hook needs additional lift to clear the shoulder and cape.
    const lift =
      (gear === "maleHooks"
        ? 0.06
        : gear === "maleScythe" || gear === "outerSling"
          ? 0.55
          : gear === "maleSling" || gear === "maleQuiver"
            ? 0.28
            : landingKey === "maleBow"
              ? 0.14
              : frame
                ? 0.285
                : gear === "malePack"
                  ? 0.032
                  : 0) *
      (1 - progress);
    target.set(x / height, floor + clearance + lift, z / height).applyMatrix4(toSocket);
    mesh.position.lerp(target, progress);
    // Slip the pin up out of the hanging locks before the fan turns over.
    if (gear === "femaleFan") mesh.position.y += 0.3 * progress * (1 - progress);
    if (gear === "malePack") {
      // Slip below the leading arm before rolling sideways.
      const clear = progress * (1 - progress) * (1 - progress);
      mesh.position.y -= 0.46 * clear;
      mesh.position.z -= 0.32 * clear;
    }
    // Pull both hooks clear of the collar before they slide sideways.
    if (gear === "maleHooks") {
      mesh.position.x = MathUtils.lerp(
        rest.x,
        mesh.position.x,
        MathUtils.smoothstep(progress, 0.018, 0.235),
      );
      mesh.position.y -= 0.05 * progress * (1 - progress);
      mesh.position.z -= 0.4 * progress * (1 - progress);
    }
    // The shoulder moves under the sling before it slips off the back.
    if (landingKey === "maleBow" || gear === "maleQuiver")
      mesh.position.z -=
        (gear === "maleQuiver" ? 0.132 : 0.22) * progress * (1 - progress);
    if (landingKey === "maleSling" || gear === "outerSling")
      mesh.position.z -=
        (gear === "maleScythe" || gear === "outerSling" ? 0.7 : 0.38) *
        progress *
        (1 - progress);

    // Clear the trailing cape before the staff or halo settles flat.
    if (gear === "femaleWheel") mesh.position.z -= 0.45 * progress * (1 - progress);
    if (gear === "femaleStaff") {
      mesh.position.z -= 0.54 * progress * (1 - progress);
      mesh.position.x += 0.32 * progress * (1 - progress);
    }
    mesh.quaternion.slerp(
      turn.setFromRotationMatrix(toSocket).multiply(ground),
      MathUtils.smoothstep(phase, release, land - 0.01),
    );
  };
};

// The bow lies diagonally below the casting elbow. The quiver rolls off first
// so the two can come to rest on their own edges outside the falling shoulder.
const archerMounts = {
  scarf: { offset: [0.003, 0, 0], turn: [0.15, -0.18, -0.24] },
  fringe: { offset: [0.006, 0, -0.023], turn: [0.01, -0.18, -0.32] },
  mantle: { offset: [0.009, -0.016, -0.003], turn: [0.143237, 0.109499, -0.255343] },
} as const;

/** Register the bow or quiver mount used during a fall. */
export const bindArcherFall = (
  mesh: Mesh,
  profile: "archer-quiver" | "field-archer-bow",
  mount: keyof typeof archerMounts,
  height: number,
  distant: boolean,
) => {
  if (profile === "archer-quiver") {
    if (mount === "mantle") mesh.position.add(new Vector3(0, 0.008, -0.007));
    if (mount === "scarf" && distant) mesh.position.y -= 0.021;
    return bindSocketFall(mesh, "maleQuiver", height, [
      0.3714,
      (7 * Math.PI) / 6,
      -3.1154,
    ]);
  }
  const { offset, turn } = archerMounts[mount];
  mesh.position.add(new Vector3(...offset));
  mesh.quaternion.premultiply(new Quaternion().setFromEuler(new Euler(...turn)));
  return bindSocketFall(mesh, "maleBow", height, [
    -0.5978,
    (11 * Math.PI) / 12,
    -Math.PI,
  ]);
};

// Mount each shaft against the upper back, with the longer end clear of the casting wrist.
// The landing angles put the hilt and the head on the same support plane.
const slungWeapons = {
  "pyre-scythe": {
    offset: [0, 0, -0.016],
    turn: [-0.08, -0.1, 0],
    landing: [Math.PI / 2, (7 * Math.PI) / 6, 0],
  },
  "back-mounted-staff": {
    offset: [0, 0.015, -0.026],
    turn: [-0.1, 0, -0.15],
    landing: [-3.0975, 0.262, 0.0018],
  },
  "back-polearm": {
    offset: [0.02, 0, -0.025],
    turn: [-0.17, 0, -0.25],
    landing: [-3.0491, 0, 0.0265],
  },
  "cask-hammer": {
    offset: [0.02, 0.016, -0.021],
    turn: [-0.2, -0.27, -0.35],
    landing: [-1.3245, -Math.PI / 4, 0.2702],
  },
  "swept-katana": {
    offset: [0.03, 0, -0.03],
    turn: [-0.22, -0.15, -1],
    landing: [-2.9673, -2.88, 1.2122],
  },
} as const;

/** Register the fall placement for an inner or outer back-mounted weapon. */
export const bindBackFall = (
  mesh: Mesh,
  profile: keyof typeof slungWeapons,
  height: number,
  outer = false,
) => {
  const { offset, turn, landing } = slungWeapons[profile];
  mesh.position.add(new Vector3(...offset));
  mesh.quaternion.premultiply(new Quaternion().setFromEuler(new Euler(...turn)));
  return bindSocketFall(
    mesh,
    outer ? "outerSling" : profile === "pyre-scythe" ? "maleScythe" : "maleSling",
    height,
    landing,
  );
};

/** Keep the instruments strapped to the pack as it rolls off the shoulder. */
export const bindPackFall = (pack: Mesh, tools: Mesh[], height: number) => {
  const drop = bindSocketFall(pack, "malePack", height);
  const start = pack.position.clone();
  const inverse = pack.quaternion.clone().invert();
  const rotation = new Quaternion();
  let moved = false;
  const mounts = tools.map((mesh) => ({
    mesh,
    offset: mesh.position.clone().sub(start),
    turn: mesh.quaternion.clone(),
  }));
  return (phase: number, body: Matrix4, floor: number) => {
    const active = phase > socketLanding.malePack.release;
    if (!moved && !active) return;
    moved = active;
    drop(phase, body, floor);
    rotation.copy(pack.quaternion).multiply(inverse);
    for (const { mesh, offset, turn } of mounts) {
      mesh.position.copy(offset).applyQuaternion(rotation).add(pack.position);
      mesh.quaternion.copy(rotation).multiply(turn);
    }
  };
};

/** Spread the loose ends behind the hips before the fastener comes free.
 * The fall plane is in body coordinates and the rest cut is in socket space. */
export const bindTrain = (mesh: Mesh, wings: boolean) => {
  const pos = mesh.geometry.getAttribute("position"),
    rest = pos.clone();
  const toBody = new Matrix4(),
    toTrain = new Matrix4(),
    p = new Vector3(),
    target = new Vector3();
  let folded = false;
  return (phase: number, body: Matrix4, floor: number) => {
    const broad = MathUtils.smoothstep(
      phase,
      wings ? 0.315 : 0.25,
      wings ? 0.435 : 0.42,
    );
    if (!broad && !folded) return;
    const release = MathUtils.smoothstep(phase, 0.395, 0.465);
    folded = broad > 0;
    if (folded) {
      toBody.copy(body).invert().multiply(mesh.matrixWorld);
      toTrain.copy(toBody).invert();
    }
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(rest, i);
      if (folded) {
        const u = MathUtils.lerp(
          release,
          broad,
          MathUtils.smoothstep(p.length(), 0.094, 0.25),
        );
        const x = p.x,
          y = p.y,
          z = p.z;
        const spread = Math.sign(x) * MathUtils.smoothstep(Math.abs(x), 0.008, 0.06);
        target.set(
          (wings ? 0.213 : 0.225) + x * 1.14 + (wings ? y : -z) * spread * 0.48,
          floor +
            0.001 +
            0.036 *
              MathUtils.smoothstep(Math.abs(x), 0.22, 0.42) *
              (1 + 0.55 * Math.sin(24 * y)),
          wings ? -0.736 - 0.24 * y : -0.678 - 0.45 * y + 0.06 * x,
        );
        p.applyMatrix4(toBody).lerp(target, u);
        p.y = Math.max(p.y, floor + 0.002);
        p.applyMatrix4(toTrain);
      }
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    pos.needsUpdate = true;
  };
};
/** Bend the tails out from under the falling hip. The collar stays sewn
 * to the neck wrap. Always start from the neutral cut, including on seeks. */
export const bindFieldScarf = (
  mesh: Mesh,
  style: "scarf" | "mantle" | "cloak" | "split" | "layered" = "scarf",
  splitLayer = false,
) => {
  const pos = mesh.geometry.getAttribute("position");
  const rest = pos.clone();
  const point = new Vector3(),
    toBody = new Matrix4(),
    toScarf = new Matrix4();
  let folded = false;
  return (phase: number, body: Matrix4, floor: number) => {
    const angle =
      // The split train swings to the right as the wearer lands on the hip.
      style === "split" || splitLayer
        ? -1.46 * MathUtils.smoothstep(phase, 0.28, 0.46)
        : (style === "cloak" || style === "layered" ? 0.86 : -1.28) *
          MathUtils.smoothstep(phase, 0.5, 0.62);
    if (!angle && !folded) return;
    folded = !!angle;
    if (folded) {
      toBody.copy(body).invert().multiply(mesh.matrixWorld);
      toScarf.copy(toBody).invert();
    }
    const seam = 0.094,
      bend = 0.115;
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(rest, i);
      const length = seam - point.y;
      // The mantle has a low collar in front. Fold only the rear tails.
      if (angle && length > 0 && (style !== "mantle" || point.z < -0.04)) {
        // Follow a circular arc at the shoulder and its tangent below the fold.
        const arc = Math.min(length, bend),
          radius = bend / angle,
          turn = (angle * arc) / bend;
        const c = Math.cos(turn),
          s = Math.sin(turn),
          x = point.x,
          y = arc - length;
        point
          .set(
            x * c - y * s + radius * (1 - c),
            seam + x * s + y * c - radius * s,
            point.z - Math.abs(angle) * 0.008 * MathUtils.smoothstep(length, 0, 0.033),
          )
          .applyMatrix4(toBody);
        // Keep some thickness between the two surfaces pressed onto the floor.
        if (style === "layered") point.y = Math.max(point.y, floor + 0.00015);
        else point.y += 0.997 * Math.max(0, floor + 0.0008 - point.y);
        point.applyMatrix4(toScarf);
      } else if (angle && style === "layered") {
        // The raised collar also compresses against the cloak under the neck.
        point.applyMatrix4(toBody);
        point.y = Math.max(point.y, floor + 0.0008);
        point.applyMatrix4(toScarf);
      }
      pos.setXYZ(i, point.x, point.y, point.z);
    }
    pos.needsUpdate = true;
  };
};

/** Sweep under the releasing grip, then roll the tail clear of the floor.
 * Each phase is relative to the hip socket so seeking keeps the root fixed. */
export const bindFoxTail = (mesh: Mesh, body: CharacterBody, folded = false) => {
  const male = body === "male";
  const turn = (pitch: number, yaw: number, roll: number) => {
    const rad = MathUtils.DEG2RAD;
    const angle = new Euler(pitch * rad, yaw * rad, roll * rad, "YXZ");
    return mesh.quaternion.clone().multiply(new Quaternion().setFromEuler(angle));
  };
  const rest = male ? turn(-35, 7, 0) : turn(-31, 0, 0);
  const sweep = male ? turn(-40, -28, 0) : turn(-31, -85, -5);
  const settled = male
    ? new Quaternion().setFromEuler(
        new Euler(0, 89 * MathUtils.DEG2RAD, 86 * MathUtils.DEG2RAD, "YXZ"),
      )
    : folded
      ? turn(-35, -115, 15)
      : turn(30, -100, -60);
  const toSocket = new Matrix4();
  const target = new Quaternion();
  // Walking doubles need space behind the swinging hem.
  const walking = new Matrix4()
    .compose(mesh.position, turn(-30, 3, -75), mesh.scale)
    .toArray();
  walking[14] -= 0.013;
  mesh.quaternion.copy(rest);
  const sample = (phase: number, bodyMatrix: Matrix4) => {
    const mid = male ? 0.43 : 0.32;
    mesh.quaternion.slerpQuaternions(
      rest,
      sweep,
      MathUtils.smoothstep(phase, male ? 0.24 : 0.16, mid),
    );
    if (phase <= mid) return;
    // The male hips turn under the wrist. Keep the brush beside the belt in
    // body space through that roll, while its root follows the hip socket.
    if (male && mesh.parent) {
      toSocket.copy(mesh.parent.matrixWorld).invert().multiply(bodyMatrix);
      target.setFromRotationMatrix(toSocket).multiply(settled);
    } else target.copy(settled);
    mesh.quaternion.slerp(
      target,
      MathUtils.smoothstep(phase, mid, male ? 0.56 : folded ? 0.39 : 0.42),
    );
  };
  return { walking, sample };
};

/** The strap pivots on the spine until the weapon slips free. Sample the
 * landing in body space so it stays grounded through recoil and replay seeks. */
export const bindCombatSheath = (
  mesh: Mesh,
  body: CharacterBody,
  weapon:
    | "katana"
    | "sword"
    | "dagger"
    | "bow"
    | "axe"
    | "flail"
    | "sickle"
    | "whip"
    | "paired-daggers"
    | "fan"
    | "trident"
    | "weapon-a40f5c2bc7"
    | "spear"
    | "club"
    | "saber"
    | "ice-cleaver"
    | "paired-katana"
    | "hachiwara",
  height: number,
  socket: keyof typeof landing,
  opposite?: string,
  outfit?: {
    leather: boolean;
    plate: boolean;
    longHair: boolean;
    rakeBow?: boolean;
    foldTail?: boolean;
    cloakBlades?: boolean;
    narrowCloak?: boolean;
    wheelDagger?: boolean;
    outerAxe?: boolean;
  },
) => {
  const right = socket === "RightStow";
  if (weapon === "katana" && body === "female" && !right) {
    mesh.position.x -= 0.013;
    mesh.position.z -= 0.007;
  }
  const longBlade = weapon === "katana" || weapon === "sword";
  const flat = !longBlade && weapon !== "dagger";
  if (flat && weapon !== "spear" && weapon !== "bow" && (right || body === "female")) {
    // Turn the grip away from the casting elbow. Move the hachiwara's guard
    // inward to clear the upper arm. The fan needs extra
    // clearance above the throwing belt as the hips roll toward the ground.
    const degrees = body === "male" ? -12 : right ? -6 : 4;
    mesh.quaternion.premultiply(
      new Quaternion().setFromEuler(new Euler(0, 0, degrees * MathUtils.DEG2RAD)),
    );
    mesh.position.z -= 0.008;
    if (body === "male" && weapon === "hachiwara") mesh.position.x += 0.023;
    if (body === "male" && weapon === "fan") {
      mesh.position.z -= 0.006;
      mesh.position.y += 0.013;
    }
    if (body === "female" && (right || weapon !== "whip")) {
      mesh.position.y -= 0.02;
      // A lone lash can yield to the belt when the hips fold into a block.
      if (right && weapon === "whip" && !opposite) mesh.position.z -= 0.008;
      mesh.position.x += right ? 0.008 : -0.008;
    }
  }
  // Centre the chain between the moving elbows. With two flails the right
  // handle sits below the hood as the caster bends forward.
  if (weapon === "flail") {
    if (body === "male") {
      mesh.position.y += 0.008;
      mesh.position.x += right ? 0.009 : -0.009;
      mesh.position.z -= right ? 0.004 : 0.007;
    } else if (right) {
      mesh.position.y -= 0.012;
      mesh.position.z -= 0.005;
    }
  }
  if (weapon === "bow") {
    if (!right && body !== "male") throw new Error("Unsupported bow mount");
    // Pivot around the back strap to clear the casting elbow and throwing hand.
    const anchor = new Vector3(0.01, 0, 0).applyQuaternion(mesh.quaternion);
    const angle = 12 * MathUtils.DEG2RAD;
    const turn = new Quaternion().setFromEuler(
      new Euler(
        body === "female" ? -angle : outfit?.rakeBow ? -8 * MathUtils.DEG2RAD : 0,
        body === "male" && right ? -10 * MathUtils.DEG2RAD : 0,
        right ? -angle : angle,
      ),
    );
    mesh.position.add(anchor).sub(anchor.applyQuaternion(turn));
    mesh.quaternion.premultiply(turn);
    if (right) mesh.position.x += 0.012;
    mesh.position.y += 0.002;
    mesh.position.z -=
      body === "female" && outfit?.leather && opposite === "sword" ? 0.01 : 0.008;
  }
  // Tip the axe head clear of the hair and keep the haft outside the throwing arm.
  const femaleAxe = body === "female" && weapon === "axe";
  if (femaleAxe) {
    if (!right) mesh.position.y -= 0.012;
    mesh.position.z -= right ? 0.009 : 0.012;
    const rad = MathUtils.DEG2RAD;
    mesh.quaternion.premultiply(
      new Quaternion().setFromEuler(
        new Euler(
          (right ? -8 : -24) * rad,
          (right ? -6 : -15) * rad,
          (right ? -12 : 18) * rad,
        ),
      ),
    );
  }
  // Angle the shaft away from the casting elbow. The left strap seats
  // farther back so the second grip can pass underneath it.
  const male = body === "male";
  const pairedDagger =
    male &&
    right &&
    weapon === "dagger" &&
    (opposite === "paired-daggers" || opposite === "whip");
  const fork = weapon === "trident" || weapon === "weapon-a40f5c2bc7";
  const outerSpear = !right && (weapon === "spear" || fork);
  const wideFork = !male && !right && weapon === "trident";
  // Carry the fork outside the crossing scabbard. It needs room to roll
  // past the sword guard as the outer strap opens.
  const crossedFork = wideFork && opposite === "sword";
  const innerKnives =
    male && !right && weapon === "paired-daggers" && opposite === "sword";
  const lean = (x: number, y: number, z: number) => {
    const rad = MathUtils.DEG2RAD;
    mesh.quaternion.premultiply(
      new Quaternion().setFromEuler(new Euler(x * rad, y * rad, z * rad)),
    );
  };
  // Keep the coil's tab engaged as the torso arches in recoil.
  if (male && !right && opposite === "katana" && weapon === "whip") {
    mesh.position.y += 0.004;
    mesh.position.z += 0.001;
  }
  if (fork) {
    // All three polearms share the same shaft origin and fastening tabs.
    const anchor = items.spear.sockets[body][socket];
    mesh.position.fromArray(anchor.position);
    mesh.quaternion.fromArray(anchor.quaternion).normalize();
  }
  if (weapon === "spear" || fork) {
    if (right && male && outfit?.longHair) {
      // Rake the shaft behind the hair without swinging the butt into the knee.
      mesh.position.x += 0.011;
      mesh.position.y += 0.006;
      mesh.position.z -= 0.018;
      lean(2, 0, -12);
    } else if (right) {
      mesh.position.x += male ? 0.013 : 0.005;
      mesh.position.y += 0.006;
      mesh.position.z -= 0.009;
      if (male) lean(9, 0, -12);
      else lean(0, 0, -18);
    } else {
      mesh.position.z -= 0.01;
      lean(-6, -6, 12);
      if (wideFork) {
        // Pitch the tines behind the horns and the butt clear of the belt.
        mesh.position.x -= 0.003;
        mesh.position.y += 0.004;
        mesh.position.z -= crossedFork ? 0.035 : 0.029;
        lean(crossedFork ? -4 : -17, -10, -12);
      } else if (male && opposite !== "bow") {
        // Leave the bow's string free. The raised fork clears the armoured cuff.
        mesh.position.x += 0.003;
        mesh.position.z -= 0.002;
        if (weapon === "trident") {
          lean(-3, -3, -2);
          if (!opposite) lean(4, 0, 4);
        } else lean(-2, -3, -3);
      }
    }
  } else if (weapon === "club" && right) {
    mesh.position.z -= 0.012;
    lean(-4, 0, -6);
    // The haft passes just above the belt as the plated torso folds.
    if (male && opposite === "sword") mesh.position.y += 0.006;
  } else if (!male && right && weapon === "saber" && !opposite && outfit?.plate) {
    // Keep the tip clear of the kunai on a walking double.
    mesh.position.y += 0.012;
    mesh.position.z -= 0.004;
  } else if (!right) {
    if (male && weapon === "sword" && opposite === "club") {
      mesh.position.z -= 0.01;
      lean(8, -8, 8);
    }
    // The club head sits under the left strap until the outer blade slips free.
    if (male && opposite === "club" && weapon === "katana") mesh.position.z -= 0.008;
    if (opposite === "spear" && !male && weapon === "katana") {
      // Keep the tab on the strap and angle the tip past the spear shaft.
      mesh.position.z -= 0.002;
      lean(0, -9, 0);
    } else if (opposite === "spear")
      mesh.position.z -= weapon === "bow" && outfit?.longHair ? 0.016 : 0.021;
    if (male && opposite === "katana" && weapon === "sickle") mesh.position.z -= 0.006;
    if (!male && weapon === "saber") mesh.position.y -= 0.007;
    if (!male && weapon === "sword" && opposite === "bow") {
      // The skirt flares as the hips turn. Raise the scabbard over it
      // while keeping the bow limb behind the horns.
      const raised = outfit?.leather;
      mesh.position.x += 0.006;
      mesh.position.y += raised ? 0.02 : 0.006;
      mesh.position.z -= raised ? 0.009 : 0.012;
      lean(raised ? -4 : -5, 2, 0);
    }
    // Lift the sheath past the sleeve as the throwing shoulder winds back.
    if (!male && weapon === "katana" && opposite === "bow") {
      mesh.position.y += 0.006;
      mesh.position.z -= 0.006;
      lean(-11, -7, 0);
    } else if (
      !male &&
      weapon === "katana" &&
      (outfit?.longHair || outfit?.plate) &&
      (!opposite || opposite === "sword")
    ) {
      mesh.position.y += 0.028;
      mesh.position.z -= 0.022;
      lean(0, -8, 0);
    } else if (
      !male &&
      weapon === "katana" &&
      (opposite === "sickle" || opposite === "katana" || outfit?.leather)
    ) {
      mesh.position.y += 0.006;
      mesh.position.z -= 0.014;
      // The straight sword crosses higher than the curved sheath on release.
      if (opposite === "sword") {
        mesh.position.y += 0.016;
        lean(0, -16, 0);
      }
    }
  }
  const bowClear =
    !male && right && weapon === "bow" && (opposite === "katana" || outfit?.foldTail);
  // The outer bow rolls clear of the lower scabbard before it drops.
  if (bowClear) {
    mesh.position.x -= 0.009;
    mesh.position.z -= 0.004;
    if (outfit?.foldTail) lean(-9, 0, 4);
    else lean(-4, 0, 0);
  }
  // A falling blade must clear the bunched hem before it flattens out.
  const cloakBlade = outfit?.cloakBlades && (longBlade || weapon === "dagger");
  if (cloakBlade && weapon === "sword" && opposite === "katana")
    mesh.position.z -= 0.02;
  if (cloakBlade && weapon === "dagger") mesh.position.z -= 0.012;
  // Separate the coil from the hook and let the hook pass outside the hem.
  if (outfit?.narrowCloak && right) mesh.position.z -= 0.019;
  // Seat the rear tab on the mantle and keep the axe head clear.
  if (weapon === "ice-cleaver") mesh.position.z -= 0.011;
  // The spare slides outside the falling cape, opposite the detached halo.
  const single = outfit?.wheelDagger
    ? { ...landing.LeftStow.female.dagger, x: 1.34, z: -1.69, lift: 0.12 }
    : bowClear
      ? {
          ...landing.RightStow.female.broad,
          x: -0.67,
          z: -1.66,
          lift: 0.065,
          yaw: -0.54,
        }
      : wideFork
        ? {
            ...landing.LeftStow.female.broad,
            x: 1.15,
            lift: crossedFork ? 0.14 : 0.08,
            yaw: 0.92,
          }
        : landing[socket][body][flat ? "broad" : longBlade ? "sword" : "dagger"];
  const { lead } = single;
  // The outer sheath must clear the shaft before landing.
  const lift =
    cloakBlade && right
      ? 0.096
      : !male && weapon === "katana" && opposite === "spear"
        ? 0.108
        : single.lift;
  const yaw = outerSpear && !wideFork ? -1.75 : single.yaw;
  // The outside strap opens before the longer tips meet. The second
  // weapon lands farther out so the two grips settle side by side.
  const paired = body === "male" && !!opposite;
  const secondBlade = opposite === "sword" || opposite === "katana";
  const outer = paired && !right && !innerKnives && (secondBlade || opposite === "bow");
  const narrowPair = !right && weapon === "fan" && opposite === "paired-daggers";
  const early =
    narrowPair ||
    (paired &&
      !right &&
      longBlade &&
      (opposite === "bow" ||
        opposite === "sickle" ||
        opposite === "whip" ||
        (weapon === "sword" && opposite === "fan")));
  const longPair = paired && longBlade && secondBlade;
  let advance = 0;
  if (!right) {
    // A compact knife pair rests underneath the straight sword. Keep it
    // pinned until the sword has rolled clear of its strap.
    if (innerKnives) {
      mesh.position.z += 0.002;
      advance = -0.03;
    } else if (outerSpear && opposite !== "axe") advance = 0.083;
    else if (opposite === "spear" && weapon === "dagger") advance = 0.073;
    else if (outfit?.foldTail && opposite === "bow") advance = 0.025;
    else if (femaleAxe && opposite !== "sword") advance = 0.064;
    else if (male && weapon === "bow" && opposite === "fan") advance = 0.022;
    else if (
      early ||
      outfit?.foldTail ||
      longPair ||
      opposite === "spear" ||
      (secondBlade && (weapon === "saber" || weapon === "club")) ||
      (!male && weapon === "fan" && opposite === "whip") ||
      (weapon === "katana" &&
        (opposite === "club" || opposite === "fan" || opposite === "paired-daggers"))
    )
      advance = 0.06;
  }
  // The axe slips clear of the spear before the longer shaft turns over.
  if (right && weapon === "axe" && opposite === "spear") advance = 0.065;
  // Release the top strap before the scarf folds across the spare blade.
  if (weapon === "paired-katana") {
    advance = 0.05;
    mesh.position.x -= 0.015;
    if (male) mesh.position.z -= 0.03;
  }
  const release = single.release - advance;
  // The bow lifts before the strap rolls. The straight sword on the
  // left shoulder clears the fastening as soon as its slide begins.
  const unpinOnRelease =
    (!right && !opposite && weapon === (male ? "sickle" : "fan")) ||
    outfit?.wheelDagger ||
    outfit?.outerAxe ||
    (!male && (weapon === "paired-katana" || (!right && longBlade)));
  const unpin =
    (wideFork && opposite === "katana") || (bowClear && outfit?.foldTail)
      ? release - 0.025
      : !male && weapon === "bow"
        ? release - 0.01
        : unpinOnRelease
          ? release
          : release + 0.01;
  const settle = single.settle - advance;
  const z =
    single.z -
    (outfit?.narrowCloak && !right ? 0.33 : 0) -
    (cloakBlade ? (right ? 0.45 : 0.25) : 0) +
    (outerSpear
      ? 0.07
      : (opposite === "spear" ||
            opposite === "weapon-a40f5c2bc7" ||
            opposite === "trident") &&
          right
        ? 0.06
        : longPair && right
          ? 0.22
          : 0);
  const x =
    single.x +
    (outfit?.narrowCloak && !right ? 0.36 : 0) -
    (cloakBlade && !right ? 0.25 : 0) -
    (outerSpear && !wideFork
      ? 0.58
      : paired && right
        ? longPair
          ? 0.39
          : 0.26
        : femaleAxe && right
          ? 0.045
          : 0);
  const tilt = paired && right && longBlade ? 0.035 : single.tilt;
  if (paired && right && weapon === "axe") mesh.position.z -= 0.009;
  if (outer) mesh.position.z -= secondBlade ? 0.01 : weapon === "whip" ? 0.009 : 0.016;
  else if (early) mesh.position.z -= narrowPair && body === "female" ? 0.019 : 0.01;
  // The last faces are the mounting tabs. The dyed weapon owns its
  // geometry, so a replay can change the range without affecting another actor.
  const geometry = mesh.geometry;
  const counts: Partial<Record<number, number>> =
    flat && weapon !== "weapon-a40f5c2bc7"
      ? items[weapon].heldTriangles
      : items[weapon].sheathTriangles;
  const count = geometry.index && counts[geometry.index.count / 3];
  if (!count || !geometry.index || count * 3 > geometry.index.count)
    throw new Error("Missing fitted sheath range");
  const item = items[weapon];
  const tiny =
    "smallIndices" in item &&
    item.smallIndices.sha256 === item.media.distant.sha256 &&
    item.smallIndices.faces === count &&
    item.smallIndices.vertices === geometry.getAttribute("position").count
      ? item.smallIndices.indices
      : undefined;
  setSilhouetteIndexCount(geometry, count * 3, tiny);
  const rest = mesh.position.clone();
  const mount = mesh.quaternion.clone();
  const ground = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
  const position = new Vector3();
  const turn = new Quaternion();
  const toSpine = new Matrix4();
  const axis = new Vector3(1, 0, 0);
  const pin = new Vector3(right ? 0.045 : 0.04, 0, 0).applyQuaternion(mount);
  const clearHair = !right && body === "female";
  const vertices = mesh.geometry.getAttribute("position");
  let clearance = landing ? -Infinity : 0;
  if (flat) {
    // Rest the weapon on its flat side, excluding the tabs that stay on the back.
    ground.multiply(turn.setFromAxisAngle(axis, -Math.PI / 2));
    for (let i = 0; i < count * 3; i++)
      clearance = Math.max(
        clearance,
        -vertices.getZ(geometry.index.getX(i)) * mesh.scale.z,
      );
  } else {
    for (let i = 0; i < vertices.count; i++)
      clearance = Math.max(clearance, -vertices.getY(i) * mesh.scale.y);
  }

  return (phase: number, bodyMatrix: Matrix4, floor: number, throwPhase?: number) => {
    mesh.position.copy(rest);
    if (pairedDagger) {
      const slip = MathUtils.smoothstep(phase, 0, 0.11);
      mesh.position.y -= 0.007 * slip;
      mesh.position.z -= 0.006 * slip;
    }
    // Give the outer sheath room to roll while its tabs disengage.
    if (outer || early) {
      mesh.position.z -=
        (early ? 0.02 : 0.034) *
        MathUtils.smoothstep(phase, 0.392 - advance, 0.444 - advance);
    }
    mesh.quaternion.copy(mount);
    geometry.setDrawRange(0, phase > unpin ? count * 3 : Infinity);
    if (throwPhase !== undefined && clearHair && weapon === "dagger") {
      mesh.position.z -= daggerThrowShift(throwPhase);
    }
    if (!mesh.parent) return;
    if (tilt) {
      // The trailing tip swings clear of the belt and knee before release.
      turn.setFromAxisAngle(
        axis,
        tilt * MathUtils.smoothstep(phase, right ? 0.105 : 0.12, right ? 0.22 : 0.23),
      );
      mesh.position.add(pin).sub(position.copy(pin).applyQuaternion(turn));
      mesh.quaternion.premultiply(turn);
    }
    if (phase <= release - (right ? 0.03 : clearHair ? 0.01 : 0)) return;
    const slide = MathUtils.smoothstep(phase, release, settle);
    const roll = MathUtils.smoothstep(
      phase,
      clearHair ? release - 0.01 : release,
      settle - lead,
    );
    toSpine.copy(mesh.parent.matrixWorld).invert().multiply(bodyMatrix);
    position.set(x / height, floor + clearance, z / height).applyMatrix4(toSpine);
    mesh.position.lerp(position, slide);
    if (lift)
      mesh.position.z -=
        lift *
        MathUtils.smoothstep(
          phase,
          release - (right ? 0.03 : 0.005),
          release + (right ? 0.025 : 0.022),
        ) *
        (1 - slide);
    mesh.quaternion.slerp(turn.setFromRotationMatrix(toSpine).multiply(ground), roll);
  };
};

/** Sample the strap from rest so scrubbing or changing detail never adds drift. */
export const bindFittedStow = (
  mesh: Mesh,
  body: CharacterBody,
  weapon: FittedAttachment,
  motion: StowMotion,
  parts: readonly FittedPart[],
  attachments?: readonly FittedAttachment[],
) => {
  const opposite = attachments?.find(
    (item) => item.socket === (weapon.socket === "LeftStow" ? "RightStow" : "LeftStow"),
  );
  const fit =
    motion === "Spellcast"
      ? castingFit(body, weapon, parts, opposite?.profile, attachments)
      : recoilFit(
          body,
          weapon.profile,
          parts,
          opposite,
          parts.includes("duelist-tails") &&
            attachments?.some((item) => item.profile === "long-field-scarf"),
        );
  if (!fit) return;
  const rest = mesh.quaternion.clone();
  const pin = new Vector3(fit.pin, 0, fit.depth ?? 0).applyQuaternion(rest);
  const anchor = mesh.position.clone().add(pin);
  const rotation = new Quaternion();
  const angles = new Euler();
  const [x, y, z] = fit.degrees;
  // The casting grip clears the raised arm. Recoil keeps the tip off the thigh.
  const [start, peak, release, end] =
    motion === "Hurt"
      ? ([0.1275, 0.2082, 0.357, 0.4462] as const)
      : weapon.socket === "WaistStow"
        ? ([0.374, 0.439, 0.61, 0.704] as const)
        : fit.earlyLift
          ? ([0.074, 0.15, 0.4048, 0.5115] as const)
          : fit.lateReturn
            ? ([0.1569, 0.2683, 0.7688, 0.9414] as const)
            : ([0.1569, 0.2683, 0.4048, 0.5115] as const);
  return (phase: number) => {
    const swing =
      MathUtils.smoothstep(phase, start, peak) *
      (1 - MathUtils.smoothstep(phase, release, end));
    // Wide panels need the tip to follow the shoulder later in the turn.
    const roll = fit.roll
      ? MathUtils.lerp(
          fit.roll.start,
          1,
          MathUtils.smoothstep(phase, fit.roll.from, fit.roll.to),
        )
      : 1;
    const weight = swing * MathUtils.DEG2RAD;
    rotation.setFromEuler(angles.set(x * weight, y * weight, z * roll * weight));
    mesh.position.copy(pin).applyQuaternion(rotation).negate().add(anchor);
    mesh.position.z -= fit.give * swing;
    mesh.quaternion.copy(rest).premultiply(rotation);
  };
};

// Pin offsets are in the weapon's local frame. Strap travel is in spine space.
type StowFit = {
  degrees: [number, number, number];
  pin: number;
  depth?: number;
  earlyLift?: boolean;
  lateReturn?: boolean;
  give: number;
  roll?: { start: number; from: number; to: number };
};

const castingFit = (
  body: CharacterBody,
  weapon: FittedAttachment,
  parts: readonly FittedPart[],
  opposite: FittedAttachment["profile"] | undefined,
  attachments?: readonly FittedAttachment[],
): StowFit | undefined => {
  // The belt hinge lets the sheath ride up as the thigh advances.
  if (weapon.socket === "WaistStow")
    return { degrees: [-8, 0, 12], pin: 0.044, depth: -0.038, give: 0 };
  const male = body === "male";
  if (weapon.profile === "bow") {
    const left = weapon.socket === "LeftStow";
    if (!male && left) {
      if (opposite !== "dagger" && opposite !== "hachiwara" && opposite !== "katana")
        return;
      return { degrees: [0, 0, 22], pin: 0.003, depth: -0.064, give: 0.003 };
    }
    if (
      !male &&
      attachments?.some(
        (item) => item.profile === "crown" || item.profile === "helmet-horned",
      )
    )
      return { degrees: [0, -18, -8], pin: 0.003, depth: -0.064, give: 0.006 };
    return {
      degrees: left ? [-2, 4, 14] : male ? [-3, -7, -9] : [-2, -8, -16],
      pin: 0.003,
      depth: -0.064,
      give: 0.003,
      // Let the hair clear the string as the head turns back.
      lateReturn: left,
    };
  }
  if (weapon.socket === "LeftStow") {
    // A mirror on the forearm needs the spear shaft to stay closer to vertical.
    if (male && weapon.profile === "spear")
      return {
        degrees: attachments?.some((part) => part.socket === "LeftForeArm")
          ? [0, -6, 12]
          : [-8, -12, 12],
        pin: 0,
        depth: -0.05,
        give: 0.003,
      };
    if (weapon.profile === "trident" || weapon.profile === "weapon-a40f5c2bc7")
      return { degrees: [0, 6, 10], pin: 0, depth: -0.05, give: 0.003 };
    if (!male && weapon.profile === "axe") {
      if (opposite === "sword")
        return {
          degrees: [-6, -21, 12.5],
          pin: 0,
          depth: -0.047,
          give: 0,
          lateReturn: true,
        };
      return {
        degrees: [0, -20, 16],
        pin: 0,
        depth: -0.052,
        give: 0.003,
        lateReturn: true,
      };
    }
    if (!male && weapon.profile === "katana")
      return {
        degrees:
          opposite === "spear"
            ? [0, 6, 10]
            : opposite === "sword"
              ? [12, 0, 14]
              : [8, -8, 14],
        pin: 0.106,
        depth: -0.05,
        give: 0.003,
      };
    return;
  }
  if (male && !opposite && weapon.profile === "katana") {
    if (
      parts.includes("paired-serpent-pauldrons") &&
      attachments?.some((part) => part.profile === "hollow-sun-hood")
    )
      return {
        degrees: [-4, -10, -14],
        pin: 0.106,
        depth: -0.05,
        give: 0.003,
        earlyLift: true,
      };
    if (parts.includes("lacquer-pauldrons") && parts.includes("ragged-serpent-cloak"))
      return { degrees: [2, -10, -22], pin: 0.106, depth: -0.05, give: 0.005 };
  }
  if (
    !male &&
    !opposite &&
    weapon.profile === "sword" &&
    parts.includes("reef-pauldrons")
  )
    return {
      degrees: [5, -7, 30],
      pin: 0.106,
      depth: -0.05,
      give: 0.004,
      lateReturn: true,
    };
  // A rigid shoulder plate needs more room for the hilt. The long
  // cloak occupies the space the tip would sweep through.
  if (
    male &&
    !opposite &&
    ((weapon.profile === "dagger" && parts.includes("shoulders-41990342d7")) ||
      ((weapon.profile === "sword" || weapon.profile === "katana") &&
        (parts.includes("road-shoulders") ||
          (parts.includes("lacquer-pauldrons") &&
            !parts.includes("ragged-serpent-cloak")))))
  )
    return {
      degrees: [-4, -12, -22],
      pin: weapon.profile === "dagger" ? 0.055 : 0.106,
      depth: -0.05,
      give: 0.003,
    };
  switch (weapon.profile) {
    case "sword":
    case "katana": {
      if (!male && weapon.profile === "katana") {
        if (parts.includes("duelist-tails")) {
          if (
            !opposite &&
            parts.includes("low-neck-wrap") &&
            !attachments?.some(({ profile }) => profile === "long-field-scarf")
          )
            return { degrees: [0, -8, -4], pin: 0.106, depth: -0.05, give: 0.005 };
          return;
        }
        return { degrees: [0, -18, -3], pin: 0.106, depth: -0.052, give: 0.003 };
      }
      if (!male && opposite === "bow") return;
      const wide = attachments?.some((part) => part.profile === "wide-hat");
      return {
        degrees: !male ? [0, 0, -8] : wide ? [-4, -8, -10] : [0, 0, -16],
        pin: 0.106,
        depth: -0.05,
        give: 0.003,
      };
    }
    case "trident":
      // The tines have to pass the helmet before the shoulders lift.
      return {
        degrees: [-6, -6, -8],
        pin: 0,
        depth: -0.05,
        give: 0.003,
        earlyLift: true,
        roll: { start: -0.75, from: 0.215, to: 0.305 },
      };
    case "saber":
      if (!male) return { degrees: [0, 0, -6], pin: 0, depth: -0.05, give: 0.003 };
      return;
    case "club":
      if (male) return { degrees: [-4, 0, -8], pin: 0, depth: -0.05, give: 0.003 };
      return;
    case "axe":
      if (male) return { degrees: [0, 0, -8], pin: 0, depth: -0.04, give: 0.003 };
      if (opposite !== "sword")
        return { degrees: [-12, -4, -14], pin: 0, depth: -0.05, give: 0.003 };
      return { degrees: [-12, 3, -14], pin: 0, depth: -0.05, give: 0.003 };
    case "spear":
      if (male) return { degrees: [0, 0, -13], pin: 0, depth: -0.04, give: 0.003 };
      return { degrees: [0, -3, -17], pin: 0, depth: -0.05, give: 0.003 };
  }
};

const recoilFit = (
  body: CharacterBody,
  profile: FittedAttachment["profile"],
  parts: readonly FittedPart[],
  opposite?: FittedAttachment,
  scarf?: boolean,
): StowFit | undefined => {
  if (body === "female") {
    if (profile === "saber") return { degrees: [1, 1, 0], pin: 0, give: 0 };
    if (profile !== "katana") return;
    if (parts.includes("duelist-tails"))
      return {
        degrees: scarf ? [0, 1, 20] : [1, 1.5, 24],
        pin: 0.08,
        depth: -0.06,
        give: 0.006,
        roll: { start: 0.5, from: 0.238, to: 0.3612 },
      };
    if (parts.includes("skirt"))
      return {
        degrees: [2, 4.6, 23.25],
        pin: 0.112,
        depth: -0.06,
        give: 0,
        roll: { start: 0.48, from: 0.2082, to: 0.3314 },
      };
    if (opposite?.profile === "dagger")
      return { degrees: [4, -4, -18], pin: 0.088, depth: -0.06, give: 0 };
    return { degrees: [6, 2, 15], pin: 0.108, depth: -0.015, give: 0.0007 };
  }
  switch (profile) {
    case "sword":
      return { degrees: opposite ? [0, 0, -12] : [3, 0, -9], pin: 0.112, give: 0.004 };
    case "great-katana":
    case "katana":
      return opposite || scarf
        ? { degrees: [1, 1, -8], pin: 0.112, give: 0.003 }
        : { degrees: [1, 6, -12], pin: 0.112, give: 0.006 };
    case "spear":
      return { degrees: [6, 0, -9], pin: 0, give: 0.004 };
    case "trident":
      return { degrees: [3, 0, -7], pin: 0, give: 0.004 };
  }
};
