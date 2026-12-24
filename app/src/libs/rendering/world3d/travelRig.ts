import {
  AnimationMixer,
  Group,
  MathUtils,
  Mesh,
  Quaternion,
  SkinnedMesh,
  Vector3,
} from "three";
import { bindTravelShadow } from "@/libs/rendering/world3d/characterSilhouette";
import { fittedHeight } from "@/libs/rendering/world3d/fittedAppearance";
import { fittedSoleHeight } from "@/libs/rendering/world3d/fittedClothing";
import { createFittedLook, type FittedLook } from "@/libs/rendering/world3d/fittedLook";
import type { TravelActorModel } from "@/libs/rendering/world3d/travelActors";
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
    detail: CharacterModelDetail;
    height: number;
    invalidate: () => void;
    onError: (error: unknown) => void;
  },
): Promise<TravelActorModel> => {
  signal.throwIfAborted();
  const { body } = look;
  const fitted = await createFittedLook(
    { ...look, baseMotion: "travel", travelSilhouette: true },
    options.detail,
    signal,
    options.invalidate,
    options.onError,
    options.height,
  );
  const { scene } = fitted;
  const mixer = new AnimationMixer(scene);
  const root = new Group();
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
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
    const movement = {
      walk: action("Walk"),
      jog: action("Run"),
      sprint: action("Sprint"),
    };
    const actions = [idle, ...Object.values(movement)];
    const sample = (key: keyof typeof movement, cycles: number, weight: number) => {
      const current = movement[key];
      current.time =
        ((cycles + fittedStridePhase[key] + 1) % 1) * current.getClip().duration;
      current.setEffectiveWeight(weight);
    };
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
      strideLengths: fittedStrideLengths[body],
      dispose,
      setDetail: fitted.setDetail,
      prepare: async () => {},
      readyFor: (name) => !disposed && (name === "idle" || name === "walk"),
      duration: (name) => (name === "walk" ? movement.walk : idle).getClip().duration,
      render: (name, seconds, _loop, stride) => {
        if (disposed || (name !== "walk" && name !== "idle")) return false;
        if (folded) {
          for (const joint of joints) joint.bone.quaternion.copy(joint.base);
          folded = false;
        }
        for (const a of actions) a.setEffectiveWeight(0);
        if (name === "walk") {
          const cycles = seconds / movement.walk.getClip().duration;
          const gait = stride?.gait ?? "walk";
          const blend = stride?.blend;
          sample(gait, cycles, 1 - (blend?.weight ?? 0));
          if (blend) sample(blend.gait, cycles, blend.weight);
        } else {
          idle.time = seconds % idle.getClip().duration;
          idle.setEffectiveWeight(1);
        }
        mixer.update(0);
        fitted.sampleGarment(
          seconds /
            (name === "walk"
              ? movement.walk.getClip().duration
              : idle.getClip().duration),
        );
        return true;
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
        if (blending || air) fitted.sampleGarment();
        // Test the final blended sole. A positive gap is part of the flight phase.
        const contacts = skin.userData.soleSamples as number[];
        const low = fittedSoleHeight(skin, contacts, point, scene);
        root.position.y = -Math.min(0, low) * scene.scale.y;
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
