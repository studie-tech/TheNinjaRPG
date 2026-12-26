import {
  AnimationClip,
  AnimationMixer,
  Box3,
  Group,
  type KeyframeTrack,
  MathUtils,
  Matrix4,
  Mesh,
  type Object3D,
  Quaternion,
  SkinnedMesh,
  Vector3,
} from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import {
  type CrowdAppearance,
  createCharacterCrowd,
} from "@/libs/rendering/world3d/characterCrowd";
import {
  characterContactGeometry,
  fittedSilhouetteHeight,
} from "@/libs/rendering/world3d/characterSilhouette";
import type { StrideLengths } from "@/libs/rendering/world3d/characterWalk";
import { equippedProjectile } from "@/libs/rendering/world3d/combatStar";
import { throwBeardLift } from "@/libs/rendering/world3d/fittedAttachment";
import {
  bindFittedStride,
  fittedSoleHeight,
  neutralCloak,
} from "@/libs/rendering/world3d/fittedClothing";
import type { WalkMount } from "@/libs/rendering/world3d/fittedLook";
import { turnThrowSword } from "@/libs/rendering/world3d/fittedRightStow";
import { daggerThrowShift } from "@/libs/rendering/world3d/fittedStow";
import { starRelease } from "@/libs/rendering/world3d/fittedThrow";
import type { CharacterModelDetail } from "@/validators/characterModel";

export type FittedWalkSource = {
  root: Group;
  clip: AnimationClip;
  throwClip?: AnimationClip;
  belt?: Matrix4;
  currentDetail: () => CharacterModelDetail;
  strideLengths?: StrideLengths;
};

type DecoyPose = CrowdAppearance & {
  elapsed?: number;
};

// A detail change can copy a hero after a fall. The walking doubles keep
// their equipment at its mounted transform throughout the throw.
const restoreWalkMount = (item: Mesh) => {
  const mount: WalkMount | undefined = item.userData.walkMount;
  if (!mount) return;
  new Matrix4()
    .fromArray(mount.rest)
    .decompose(item.position, item.quaternion, item.scale);
  return mount;
};

// Only moving straps need their own pose row. Static gear shares the spine.
const bindWalkMounts = (spine?: Object3D) => {
  const sockets: Group[] = [];
  const moves: ((phase: number, weight: number) => void)[] = [];
  for (const item of spine?.children.slice() ?? []) {
    if (!(item instanceof Mesh) || !spine) continue;
    const mount = restoreWalkMount(item);
    if (!mount) continue;
    const { sword, daggerHair } = mount;
    if (!sword && daggerHair !== "hair-long" && daggerHair !== "hair-tied") continue;
    if (daggerHair === "hair-tied") {
      const turn = new Quaternion().setFromAxisAngle(
        new Vector3(0, 0, 1),
        -12 * MathUtils.DEG2RAD,
      );
      const pin = new Vector3(0.04, 0, 0).applyQuaternion(item.quaternion);
      item.position.add(pin).sub(pin.applyQuaternion(turn));
      item.quaternion.premultiply(turn);
      continue;
    }
    const strap = new Group();
    if (sword) {
      const pin = new Vector3(0.112, 0, 0).applyQuaternion(item.quaternion);
      strap.position.copy(item.position).add(pin);
      item.position.copy(pin).negate();
    }
    spine.add(strap);
    strap.add(item);
    sockets.push(strap);
    if (sword) {
      const tilt = (x: number, y: number, z: number) =>
        strap.rotation.set(
          x * MathUtils.DEG2RAD,
          y * MathUtils.DEG2RAD,
          z * MathUtils.DEG2RAD,
        );
      // The spare stays on the walking hips. Half the sheath travel
      // clears both the elbow and the projectile through the stride.
      moves.push((phase, weight) => turnThrowSword(sword, phase, tilt, 0.5 * weight));
    } else
      moves.push((phase, weight) => {
        strap.position.z = -weight * daggerThrowShift(phase);
      });
  }
  return { sockets, moves };
};

// Keep the planted leg, pelvis and ground correction on the walk cycle.
// The same upper-body tracks as the hero take over above the pelvis.
const movingThrow = (
  root: Object3D,
  { clip, throwClip }: FittedWalkSource,
  straps: ReturnType<typeof bindWalkMounts>,
) => {
  const beard = root.getObjectByName("Beard");
  const lifts = beard instanceof Mesh ? beard.morphTargetInfluences : undefined;
  lifts?.fill(0);
  const mixer = new AnimationMixer(root);
  const moving = new Set<string>();
  const spine = root.getObjectByName("Spine");
  const pelvis = spine?.parent;
  const hip = throwClip?.tracks
    .find((track) => track.name === "Hips.quaternion")
    ?.InterpolantFactoryMethodLinear(new Float64Array(4));
  const rotation = new Quaternion(),
    rotationBasis = new Quaternion(),
    local = new Quaternion();
  if (throwClip) {
    if (!spine || pelvis?.name !== "Hips" || !hip)
      throw new Error("Missing throwing stance");
    spine.traverse((node) => moving.add(node.name));
    local.copy(spine.quaternion);
  }
  const upper = (track: KeyframeTrack) => moving.has(track.name.split(".")[0] ?? "");
  const bind = (source: AnimationClip, tracks: KeyframeTrack[]) => {
    const layer = mixer
      .clipAction(new AnimationClip("", source.duration, tracks))
      .play();
    layer.paused = true;
    return layer;
  };
  const lower = bind(
    clip,
    clip.tracks.filter((track) => !upper(track)),
  );
  const shoulders = throwClip && bind(clip, clip.tracks.filter(upper));
  const arm = throwClip && bind(throwClip, throwClip.tracks.filter(upper));
  return {
    pose: (seconds: number, effect?: DecoyPose) => {
      lower.time = seconds % clip.duration;
      if (!arm || !shoulders || !hip || !spine || !pelvis) {
        mixer.update(0);
        return;
      }
      const elapsed = effect?.elapsed ?? Infinity;
      const weight =
        MathUtils.smoothstep(elapsed, 0, 0.085) *
        (1 - MathUtils.smoothstep(elapsed, 0.19, 0.5));
      shoulders.time = lower.time;
      shoulders.setEffectiveWeight(1 - weight);
      arm.time = starRelease - 1 / 20 + Math.min(0.5, elapsed);
      arm.setEffectiveWeight(weight);
      const phase = arm.time / arm.getClip().duration;
      if (lifts?.length === 2) lifts[0] = weight * throwBeardLift(phase);
      for (const move of straps.moves) move(phase, weight);
      spine.quaternion.copy(local);
      mixer.update(0);
      local.copy(spine.quaternion);
      // Express the throw's upper body in the frame of the walking hips.
      // Keep the source rotation at full extension without turning the feet.
      if (weight > 0) {
        rotation
          .fromArray(hip.evaluate(arm.time))
          .premultiply(rotationBasis.copy(pelvis.quaternion).invert());
        spine.quaternion.premultiply(rotationBasis.identity().slerp(rotation, weight));
      }
    },
    dispose: () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
  };
};

