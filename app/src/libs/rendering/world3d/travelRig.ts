import {
  AnimationMixer,
  Euler,
  Group,
  MathUtils,
  Mesh,
  Quaternion,
  type Skeleton,
  SkinnedMesh,
  Vector3,
} from "three";
import {
  sampleCharacterEyes,
  speakCharacterLine,
} from "@/libs/rendering/world3d/characterShading";
import { bindTravelShadow } from "@/libs/rendering/world3d/characterSilhouette";
import { fittedHeight } from "@/libs/rendering/world3d/fittedAppearance";
import casters from "@/libs/rendering/world3d/fittedCasters.json";
import {
  fittedSoleHeight,
  wearsFittedCloak,
} from "@/libs/rendering/world3d/fittedClothing";
import { createFittedLook, type FittedLook } from "@/libs/rendering/world3d/fittedLook";
import stars from "@/libs/rendering/world3d/fittedStarThrows.json";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import type { TravelActorModel } from "@/libs/rendering/world3d/travelActors";
import { bindWorkStroke } from "@/libs/rendering/world3d/workStroke";
import type { CharacterModelDetail } from "@/validators/characterModel";

// Metres travelled by a planted sole during one complete cycle of each clip.
export const fittedStrideLengths = {
  male: { walk: 1.381, jog: 2.596, sprint: 3.303 },
  female: { walk: 1.281, jog: 2.445, sprint: 3.106 },
};

// Align support phases so an adjacent gait takes over on the same foot.
export const fittedStridePhase = { walk: 0.034, jog: 0.013, sprint: -0.008 };

