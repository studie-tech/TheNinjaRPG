import {
  AnimationMixer,
  Group,
  type Material,
  Mesh,
  SkinnedMesh,
  Vector3,
} from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { bindTravelShadow } from "@/libs/rendering/world3d/characterSilhouette";
import { fittedHeight } from "@/libs/rendering/world3d/fittedAppearance";
import {
  fittedSoleHeight,
  starterParts,
} from "@/libs/rendering/world3d/fittedClothing";
import { defaultFittedHair } from "@/libs/rendering/world3d/fittedHair";
import { createFittedLook, type FittedLook } from "@/libs/rendering/world3d/fittedLook";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import type { TravelActorModel } from "@/libs/rendering/world3d/travelActors";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type { CharacterBody } from "@/validators/characterSprites";

const rigs = {
  male: {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzaYsjtemvaQu94EYJs8HpxVzofny6iPtbgCZ",
    sha256: "5ffe4d94b58edc3ec5dd4a1af77817b9360c17d7677e000f867627d7b8fdcd45",
    bytes: 948760,
    decodedBytes: 1224492,
  },
  female: {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qpSmrI797jl4ubX8xrRqTZasyMp2WA5eLGU",
    sha256: "4e688bf6b8dcd365eee3d06a62e3214590636486814a5be79267f156ee2b607a",
    bytes: 1296057,
    decodedBytes: 1638724,
  },
};

// Metres travelled by a planted sole during one complete cycle of each clip.
export const fittedStrideLengths = {
  male: { walk: 1.381, jog: 2.596, sprint: 3.303 },
  female: { walk: 1.281, jog: 2.445, sprint: 3.106 },
};

// Align support phases so an adjacent gait takes over on the same foot.
export const fittedStridePhase = { walk: 0.034, jog: 0.013, sprint: -0.008 };

/** A complete animated body for a visible traveller. Keep the equipped appearance intact. */
export const createTravelRig = async (
  rig: CharacterBody | "field",
  signal: AbortSignal,
  options?: Partial<FittedLook> & {
    detail?: CharacterModelDetail;
    height?: number;
    invalidate: () => void;
    onError: (error: unknown) => void;
  },
): Promise<TravelActorModel> => {
  signal.throwIfAborted();
  const body = rig === "field" ? (options?.body ?? "male") : rig;
  const lease = rig === "field" ? undefined : acquireModelMedia(rigs[rig]);
  let fitted: Awaited<ReturnType<typeof createFittedLook>> | undefined;
  const materials: Material[] = [];
  let disposed = false;
  let releasePose: (() => void) | undefined;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    releasePose?.();
    for (const material of materials) material.dispose();
    fitted?.dispose();
    lease?.release();
  };
  try {
    if (!lease) {
      fitted = await createFittedLook(
        {
          body,
          baseMotion: "travel",
          travelSilhouette: true,
          face: options?.face,
          parts: options?.parts ?? starterParts,
          hair: options?.hair === undefined ? defaultFittedHair(body) : options.hair,
          dyes: options?.dyes ?? {},
          attachments: options?.attachments,
          beard: options?.beard,
          marks: options?.marks,
        },
        options?.detail ?? "full",
        signal,
        options?.invalidate ?? (() => {}),
        options?.onError ?? (() => {}),
        options?.height,
      );
    }
    const asset = fitted ?? (await lease?.resource);
    if (!asset) throw new Error("Missing travel rig");
    signal.throwIfAborted();
    const root = new Group();
    const scene = fitted?.scene ?? clone(asset.scene);
    root.add(scene);
    scene.scale.setScalar(fittedHeight(body));
    const skin = scene.getObjectByName("Body");
    if (!(skin instanceof SkinnedMesh)) throw new Error("Missing travel skeleton");
    if (fitted) bindTravelShadow(skin);
    const mixer = new AnimationMixer(scene);
    releasePose = () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
      if (!fitted) skin.skeleton.dispose();
    };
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
      if (!fitted || part instanceof SkinnedMesh) part.castShadow = true;
      part.receiveShadow = true;
      // Occlusion rendering changes the stencil state of this instance.
      if (fitted) return;
      const material: Material = part.material.clone();
      part.material = material;
      materials.push(material);
    });
    const action = (name: string) => {
      const clip = asset.animations.find((c) => c.name === name);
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
    return {
      root,
      humanBody: body,
      strideLengths: fittedStrideLengths[body],
      dispose,
      setDetail: (detail, height) => fitted?.setDetail(detail, height),
      prepare: async () => {},
      readyFor: (name) => !disposed && (name === "idle" || name === "walk"),
      duration: (name) => (name === "walk" ? movement.walk : idle).getClip().duration,
      render: (name, seconds, _loop, stride) => {
        if (disposed || (name !== "walk" && name !== "idle")) return false;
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
        fitted?.sampleGarment(
          seconds /
            (name === "walk"
              ? movement.walk.getClip().duration
              : idle.getClip().duration),
        );
        return true;
      },
      groundPose: (blending) => {
        // The stopping pose can still have bent knees after the mixer samples idle.
        if (blending) fitted?.sampleGarment();
        // Test the final blended sole. A positive gap is part of the flight phase.
        const contacts = fitted ? (skin.userData.soleSamples as number[]) : soles;
        const low = fittedSoleHeight(skin, contacts, point, scene);
        root.position.y = -Math.min(0, low) * scene.scale.y;
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
