import {
  AnimationClip,
  AnimationMixer,
  Bone,
  type BufferGeometry,
  Group,
  LoopOnce,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from "three";
import {
  fittedHeight,
  readFittedAppearance,
} from "@/libs/rendering/world3d/fittedAppearance";
import reference from "@/libs/rendering/world3d/fittedArchery.json";
import { createFittedLook } from "@/libs/rendering/world3d/fittedLook";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { ARCHER_RELEASE } from "@/libs/rendering/world3d/towerDefenseArcher";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** Build the bow and its draw with the same joints as the archer. The arrow's
 * tip is also the starting position of the projectile on its first free tick. */
export const loadFittedArcher = async (
  appearance: SpriteAppearance,
  detail: CharacterModelDetail,
  signal: AbortSignal,
  sources: CharacterModelSources | undefined,
  invalidate: () => void,
  onError: (error: unknown) => void,
) => {
  const look = await readFittedAppearance(appearance, signal, sources);
  if (
    !look ||
    look.body !== "female" ||
    look.attachments?.length !== 1 ||
    look.attachments[0]?.profile !== "bow"
  )
    return;
  const lease = acquireModelMedia(reference);
  const root = new Group();
  const mixer = new AnimationMixer(root);
  let wearer: Awaited<ReturnType<typeof createFittedLook>> | undefined;
  let skeleton: Skeleton | undefined;
  let geometry: BufferGeometry | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
    skeleton?.dispose();
    geometry?.dispose();
    wearer?.dispose();
    lease.release();
  };
  try {
    const [model, kit] = await Promise.allSettled([
      createFittedLook(
        { ...look, attachments: [] },
        detail,
        signal,
        invalidate,
        onError,
        detail === "distant" ? 1 : Infinity,
      ),
      lease.resource,
    ]);
    if (model.status === "rejected") throw model.reason;
    wearer = model.value;
    if (kit.status === "rejected") throw kit.reason;
    signal.throwIfAborted();
    const { scene, animations } = kit.value;
    const source = scene.getObjectByName(detail);
    if (!(source instanceof SkinnedMesh)) throw new Error("Missing archery equipment");
    const { scene: body, skeleton: bind } = wearer;
    body.scale.setScalar(fittedHeight(look.body));
    root.add(body);
    const limbs = source.skeleton.bones.map((bone) => bone.clone(false));
    const hand = limbs.find((b) => b.name === "ArcherArrow");
    if (!(hand instanceof Bone)) throw new Error("Missing arrow pivot");
    // Socket animation is in character space and independent of the shoulder
    // once the bow leaves the hand. Each detail level has its own palette.
    body.add(...limbs);
    skeleton = new Skeleton(
      [...bind.bones, ...limbs],
      [...bind.boneInverses, ...source.skeleton.boneInverses],
    );
    const equipment: BufferGeometry = source.geometry.clone();
    geometry = equipment;
    const joints = equipment.getAttribute("skinIndex");
    for (let i = 0; i < joints.count; i++)
      for (let j = 0; j < 4; j++)
        joints.setComponent(i, j, joints.getComponent(i, j) + bind.bones.length);
    const bow = new SkinnedMesh(equipment, source.material);
    bow.name = "Archery";
    body.add(bow);
    const combined = skeleton;
    body.traverse((m) => {
      if (m instanceof SkinnedMesh) {
        m.bind(combined, m.bindMatrix);
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    const clips = animations.map(
      (c) => new AnimationClip(c.name.toLowerCase(), c.duration, c.tracks),
    );
    const shot = clips.find((clip) => clip.name === "shoot");
    if (
      !shot ||
      shot.duration <= ARCHER_RELEASE ||
      !clips.some((clip) => clip.name === "draw")
    )
      throw new Error("Missing archery draw or release");
    const actions = new Map(
      clips.map((c) => {
        const action = mixer
          .clipAction(c)
          .setEffectiveWeight(0)
          .setLoop(LoopOnce, 1)
          .play();
        action.paused = true;
        action.clampWhenFinished = true;
        return [c.name, action] as const;
      }),
    );
    const pose = ({ name }: AnimationClip, time: number) => {
      const selected = actions.get(name);
      if (!selected) throw new Error("Missing archery motion");
      for (const a of actions.values()) a.setEffectiveWeight(a === selected ? 1 : 0);
      selected.time = time;
      mixer.update(0);
    };
    return {
      root,
      skeleton,
      clips,
      contact: ARCHER_RELEASE / shot.duration,
      pose,
      dispose,
      bowGrip: { hand, pivot: new Vector3(0, 0.23094, 0) },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