/** Borrow resident surfaces. Sample on an independent skeleton so neither an
 * active hero pose nor its equipped projectile is changed by a crowd refresh. */
export const createFittedWalkCrowd = (
  source: FittedWalkSource,
  capacity: number,
  invalidate?: () => void,
) => {
  const container = new Group();
  const createBatch = () => {
    const root = clone(source.root);
    root.position.setScalar(0);
    root.quaternion.identity();
    root.scale.setScalar(1);
    const skin = root.getObjectByName("Body");
    if (!(skin instanceof SkinnedMesh) || !skin.parent)
      throw new Error("Missing fitted walker");
    const scene = skin.parent,
      point = new Vector3();
    scene.position.setScalar(0);
    scene.quaternion.identity();
    const projectile = source.belt && equippedProjectile(root);
    const holstered = projectile?.name === "ThrownDagger";
    if (source.belt && projectile) {
      // The hero may be in mid-throw during a detail change. Keep the spare
      // on each decoy at its original belt socket throughout the volley.
      skin.skeleton.getBoneByName("Hips")?.add(projectile);
      source.belt.decompose(
        projectile.position,
        projectile.quaternion,
        projectile.scale,
      );
      projectile.visible = true;
    }
    const straps = bindWalkMounts(skin.skeleton.getBoneByName("Spine2"));
    root.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      part.geometry = characterContactGeometry(part.geometry);
      if (part === skin) part.geometry = neutralCloak(part.geometry);
      if (!(part instanceof SkinnedMesh)) {
        // Keep belt ornaments separate from the equipped projectile or supplied ammunition.
        const bone = part.parent?.name;
        if (bone === "RightForeArm" || bone === "LeftForeArm") restoreWalkMount(part);
        part.visible =
          (holstered
            ? bone === "Hips" && part.name === "ThrownDaggerStowed"
            : part === projectile) ||
          (bone === "Hips" &&
            (part.userData.replicaStow === true || !!restoreWalkMount(part))) ||
          bone === "Head" ||
          bone === "LeftForeArm" ||
          bone === "RightForeArm" ||
          bone === "Spine2" ||
          straps.sockets.some((strap) => part.parent === strap);
        return;
      }
      if (part.skeleton !== skin.skeleton) {
        part.skeleton.dispose();
        part.skeleton = skin.skeleton;
      }
    });
    const stride = bindFittedStride(skin);
    const motion = movingThrow(root, source, straps);
    try {
      const batch = createCharacterCrowd(
        { root, skeleton: skin.skeleton },
        [source.clip],
        capacity,
        {
          effects: true,
          liveSockets: straps.sockets,
          invalidate,
          // Includes the outstretched arm over a complete stride in model metres.
          liveBounds: new Box3(
            new Vector3(-1.6, -0.2, -1.6),
            new Vector3(1.6, 2.4, 1.6),
          ),
        },
      );
      return {
        ...batch,
        pose: (seconds: number, effect?: DecoyPose) => {
          motion.pose(seconds, effect);
          stride?.();
          const low = fittedSoleHeight(skin, skin.userData.soleSamples, point, scene);
          scene.position.y = -Math.min(0, low) * scene.scale.y;
        },
        dispose: () => {
          motion.dispose();
          batch.dispose();
          skin.skeleton.dispose();
        },
      };
    } catch (error) {
      motion.dispose();
      skin.skeleton.dispose();
      throw error;
    }
  };
  let detail = source.currentDetail(),
    crowd = createBatch();
  container.add(crowd.container);
  return {
    container,
    dispose: () => {
      crowd.dispose();
      container.removeFromParent();
    },
    sync: () => {
      const current = source.currentDetail();
      if (current === detail) return false;
      const next = createBatch();
      crowd.dispose();
      crowd = next;
      detail = current;
      container.add(next.container);
      return true;
    },
    duration: () => source.clip.duration,
    begin: () => crowd.begin(),
    add: (
      _index: number,
      matrix: Matrix4,
      _name: string,
      seconds: number,
      loop: boolean,
      effect?: DecoyPose,
    ) => {
      crowd.pose(seconds, effect);
      crowd.add(matrix, source.clip.name, seconds, loop, effect);
    },
    commit: (heights: Float32Array, prepare?: "silhouette") =>
      crowd.commit(fittedSilhouetteHeight(detail, heights[0] ?? Infinity), prepare),
  };
};
