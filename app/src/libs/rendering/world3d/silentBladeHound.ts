import { AnimationMixer, Group, LoopOnce, LoopRepeat, SkinnedMesh } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import reference from "@/libs/rendering/world3d/silentBladeHound.json";
import type { CharacterAnimationName } from "@/validators/characterSprites";

const motions: Partial<Record<CharacterAnimationName, string>> = {
  idle: "idle",
  combat: "idle",
  walk: "run",
  slash: "attack",
  hurt: "hurt",
  die: "die",
};

/** Clone a quadruped rig while sharing immutable geometry and clips through the bounded model cache. */
export const createSilentBladeHound = async (signal: AbortSignal) => {
  signal.throwIfAborted();
  const lease = acquireModelMedia(reference);
  let disposed = false,
    root: ReturnType<typeof clone> | undefined,
    mixer: AnimationMixer | undefined,
    releaseLighting: (() => void) | undefined;
  const skins = new Set<SkinnedMesh["skeleton"]>();
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (root) {
      mixer?.stopAllAction();
      mixer?.uncacheRoot(root);
      root.removeFromParent();
    }
    releaseLighting?.();
    for (const skin of skins) skin.dispose();
    lease.release(signal.aborted ? "cancelQueued" : undefined);
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const source = await lease.resource;
    signal.throwIfAborted();
    const model = new Group();
    model.add(clone(source.scene));
    root = model;
    model.traverse((object) => {
      if (!(object instanceof SkinnedMesh)) return;
      skins.add(object.skeleton);
      object.castShadow = object.receiveShadow = true;
      // These few moving actors use the camp's visibility lifecycle; bind-pose bounds cannot cull a posed limb.
      object.frustumCulled = false;
    });
    if (skins.size !== 1) throw new Error("Tracking hound rig is unavailable");
    releaseLighting = configureWorldCloudMaterials(model);
    const animations = new Map(source.animations.map((clip) => [clip.name, clip]));
    for (const name of Object.values(motions))
      if (!animations.has(name))
        throw new Error("Tracking hound motion is unavailable");
    const player = new AnimationMixer(model);
    mixer = player;
    const select = (name: CharacterAnimationName) => {
      const clip = animations.get(motions[name] ?? "idle");
      if (!clip) throw new Error("Tracking hound motion is unavailable");
      return clip;
    };
    let active: string | undefined;
    return {
      root: model,
      dispose,
      duration: (name: CharacterAnimationName) => select(name).duration,
      /** Sample scene time explicitly so pause, replay seeks and clamped deaths do not create another frame loop. */
      render: (name: CharacterAnimationName, seconds: number, loop = true) => {
        if (disposed) return false;
        const clip = select(name),
          key = `${clip.name}/${loop}`,
          action = player.clipAction(clip);
        if (active !== key) {
          player.stopAllAction();
          action.reset().setLoop(loop ? LoopRepeat : LoopOnce, loop ? Infinity : 1);
          action.clampWhenFinished = !loop;
          action.play();
          active = key;
        }
        action.enabled = true;
        action.paused = false;
        player.setTime(Number.isFinite(seconds) ? Math.max(0, seconds) : 0);
        return true;
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