/** A complete animated body for a visible traveller. Keep the equipped appearance intact. */
export const createTravelRig = async (
  look: FittedLook,
  signal: AbortSignal,
  options: {
    inGuard?: boolean;
    detail: CharacterModelDetail;
    height: number;
    invalidate: () => void;
    onError: (error: unknown) => void;
  },
): Promise<TravelActorModel> => {
  signal.throwIfAborted();
  const { body } = look;
  const fitted = await createFittedLook(
    {
      ...look,
      baseMotion: "travel",
      travelSilhouette: true,
      actionClips: options.inGuard ? casters[body] : undefined,
    },
    options.detail,
    signal,
    options.invalidate,
    options.onError,
    options.height,
  );
  const { scene } = fitted;
  const mixer = new AnimationMixer(scene);
  const root = new Group();
  let work: ReturnType<typeof bindWorkStroke> | undefined;
  let throwClip: ReturnType<typeof acquireModelMedia> | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    throwClip?.release(signal);
    work?.dispose();
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
    root.removeFromParent();
    fitted.dispose();
  };
  try {
    signal.throwIfAborted();
    root.add(scene);
    scene.scale.setScalar(fittedHeight(body));
    const skin = scene.getObjectByName("Body");
    if (!(skin instanceof SkinnedMesh)) throw new Error("Missing travel skeleton");
    bindTravelShadow(skin);
    const soles: unknown = skin.userData.soleSamples;
    if (
      !Array.isArray(soles) ||
      !soles.length ||
      !soles.every(
        (i) =>
          Number.isInteger(i) && i >= 0 && i < skin.geometry.attributes.position.count,
      )
    )
      throw new Error("Invalid travel sole samples");
    scene.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      part.frustumCulled = false;
      if (part instanceof SkinnedMesh) part.castShadow = true;
      part.receiveShadow = true;
    });
    const action = (name: string) => {
      const clip = fitted.animations.find((c) => c.name === name);
      if (!clip?.duration) throw new Error(`Missing travel motion ${name}`);
      return mixer.clipAction(clip).setEffectiveWeight(0).play();
    };
    const idle = action("Idle");
    const guard = options.inGuard ? action("CastIdle") : undefined;
    const movement = {
      walk: action("Walk"),
      jog: action("Run"),
      sprint: action("Sprint"),
    };
    const actions = [idle, ...Object.values(movement)];
    if (guard) actions.push(guard);
    let throwing: typeof idle | undefined;
    const motion = (name: Parameters<TravelActorModel["duration"]>[0]) => {
      if (name === "walk") return movement.walk;
      if (name === "combat") return guard;
      if (name === "idle") return idle;
      if (name === "throw") return throwing;
    };
    const sample = (key: keyof typeof movement, cycles: number, weight: number) => {
      const current = movement[key];
      current.time =
        ((cycles + fittedStridePhase[key] + 1) % 1) * current.getClip().duration;
      current.setEffectiveWeight(weight);
    };
    let sprint: ReturnType<typeof bindSprintSweep> | undefined;
    const point = new Vector3();
    // Blend a compact aerial pose over the stride. Keep a copy of the exact mixer
    // output so a held sample or a landing cannot accumulate joint rotations.
    const tuck = [
      ["LeftUpLeg", -1.56, -0.13],
      ["RightUpLeg", -1.29, 0.13],
      ["LeftLeg", 2.02, 0],
      ["RightLeg", 2.16, 0],
      ["Spine", 0.26, 0],
      ["Neck", 0.28, 0],
    ] as const;
    const joints = tuck.flatMap(([name, pitch, spread]) => {
      const bone = scene.getObjectByName(name);
      const target = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch);
      target.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), spread));
      return bone ? [{ bone, target, base: new Quaternion() }] : [];
    });
    let folded = false;
    return {
      root,
      humanBody: body,
      speak: (seconds) => speakCharacterLine(scene, seconds),
      strideLengths: fittedStrideLengths[body],
      dispose,
      setDetail: fitted.setDetail,
      // Stream the combat motion only for a scripted caster. Walking never waits on it.
      prepare: async (name) => {
        if (name !== "throw" || throwClip || disposed) return;
        try {
          throwClip = acquireModelMedia(stars[body]);
          const media = await throwClip.resource;
          if (disposed || signal.aborted) return;
          const clip = media.animations.find((c) => c.name === "StarThrow");
          if (!clip) throw new Error("Missing StarThrow motion");
          throwing = mixer.clipAction(clip).setEffectiveWeight(0).play();
          actions.push(throwing);
          options.invalidate();
        } catch (error) {
          if (!disposed && !signal.aborted) options.onError(error);
        }
      },
      readyFor: (name) => !disposed && !!motion(name),
      duration: (name) => (motion(name) ?? idle).getClip().duration,
      render: (name, seconds, _loop, stride) => {
        const current = motion(name);
        if (disposed || !current) return false;
        if (folded) {
          for (const joint of joints) joint.bone.quaternion.copy(joint.base);
          folded = false;
        }
        work?.restore();
        sprint?.restore();
        for (const a of actions) a.setEffectiveWeight(0);
        const duration = current.getClip().duration;
        if (name === "walk") {
          const cycles = seconds / movement.walk.getClip().duration;
          const gait = stride?.gait ?? "walk";
          const blend = stride?.blend;
          sample(gait, cycles, 1 - (blend?.weight ?? 0));
          if (blend) sample(blend.gait, cycles, blend.weight);
        } else {
          current.time =
            name === "throw" ? Math.min(seconds, duration - 0.001) : seconds % duration;
          current.setEffectiveWeight(1);
        }
        mixer.update(0);
        sampleCharacterEyes(
          scene,
          stride?.gait === "sprint" ? "sprint" : name,
          seconds,
        );
        if (stride?.sweep) {
          sprint ??= bindSprintSweep(skin.skeleton, wearsFittedCloak(look.parts));
          sprint.apply(stride.sweep);
        }
        fitted.sampleGarment((name === "throw" ? current.time : seconds) / duration);
        return true;
      },
      work: (mine, phase, weight) => {
        work ??= bindWorkStroke(root, skin.skeleton);
        work.apply(mine, phase, weight);
      },
      groundPose: (blending, air) => {
        // The stopping pose can still have bent knees after the mixer samples idle.
        if (air) {
          const weight =
            MathUtils.smoothstep(air.phase, 0, 0.26) *
            (1 - MathUtils.smoothstep(air.phase, 0.53, 0.88));
          for (const { bone, target, base } of joints) {
            base.copy(bone.quaternion);
            bone.quaternion.slerp(target, weight * (air.second ? 1 : 0.55));
          }
          folded = true;
        }
        if (blending || air || work?.active()) fitted.sampleGarment();
        // Test the final blended sole. A positive gap is part of the flight phase.
        const contacts = skin.userData.soleSamples as number[];
        const low = fittedSoleHeight(skin, contacts, point, scene);
        root.position.y = -(work?.active() ? low : Math.min(0, low)) * scene.scale.y;
        // Turn about the hips on the second impulse. The parent owns heading,
        // so the rotation stays in the direction of travel even while steering.
        const roll = air?.second
          ? 2 * Math.PI * MathUtils.smoothstep(air.phase, 0, 0.78)
          : 0;
        const pivot = 0.5 * scene.scale.y;
        scene.rotation.x = roll;
        scene.position.y = pivot * (1 - Math.cos(roll));
        scene.position.z = -pivot * Math.sin(roll);
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

/** The chest leads, then the elbows open and the hands follow. Keep a little
 * of the source stride in each shoulder and wrist for alternating follow-through. */
export const bindSprintSweep = (skeleton: Skeleton, cloak: boolean) => {
  const joints: {
    rotation: Quaternion;
    base: Quaternion;
    target: Quaternion;
    weight: number;
    delay: number;
  }[] = [];
  const aim = (
    name: string,
    pitch: number,
    yaw: number,
    roll: number,
    weight: number,
    delay = 0,
  ) => {
    const bone = skeleton.getBoneByName(name);
    if (!bone) return;
    const d = MathUtils.DEG2RAD;
    joints.push({
      rotation: bone.quaternion,
      base: new Quaternion(),
      target: new Quaternion().setFromEuler(new Euler(pitch * d, yaw * d, roll * d)),
      weight,
      delay,
    });
  };
  // Soften the counter-rotation of the original pumping arms and keep the gaze level.
  aim("Spine", 35, -2, 0, 0.91);
  aim("Spine1", 16, -1, 0, 0.87);
  aim("Spine2", 8, 0, 0, 0.86);
  aim("Neck", -26, 0, 0, 0.9);
  aim("Head", -32, 0, 0, 0.9);
  for (const side of ["Left", "Right"]) {
    const sign = side === "Left" ? 1 : -1;
    aim(`${side}Shoulder`, 0, 6 * sign, -3 * sign, 0.75);
    // Give the trailing hem room between the elbows.
    aim(`${side}Arm`, cloak ? 14 : 25, -9 * sign, (cloak ? 14 : 4) * sign, 0.84, 0.06);
    aim(`${side}ForeArm`, 6, 27 * sign, -7 * sign, 0.96, 0.14);
    aim(`${side}Hand`, 9, 6 * sign, 6 * sign, 0.87, 0.22);
    aim(`${side}HandThumb1`, 14, 0, 9 * sign, 0.95, 0.22);
    for (const finger of ["Index", "Middle", "Ring", "Pinky"]) {
      for (let i = 1; i <= 3; i++)
        aim(`${side}Hand${finger}${i}`, 0, 0, (i === 1 ? 8 : 11) * sign, 0.94, 0.22);
    }
  }
  let applied = false;
  return {
    restore() {
      if (!applied) return;
      for (const joint of joints) joint.rotation.copy(joint.base);
      applied = false;
    },
    apply(reach: number) {
      for (const { rotation, base, target, weight, delay } of joints) {
        base.copy(rotation);
        rotation.slerp(
          target,
          weight * MathUtils.smoothstep(reach, delay, 0.78 + delay),
        );
      }
      applied = true;
    },
  };
};
