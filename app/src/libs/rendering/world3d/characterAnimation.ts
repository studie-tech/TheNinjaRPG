import {
  AnimationClip,
  Euler,
  InterpolateLinear,
  MathUtils,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from "three";
import references from "@/drizzle/data/characterModels/animations.json";
import { composeCharacterClothMotion } from "@/libs/rendering/world3d/characterClothMotions";
import type { Drape } from "@/libs/rendering/world3d/characterDrape";
import {
  type CharacterGroundContact,
  composeCharacterGroundMotion,
} from "@/libs/rendering/world3d/characterGroundContact";
import {
  fitRoundShieldMotion,
  shieldGuard,
} from "@/libs/rendering/world3d/characterShield";
import {
  type HumanMovement,
  retargetHumanMotion,
} from "@/libs/rendering/world3d/humanMotion";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import type {
  CharacterModelAnimations,
  CharacterModelGrip,
} from "@/validators/characterModel";
import type {
  CharacterAnimationName,
  CharacterBody,
  CharacterDirection,
} from "@/validators/characterSprites";

const gripped = new WeakMap<AnimationClip, GripCache>();

/** Lease one requested motion clip independently of an actor's clothes and geometry. */
export const acquireCharacterModelAnimation = (
  body: CharacterBody,
  animation: CharacterAnimationName,
  sources?: CharacterModelMotionSources,
) => {
  const key = animation === "stand" ? "idle" : animation;
  const motions = sources && "motions" in sources ? sources.motions : sources;
  const lease = acquireModelMedia((motions ?? references[body])[key]);
  return {
    resource: lease.resource.then((model) => {
      const clip = model.animations.find((entry) => entry.name === key);
      if (!clip) throw new Error("Character animation is unavailable");
      return sources && "motions" in sources
        ? composeCharacterOutfitMotion(clip, sources)
        : clip;
    }),
    release: lease.release,
  };
};

/** Refit a shared motion to the visible geometry, including tiers that need no floor offset. */
export const fitCharacterGroundMotion = (
  clip: AnimationClip,
  body: CharacterBody,
  sources?: CharacterModelMotionSources,
) => {
  const motions =
    (sources && "motions" in sources ? sources.motions : sources) ?? references[body];
  return composeCharacterGroundMotion(
    clip,
    motions[clip.name as keyof CharacterModelAnimations].sha256,
    sources && "motions" in sources ? sources.contacts : [],
  );
};

/** Runtime additions remain lease-owned and never change the published body motion references. */
export type CharacterModelMotionSources =
  | CharacterModelAnimations
  | OutfitMotionSources;

type OutfitMotionSources = {
  movement?: HumanMovement;
  motions: CharacterModelAnimations;
  cloth: readonly AnimationClip[];
  gloveClearance?: CharacterBody;
  jacketGloves?: boolean;
  plateArmor?: boolean;
  sash?: boolean;
  wideIdle?: boolean;
  armClearance?: "punch" | "weapon" | "paired" | "throw";
  shieldArm?: 1 | -1;
  raisedGrip?: "staff" | "wide" | "lantern" | "shield";
  leftCarry?:
    | "flail"
    | "saber"
    | "katana"
    | "whip"
    | "club"
    | "paired"
    | "paperFan"
    | "cloakedPaperFan"
    | "lantern"
    | "case"
    | "dagger"
    | "cloakedDagger"
    | "crucible"
    | "spear"
    | "polearm"
    | "cleaver"
    | "sickle"
    | "axe"
    | "blade"
    | "cloakedBlade"
    | "bow"
    | "shield"
    | "cloakedShield"
    | "roundshield"
    | "fan";
  rightCarry?:
    | "broadsword"
    | "shuriken"
    | "heavy"
    | "paired"
    | "dagger"
    | "cloakedDagger"
    | "sickle"
    | "longStaff"
    | "polearm"
    | "short"
    | "staff"
    | "axe"
    | "whip"
    | "blade"
    | "cloakedBlade"
    | "bow"
    | "spear"
    | "fan"
    | "shield";
  fittedLeftGrip?: boolean;
  fittedRightGrip?: boolean;
  releaseLeft?: boolean;
  carriedLoad?: boolean;
  raisedJewelry?: boolean;
  walkClearance?: "regular" | "wide";
  drapes?: readonly Drape[];
  grips?: readonly CharacterModelGrip[];
  contacts?: readonly CharacterGroundContact[];
};

// The main hand wraps the fingertips farther around the handle to leave room at the knuckles.
const fittedGrip = (side: -1 | 1, knuckle: number, tip: number): CharacterModelGrip => {
  const rotation = (spread: number, curl: number) =>
    new Quaternion().setFromEuler(new Euler(spread, 0, -side * curl)).toArray();
  return [
    ...[-0.088, -0.033, 0.022, 0.077].flatMap((spread, i) => [
      { bone: `digit${side}${i}`, rotation: rotation(spread, knuckle) },
      { bone: `tip${side}${i}`, rotation: rotation(0, tip) },
    ]),
    {
      bone: `thumb${side}`,
      rotation: [-0.10542, side * 0.06439, -side * 0.05674, 0.99072],
    },
  ];
};
const fittedLeftGrip = fittedGrip(1, 1.18, 1.18);
const fittedRightGrip = fittedGrip(-1, 0.13, 1.72);

const outfitGrips = (name: string, sources: OutfitMotionSources) => {
  const grips = sources.grips ?? [];
  const left = sources.fittedLeftGrip && (name === "idle" || name === "crossbow");
  const right =
    sources.fittedRightGrip &&
    (["idle", "walk", "combat", "block", "hurt", "slash", "thrust"].includes(name) ||
      (sources.rightCarry === "sickle" && (name === "crossbow" || name === "throw")));
  if (left && right) return [...grips, fittedLeftGrip, fittedRightGrip];
  if (left) return [...grips, fittedLeftGrip];
  if (right) return [...grips, fittedRightGrip];
  return grips;
};

/** Apply the same outfit corrections to preloaded clips and later animation leases. */
export const composeCharacterOutfitMotion = (
  clip: AnimationClip,
  sources: OutfitMotionSources,
) =>
  composeCharacterGroundMotion(
    composeCharacterGripMotion(
      composeCharacterClothMotion(
        fitArmMotion(
          sources.movement ? retargetHumanMotion(clip, sources.movement) : clip,
          sources,
        ),
        sources.cloth,
        sources.drapes,
      ),
      outfitGrips(clip.name, sources),
    ),
    sources.motions[clip.name as keyof CharacterModelAnimations].sha256,
    sources.contacts,
  );

// The open fan extends past the wrist as the off hand rises beside the temple.
const fanGuard = { left: new Vector3(0, 5, 0) };
const fanGuards = new WeakMap<AnimationClip, AnimationClip>();

// Flex at the elbow to keep the near shield rim off the upper sleeve on impact.
const shieldRecoil = { right: new Vector3(10, 0, 0) };
const shieldRecoils = new WeakMap<AnimationClip, AnimationClip>();

// Pivot the long shaft around the grip so it passes in front of the robe.
const staffElbowClips = new WeakMap<AnimationClip, AnimationClip>();
const staffElbows = {
  idle: { right: new Vector3(20, 0, -16) },
  walk: { right: new Vector3(0, 10, -16) },
  hurt: { right: new Vector3(0, 10, -8) },
};

const paperFanTurn = {
  idle: { leftHand: new Vector3(15, 0, 5) },
  walk: { leftHand: new Vector3(33, 0, 18) },
  hurt: { leftHand: new Vector3(20, -10, 25) },
};
const cloakedPaperFanTurn = {
  idle: { leftHand: new Vector3(25, 0, 5) },
  walk: { leftHand: new Vector3(50, 0, 15) },
  hurt: { leftHand: new Vector3(40, 10, 5) },
};
const cloakedPaperFanClips = new WeakMap<AnimationClip, AnimationClip>();
const paperFanClips = new WeakMap<AnimationClip, AnimationClip>();
const sicklePunch = { right: new Vector3(0, 0, 12) };
const sickleStride = { rightHand: new Vector3(0, -3, 0) };
const cuffRelease = { leftHand: new Vector3(3, 0, 0) };
const broadswordRelease = { rightHand: new Vector3(0, 0, -7) };
const sickleClips = new WeakMap<AnimationClip, AnimationClip>();
const cuffReleaseClips = new WeakMap<AnimationClip, AnimationClip>();
const broadswordReleaseClips = new WeakMap<AnimationClip, AnimationClip>();
const knifeStride = { rightHand: new Vector3(-7, 0, 0) };
const knifeStrides = new WeakMap<AnimationClip, AnimationClip>();
const lanternTurn = { leftHand: new Vector3(-15, 0, 0) };
const lanternClips = new WeakMap<AnimationClip, AnimationClip>();
const restingDaggers = {
  leftHand: new Vector3(15, -20, -25),
  rightHand: new Vector3(-47, 20, 30),
};
const restingDaggerClips = new WeakMap<AnimationClip, AnimationClip>();
const leftDaggerTurn = { leftHand: new Vector3(0, -30, 30) };
const leftDaggerClips = new WeakMap<AnimationClip, AnimationClip>();
const rightDaggerTurn = { rightHand: new Vector3(-15, 0, -15) };
const rightDaggerClips = new WeakMap<AnimationClip, AnimationClip>();

// Separate paired tools as the guard closes in front of the chest.
const splitGuard = {
  leftHand: new Vector3(20, 0, 20),
  rightHand: new Vector3(0, 0, 28),
};
const axeGuard = { rightHand: new Vector3(0, 0, 35) };
// Pivot the short haft around the palm to clear the cuff and belt.
const offHandAxeTurns = new Map([
  ["block", { leftHand: new Vector3(0, -15, -15) }],
  ["thrust", { leftHand: new Vector3(20, 0, 0) }],
  ["spellcast", { leftHand: new Vector3(0, 10, 15) }],
  ["die", { leftHand: new Vector3(0, 0, 35) }],
]);
const offHandAxeClips = new WeakMap<AnimationClip, AnimationClip>();
const axeGuards = new WeakMap<AnimationClip, AnimationClip>();
const splitGuards = new WeakMap<AnimationClip, AnimationClip>();
const staffGuard = { right: new Vector3(0, 15, -15) };
const staffCarryTurn = { right: new Vector3(0, 0, -10) };
const staffRecovery = {
  right: new Vector3(-3, 0, 0),
  rightHand: new Vector3(-10, 20, -20),
};
const staffPunch = { rightHand: new Vector3(21, 0, 0) };
const staffGuards = new WeakMap<AnimationClip, AnimationClip>();
const caseGuard = {
  right: new Vector3(0, -15, 0),
  rightHand: new Vector3(-10, -10, 28),
};
const caseDraw = { rightHand: new Vector3(23, 0, -20) };
const caseCast = { rightHand: new Vector3(20, 0, 0) };
const caseDrop = { leftHand: new Vector3(0, 0, 20) };
const shieldLift = { rightHand: new Vector3(0, 0, 30) };
const shieldRim = { leftHand: new Vector3(0, 0, -10) };
const roundRim = { leftHand: new Vector3(0, 0, -25) };
const rimClips = new WeakMap<AnimationClip, AnimationClip>();
const roundRimClips = new WeakMap<AnimationClip, AnimationClip>();
const caseGuards = new WeakMap<AnimationClip, AnimationClip>();

const fitArmMotion = (clip: AnimationClip, sources: OutfitMotionSources) => {
  let arms = fitWeaponMotion(clip, sources);
  const offHandBlade = sources.leftCarry === "blade" || sources.leftCarry === "katana";
  if (
    sources.rightCarry === "blade" &&
    !sources.leftCarry &&
    sources.armClearance !== "paired" &&
    clip.name === "walk"
  )
    arms = turnUpperArms(arms, "rightClearance");
  const polearm = sources.rightCarry === "polearm" || sources.rightCarry === "heavy";
  if (sources.rightCarry === "heavy" && clip.name === "block")
    arms = turnUpperArms(arms, "rightCarryClearance");
  if (clip.name === "block" && (offHandBlade || sources.leftCarry === "club"))
    arms = turnUpperArms(arms, "leftGuard");
  if (sources.leftCarry === "paired" && clip.name === "block")
    arms = turnUpperArms(arms, "leftClearance");
  if (clip.name === "die") {
    // Angle the blade away from the sleeve as the hand lets go.
    if (sources.leftCarry === "blade") arms = turnUpperArms(arms, "swordRelease");
    if (
      sources.leftCarry === "katana" ||
      sources.leftCarry === "whip" ||
      sources.leftCarry === "club"
    )
      arms = turnUpperArms(arms, "leftRelease");
    // Open the off hand before release so the falling edge misses the sleeve and thigh.
    if (
      sources.leftCarry === "cloakedShield" ||
      sources.leftCarry === "paired" ||
      (sources.leftCarry === "cloakedBlade" && sources.rightCarry === "cloakedBlade")
    )
      arms = turnUpperArms(arms, "bladeRelease");
    if (sources.leftCarry === "axe" && sources.rightCarry === "axe")
      arms = turnUpperArms(arms, "axeRelease");
    if (
      sources.rightCarry === "fan" &&
      !sources.leftCarry &&
      sources.armClearance !== "paired"
    )
      arms = turnUpperArms(arms, "rightClearance");
  }
  // The sickle shares the axe wrist turn only during a thrust.
  const offHandAxe = sources.leftCarry === "axe" || sources.leftCarry === "sickle";
  if (
    sources.leftCarry === "axe" ||
    (sources.leftCarry === "sickle" && clip.name === "thrust")
  ) {
    const turn = offHandAxeTurns.get(clip.name);
    if (turn) arms = turnForearms(arms, turn, offHandAxeClips);
  }
  // Roll the rim away from the torso before release. Leave the striking arm free.
  if (
    sources.rightCarry === "shield" &&
    (clip.name === "spellcast" || clip.name === "die")
  ) {
    if (clip.name === "spellcast") arms = turnUpperArms(arms, "rightShort");
    arms = turnForearms(arms, shieldLift, shieldTurns);
  }
  if (sources.leftCarry === "roundshield" && clip.name === "thrust")
    arms = turnForearms(arms, roundRim, roundRimClips);
  if (sources.leftCarry === "cloakedShield" && clip.name === "thrust")
    arms = turnForearms(arms, shieldRim, rimClips);
  if (sources.leftCarry === "roundshield" && clip.name === "die") {
    arms = turnUpperArms(arms, "rimRelease");
    arms = turnForearms(arms, shieldRim, rimClips);
  }
  const blade = sources.rightCarry === "blade" || sources.rightCarry === "cloakedBlade";
  const longStaff = sources.rightCarry === "longStaff";
  // A wide guard clears the mantle but would cross a second weapon.
  // Axes and cloaked pairs have a lower off-hand grip.
  if (
    clip.name === "block" &&
    blade &&
    !sources.shieldArm &&
    ((!sources.leftCarry && sources.armClearance !== "paired") ||
      offHandAxe ||
      sources.leftCarry === "cloakedBlade")
  )
    arms = turnUpperArms(arms, "highGuard");
  if (clip.name === "spellcast") {
    if (blade || longStaff) arms = turnUpperArms(arms, "highGuard");
    if (offHandBlade || sources.leftCarry === "cloakedBlade")
      arms = turnUpperArms(arms, "leftBlade");
  }
  // Keep the trailing shaft outside the hip while stepping or recoiling.
  if (
    (longStaff && clip.name === "walk") ||
    (sources.rightCarry === "spear" && (clip.name === "walk" || clip.name === "hurt"))
  )
    arms = turnUpperArms(arms, "shaftClearance");
  if ((longStaff || sources.rightCarry === "polearm") && clip.name === "slash")
    arms = turnUpperArms(arms, "staffSwing");
  if (clip.name === "shoot" && blade && sources.leftCarry !== "bow")
    arms = turnUpperArms(arms, "raisedGrip");
  const pairedDaggers =
    sources.leftCarry === "cloakedDagger" && sources.rightCarry === "cloakedDagger";
  if (pairedDaggers && clip.name === "spellcast")
    arms = turnUpperArms(arms, "daggerCast");
  if (
    sources.rightCarry === "fan" &&
    !sources.leftCarry &&
    sources.armClearance !== "paired" &&
    (clip.name === "block" || clip.name === "spellcast")
  )
    arms = turnUpperArms(arms, "rightShort");
  if (sources.rightCarry === "fan" && clip.name === "slash")
    arms = turnUpperArms(arms, "fanRecovery");
  if (sources.rightCarry === "staff" && clip.name === "spellcast")
    arms = turnUpperArms(arms, "rightShort");
  // Guide the off-hand blade around the hem without changing the striking arm.
  if (
    pairedDaggers &&
    (clip.name === "combat" || clip.name === "slash" || clip.name === "block")
  )
    arms = turnUpperArms(arms, "leftPole");
  // Let the point clear the tabard on recovery without redirecting the strike.
  if (longStaff || polearm) {
    if (clip.name === "thrust") arms = turnUpperArms(arms, "shaftRecovery");
    if (clip.name === "shoot") arms = turnForearms(arms, shaftDraw, shaftDraws);
  } else if (sources.rightCarry === "spear") {
    if (clip.name === "thrust") arms = turnUpperArms(arms, "poleRecovery");
    if (clip.name === "slash") arms = turnUpperArms(arms, "rightClearance");
    if (clip.name === "shoot") arms = turnForearms(arms, poleDraw, poleDraws);
  }
  if (sources.rightCarry === "staff" && clip.name === "shoot")
    arms = turnForearms(arms, staffRecovery, staffGuards);
  // With the off hand free, sweep the shaft outside the hair during the lift.
  if (sources.rightCarry === "staff" && !sources.leftCarry) {
    if (clip.name === "punch") arms = turnForearms(arms, staffPunch, staffGuards);
    if (clip.name === "block") arms = turnForearms(arms, staffGuard, staffGuards);
    if (clip.name === "walk" || clip.name === "hurt" || clip.name === "die")
      arms = turnForearms(arms, staffCarryTurn, staffGuards);
  }
  if (sources.leftCarry === "crucible" && sources.rightCarry === "staff") {
    if (clip.name === "block") arms = turnUpperArms(arms, "crucibleGuard");
    if (clip.name === "punch") arms = turnForearms(arms, staffPunch, staffGuards);
  }
  if (sources.leftCarry === "case" && sources.rightCarry === "short") {
    if (clip.name === "block") arms = turnForearms(arms, caseGuard, caseGuards);
    if (clip.name === "spellcast") arms = turnForearms(arms, caseCast, caseGuards);
    if (clip.name === "shoot") {
      arms = turnUpperArms(arms, "raisedGrip");
      arms = turnForearms(arms, caseDraw, caseGuards);
    }
  }
  // Guide the off-hand blade outside the ponytail during the windup.
  if (sources.leftCarry === "cleaver" && clip.name === "thrust")
    arms = turnUpperArms(arms, "leftWideCarry");
  // Keep the paired lantern outside the blade and the hood as the arms cross.
  if (
    sources.raisedGrip === "lantern" &&
    (clip.name === "hurt" || clip.name === "punch" || clip.name === "thrust")
  )
    arms = turnUpperArms(arms, "lanternGuard");
  // Lead with the elbow past headwear, but keep the wrist near the hip on a stride.
  if (sources.rightCarry === "sickle") {
    if (clip.name === "punch") arms = turnForearms(arms, sicklePunch, sickleClips);
    if (clip.name === "walk") arms = turnForearms(arms, sickleStride, sickleClips);
  }
  if (sources.rightCarry === "dagger" && clip.name === "walk")
    arms = turnForearms(arms, knifeStride, knifeStrides);
  // Turn the lower limb of the bow past the knee before the hand opens.
  if (clip.name === "die" && sources.rightCarry === "bow")
    arms = turnForearms(arms, bowDrop, bowDrops);
  // Rigid plate needs a separate elbow path as the trailing sword returns.
  if (sources.plateArmor) arms = fitPlateArms(arms, sources);
  else if (
    clip.name === "slash" &&
    ((sources.leftCarry === "cloakedBlade" && sources.rightCarry === "cloakedBlade") ||
      (sources.leftCarry === "blade" && sources.rightCarry === "bow"))
  )
    arms = turnUpperArms(arms, "swordRecovery");
  else if (clip.name === "hurt" && sources.leftCarry === "blade")
    arms = turnForearms(arms, edgeClearance, edgeClearances);
  if (sources.rightCarry === "axe" && clip.name === "block") {
    if (sources.leftCarry === "cleaver")
      arms = turnForearms(arms, splitGuard, splitGuards);
    if (offHandAxe) arms = turnForearms(arms, axeGuard, axeGuards);
  }
  if (
    sources.leftCarry === "lantern" &&
    (clip.name === "combat" || clip.name === "spellcast" || clip.name === "slash")
  )
    arms = turnUpperArms(arms, "leftLoad");
  if (sources.leftCarry === "roundshield") arms = fitRoundShieldMotion(arms);
  if (sources.leftCarry === "fan" && (clip.name === "punch" || clip.name === "throw"))
    return turnForearms(arms, fanGuard, fanGuards);
  if (clip.name === "die") {
    if (
      sources.leftCarry === "cleaver" ||
      (sources.leftCarry === "dagger" && sources.rightCarry === "dagger")
    )
      arms = turnForearms(arms, cuffRelease, cuffReleaseClips);
    if (sources.rightCarry === "broadsword")
      arms = turnForearms(arms, broadswordRelease, broadswordReleaseClips);
    if (pairedDaggers) arms = turnUpperArms(arms, "daggerRelease");
    if (sources.leftCarry === "case") {
      arms = turnForearms(arms, caseDrop, caseGuards);
      arms = turnUpperArms(arms, "caseRelease");
    }
    if (sources.leftCarry === "lantern") return turnUpperArms(arms, "lanternRelease");
    if (sources.leftCarry === "bow") return turnUpperArms(arms, "bow");
    if (
      sources.leftCarry === "shield" ||
      sources.leftCarry === "cloakedShield" ||
      sources.leftCarry === "roundshield" ||
      sources.leftCarry === "crucible" ||
      sources.leftCarry === "cleaver" ||
      sources.raisedGrip === "lantern"
    )
      return turnUpperArms(arms, "shieldRelease");
  }
  if (sources.raisedGrip === "shield" && clip.name === "shoot")
    return turnUpperArms(arms, "shield");
  if (
    clip.name === "slash" &&
    (polearm ||
      sources.rightCarry === "spear" ||
      longStaff ||
      sources.rightCarry === "staff")
  )
    arms = turnForearms(arms, poleSweep, poleSweeps);
  const shaft = sources.leftCarry === "polearm" || sources.leftCarry === "spear";
  const hooked = sources.leftCarry === "sickle" || sources.leftCarry === "flail";
  if (clip.name === "block" && (shaft || hooked))
    arms = turnForearms(arms, poleGuard, poleGuards);
  if (clip.name === "die") {
    // Lift the butt of a long shaft clear of the thigh before the hand opens.
    if (shaft) {
      arms = turnUpperArms(arms, "shaftRelease");
      arms = turnForearms(arms, poleDrop, poleDrops);
    } else if (hooked || sources.leftCarry === "fan" || sources.leftCarry === "saber")
      arms = turnForearms(arms, wideDrop, wideDrops);
  }
  if (sources.shieldArm === -1 && sources.rightCarry === "shield") {
    if (clip.name === "punch") arms = turnForearms(arms, shieldPunch, shieldTurns);
    if (clip.name === "hurt" || clip.name === "crossbow")
      arms = turnForearms(arms, shieldReach, shieldTurns);
  }
  if (sources.shieldArm === 1 && sources.leftCarry === "cloakedShield") {
    const turn = cloakedGuard.get(clip.name);
    if (turn) arms = turnForearms(arms, turn, cloakTurns);
  }
  // Keep the carried bow outside the trailing hem as the striking arm crosses the body.
  if (sources.leftCarry === "bow") {
    if (clip.name === "slash") arms = turnUpperArms(arms, "bowSwing");
    if (clip.name === "punch") arms = turnUpperArms(arms, "bowPunch");
  }
  if (sources.rightCarry === "bow") {
    if (clip.name === "slash") arms = turnUpperArms(arms, "bowWindup");
    if (clip.name === "thrust") arms = turnUpperArms(arms, "poleRecovery");
  }
  if (sources.leftCarry === "whip" && clip.name === "thrust")
    arms = turnForearms(arms, whipThrust, whipThrusts);
  if (sources.rightCarry === "whip" && (clip.name === "punch" || clip.name === "shoot"))
    arms = turnForearms(arms, whipLift, whipLifts);
  const leftTurn = sources.leftCarry === "bow" && leftBow.get(clip.name);
  const rightTurn = sources.rightCarry === "bow" && rightBow.get(clip.name);
  if (leftTurn) arms = turnForearms(arms, leftTurn, leftBows);
  if (rightTurn) arms = turnForearms(arms, rightTurn, rightBows);
  if (clip.name === "idle" || clip.name === "walk" || clip.name === "hurt") {
    if (sources.rightCarry === "longStaff")
      arms = turnForearms(arms, staffElbows[clip.name], staffElbowClips);
    if (sources.rightCarry === "shield" && clip.name === "hurt")
      arms = turnForearms(arms, shieldRecoil, shieldRecoils);
    if (sources.leftCarry === "cloakedPaperFan")
      arms = turnForearms(arms, cloakedPaperFanTurn[clip.name], cloakedPaperFanClips);
    if (sources.leftCarry === "paperFan")
      arms = turnForearms(arms, paperFanTurn[clip.name], paperFanClips);
    if (sources.leftCarry === "lantern")
      arms = turnForearms(arms, lanternTurn, lanternClips);
    if (clip.name === "idle" && pairedDaggers) {
      arms = turnForearms(arms, restingDaggers, restingDaggerClips);
    } else {
      if (sources.leftCarry === "cloakedDagger" && clip.name !== "idle")
        arms = turnForearms(arms, leftDaggerTurn, leftDaggerClips);
      if (sources.rightCarry === "cloakedDagger")
        arms = turnForearms(arms, rightDaggerTurn, rightDaggerClips);
    }
    const left = sources.leftCarry && leftCarryFits[sources.leftCarry]?.[clip.name];
    const right = sources.rightCarry && rightCarryFits[sources.rightCarry]?.[clip.name];
    if (left) arms = turnUpperArms(arms, left);
    if (right) arms = turnUpperArms(arms, right);
    if (sources.carriedLoad && clip.name !== "hurt")
      arms = turnUpperArms(arms, "carry");
  }
  return arms;
};

const wristPitch = { rightHand: new Vector3(20, 0, 0) };
const wristPitches = new WeakMap<AnimationClip, AnimationClip>();
const plateStarDrop = { ...wristPitch, right: new Vector3(0, -10, 0) };
const plateStarDrops = new WeakMap<AnimationClip, AnimationClip>();
const plateAxeCast = { leftHand: new Vector3(-7, 8, -8) };
const plateAxeCasts = new WeakMap<AnimationClip, AnimationClip>();
const bowDrop = { rightHand: new Vector3(0, 5, 0) };
const bowDrops = new WeakMap<AnimationClip, AnimationClip>();
const plateClearance = { left: new Vector3(0, 10, 0) };
const plateClearances = new WeakMap<AnimationClip, AnimationClip>();
const plateRelease = { left: new Vector3(0, 15, 0) };
const plateReleases = new WeakMap<AnimationClip, AnimationClip>();
const edgeClearance = { leftHand: new Vector3(0, 0, 15) };
const edgeClearances = new WeakMap<AnimationClip, AnimationClip>();

// Rigid cuffs and hip plates leave less room for the wrist and the off-hand tip.
// Apply each side independently so paired weapons retain both adjustments.
const fitPlateArms = (
  clip: AnimationClip,
  { leftCarry, rightCarry }: OutfitMotionSources,
) => {
  const sword = leftCarry === "blade" || leftCarry === "cloakedBlade";
  let arms = clip;
  if (clip.name === "die" && rightCarry === "shuriken")
    arms = turnForearms(arms, plateStarDrop, plateStarDrops);
  else if (
    (rightCarry === "shuriken" &&
      (clip.name === "shoot" || clip.name === "crossbow")) ||
    (rightCarry === "axe" && sword && clip.name === "block")
  )
    arms = turnForearms(arms, wristPitch, wristPitches);
  if (clip.name === "punch" && leftCarry === "spear" && rightCarry === "bow")
    return turnUpperArms(arms, "bowPunch");
  if (clip.name === "spellcast" && leftCarry === "axe")
    return turnForearms(arms, plateAxeCast, plateAxeCasts);
  if (
    (clip.name === "slash" && sword) ||
    (clip.name === "hurt" &&
      (leftCarry === "fan" || (leftCarry === "spear" && rightCarry === "axe"))) ||
    (clip.name === "block" && leftCarry === "bow") ||
    (clip.name === "thrust" && leftCarry === "spear" && rightCarry === "bow") ||
    (clip.name === "die" && leftCarry === "whip")
  )
    return turnForearms(arms, plateClearance, plateClearances);
  if (
    clip.name === "die" &&
    (leftCarry === "katana" ||
      leftCarry === "axe" ||
      leftCarry === "dagger" ||
      leftCarry === "cloakedDagger")
  )
    return turnForearms(arms, plateRelease, plateReleases);
  if (
    (clip.name === "hurt" && (sword || leftCarry === "axe")) ||
    (clip.name === "die" && sword)
  )
    return turnForearms(arms, edgeClearance, edgeClearances);
  return arms;
};

const fitWeaponMotion = (clip: AnimationClip, sources: OutfitMotionSources) => {
  if (sources.shieldArm && clip.name === "block")
    return shieldGuard(clip, sources.shieldArm);
  if (
    (sources.walkClearance && clip.name === "walk") ||
    (sources.wideIdle && clip.name === "idle")
  )
    return turnUpperArms(
      clip,
      clip.name === "idle" || sources.walkClearance === "wide" ? "wide" : "belt",
    );
  const arms = clearGlovedHand(
    clip,
    sources.gloveClearance,
    sources.jacketGloves,
    sources.sash,
    sources.raisedJewelry && clip.name === "die",
  );
  if (
    !sources.armClearance ||
    (sources.armClearance === "punch" && clip.name !== "punch")
  )
    return arms;
  if (sources.releaseLeft && clip.name === "die")
    return turnForearms(arms, releaseTurns, releaseClips);
  return clearRaisedWeapon(arms, sources.armClearance, sources.raisedGrip);
};

// Keep the shaft outside the legs during a backswing and lower its tip
// away from the head as the drawing hand returns from a shot.
const shaftDraw = { rightHand: new Vector3(-21, 36, -35) };
const shaftDraws = new WeakMap<AnimationClip, AnimationClip>();
const poleDraw = { rightHand: new Vector3(-20, 21, -21) };
const poleDraws = new WeakMap<AnimationClip, AnimationClip>();
const poleSweep = { rightHand: new Vector3(-15, 15, -15) };
const poleGuard = { leftHand: new Vector3(0, -15, 15) };
const poleSweeps = new WeakMap<AnimationClip, AnimationClip>();
const poleDrop = { left: new Vector3(0, 30, 0), leftHand: new Vector3(0, -25, 15) };
const wideDrop = { left: new Vector3(0, 40, 0), leftHand: new Vector3(0, 0, 15) };
const poleDrops = new WeakMap<AnimationClip, AnimationClip>();
const wideDrops = new WeakMap<AnimationClip, AnimationClip>();
const poleGuards = new WeakMap<AnimationClip, AnimationClip>();

// Angle an armored grip away from the opposite weapon and the shin.
const shieldTurns = new WeakMap<AnimationClip, AnimationClip>();
const shieldReach = { rightHand: new Vector3(0, 15, 0) };
const shieldPunch = { rightHand: new Vector3(-15, 15, 0) };
const cloakTurns = new WeakMap<AnimationClip, AnimationClip>();
const cloakedGuard = new Map([
  ["punch", { leftHand: new Vector3(0, 15, 15) }],
  ["spellcast", { leftHand: new Vector3(0, 0, -18) }],
  ["thrust", { leftHand: new Vector3(0, 15, -30) }],
]);

// A small wrist turn keeps the lash clear of pendants and headwear.
const whipThrust = { leftHand: new Vector3(0, -5, 0) };
const whipLift = { rightHand: new Vector3(0, -5, 0) };
const whipThrusts = new WeakMap<AnimationClip, AnimationClip>();
const whipLifts = new WeakMap<AnimationClip, AnimationClip>();

// Rotate the bow string away from the thigh while keeping the grip in the palm.
const leftBows = new WeakMap<AnimationClip, AnimationClip>();
const rightBows = new WeakMap<AnimationClip, AnimationClip>();
const leftBow = new Map<string, { left?: Vector3; leftHand?: Vector3 }>([
  ["idle", { left: new Vector3(0, 15, 30) }],
  ["walk", { left: new Vector3(-15, -15, 30) }],
  ["block", { leftHand: new Vector3(24, 0, 21) }],
]);
const bowClearance = { right: new Vector3(0, 15, -15) };
const rightBow = new Map<string, { right?: Vector3; rightHand?: Vector3 }>([
  ["idle", { right: new Vector3(-15, -30, -15) }],
  ["walk", { right: new Vector3(0, 0, -30) }],
  ["hurt", { right: new Vector3(0, 0, -30) }],
  ["spellcast", bowClearance],
  ["thrust", bowClearance],
  ["punch", { rightHand: new Vector3(0, 15, 30) }],
  ["throw", { rightHand: new Vector3(0, 0, 15) }],
  ["slash", { rightHand: new Vector3(0, 15, -15) }],
]);

const upperArmFit = (side: -1 | 0 | 1, angle: number, axis = new Vector3(0, 0, 1)) => ({
  side,
  angle,
  axis: axis.normalize(),
  cache: new WeakMap<AnimationClip, AnimationClip>(),
});
// This skeleton uses a different local shoulder axis. The shield inherits
// the hand velocity at release, so finish the turn before the drop.
const fallbackShieldTurn = new Vector3(0, -40, 58);
const fallbackShieldAngle = fallbackShieldTurn.length();
const fallbackShieldAxis = fallbackShieldTurn.normalize();
// Combine forward tilt with mirrored outward rotation so the grip stays
// in the palm while the carried item clears the waist and trailing hem.
const tiltedArmFit = (side: -1 | 1, spread: number, tilt = 8) =>
  upperArmFit(side, Math.hypot(tilt, spread), new Vector3(-tilt * side, 0, spread));

const upperArmClips = {
  highGuard: upperArmFit(-1, Math.hypot(8, 8, 8), new Vector3(-1, 1, 1)),
  shaftClearance: upperArmFit(-1, Math.hypot(8, 8, 8), new Vector3(-1, -1, 1)),
  staffSwing: upperArmFit(-1, 10, new Vector3(1, 0, 0)),
  raisedGrip: upperArmFit(-1, 8, new Vector3(1, 0, 0)),
  crucibleGuard: upperArmFit(1, -20, new Vector3(1, 0, 0)),
  leftPole: upperArmFit(1, 12),
  leftLoad: upperArmFit(1, 10),
  leftLoadRecoil: tiltedArmFit(1, 18, 6),
  leftSwing: tiltedArmFit(1, 7, -6),
  rightSwing: tiltedArmFit(-1, 8, -6),
  rightWhip: upperArmFit(-1, Math.hypot(8, 8, 5), new Vector3(8, 8, 5)),
  rightStaff: tiltedArmFit(-1, 16, 6),
  fanRecovery: upperArmFit(-1, 7),
  daggerCast: upperArmFit(0, 12),
  shaftRecovery: upperArmFit(-1, 16),
  poleRecovery: upperArmFit(-1, 8),
  rightShort: upperArmFit(-1, 7),
  bowWindup: tiltedArmFit(-1, 15, 15),
  bowPunch: upperArmFit(1, 20, new Vector3(0, 1, 0)),
  bowSwing: tiltedArmFit(1, 10, 10),
  leftCloak: tiltedArmFit(1, 5),
  rightCloak: tiltedArmFit(-1, 5),
  leftCloakWalk: tiltedArmFit(1, 9),
  rightCloakWalk: tiltedArmFit(-1, 14, 12),
  leftCloakRecoil: upperArmFit(1, 8),
  leftShield: upperArmFit(1, Math.hypot(10, 17), new Vector3(0, -10, 17)),
  rightShield: upperArmFit(-1, 13),
  leftClearance: upperArmFit(1, 5),
  rightClearance: upperArmFit(-1, 5),
  rightCarryClearance: upperArmFit(-1, 12),
  leftWideCarry: upperArmFit(1, 14),
  rightWideCarry: upperArmFit(-1, 16),
  restingFan: upperArmFit(-1, Math.hypot(15, 8, 8), new Vector3(15, 8, 8)),
  leftBlade: upperArmFit(1, 7),
  rightBlade: upperArmFit(-1, 9),
  shield: upperArmFit(-1, -41, new Vector3(-5, 0, 1)),
  carry: upperArmFit(1, 14, new Vector3(0, -0.5, 1)),
  bow: upperArmFit(1, Math.hypot(35, 40), new Vector3(0, 35, 40)),
  daggerRelease: upperArmFit(1, Math.hypot(18, 12, 6), new Vector3(-3, 2, -1)),
  caseRelease: upperArmFit(1, 18, new Vector3(-2, 2, -1)),
  rimRelease: upperArmFit(1, Math.hypot(20, 10), new Vector3(0, 2, 1)),
  shaftRelease: upperArmFit(1, Math.hypot(15, 10), new Vector3(0, 3, 2)),
  swordRelease: upperArmFit(1, Math.hypot(28, 13), new Vector3(0, 28, -13)),
  swordRecovery: upperArmFit(1, 3),
  leftGuard: upperArmFit(1, 10, new Vector3(0, 1, 0)),
  lanternGuard: upperArmFit(1, 7, new Vector3(0, 1, 0)),
  lanternRelease: upperArmFit(1, 3, new Vector3(-1, 0, 0)),
  leftRelease: upperArmFit(1, 25, new Vector3(0, 1, 0)),
  leftStride: upperArmFit(1, 17),
  bladeRelease: upperArmFit(1, Math.hypot(14, 14), new Vector3(0, 1, 1)),
  axeRelease: upperArmFit(1, Math.hypot(7, 7, 7), new Vector3(-1, 1, -1)),
  shieldRelease: upperArmFit(1, 40, new Vector3(-3, 4, 0)),
  belt: upperArmFit(0, 5),
  wide: upperArmFit(0, 7),
};

// Only adjust poses where the carried item crosses a leg or the cloak hem.
type CarryFits<Hand extends "leftCarry" | "rightCarry"> = Partial<
  Record<
    NonNullable<OutfitMotionSources[Hand]>,
    Partial<Record<"idle" | "walk" | "hurt", keyof typeof upperArmClips>>
  >
>;
const leftAxeCarry = { walk: "leftCloakRecoil", hurt: "leftSwing" } as const;
const leftBladeCarry = {
  idle: "leftBlade",
  walk: "leftStride",
  hurt: "leftClearance",
} as const;
const leftCarryFits: CarryFits<"leftCarry"> = {
  dagger: { walk: "leftCloakWalk" },
  bow: { walk: "leftCloak", hurt: "leftCloak" },
  paired: { idle: "leftClearance", walk: "leftBlade", hurt: "leftClearance" },
  cloakedDagger: { walk: "leftPole", hurt: "leftCloakRecoil" },
  lantern: { walk: "leftClearance", hurt: "leftCloakRecoil" },
  case: { hurt: "leftClearance" },
  cloakedPaperFan: { walk: "leftWideCarry", hurt: "leftCloakRecoil" },
  paperFan: { walk: "leftWideCarry", hurt: "leftCloakRecoil" },
  crucible: { idle: "leftLoad", walk: "leftLoad", hurt: "leftLoadRecoil" },
  polearm: { idle: "leftPole", walk: "leftBlade" },
  axe: leftAxeCarry,
  sickle: leftAxeCarry,
  cleaver: leftAxeCarry,
  cloakedShield: { idle: "leftShield", walk: "leftWideCarry", hurt: "leftCloakRecoil" },
  cloakedBlade: { idle: "leftCloak", walk: "leftCloakWalk", hurt: "leftCloakRecoil" },
  blade: leftBladeCarry,
  katana: leftBladeCarry,
  fan: { idle: "leftClearance", walk: "leftWideCarry", hurt: "leftClearance" },
};
const staffCarry = {
  idle: "rightBlade",
  walk: "rightStaff",
  hurt: "rightSwing",
} as const;
const rightCarryFits: CarryFits<"rightCarry"> = {
  dagger: { walk: "rightCloak" },
  bow: { walk: "rightShort", hurt: "rightClearance" },
  paired: { walk: "rightShort" },
  cloakedDagger: { walk: "rightCloakWalk", hurt: "rightBlade" },
  heavy: { idle: "rightClearance", walk: "rightWideCarry", hurt: "rightClearance" },
  polearm: {
    idle: "rightClearance",
    walk: "rightCarryClearance",
    hurt: "rightClearance",
  },
  short: { idle: "rightClearance", walk: "rightShort" },
  axe: { idle: "rightCloak", walk: "rightShort", hurt: "rightShort" },
  sickle: { idle: "rightCloak", walk: "rightCloak", hurt: "rightShort" },
  whip: { idle: "rightWhip", walk: "rightCarryClearance", hurt: "rightWhip" },
  longStaff: staffCarry,
  staff: staffCarry,
  spear: { walk: "rightCarryClearance" },
  shield: { idle: "rightShield", walk: "rightShield" },
  cloakedBlade: { idle: "rightCloak", walk: "rightCloakWalk", hurt: "rightClearance" },
  shuriken: { idle: "rightCloak", walk: "rightClearance" },
  blade: {
    idle: "rightCarryClearance",
    walk: "rightCarryClearance",
    hurt: "rightClearance",
  },
  fan: { idle: "restingFan", walk: "rightWideCarry", hurt: "rightClearance" },
};

// Limit the lift to the backswing or recovery so the hand still meets its target.
const upperArmWeight = (
  fit: keyof typeof upperArmClips,
  name: string,
  phase: number,
) => {
  if (fit === "bowWindup") return 1 - MathUtils.smoothstep(phase, 0.12, 0.28);
  if (fit === "swordRecovery") return weaponTurnWeight(name, phase, false, false, true);
  if (fit === "staffSwing") return weaponTurnWeight(name, phase, false, true);
  if (fit === "fanRecovery") return MathUtils.smoothstep(phase, 0.55, 0.7);
  if (fit === "poleRecovery" || fit === "shaftRecovery")
    return MathUtils.smoothstep(phase, 0.49, 0.63);
  if (fit === "shield" || fit === "raisedGrip")
    return MathUtils.smoothstep(phase, 0.58, 0.76);
  // Clear the thigh until the off-hand item drops.
  if (
    fit === "bow" ||
    fit === "rimRelease" ||
    fit === "shieldRelease" ||
    fit === "shaftRelease" ||
    fit === "swordRelease" ||
    fit === "leftRelease" ||
    fit === "lanternRelease" ||
    fit === "bladeRelease" ||
    fit === "axeRelease" ||
    fit === "daggerRelease" ||
    fit === "caseRelease"
  )
    return 1 - MathUtils.smoothstep(phase, 0.25, 0.55);
  return 1;
};

// Move the arm and its equipment together so the handle stays in the palm.
const turnUpperArms = (clip: AnimationClip, fit: keyof typeof upperArmClips) => {
  const { cache, side: singleArm, angle } = upperArmClips[fit];
  const cached = cache.get(clip);
  if (cached) return cached;
  const tracks = clip.tracks.map((track) => {
    if (!(track instanceof QuaternionKeyframeTrack)) return track;
    const fallback = fit === "shieldRelease" && track.name === "upperarm_l.quaternion";
    const side =
      fallback || track.name === "arm1.quaternion"
        ? 1
        : track.name === "arm-1.quaternion"
          ? -1
          : 0;
    if (!side || (singleArm && singleArm !== side)) return track;
    const axis = fallback ? fallbackShieldAxis : upperArmClips[fit].axis;
    const degrees = fallback ? fallbackShieldAngle : angle;
    const adjusted = track.clone();
    const turn = new Quaternion(),
      rotation = new Quaternion();
    for (const [i, t] of track.times.entries()) {
      const phase = t / clip.duration;
      const weight = upperArmWeight(fit, clip.name, phase);
      const lead = fallback ? MathUtils.smoothstep(phase, 0, 0.095) : 1;
      turn.setFromAxisAngle(axis, MathUtils.degToRad(side * degrees * weight * lead));
      rotation
        .fromArray(track.values, 4 * i)
        .premultiply(turn)
        .normalize()
        .toArray(adjusted.values, 4 * i);
    }
    return adjusted;
  });
  const result = new AnimationClip(clip.name, clip.duration, tracks, clip.blendMode);
  cache.set(clip, result);
  return result;
};

const crossbowRight = new Vector3(15, -30, 0);

// Local elbow rotation vectors in degrees. Rotation about the forearm keeps
// the weapon, fingers and any shield moving together without shifting the shoulder.
const raisedWeaponTurns = new Map<string, { left?: Vector3; right?: Vector3 }>([
  ["idle", { left: new Vector3(0, 20, 0), right: new Vector3(0, -28, 0) }],
  ["die", { left: new Vector3(0, 20, 0), right: new Vector3(0, -20, 0) }],
  ["punch", { left: new Vector3(0, 0, -45), right: new Vector3(0, 0, 45) }],
  ["thrust", { left: new Vector3(10, -5, 39) }],
  ["block", { right: new Vector3(45, -15, 0) }],
  ["shoot", { right: new Vector3(30, -15, 34) }],
  ["crossbow", { left: new Vector3(0, 25, 0), right: crossbowRight }],
  ["throw", { left: new Vector3(0, 0, -45), right: new Vector3(0, 0, 35) }],
]);

// The supporting blade sweeps across the ribs while winding up a thrust.
const thrustWindupAxis = new Vector3(35, 55, 25);
const thrustWindup = new Quaternion().setFromAxisAngle(
  thrustWindupAxis.clone().normalize(),
  MathUtils.degToRad(thrustWindupAxis.length()),
);

// Set the hand direction before the drop samples its velocity. The elbow
// settles back into the authored landing once the weapon is free.
const releaseTurns = { left: new Vector3(-12, 44, 0), right: new Vector3(0, -20, 0) };
const releaseClips = new WeakMap<AnimationClip, AnimationClip>();

const raisedWeaponClips = new WeakMap<AnimationClip, AnimationClip>();

const starWrist = new Vector3(5, -10, 0);
const starThrows = new WeakMap<AnimationClip, AnimationClip>();

// Independent weapons need room between the blades when the hands converge.
const pairedWeaponTurns = new Map<string, { left: Vector3; right?: Vector3 }>([
  ["crossbow", { left: new Vector3(30, 40, 7), right: crossbowRight }],
  ["slash", { left: new Vector3(40, 0, 0) }],
]);
const pairedClips = new WeakMap<AnimationClip, AnimationClip>();

// A curved blade or fan sweeps inwards above the wrist. The longer staff
// needs a smaller turn on the draw and more space behind the shoulder.
const lanternBlock = { left: new Vector3(20, 20, 0), right: new Vector3(45, -15, 0) };
const wideDraw = { right: new Vector3(25, -32, 49) };
const staffDraw = { right: new Vector3(26, -24, 38) };
const staffThrow = { left: new Vector3(0, 0, -45), right: new Vector3(0, 0, 45) };
const wideDraws = new WeakMap<AnimationClip, AnimationClip>();
const staffClips = new WeakMap<AnimationClip, AnimationClip>();

const clearRaisedWeapon = (
  clip: AnimationClip,
  clearance: NonNullable<OutfitMotionSources["armClearance"]>,
  grip: OutfitMotionSources["raisedGrip"],
) => {
  if (grip === "staff" && clip.name === "throw")
    return turnForearms(clip, staffThrow, staffClips);
  if (grip === "lantern" && clip.name === "block")
    return turnForearms(clip, lanternBlock, pairedClips);
  if ((grip === "staff" || grip === "wide") && clip.name === "shoot")
    return grip === "staff"
      ? turnForearms(clip, staffDraw, staffClips)
      : turnForearms(clip, wideDraw, wideDraws);
  const paired = clearance === "paired" ? pairedWeaponTurns.get(clip.name) : undefined;
  if (paired) return turnForearms(clip, paired, pairedClips);
  const turns = raisedWeaponTurns.get(clip.name);
  if (!turns) return clip;
  const throwingStar = clearance === "throw" && clip.name === "throw";
  return turnForearms(
    clip,
    throwingStar ? { ...turns, rightHand: starWrist } : turns,
    throwingStar ? starThrows : raisedWeaponClips,
    throwingStar,
  );
};

const turnForearms = (
  clip: AnimationClip,
  turns: { left?: Vector3; right?: Vector3; leftHand?: Vector3; rightHand?: Vector3 },
  cache: WeakMap<AnimationClip, AnimationClip>,
  throwingStar = false,
) => {
  const cached = cache.get(clip);
  if (cached) return cached;
  let changed = false;
  const tracks = clip.tracks.map((track) => {
    if (!(track instanceof QuaternionKeyframeTrack)) return track;
    const axis =
      track.name === "elbow1.quaternion"
        ? turns.left
        : track.name === "elbow-1.quaternion"
          ? turns.right
          : track.name === "hand1.quaternion"
            ? turns.leftHand
            : track.name === "hand-1.quaternion"
              ? turns.rightHand
              : undefined;
    if (!axis) return track;
    changed = true;
    const adjusted = track.clone();
    const turn = new Quaternion();
    const rotation = new Quaternion();
    const direction = axis.clone().normalize();
    const angle = MathUtils.degToRad(axis.length());
    for (const [i, time] of track.times.entries()) {
      const phase = time / clip.duration;
      const weight =
        (turns === shaftDraw || turns === poleDraw || turns === staffRecovery) &&
        clip.name === "shoot"
          ? MathUtils.smoothstep(phase, 0.58, 0.76)
          : weaponTurnWeight(
              clip.name,
              phase,
              throwingStar,
              axis === turns.right,
              turns === plateClearance,
            );
      // Lead with the elbow as the canister rises, then relax the wrist after firing.
      const clearance =
        turns === whipLift && clip.name === "shoot"
          ? MathUtils.smoothstep(phase, 0.26, 0.44) *
            (1 - MathUtils.smoothstep(phase, 0.68, 0.86))
          : turns === staffRecovery
            ? 1 - MathUtils.smoothstep(phase, 0.88, 1)
            : turns === caseDraw || turns === caseGuard
              ? MathUtils.smoothstep(phase, 0, 0.1) *
                (turns === caseDraw ? 1 - MathUtils.smoothstep(phase, 0.65, 0.82) : 1)
              : 1;
      // Roll the star past the hair while the elbow straightens for release.
      const reach = axis === starWrist ? 1 - weight : weight;
      turn.setFromAxisAngle(direction, reach * angle * clearance);
      // The supporting spear already follows the thrust windup on the base clip.
      if (clip.name === "thrust" && axis === turns.left && turns !== plateClearance) {
        const windup =
          MathUtils.smoothstep(phase, 0, 0.08) *
          (1 - MathUtils.smoothstep(phase, 0.36, 0.52));
        turn.slerp(thrustWindup, windup);
      }
      rotation
        .fromArray(track.values, 4 * i)
        .premultiply(turn)
        .normalize()
        .toArray(adjusted.values, 4 * i);
    }
    return adjusted;
  });
  const result = changed
    ? new AnimationClip(clip.name, clip.duration, tracks, clip.blendMode)
    : clip;
  cache.set(clip, result);
  return result;
};

// Keep the off-hand blade clear during the slash and release the arms at impact.
const weaponTurnWeight = (
  name: string,
  phase: number,
  throwingStar: boolean,
  right: boolean,
  bladeRecovery = false,
) => {
  // The supporting sword passes the hip on recovery, after the attacking swing.
  if (name === "slash" && bladeRecovery)
    return (
      MathUtils.smoothstep(phase, 0.53, 0.65) *
      (1 - MathUtils.smoothstep(phase, 0.75, 0.9))
    );
  if (name === "slash")
    return (
      MathUtils.smoothstep(phase, 0, 0.12) *
      (1 - MathUtils.smoothstep(phase, 0.39, 0.5))
    );
  if (name === "die") return 1 - MathUtils.smoothstep(phase, 0.25, 0.55);
  if (throwingStar)
    return (
      1 -
      MathUtils.smoothstep(phase, 0.2, 0.44) +
      MathUtils.smoothstep(phase, 0.58, 0.82)
    );
  if (name === "punch" && right)
    return (
      1 -
      MathUtils.smoothstep(phase, 0.13, 0.32) +
      MathUtils.smoothstep(phase, 0.48, 0.76)
    );
  return 1;
};

const clearedGloves = new WeakMap<AnimationClip, AnimationClip>();
const pendantFalls = new WeakMap<AnimationClip, AnimationClip>();
const cuffedPendantFalls = new WeakMap<AnimationClip, AnimationClip>();
const sashFalls = new WeakMap<AnimationClip, AnimationClip>();
const jacketClips = new WeakMap<AnimationClip, AnimationClip>();
const pocketAxis = new Vector3(3, -1, 0).normalize();
const elbowAxis = new Vector3(0, 1, 0);

// The hand crosses the waist mid-fall. Leather cuffs also need room at
// the opposite elbow during a block and over the side pocket at rest.
const clearGlovedHand = (
  clip: AnimationClip,
  body?: CharacterBody,
  jacket = false,
  sash = false,
  pendant = false,
) => {
  const idle = clip.name === "idle" && body === "female";
  const block = jacket && clip.name === "block" && body === "female";
  if (!pendant && (!body || (!idle && !block && clip.name !== "die"))) return clip;
  // The sleeve crosses a high sash before the hand reaches the belt.
  const highWaist = jacket && sash && clip.name === "die";
  const cache = pendant
    ? jacket
      ? cuffedPendantFalls
      : pendantFalls
    : highWaist
      ? sashFalls
      : jacket
        ? jacketClips
        : clearedGloves;
  const cached = cache.get(clip);
  if (cached) return cached;
  const bone = block ? "elbow-1.quaternion" : "elbow1.quaternion";
  const elbow = clip.tracks.find((track) => track.name === bone);
  if (!(elbow instanceof QuaternionKeyframeTrack)) return clip;
  const adjusted = elbow.clone();
  const turn = new Quaternion(),
    rotation = new Quaternion();
  for (const [i, time] of adjusted.times.entries()) {
    const phase = time / clip.duration;
    const release = jacket ? 0.67 : 0.53;
    // The hand reaches raised jewelry before the waist. Clear the chest
    // through the kneeling pose and recover the original wrist at landing.
    const weight = pendant
      ? MathUtils.smoothstep(phase, 0, 0.065) *
        (1 - MathUtils.smoothstep(phase, 0.73, 0.81))
      : idle
        ? 1
        : block
          ? -0.55 *
            MathUtils.smoothstep(phase, 0, 0.3) *
            (1 - MathUtils.smoothstep(phase, 0.8, 1))
          : MathUtils.smoothstep(phase, highWaist ? 0 : 0.23, highWaist ? 0.14 : 0.36) *
            (1 - MathUtils.smoothstep(phase, release, release + 0.13));
    // Let the palm pass the ground before turning the cuff over the pocket.
    const landing =
      jacket && clip.name === "die" ? MathUtils.smoothstep(phase, 0.88, 1) : 0;
    if (!weight && !landing) continue;
    turn.setFromAxisAngle(
      elbowAxis,
      MathUtils.degToRad(highWaist || pendant ? 14 : 7) * weight,
    );
    if (landing)
      turn.premultiply(
        rotation.setFromAxisAngle(
          pocketAxis,
          MathUtils.degToRad(Math.hypot(12, 4)) * landing,
        ),
      );
    rotation
      .fromArray(elbow.values, i * 4)
      .premultiply(turn)
      .normalize()
      .toArray(adjusted.values, i * 4);
  }
  const fitted = new AnimationClip(
    clip.name,
    clip.duration,
    clip.tracks.map((track) => (track === elbow ? adjusted : track)),
    clip.blendMode,
  );
  cache.set(clip, fitted);
  return fitted;
};

/** Prepare resting grips and action adjustments once per clip; defeat retains its authored release pose. */
export const composeCharacterGripMotion = (
  body: AnimationClip,
  grips: readonly CharacterModelGrip[],
) => {
  if (!grips.length || body.name === "die") return body;
  const poses = [...new Set(grips)].sort((a, b) =>
    (a[0]?.bone ?? "").localeCompare(b[0]?.bone ?? ""),
  );
  let cache = gripped.get(body);
  if (!cache) {
    cache = { next: new WeakMap() };
    gripped.set(body, cache);
  }
  for (const pose of poses) {
    let child = cache.next.get(pose);
    if (!child) {
      child = { next: new WeakMap() };
      cache.next.set(pose, child);
    }
    cache = child;
  }
  if (cache.clip) return cache.clip;
  const handTracks = new Map<string, QuaternionKeyframeTrack>();
  for (const grip of poses)
    for (const joint of grip) {
      const { bone } = joint;
      const name = `${bone}.quaternion`;
      let fitted: QuaternionKeyframeTrack;
      if ("offsets" in joint) {
        const offsets = joint.offsets[body.name as keyof typeof joint.offsets];
        if (!offsets && !joint.restRotation) continue;
        const source = body.tracks.find((track) => track.name === name);
        if (
          !(source instanceof QuaternionKeyframeTrack) ||
          source.getInterpolation() !== InterpolateLinear ||
          !Number.isFinite(body.duration) ||
          body.duration <= 0 ||
          body.duration > 30
        )
          throw new Error("Wrist offsets need an authored linear hand rotation track.");
        const offset = new QuaternionKeyframeTrack(
            name,
            offsets?.map((frame) => frame.phase * body.duration) ?? [0, body.duration],
            offsets?.flatMap((frame) => frame.rotation) ?? [0, 0, 0, 1, 0, 0, 0, 1],
          ),
          authored = source.InterpolantFactoryMethodLinear(),
          adjustment = offset.InterpolantFactoryMethodLinear(),
          rotation = new Quaternion(),
          rest = joint.restRotation
            ? new Quaternion().fromArray(joint.restRotation)
            : new Quaternion(),
          delta = new Quaternion(),
          // Two changing rotations need a composed curve, prepared once rather than per rendered frame.
          count = Math.ceil(body.duration * 120),
          times = [
            ...new Set([
              ...source.times,
              ...offset.times,
              ...(offsets
                ? Array.from({ length: count + 1 }, (_, i) =>
                    Math.fround((i / count) * body.duration),
                  )
                : []),
            ]),
          ].sort((a, b) => a - b),
          values = times.flatMap((time) =>
            rotation
              .fromArray(authored.evaluate(time))
              .multiply(rest)
              .multiply(delta.fromArray(adjustment.evaluate(time)))
              .normalize()
              .toArray(),
          );
        fitted = new QuaternionKeyframeTrack(name, times, values);
      } else {
        fitted = new QuaternionKeyframeTrack(
          name,
          [0, body.duration],
          [...joint.rotation, ...joint.rotation],
        );
      }
      if (handTracks.has(name))
        throw new Error("Equipment cannot pose the same hand joint twice.");
      handTracks.set(name, fitted);
    }
  if (!handTracks.size) {
    cache.clip = body;
    return body;
  }
  cache.clip = new AnimationClip(
    body.name,
    body.duration,
    [
      ...body.tracks.filter((track) => !handTracks.has(track.name)),
      ...handTracks.values(),
    ],
    body.blendMode,
  );
  return cache.clip;
};

/** Physical yaw for the shared six character-facing directions; south faces +Z. */
export const characterModelYaw = (direction: CharacterDirection) =>
  [Math.PI, -Math.PI / 3, 0, Math.PI / 3, (-Math.PI * 2) / 3, (Math.PI * 2) / 3][
    direction
  ] ?? 0;

type GripCache = { next: WeakMap<CharacterModelGrip, GripCache>; clip?: AnimationClip };
