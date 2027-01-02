import {
  type AnimationAction,
  AnimationClip,
  AnimationMixer,
  type Bone,
  Group,
  InterpolateLinear,
  MathUtils,
  Mesh,
  Quaternion,
  QuaternionKeyframeTrack,
  type Skeleton,
  SkinnedMesh,
  VectorKeyframeTrack,
} from "three";
import { characterGroundNode } from "@/libs/rendering/world3d/characterGroundContact";
import type { createCharacterModelMotion } from "@/libs/rendering/world3d/characterMotion";
import { sampleCharacterEyes } from "@/libs/rendering/world3d/characterShading";
import type { DrawGrip } from "@/libs/rendering/world3d/characterWalk";
import type { CombinationPose } from "@/libs/rendering/world3d/combatCombinations";
import { bindCombination } from "@/libs/rendering/world3d/combatCombinations";
import {
  drawFittedBlade,
  fittedHeight,
} from "@/libs/rendering/world3d/fittedAppearance";
import type { bindCombatBow } from "@/libs/rendering/world3d/fittedArchery";
import archery from "@/libs/rendering/world3d/fittedArchery.json";
import {
  isFittedSlashWeapon,
  isPatrolGrip,
} from "@/libs/rendering/world3d/fittedAttachment";
import gear from "@/libs/rendering/world3d/fittedAttachments.json";
import { bindBladeFall } from "@/libs/rendering/world3d/fittedBladeFall";
import blades from "@/libs/rendering/world3d/fittedBlades.json";
import blocks from "@/libs/rendering/world3d/fittedBlocks.json";
import actions from "@/libs/rendering/world3d/fittedCasters.json";
import chops from "@/libs/rendering/world3d/fittedChops.json";
import {
  barefootGuard,
  canBraceJab,
  type EncounterWeapon,
  fitsBladePair,
  isBladeUniform,
  isEncounterWeapon,
  isGuardRobe,
  isOutsideSwing,
  isPlateGuard,
  type OutsideSwing,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import falls from "@/libs/rendering/world3d/fittedFalls.json";
import spacing from "@/libs/rendering/world3d/fittedGuardSpacing.json";
import kicks from "@/libs/rendering/world3d/fittedKicks.json";
import {
  createFittedLook,
  type FittedLook,
  type LowGrip,
} from "@/libs/rendering/world3d/fittedLook";
import type { KickPath } from "@/libs/rendering/world3d/fittedLowKick";
import punches from "@/libs/rendering/world3d/fittedPunches.json";
import stars from "@/libs/rendering/world3d/fittedStarThrows.json";
import { bindCombatStar, starRelease } from "@/libs/rendering/world3d/fittedThrow";
import { sampleGuardSpacing } from "@/libs/rendering/world3d/guardSpacing";
import type { TravelGait } from "@/libs/rendering/world3d/humanMotion";
import {
  fittedStrideLengths,
  fittedStridePhase,
} from "@/libs/rendering/world3d/travelRig";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type {
  CharacterAnimationName,
  CharacterBody,
} from "@/validators/characterSprites";

/** Keep one fitted skeleton for the whole fight. Only fetch the action sets this fighter uses. */
export const createFittedCombatMotion = async ({
  look,
  reuse,
  cues,
  patrol = false,
  armedGuard,
  lowStrike = false,
  downward = false,
  lashDip,
  lowGrip,
  detail,
  height,
  signal,
  invalidate,
  onError,
}: {
  look: FittedLook;
  reuse?: CombatRig;
  cues: ReadonlySet<CharacterAnimationName>;
  patrol?: boolean;
  armedGuard?: boolean;
  lowStrike?: boolean;
  downward?: boolean;
  lashDip?: number;
  lowGrip?: LowGrip;
  detail: CharacterModelDetail;
  height?: number;
  signal: AbortSignal;
  invalidate: () => void;
  onError: (error: unknown) => void;
}): Promise<CombatMotion> => {
  signal.throwIfAborted();
  const blade = prepareBlade(look, cues, patrol, armedGuard);
  // Keep the tip outside the thigh and the loose side panel on impact.
  const upright =
    downward ||
    (blade?.profile === "axe" && !look.crowdWeapon) ||
    isOutsideSwing(blade?.profile) ||
    blade?.profile === "spear" ||
    blade?.profile === "fan" ||
    blade?.profile === "sickle" ||
    blade?.profile === "whip" ||
    isEncounterWeapon(blade?.profile) ||
    blade?.profile === "streamered-leaf-spear" ||
    blade?.profile === "ice-cleaver" ||
    blade?.profile === "ice-katana" ||
    blade?.profile === "great-katana" ||
    blade?.profile === "paired-katana" ||
    blade?.clip === "Thrust" ||
    patrol ||
    (blade?.profile === "sword" &&
      (look.parts.includes("leather") ||
        look.parts.includes("skirt") ||
        look.parts.some(isBladeUniform) ||
        isPlateGuard(look.parts) ||
        look.parts.includes("single-shoulder-wrap"))) ||
    (blade?.profile === "katana" &&
      (look.attachments?.some(({ profile }) => profile === "cross-visor") ||
        look.parts.includes("duelist-tails") ||
        look.parts.includes("backwear-a82035900a") ||
        look.parts.includes("skirt") ||
        look.parts.includes("ragged-guard-sash") ||
        (look.parts.includes("lacquer-pauldrons") && look.parts.some(isBladeUniform))));
  const recoil = upright && cues.has("hurt");
  const recoilEnd = 0.32;
  const actionClips = [actions[look.body]];
  if (blade) actionClips.push(blades[look.body]);
  const chop = downward && blade?.profile !== "whip";
  if (chop) actionClips.push(chops[look.body]);
  if (cues.has("punch") || blade?.profile === "paired-daggers")
    actionClips.push(punches[look.body]);
  const lowKick = lowStrike && (cues.has("punch") || cues.has("slash"));
  if (lowKick) actionClips.push(kicks[look.body]);
  if (cues.has("block")) actionClips.push(blocks[look.body]);
  if (recoil || cues.has("die")) actionClips.push(falls[look.body]);
  if (cues.has("throw")) actionClips.push(stars[look.body]);
  // Finish loading the shot code before handing off the visible stance.
  const bowKit = cues.has("shoot")
    ? await import("@/libs/rendering/world3d/fittedArchery")
    : undefined;
  if (bowKit) actionClips.push(archery[look.body]);
  const outfit: FittedLook = {
    ...(blade?.look ?? look),
    armedGuard,
    ...(downward ? { downward, lashDip, lowGrip } : {}),
    baseMotion: "travel",
    combatHeight: fittedHeight(look.body),
    actionClips,
  };
  const fitted =
    reuse?.fitted ??
    (await createFittedLook(outfit, detail, signal, invalidate, onError, height));
  if (reuse) {
    await fitted.remount(outfit, detail, signal, height ?? Infinity);
    reuse.unbind(
      blade ? (blade.profile === "paired-daggers" ? "both" : "right") : undefined,
    );
  }
  const root = reuse?.root ?? new Group();
  const { scene } = fitted;
  const mixer = new AnimationMixer(scene);
  let disposed = false;
  let bow: Awaited<ReturnType<typeof bindCombatBow>> | undefined;
  const unbind = () => {
    disposed = true;
    signal.removeEventListener("abort", dispose);
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
    bow?.dispose();
  };
  const dispose = () => {
    if (disposed) return;
    unbind();
    root.removeFromParent();
    fitted.dispose();
  };
  try {
    signal.throwIfAborted();
    scene.name = characterGroundNode;
    if (!reuse) root.add(scene);
    else {
      scene.position.set(0, 0, 0);
      scene.rotation.set(0, 0, 0);
    }
    scene.scale.setScalar(fittedHeight(look.body));
    if (bowKit) bow = await bowKit.bindCombatBow(scene, signal, look.body);
    let canShareWalk = !look.attachments?.some(
      ({ socket }) =>
        socket !== "Hips" &&
        socket !== "ReplicaStow" &&
        socket !== "Head" &&
        socket !== "LeftForeArm" &&
        socket !== "RightForeArm" &&
        socket !== "LeftStow" &&
        socket !== "RightStow",
    );
    scene.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      if (
        part.morphTargetInfluences?.length &&
        part.name !== "Beard" &&
        !(part.name === "Body" && part.morphTargetDictionary?.Stride === 0)
      )
        canShareWalk = false;
      if (part instanceof SkinnedMesh) {
        // The scene refreshes posed bounds before both passes, even with shadows off.
        part.frustumCulled = true;
        part.castShadow = true;
      }
      part.receiveShadow = true;
    });
    const hold =
      blade &&
      gripTracks(fitted.animations, blade.clip, blade.profile === "paired-daggers");
    const tracks: AnimationAction[] = [];
    const bind = (name: string, grip = true) => {
      const clip = fitted.animations.find((item) => item.name === name);
      if (!clip?.duration) throw new Error(`Missing fitted motion ${name}`);
      const action = mixer
        .clipAction(hold && grip ? hold(clip) : clip)
        .setEffectiveWeight(0)
        .play();
      action.paused = true;
      tracks.push(action);
      return action;
    };
    const strides = { walk: bind("Walk"), jog: bind("Run"), sprint: bind("Sprint") };
    const castIdle = bind("CastIdle");
    const poses: Partial<Record<CharacterAnimationName, AnimationAction>> = {
      idle: bind("Idle"),
      walk: strides.walk,
      combat: castIdle,
    };
    const followThrough = bow ? bind("Shoot") : undefined;
    if (followThrough) poses.shoot = bind("Draw");
    const shotDuration =
      bow && followThrough && bow.entry + followThrough.getClip().duration;
    if (blade && !patrol) {
      // Basic attacks use the slash cue for either blade. The equipped
      // weapon selects the clip, even when both cues occur in one replay.
      const strike = bind(chop ? "Chop" : blade.clip);
      if (cues.has("slash")) poses.slash = strike;
      if (cues.has("thrust")) poses.thrust = strike;
    }
    if ((!blade && !bow) || cues.has("spellcast")) poses.spellcast = bind("Spellcast");
    if (!upright) poses.hurt = bind("Hurt");
    if (cues.has("punch")) poses.punch = bind("Punch");
    const kick = lowKick ? bind("kick") : undefined;
    if (cues.has("block")) poses.block = bind("Block");
    if (recoil) poses.hurt = bind("Die");
    if (cues.has("die")) poses.die = bind("Die", false);
    let placeBlade: ReturnType<typeof bindBladeFall> | undefined;
    let bladeTime: number | undefined;
    let stroke = 0;
    if (blade && poses.die) {
      // The entry blend meets this guard before release. Sampling it once
      // also gives a direct seek into the fall the same launch point.
      castIdle.setEffectiveWeight(1);
      mixer.update(0);
      fitted.sampleGarment(0, "feet", "combat");
      const primary = bindBladeFall(
        root,
        fitted.skeleton,
        blade.clip,
        blade.name,
        "RightHand",
        () => fitted.flexibleWeapon?.gripIndices,
        // The reversed saber guard needs room to roll past the fingers on release.
        downward && look.body === "female" && blade.profile === "saber"
          ? 1.45
          : undefined,
        // Let the curved tip drop below the hand before it moves forward.
        downward &&
          look.body === "male" &&
          blade.profile === "sickle" &&
          look.attachments?.some(({ profile }) => profile === "helmet-horned")
          ? 0.2
          : undefined,
      );
      const left =
        blade.profile === "paired-daggers"
          ? bindBladeFall(root, fitted.skeleton, blade.clip, blade.name, "LeftHand")
          : undefined;
      placeBlade = left
        ? (time) => {
            primary(time);
            left(time);
          }
        : primary;
      castIdle.setEffectiveWeight(0);
    }
    if (cues.has("throw")) poses.throw = bind("StarThrow");
    // A seek can land on a drawn grip after the last projectile left the
    // belt. The empty mount must follow the same visibility as the throw.
    const belted =
      (blade || bow || cues.has("spellcast")) &&
      look.attachments?.some(
        ({ socket, profile }) =>
          socket === "Hips" &&
          (profile === "shuriken" ||
            profile === "weapon-c8b41947d7" ||
            profile === "dagger"),
      );
    const placeStar =
      poses.throw || belted ? bindCombatStar(fitted.skeleton, look.body) : undefined;
    // Crossfade the two ends of the idle without shifting its phase or duplicating tracks.
    const guard = castIdle.getClip();
    let garmentPhase: number | undefined;
    let garmentMotion: CharacterAnimationName | undefined;
    let starTime: number | undefined;
    let equipped = true;
    const seam = mixer
      .clipAction(new AnimationClip("", guard.duration, guard.tracks))
      .setEffectiveWeight(0)
      .play();
    seam.paused = true;
    tracks.push(seam);
    const fastGuard = bindGuardPose(guard, fitted.skeleton, tracks);
    const stridePose = (gait: TravelGait, cycles: number, weight: number) => {
      const action = strides[gait];
      action.time =
        ((cycles + fittedStridePhase[gait] + 1) % 1) * action.getClip().duration;
      action.setEffectiveWeight(weight);
    };
    const fallEntry = 0.22;
    const steps = stance[look.body];
    const cooper = look.parts.includes("cooper-regalia");
    const barefoot = barefootGuard(look.parts, look.attachments);
    const sleeves =
      !blade &&
      !look.throwingGuard &&
      (look.parts.some(isGuardRobe) || look.parts.includes("open-travel-kimono-short"));
    const coatGloves =
      !blade &&
      !look.throwingGuard &&
      look.body === "female" &&
      look.parts.includes("long-sleeved-field-coat") &&
      look.parts.includes("fingerless-gloves");
    const hasArmGuards =
      look.parts.includes("armarmour") ||
      (!blade &&
        !look.throwingGuard &&
        ((look.parts.includes("left-lapped-pauldron") &&
          look.parts.includes("scarf")) ||
          look.parts.includes("spiral-scout-wrap") ||
          look.parts.includes("cellar-apron") ||
          look.parts.includes("ragged-serpent-cloak")) &&
        look.parts.includes("wrapped-forearm-plates"));
    const scarf = look.body === "male" && look.parts.includes("scarf");
    const maskedArmour =
      look.body === "female" &&
      look.parts.includes("kitsune-armor") &&
      look.attachments?.some(({ profile }) => profile === "mask");
    const hasMirror =
      look.body === "female" &&
      look.attachments?.some(
        (item) => item.socket === "LeftForeArm" && item.profile === "weapon-f08fab6aa1",
      );
    let contact: "feet" | "stride" | "fall" = "feet";
    let combination: ReturnType<typeof bindCombination> | undefined;
    let kickLift = 0;
    const hasGroundEffect = look.attachments?.some(({ socket }) => socket === "Ground");
    const groundPose = () => {
      // The garment pass grounds the unrotated sole. Apply the kick pivot once
      // after that pass, including when a blend updates the pose a second time.
      if (kick) scene.position.y = 0;
      fitted.sampleGarment(garmentPhase, contact, garmentMotion);
      if (kickLift) scene.position.y += kickLift;
    };
    signal.addEventListener("abort", dispose, { once: true });
    return {
      root,
      get rig() {
        return disposed ? undefined : { root, fitted, unbind };
      },
      humanBody: look.body,
      drape: fitted.drape,
      get groundEffect() {
        return hasGroundEffect ? fitted.groundEffect : undefined;
      },
      bladeDistance: blade && !patrol ? blade.distance : undefined,
      bladeStep: blade?.step,
      punchContact:
        look.body === "male"
          ? { x: -0.142, y: 0.97, z: 1.069 }
          : { x: -0.152, y: 0.914, z: 0.994 },
      barefoot,
      jabGuard:
        poses.block && canBraceJab(blade?.profile) ? jabGuard[look.body] : undefined,
      guardDistance: (
        body,
        seconds,
        strike,
        farDefender,
        attackerDetail,
        attackerBarefoot = false,
      ) => {
        // First contact with the moving guard in millimetres, around one idle cycle.
        // Projecting the fist alone misses the forearm when the guard swings inward.
        const pair = spacing[body][look.body];
        const cycle = (seconds % guard.duration) / guard.duration;
        // The barrel guard turns a wooden cuff into the line of the jab.
        if (cooper && strike === "jab")
          return sampleGuardSpacing(spacing[body].male.cooperJab, cycle);
        // The chin guard moves ahead of the high collar as the defender turns.
        // Its contact point follows the fitted contour of the face.
        if (maskedArmour && body === "male" && strike === "punch")
          return sampleGuardSpacing(
            look.face
              ? spacing.male.female.shapedMaskPunch
              : spacing.male.female.maskPunch,
            cycle,
          );
        // The cuff swings ahead of the fist during the guard cycle.
        if (sleeves && strike === "jab") {
          const cuff = sampleGuardSpacing(pair.sleeveJab, cycle);
          if (!barefoot) return cuff;
          if (body === "male") return cuff - 0.016;
          if (farDefender) return cuff - 0.014;
          // The cuff dips below the knuckles on the inward part of the guard.
          return (
            cuff -
            0.006 -
            0.01 * (1 - MathUtils.smoothstep(Math.abs(cycle - 0.18), 0.038, 0.106))
          );
        }
        const distances =
          strike === "punch"
            ? pair.punch
            : farDefender && hasArmGuards
              ? pair.bracedJab
              : pair.jab;
        // With a knife in the closed hand, the pommel and the plated
        // cuff can each lead the reduced silhouette. Respect both.
        const paired = blade?.profile === "paired-daggers" && strike === "jab";
        const braced = sampleGuardSpacing(distances, cycle);
        const distance =
          paired && farDefender && hasArmGuards
            ? Math.max(braced, sampleGuardSpacing(pair.jab, cycle))
            : braced;
        if (strike === "jab" && attackerBarefoot !== barefoot) {
          if (barefoot) return distance - 0.013;
          return (
            distance +
            (body === "male" && look.body === "female"
              ? farDefender
                ? 0.017
                : 0.029
              : 0.011)
          );
        }
        // The fingerless glove crosses the cuff for a short arc. The
        // reduced glove stays inside the cuff throughout the turn.
        if (coatGloves && !farDefender && strike === "jab") {
          const arc = Math.abs(cycle - (body === "male" ? 0.937 : 0.037));
          return (
            distance +
            (body === "male" ? 0.02 : 0.01) *
              (1 - MathUtils.smoothstep(arc, 0.008, 0.025))
          );
        }
        // A straight punch reaches the wrapped collar as the guard turns.
        // Meet the fold even at the low point of the idle cycle.
        if (scarf && body === "male" && strike === "punch")
          return Math.max(distance + 0.016, farDefender ? 1.014 : 1.018);
        // A closed grip draws the fingertips in at the top of the guard.
        if (paired && look.body === "male")
          return Math.min(
            distance,
            body === "male" ? 1.675 : farDefender ? 1.587 : 1.596,
          );
        // A jab can meet the rim before the raised hand. The striking
        // knuckles lose reach with detail, even before the defender draws.
        if (!hasMirror || strike !== "jab") return distance;
        const inset = paired
          ? farDefender
            ? 0.024
            : 0.014
          : attackerDetail
            ? mirrorReach[attackerDetail]
            : 0;
        return Math.max(
          distance,
          sampleGuardSpacing(spacing[body].female.mirrorJab, cycle) - inset,
        );
      },
      strideLengths: fittedStrideLengths[look.body],
      crowdWalk: poses.throw && canShareWalk ? strides.walk.getClip() : undefined,
      crowdThrow: poses.throw?.getClip(),
      prepare: () => Promise.resolve(),
      readyFor: (name) => !disposed && !!poses[name],
      duration: (name) => {
        if (name === "shoot" && shotDuration) return shotDuration;
        if (recoil && name === "hurt") return recoilEnd + 0.3;
        const clip = poses[name]?.getClip();
        return clip ? clip.duration + (name === "die" ? fallEntry : 0) : 0;
      },
      contact: (name) => {
        if (name === "shoot" && bow && shotDuration) return bow.release / shotDuration;
        if (blade && (name === "slash" || name === "thrust")) {
          const attack = poses[name];
          if (attack) return blade.seconds / attack.getClip().duration;
        }
        // The release is frame 41 at 30 Hz, following the guard entry.
        if (name === "spellcast" && poses.spellcast)
          return (0.22 + 41 / 30) / poses.spellcast.getClip().duration;
        if (name === "throw" && poses.throw)
          return starRelease / poses.throw.getClip().duration;
        if (name === "punch" && poses.punch)
          return 14 / 30 / poses.punch.getClip().duration;
      },
      hasMissingAnimations: () => false,
      setDetail: fitted.setDetail,
      currentDetail: fitted.currentDetail,
      setStarEquipped: (value) => {
        equipped = value;
        if (fitted.stowedKnife) fitted.stowedKnife.visible = value;
      },
      finishPoseBlend: () => {
        bow?.align();
        placeStar?.(starTime, equipped);
        groundPose();
        placeBlade?.(bladeTime);
        fitted.flexibleWeapon?.sample(root, stroke);
      },
      dispose,
      render: (
        name,
        seconds,
        loop = true,
        stride,
        strike?: KickPath | CombinationPose,
      ) => {
        combination?.restore();
        const path = typeof strike === "function" ? strike : undefined;
        const accent = typeof strike === "object" ? strike : undefined;
        const sample =
          kick && (name === "punch" || name === "slash") ? path?.(seconds) : undefined;
        const pose = sample ? kick : poses[name];
        if (!pose || disposed) return false;
        // Set absolute local times so even the last key of a one-shot can be scrubbed backwards.
        for (const action of tracks) action.setEffectiveWeight(0);
        const duration =
          name === "shoot" && shotDuration ? shotDuration : pose.getClip().duration;
        const elapsed = Math.max(0, seconds - (name === "die" ? fallEntry : 0));
        sampleCharacterEyes(scene, name, elapsed);
        const time =
          loop && name !== "die" ? elapsed % duration : Math.min(elapsed, duration);
        if (name === "shoot" && bow && followThrough && time > bow.release) {
          followThrough.time = time - bow.entry;
          followThrough.setEffectiveWeight(1);
        } else if (sample) {
          const { step } = sample;
          if (step) {
            const walk = strides.walk;
            const cycle = walk.getClip().duration;
            walk.time = (cycle * step.phase + step.offset) % cycle;
            walk.setEffectiveWeight(step.weight);
          }
          const weight = 1 - (step?.weight ?? 0);
          castIdle.time = 0;
          castIdle.setEffectiveWeight(sample.guardWeight * weight);
          pose.time = time;
          pose.setEffectiveWeight((1 - sample.guardWeight) * weight);
        } else if (name === "walk") {
          const blend = stride?.blend;
          stridePose(stride?.gait ?? "walk", time / duration, 1 - (blend?.weight ?? 0));
          if (blend) stridePose(blend.gait, time / duration, blend.weight);
        } else if (name === "die" && placeBlade && time < fallEntry) {
          const release = MathUtils.smoothstep(time, 0, fallEntry);
          castIdle.time = 0;
          castIdle.setEffectiveWeight(1 - release);
          pose.time = time;
          pose.setEffectiveWeight(release);
        } else if (chop && (name === "slash" || name === "thrust") && time > 0.74) {
          // All descending strikes have connected by this point. Recover into
          // guard before the fingers sweep through the leading thigh.
          const recovery = MathUtils.smoothstep(time, 0.74, 0.98);
          castIdle.time = time - 0.74;
          castIdle.setEffectiveWeight(recovery);
          pose.time = time;
          pose.setEffectiveWeight(1 - recovery);
        } else if (loop && name === "combat") {
          const edge = Math.min(time, duration - time);
          const weight = 1 - MathUtils.smoothstep(edge, -0.12, 0.12);
          seam.time = time < duration / 2 ? duration : 0;
          seam.setEffectiveWeight(weight);
          pose.time = time;
          pose.setEffectiveWeight(1 - weight);
        } else {
          pose.time = recoil && name === "hurt" ? Math.min(time, recoilEnd) : time;
          pose.setEffectiveWeight(1);
        }
        if (fastGuard && name === "combat" && castIdle.weight === 1) fastGuard(time);
        else {
          fastGuard?.();
          mixer.update(0);
        }
        // Line up the support foot in the guard, freeing the root for the jab itself.
        // The entire model moves together and all animated joints keep their authored keys.
        const step =
          name === "punch" || name === "block" || (name === "hurt" && !recoil)
            ? steps[name]
            : undefined;
        const weight =
          name === "punch"
            ? 1 -
              MathUtils.smoothstep(time, 0.13, 0.39) +
              MathUtils.smoothstep(time, 0.665, 0.905)
            : 1;
        scene.position.x = sample?.x ?? (step ? step.x * weight : 0);
        scene.position.z = sample?.z ?? (step ? step.z * weight : 0);
        scene.rotation.x = sample?.pitch ?? 0;
        kickLift = sample?.lift ?? 0;
        scene.rotation.y = sample?.yaw ?? (step ? step.yaw * weight : 0);
        if (accent) {
          combination ??= bindCombination(fitted.skeleton);
          combination.apply(accent);
          scene.rotation.y += accent.spin * Math.PI * 2;
        }
        bow?.show(name === "shoot" ? time : undefined, fitted.currentDetail());
        contact = name === "die" ? "fall" : name === "walk" ? "stride" : "feet";
        starTime = name === "throw" ? time : undefined;
        placeStar?.(starTime, equipped);
        garmentPhase = time / duration;
        garmentMotion = name;
        // A replay can seek straight from the dropped blade to a rotated casting grip.
        if (bladeTime && name !== "die") placeBlade?.();
        groundPose();
        bladeTime = name === "die" ? time : undefined;
        if (bladeTime !== undefined) placeBlade?.(bladeTime);
        stroke = name === "slash" ? time : 0;
        fitted.flexibleWeapon?.sample(root, stroke);
        return true;
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

/** In a crowd most fighters are guarding. These rotations share one key
 * interval, so resolve it once per fighter instead of once per joint. */
const bindGuardPose = (
  guard: AnimationClip,
  skeleton: Skeleton,
  actions: readonly AnimationAction[],
) => {
  const [position, ...rotations] = guard.tracks;
  const hips = skeleton.getBoneByName("Hips");
  if (
    !hips ||
    !(position instanceof VectorKeyframeTrack) ||
    position.name !== "Hips.position" ||
    position.getValueSize() !== 3 ||
    position.getInterpolation() !== InterpolateLinear ||
    !position.times.length ||
    !rotations.length ||
    actions.some((action) => {
      const tracks = action.getClip().tracks;
      return (
        tracks.length !== guard.tracks.length ||
        tracks.some((track, i) => track.name !== guard.tracks[i]?.name)
      );
    })
  )
    return;
  const { times } = position;
  const joints: { bone: Bone; values: number[]; previous: Quaternion }[] = [];
  for (const track of rotations) {
    if (
      !(track instanceof QuaternionKeyframeTrack) ||
      !track.name.endsWith(".quaternion") ||
      track.getValueSize() !== 4 ||
      track.getInterpolation() !== InterpolateLinear ||
      track.times.length !== times.length ||
      !times.every((t, i) => t === track.times[i])
    )
      return;
    const bone = skeleton.getBoneByName(track.name.slice(0, -".quaternion".length));
    if (!bone) return;
    // Three's flat SLERP accepts typed tracks internally but declares number[].
    const values = track.values as unknown as number[];
    joints.push({ bone, values, previous: bone.quaternion.clone() });
  }
  const translation = position.InterpolantFactoryMethodLinear(new Float64Array(3));
  const saved = hips.position.clone();
  const result = [0, 0, 0, 1];
  let direct = false;
  return (time?: number) => {
    // The mixer skips unchanged properties. Restore its last output before
    // sampling any blend, interruption or seek back to that same pose.
    if (time === undefined) {
      if (direct) {
        hips.position.copy(saved);
        for (const { bone, previous } of joints) bone.quaternion.copy(previous);
        direct = false;
      }
      return;
    }
    if (!direct) {
      saved.copy(hips.position);
      for (const { bone, previous } of joints) previous.copy(bone.quaternion);
      direct = true;
    }
    hips.position.fromArray(translation.evaluate(time));
    let i = 0;
    while (i < times.length && time >= (times[i] ?? Infinity)) i++;
    const start = times[i - 1],
      end = times[i];
    if (start === undefined || end === undefined) {
      const key = Math.max(0, i - 1) * 4;
      for (const { bone, values } of joints) bone.quaternion.fromArray(values, key);
      return;
    }
    const alpha = (time - start) / (end - start);
    for (const { bone, values } of joints) {
      Quaternion.slerpFlat(result, 0, values, 4 * (i - 1), values, 4 * i, alpha);
      bone.quaternion.fromArray(result);
    }
  };
};

// Match the striking end of the held mesh to each guard. Frame numbers are
// sampled at 120 Hz, distances and lateral offsets in unscaled model metres.
type EncounterStrike = Record<CharacterBody, number> & {
  frame?: number;
  step?: BladeStep;
};
const outsideStrikes: Record<
  OutsideSwing,
  Partial<Record<CharacterBody, EncounterStrike>>
> = {
  club: {
    male: { frame: 65, male: 0.993, female: 0.901, step: { male: 0.1, female: 0.2 } },
  },
  trident: {
    male: { frame: 69, male: 1.19, female: 1.26, step: { male: 0.025, female: 0.05 } },
  },
  saber: {
    male: { frame: 68, male: 1.1, female: 1.17, step: { male: 0.1, female: 0.1 } },
    female: { frame: 66, male: 1.06, female: 1.1, step: { female: 0.1 } },
  },
  flail: {
    male: { frame: 65, male: 0.992, female: 0.927, step: { male: 0.095, female: 0.2 } },
    female: {
      frame: 64,
      male: 1.009,
      female: 0.898,
      step: { male: 0.05, female: 0.075 },
    },
  },
  hachiwara: {
    male: {
      frame: 66,
      male: 0.963,
      female: 0.868,
      step: { male: 0.05, female: 0.125 },
    },
    female: {
      frame: 61,
      male: 0.986,
      female: 0.858,
      step: { male: 0.18, female: 0.216 },
    },
  },
};
const encounterStrikes: Record<EncounterWeapon, EncounterStrike> = {
  "silk-reaper": {
    frame: 68,
    male: 1.35,
    female: 1.4,
    step: { male: 0, female: 0.03 },
  },
  "solstice-wheel": {
    frame: 68,
    male: 1.6,
    female: 1.54,
    step: { male: -0.03, female: 0.03 },
  },
  "moon-crescent": {
    frame: 68,
    male: 1.59,
    female: 1.54,
    step: { male: 0, female: 0.03 },
  },
  "frost-crescent-cleaver": {
    frame: 62,
    male: 0.89,
    female: 0.79,
    step: { male: 0.18, female: 0.21 },
  },
  "dune-trident": { frame: 74, male: 1.64, female: 1.53 },
  "tide-trident": { male: 1.28, female: 1.22 },
  "conductor-fork": { frame: 71, male: 1.67, female: 1.5 },
  "warden-key": { frame: 71, male: 1.67, female: 1.5 },
  "bell-hammer": {
    frame: 62,
    male: 0.98,
    female: 0.91,
    step: { male: 0.24, female: 0.24 },
  },
  "studded-war-club": { frame: 68, male: 1, female: 0.98, step: { female: 0.06 } },
  "notched-field-blade": {
    frame: 62,
    male: 0.87,
    female: 0.8,
    step: { male: 0.26, female: 0.28 },
  },
  "sword-arming": { male: 1.01, female: 1.09 },
  "cinder-sabre": { male: 0.96, female: 1.03 },
  "weapon-c3921731e5": { male: 1.246, female: 1.23 },
  "jewel-staff": { male: 1.09, female: 1.16 },
  "elemental-staff": { male: 1.11, female: 1.18 },
  "patrol-leaf-spear": { male: 1.26, female: 1.23 },
  "leaf-spear": { male: 1.26, female: 1.23 },
  "caged-crystal-staff": { male: 1.24, female: 1.21 },
};

// An inward block needs a grip that clears the cheek and the free hand.
const prepareBlade = (
  look: FittedLook,
  cues: ReadonlySet<CharacterAnimationName>,
  patrol: boolean,
  armedGuard = false,
) => {
  if (!patrol && !cues.has("slash") && !cues.has("thrust")) return;
  const items = look.attachments ?? [];
  // Forearm equipment leaves both hands free.
  const mirror = items.find(
    (item) => item.socket === "LeftForeArm" && item.profile === "weapon-f08fab6aa1",
  );
  const shield = items.find(
    (item) => item.socket === "RightForeArm" && item.profile === "shield",
  );
  // A knife already in hand leaves both straps in their walking positions.
  const knife = items.find(
    (item) => item.socket === "RightHand" && item.profile === "dagger",
  );
  const spare = knife ? undefined : items.find((item) => item.socket === "LeftStow");
  const male = look.body === "male";
  const field =
    male &&
    !patrol &&
    !look.crowdWeapon &&
    (look.parts.some(isBladeUniform) || isPlateGuard(look.parts));
  const encounter =
    !patrol && !look.crowdWeapon
      ? items.find(
          (p) =>
            (p.socket === "RightStow" || p.socket === "Spine2") &&
            isEncounterWeapon(p.profile),
        )?.profile
      : undefined;
  const staff = encounter === "caged-crystal-staff";
  const twinAxes =
    field &&
    spare?.profile === "axe" &&
    items.some((p) => p.profile === "axe" && p.socket === "RightStow") &&
    items.some((p) => p.profile === "back-polearm");
  const wheel =
    !patrol &&
    !look.crowdWeapon &&
    !male &&
    spare?.profile === "dagger" &&
    look.parts.includes("celestial-wrap") &&
    items.some((p) => p.profile === "radiant-wheel");
  const primary = items.filter(
    (item) =>
      (!knife || item === knife) &&
      item !== mirror &&
      item !== shield &&
      item !== spare &&
      !(wheel && item.profile === "radiant-wheel" && item.socket === "Spine2") &&
      !(
        encounter === "tide-trident" &&
        item.profile === "tide-aureole" &&
        item.socket === "Spine2"
      ) &&
      !(
        (encounter === "cinder-sabre" || twinAxes) &&
        item.profile === "back-polearm" &&
        item.socket === "Spine2"
      ) &&
      !(
        encounter === "patrol-leaf-spear" &&
        item.socket === "LeftForeArm" &&
        item.profile === "riveted-roundshield"
      ) &&
      !(
        staff &&
        item.socket === "Spine2" &&
        (item.profile === "blossom-wheel" ||
          item.profile === "industrial-tank-pack" ||
          item.profile === "furnace-gauge")
      ) &&
      !(
        field &&
        item.profile === "crown-tags" &&
        item.socket === "Spine2" &&
        look.parts.includes("ragged-wrap-tunic")
      ) &&
      !(
        (spare?.profile === "ice-cleaver" ||
          field ||
          encounter === "cinder-sabre" ||
          encounter === "notched-field-blade") &&
        item.profile === "frayed-shoulder-mantle"
      ) &&
      !(item.profile === "flame-aura" && look.parts.includes("flare-pauldrons")) &&
      !(
        item.profile === "long-field-scarf" &&
        items.some(
          (p) =>
            isEncounterWeapon(p.profile) ||
            p.profile === "streamered-leaf-spear" ||
            p.profile === "ice-katana" ||
            p.profile === "paired-katana" ||
            ((p.profile === "katana" ||
              p.profile === "sword" ||
              p.profile === "dagger") &&
              look.parts.some(isBladeUniform)),
        )
      ) &&
      item.socket !== "Head" &&
      item.socket !== "Hips" &&
      item.socket !== "ReplicaStow" &&
      item.socket !== "WaistStow",
  );
  const grip = primary[0];
  // The spare stays on the vest. Only the main-hand knife leaves its strap.
  const vestKnife =
    field &&
    grip?.profile === "dagger" &&
    spare?.profile === "dagger" &&
    look.parts.includes("segmented-field-vest");
  const profile = grip?.profile;
  // Take the main-hand grip even when the off hand carries a straight sword.
  const axe = profile === "axe" && !look.crowdWeapon && !patrol;
  const sickle = profile === "sickle" && !look.crowdWeapon && !patrol;
  const spear = profile === "spear" && !look.crowdWeapon && !patrol;
  const pair = profile === "paired-daggers" && !look.crowdWeapon && !patrol;
  const whip = profile === "whip" && !look.crowdWeapon && !patrol;
  const fan = profile === "fan" && !look.crowdWeapon && !patrol;
  const outside = isOutsideSwing(profile) && !look.crowdWeapon && !patrol;
  const carried =
    grip &&
    (((patrol || fan || whip || spear) && isPatrolGrip(grip)) ||
      (isFittedSlashWeapon(grip) &&
        (axe ||
          outside ||
          sickle ||
          grip.profile === "katana" ||
          encounter === grip.profile ||
          (grip.profile === "paired-katana" &&
            look.parts.includes("tunic-aad010a02b")) ||
          (male &&
            !patrol &&
            (grip.profile === "great-katana" ||
              grip.profile === "streamered-leaf-spear" ||
              grip.profile === "ice-cleaver" ||
              grip.profile === "ice-katana" ||
              grip.profile === "paired-katana")))))
      ? grip
      : undefined;
  const sword =
    profile === "sword" ||
    (look.crowdWeapon === "Axe" && profile === "axe") ||
    !!carried ||
    (patrol && !!grip && isFittedSlashWeapon(grip));
  if (
    primary.length !== 1 ||
    !primary[0] ||
    (!knife &&
      primary[0].socket !== "RightStow" &&
      !(primary[0].socket === "Spine2" && encounter === primary[0].profile)) ||
    (spare &&
      !(staff && spare.profile === "foundry-crucible") &&
      !(wheel && grip?.profile === "dagger") &&
      !twinAxes &&
      !vestKnife &&
      !fitsBladePair(look.body, primary[0].profile, spare.profile, "battle", items)) ||
    (sword || pair ? cues.has("thrust") : primary[0].profile !== "dagger") ||
    [...cues].some(
      (name) =>
        (patrol || (name !== "slash" && name !== "thrust")) &&
        name !== "idle" &&
        name !== "combat" &&
        name !== "walk" &&
        name !== "spellcast" &&
        !(armedGuard && (name === "punch" || name === "block")) &&
        name !== "hurt" &&
        name !== "die" &&
        !(
          !patrol &&
          sword &&
          !axe &&
          !whip &&
          !fan &&
          !outside &&
          !spear &&
          !sickle &&
          name === "block"
        ),
    )
  )
    throw new Error("Incompatible blade motion");
  const clip = sword ? "Slash" : "Thrust";
  // The outer shoulder keeps a bow clear of the casting arm and the
  // curved sheath clear of the low hook on the return stride.
  const drawn =
    !male && (spare?.profile === "bow" || (sickle && spare?.profile === "katana"))
      ? items.map((item): typeof item =>
          item === spare && (item.profile === "bow" || item.profile === "katana")
            ? { ...item, socket: "RightStow" }
            : item,
        )
      : items;
  const strike: EncounterStrike | undefined = outside
    ? outsideStrikes[profile][look.body]
    : twinAxes
      ? { frame: 67, male: 1.15, female: 1.05, step: { male: 0.03, female: 0.12 } }
      : profile === "paired-katana" && !male
        ? { frame: 66, male: 1.03, female: 0.95, step: { male: 0, female: 0.12 } }
        : profile === "leaf-spear" && !male
          ? { male: 1.14, female: 1.2 }
          : isEncounterWeapon(profile)
            ? encounterStrikes[profile]
            : undefined;
  let contactFrame = strike?.frame ?? (male ? 70 : 68);
  if (!sword) contactFrame = 82;
  else if (profile === "ice-katana") contactFrame = 71;
  else if (profile === "ice-cleaver") contactFrame = 65;
  else if (axe && !twinAxes) contactFrame = male ? 68 : 65;
  else if (spear) contactFrame = male ? 69 : 66;
  else if (fan) contactFrame = male ? 63 : 61;
  else if (whip) contactFrame = male ? 72 : 70;
  else if (sickle) contactFrame = male ? 62 : 61;
  // First sweep across a standing guard, sampled at 120 Hz. Distance is
  // centre separation in model metres before the actor scale is applied.
  return {
    clip,
    profile: primary[0].profile,
    name: gear[primary[0].profile].name,
    look: {
      ...look,
      patrol,
      attachments: knife
        ? items
        : pair || profile === "paired-katana"
          ? drawn.flatMap((item): (typeof item)[] => {
              if (item !== grip) return [item];
              if (item.profile === "paired-katana")
                return [
                  { ...item, profile: item.profile, socket: "RightHand" },
                  { ...item, profile: item.profile, socket: "LeftStow" },
                ];
              if (item.profile === "paired-daggers")
                return [
                  { ...item, profile: item.profile, socket: "RightHand" },
                  { ...item, profile: item.profile, socket: "LeftHand" },
                ];
              return [item];
            })
          : carried
            ? drawn.map((item): typeof item => {
                if (item === carried) return { ...carried, socket: "RightHand" };
                return item;
              })
            : drawFittedBlade(drawn, clip),
    },
    seconds: contactFrame / 120,
    // Side-step around the leading wrist. A canted knife clears the hood
    // and thigh but reaches the guard slightly outside the centre line.
    step:
      profile === "dagger" && (wheel || look.parts.includes("student-wrap-top"))
        ? { female: 0.025 }
        : pair
          ? male
            ? { male: 0.06, female: 0.1 }
            : { male: 0.105, female: 0.09 }
          : profile === "ice-cleaver"
            ? { male: 0.065, female: 0.125 }
            : fan && male
              ? { male: 0.06, female: 0.09 }
              : sickle || fan
                ? { female: 0.09 }
                : field && !sword
                  ? { male: 0.055, female: 0.07 }
                  : strike?.step,
    // The short head crosses the leading arm at a different depth on each guard.
    distance: (guard?: CharacterBody, cycle = 0) => {
      // The short cut follows the moving arm, including the turn back into guard.
      if (pair)
        return male
          ? guard === "female"
            ? 1.1
            : 1.106
          : guard === "female"
            ? 1.02
            : 1.023;
      if (whip) return guard === "female" ? 1.29 : male ? 1.31 : 1.3;
      if (spear) return male ? 1.28 : guard === "female" ? 1.235 : 1.175;

      if (
        guard === "female" &&
        profile === "katana" &&
        items.some((item) => item.profile === "hollow-sun-hood")
      )
        return 1.21;
      if (guard && (sickle || fan))
        return sampleGuardSpacing(spacing[look.body][guard][profile], cycle);
      // Reach the face under the fringe of the lower guard.
      if (male && profile === "paired-katana") return 1;
      if (strike) return strike[guard ?? "male"];
      if (profile === "ice-katana") return guard === "female" ? 1.24 : 1.35;
      if (profile === "ice-cleaver") return guard === "female" ? 0.885 : 0.955;
      if (field && !sword) return 1.15;
      if (guard === "female" && (field || profile === "streamered-leaf-spear"))
        return 1.23;
      if (axe) return guard === "male" ? 1.094 : 0.971;
      return sword ? (male ? 1.26 : 1.115) : male ? 1.18 : 1.034;
    },
  } as const;
};

// Each weapon clip carries a constant grasp. Reuse those tracks on the guard
// and travel clips, preserving wrist motion and the shared source animations.
const gripTracks = (clips: readonly AnimationClip[], name: string, pair: boolean) => {
  const source = clips.find((clip) => clip.name === name);
  const fingers = new Map(
    source?.tracks
      .filter((track) =>
        /^RightHand(?:Index|Middle|Ring|Pinky|Thumb)[123]\.quaternion$/.test(
          track.name,
        ),
      )
      .map((track) => [track.name, track] as const),
  );
  // The thrust leaves the lead hand open. Its closed guard is recorded in Punch.
  if (pair) {
    for (const track of clips.find((clip) => clip.name === "Punch")?.tracks ?? [])
      if (
        /^LeftHand(?:Index|Middle|Ring|Pinky|Thumb)[123]\.quaternion$/.test(track.name)
      )
        fingers.set(track.name, track);
  }
  if (fingers.size !== (pair ? 30 : 15)) throw new Error("Incomplete blade grip");
  return (clip: AnimationClip) => {
    if (!pair && clip === source) return clip;
    const tracks = clip.tracks.map((track) => fingers.get(track.name) ?? track);
    return new AnimationClip(clip.name, clip.duration, tracks);
  };
};

// Ground-plane offsets in metres and radians, measured at the two guard stances.
const stance = {
  male: {
    punch: { x: -0.085, z: 0.07, yaw: -0.115 },
    block: { x: -0.062, z: -0.034, yaw: 0.122 },
    hurt: { x: -0.064, z: -0.039, yaw: -0.157 },
  },
  female: {
    punch: { x: -0.078, z: 0.064, yaw: -0.112 },
    block: { x: -0.057, z: -0.027, yaw: 0.125 },
    hurt: { x: -0.066, z: -0.034, yaw: -0.15 },
  },
};

// A jab passes under the raised forearms. Separation at frame 14, indexed
// by defender then attacker, places the knuckles on the jacket.
const jabGuard = {
  male: { male: 1.164, female: 1.134 },
  female: { male: 1.104, female: 1.058 },
} as const;

const mirrorReach = { full: 0.009, medium: 0.02, distant: 0.026 } as const;

export type BladeStep = Partial<Record<CharacterBody, number>>;
export type BladeDistance = (guard?: CharacterBody, cycle?: number) => number;
export type GuardDistance = (
  body: CharacterBody,
  seconds: number,
  strike: "punch" | "jab",
  farDefender: boolean,
  attackerDetail?: CharacterModelDetail,
  attackerBarefoot?: boolean,
) => number;
type ModelMotion = Awaited<ReturnType<typeof createCharacterModelMotion>>;
export type CombatRender = (
  ...args: [...Parameters<ModelMotion["render"]>, (KickPath | CombinationPose)?]
) => boolean;
type CombatRig = {
  root: Group;
  fitted: Awaited<ReturnType<typeof createFittedLook>>;
  unbind: (grip?: DrawGrip) => void;
};
type CombatMotion = ModelMotion & {
  rig?: CombatRig;
  render: CombatRender;
  finishPoseBlend: () => void;
  groundEffect?: Mesh;
  drape?: Awaited<ReturnType<typeof createFittedLook>>["drape"];
  crowdWalk?: AnimationClip;
  crowdThrow?: AnimationClip;
  setStarEquipped?: (equipped: boolean) => void;
  barefoot?: boolean;
  guardDistance: GuardDistance;
  jabGuard?: Record<CharacterBody, number>;
  bladeDistance?: BladeDistance;
  bladeStep?: BladeStep;
  contact: (name: CharacterAnimationName) => number | undefined;
};
