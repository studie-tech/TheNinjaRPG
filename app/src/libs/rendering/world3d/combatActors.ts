import alea from "alea";
import type { Grid } from "honeycomb-grid";
import type { Camera, Object3D } from "three";
import {
  Box3,
  BoxGeometry,
  Group,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  RingGeometry,
  SkinnedMesh,
  Vector3,
  Vector4,
} from "three";
import { IMG_AVATAR_DEFAULT } from "@/drizzle/constants";
import {
  combatFootprintDistance,
  combatFootprintRadius,
  combatFootprintScale,
  occupiesCombatTile,
} from "@/libs/combat/footprint";
import { stillInBattle } from "@/libs/combat/inBattle";
import { areBattleAllies } from "@/libs/combat/participants";
import { CUE_IMPACT, type HitSeverity, strikeCue } from "@/libs/combat/playback";
import { projectileTravelMs } from "@/libs/combat/projectiles";
import { isClone } from "@/libs/combat/summon";
import type { ReturnedUserState } from "@/libs/combat/types";
import { getEffectiveCurPool, getFacingOpponent } from "@/libs/combat/util";
import { PathCalculator, type TerrainHex } from "@/libs/hexgrid";
import { walkDuration, walkProgress } from "@/libs/rendering/animation";
import { createCombatMaxPoolCache } from "@/libs/rendering/combatMaxPools";
import type { GameFrame } from "@/libs/rendering/runtime";
import type { CombatActorSnapshot } from "@/libs/rendering/scenes/combat";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import { scheduleActorRetry } from "@/libs/rendering/world3d/actorRetry";
import markers from "@/libs/rendering/world3d/battlefieldMarkers.json";
import { loadWorldBillboard } from "@/libs/rendering/world3d/billboard";
import {
  characterModelDetail,
  projectedHumanScale,
} from "@/libs/rendering/world3d/characterDetail";
import { fittedHandBones } from "@/libs/rendering/world3d/characterEquipment";
import { createCharacterModelMotion } from "@/libs/rendering/world3d/characterMotion";
import { createCharacterOcclusion } from "@/libs/rendering/world3d/characterOcclusion";
import { hasFittedBody } from "@/libs/rendering/world3d/characterRig";
import { characterContactGeometry } from "@/libs/rendering/world3d/characterSilhouette";
import {
  characterWalkCycles,
  createTravelPose,
  createTravelTurn,
  MAX_STRIDE_CYCLES_PER_SECOND,
  type StrideLengths,
  travelStride,
} from "@/libs/rendering/world3d/characterWalk";
import type { PunchCombination } from "@/libs/rendering/world3d/combatCombinations";
import {
  bracePulse,
  combinationPose,
  punchCombination,
} from "@/libs/rendering/world3d/combatCombinations";
import {
  type CombatMeterFighter,
  createWorldCombatMeters,
} from "@/libs/rendering/world3d/combatMeters";
import {
  createCombatStar,
  equippedProjectile,
} from "@/libs/rendering/world3d/combatStar";
import { createCombatSummons } from "@/libs/rendering/world3d/combatSummons";
import { combatDuration, combatPoseTime } from "@/libs/rendering/world3d/combatTempo";
import {
  encounterCut,
  type FittedCombatOptions,
  isHookCarrier,
  loadFittedCombatMotion,
  outsideCut,
  primaryBlade,
  unarmedGuard,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import type {
  BladeDistance,
  BladeStep,
  CombatRender,
  GuardDistance,
} from "@/libs/rendering/world3d/fittedCombatMotion";
import {
  bladeBeforeCast,
  equippedJabGuard,
  type FighterPlan,
  fittedCreatureCounter,
  keepsStarLoadout,
  liveCreatureBladePlan,
  liveFighterActions,
  liveGripChange,
  liveGuardGroup,
  liveKickPlan,
  nextLiveFighter,
  outsideJabGrips,
  type ReplayFighters,
  replayGrip,
  supportsLiveGuards,
} from "@/libs/rendering/world3d/fittedFighters";
import {
  type KickPath,
  kickContact,
  kickCounter,
  kickLength,
  planKick,
} from "@/libs/rendering/world3d/fittedLowKick";
import {
  footfallsFor,
  footPosition,
  plantedFeet,
} from "@/libs/rendering/world3d/footfalls";
import { createGroundContacts } from "@/libs/rendering/world3d/groundContacts";
import {
  type GuardSpacing,
  sampleGuardSpacing,
} from "@/libs/rendering/world3d/guardSpacing";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { finishPropBatch } from "@/libs/rendering/world3d/propSurface";
import {
  sectorGroundPoint,
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import {
  footfallSound,
  footfallSurface,
  type TravelSound,
} from "@/libs/rendering/world3d/travelSounds";
import { canonicalJson } from "@/utils/canonicalJson";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type { CharacterBody, SpriteAction } from "@/validators/characterSprites";

const REACTIONS = {
  light: { ms: 300, reach: 0.18 },
  heavy: { ms: 340, reach: 0.36 },
  crushing: { ms: 440, reach: 0.5 },
};
/** Enlarge combat silhouettes and held equipment within their logical hexes for readable targeting. */
const CHARACTER_SCALE = 1.5;
// Reserve time for a cold clip and the next windup before combat playback expires.
const MAX_ROUTE_MS = 3100;
const WALK_READY_GRACE_MS = 180;
// Opposing parabolas separate adjacent fighters by 5/8 of a tile at midpoint.
const EXCHANGE_BEND = 1.25;

// Attackers can approach along any of the six hex edges. Measure only the
// central strip of each approach so a spread wing cannot stop a frontal hit.
// Each axis covers a pair of opposing sides. Sample once in the combat pose.
const meleeDirections = Array.from({ length: 3 }, (_, index) => {
  const angle = (index * Math.PI) / 3;
  return { x: Math.sin(angle), z: Math.cos(angle) };
});

const measureMeleeTarget = (root: Object3D, bounds: Box3) => {
  const depths = new Float32Array(6);
  const point = new Vector3();
  root.updateMatrixWorld(true);
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof Mesh)) return;
    const count = mesh.geometry.getAttribute("position").count;
    for (let vertex = 0; vertex < count; vertex++) {
      mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld);
      bounds.expandByPoint(point);
      if (point.y < 0.25 || point.y > 1.6) continue;
      for (let i = 0; i < meleeDirections.length; i++) {
        const axis = meleeDirections[i];
        if (!axis) continue;
        if (Math.abs(point.x * axis.z - point.z * axis.x) > 0.22) continue;
        const projection = point.x * axis.x + point.z * axis.z;
        const side = projection >= 0 ? i : i + 3;
        depths[side] = Math.max(depths[side] ?? 0, Math.abs(projection));
      }
    }
  });
  return depths;
};

// Refresh the parents first, then let skinned meshes refresh their inverse binds.
const updateCombatMatrices = (model: Object3D) => {
  model.updateWorldMatrix(true, false);
  model.updateMatrixWorld(true);
};

// Only pitched creature returns need floor checks. Retain the low vertices
// of each visible mesh for this strike, including the first pose after a detail swap.
const creatureSupport = () => {
  const support = new WeakMap<Mesh, { geometry: number; indices: number[] }>();
  const point = new Vector3();
  const toBase = new Matrix4();
  const inverse = new Matrix4();
  let bottom = Infinity;
  const sample = (mesh: Object3D) => {
    if (!(mesh instanceof Mesh)) return;
    toBase.multiplyMatrices(inverse, mesh.matrixWorld);
    const cached = support.get(mesh);
    if (!cached || cached.geometry !== mesh.geometry.id) {
      const indices: number[] = [];
      const count = mesh.geometry.getAttribute("position").count;
      for (let i = 0; i < count; i++) {
        const y = mesh.getVertexPosition(i, point).applyMatrix4(toBase).y;
        // Include the foot roll and a landing across the neighbouring ledge.
        if (y < 0.24) {
          indices.push(i);
          bottom = Math.min(bottom, y);
        }
      }
      support.set(mesh, { geometry: mesh.geometry.id, indices });
      return;
    }
    for (const i of cached.indices)
      bottom = Math.min(
        bottom,
        mesh.getVertexPosition(i, point).applyMatrix4(toBase).y,
      );
  };
  return (model: Object3D, base: Object3D) => {
    updateCombatMatrices(model);
    inverse.copy(base.matrixWorld).invert();
    bottom = Infinity;
    model.traverseVisible(sample);
    return bottom;
  };
};

// Only the current mesh needs scratch space. Reuse it across strikes.
let punchVertices = new Float32Array(0);

// Inside the curled fingers of both combat rigs at every detail level.
// X is mirrored into the defender's frame. Setback includes a small contact inset.
const jabKnuckles = [
  { x: -0.032, y: -0.023, setback: 0.022 },
  { x: 0, y: -0.023, setback: 0.016 },
  { x: -0.032, y: 0, setback: 0.011 },
  { x: 0, y: 0.023, setback: 0.006 },
];
const knuckles = [
  { x: -0.04, y: -0.01, setback: 0.017 },
  { x: 0.01, y: 0.01, setback: 0.014 },
  { x: -0.05, y: -0.04, setback: 0.029 },
  { x: 0.015, y: -0.05, setback: 0.025 },
  // The outside of the curled hand can meet a sloping shell first.
  { x: -0.082, y: -0.02, setback: 0.043 },
  // Leave 8 mm of follow-through at the rounded tip and lower edge.
  { x: -0.088, y: -0.0185, setback: 0.041 + 0.008 },
  { x: -0.051, y: -0.043, setback: 0.026 + 0.008 },
];
// The lower knuckle and outside of the larger hand extend past the shared
// contact patch. The coarse hand rounds off the tip of the little finger.
const broadKnuckles = [
  ...knuckles,
  // The outer rim of the little finger barely grazes steep surfaces.
  // Leave 1 mm at both ends of this edge so a thin ridge stays in contact.
  { x: -0.0939, y: -0.0165, setback: 0.044 + 0.001 },
  { x: -0.0515, y: -0.0445, setback: 0.026 },
  { x: -0.0895, y: -0.0255, setback: 0.038 },
];
// A ridge can pass between the low knuckle and the outside of the curled
// fingers. Sample inside the leading edge of each closed-hand silhouette.
const fullKnuckles = [...broadKnuckles, { x: -0.0915, y: -0.024, setback: 0.039 }];
const maleKnuckles = {
  full: [
    ...fullKnuckles,
    { x: -0.0939, y: -0.0236, setback: 0.044 + 0.001 },
    { x: -0.0526, y: -0.045, setback: 0.0225 },
    { x: -0.0914, y: -0.0216, setback: 0.039 },
  ],
  medium: [
    ...fullKnuckles,
    { x: -0.0932, y: -0.0255, setback: 0.044 + 0.001 },
    { x: -0.053, y: -0.0435, setback: 0.025 },
  ],
  distant: [...broadKnuckles, { x: -0.0911, y: -0.0284, setback: 0.043 + 0.001 }],
};
const paddedKnuckles = {
  full: [...knuckles, { x: -0.0844, y: -0.0048, setback: 0.046 }],
  medium: [...knuckles, { x: -0.0894, y: -0.0128, setback: 0.0395 }],
  distant: [...knuckles, { x: -0.0795, y: -0.008, setback: 0.047 }],
};
const punchInset = 0.03;
// A step out with the leading leg moves the inside knuckle into this part
// of the original contact patch on the smaller hand.
const stepOut = 0.075;
const insideKnuckle = [{ x: -0.045, y: -0.01, setback: 0.01 }];
const torsoClearance = 0.38;

const knuckleX = [...fullKnuckles, ...jabKnuckles].map(({ x }) => x);
const knuckleY = [...fullKnuckles, ...jabKnuckles].map(({ y }) => y);
const fistBounds = {
  left: Math.min(...knuckleX),
  right: Math.max(...knuckleX),
  bottom: Math.min(...knuckleY),
  top: Math.max(...knuckleY),
};

// A sloping surface can meet a fingertip before the centre of the fist.
// Project the knuckles onto the already posed triangle in the defender's frame.
const knuckleDepth = (
  vertices: Float32Array,
  a: number,
  b: number,
  c: number,
  contact: number,
  probes: typeof knuckles,
  offset = 0,
) => {
  const ax = (vertices[a] ?? 0) + offset,
    bx = (vertices[b] ?? 0) + offset,
    cx = (vertices[c] ?? 0) + offset;
  if (Math.min(ax, bx, cx) > fistBounds.right || Math.max(ax, bx, cx) < fistBounds.left)
    return contact;
  const ay = vertices[a + 1] ?? 0,
    by = vertices[b + 1] ?? 0,
    cy = vertices[c + 1] ?? 0;
  const ux = bx - ax,
    uy = by - ay,
    vx = cx - ax,
    vy = cy - ay;
  const det = ux * vy - uy * vx;
  if (Math.abs(det) < 1e-12) return contact;
  const az = vertices[a + 2] ?? 0,
    uz = (vertices[b + 2] ?? 0) - az,
    vz = (vertices[c + 2] ?? 0) - az;
  for (const p of probes) {
    const x = p.x - ax,
      y = p.y - ay;
    const u = (x * vy - y * vx) / det;
    if (u < 0 || u > 1) continue;
    const v = (ux * y - uy * x) / det;
    if (v >= 0 && u + v <= 1)
      contact = Math.max(contact, az + u * uz + v * vz - p.setback);
  }
  return contact;
};

// Skin each corner with the current joint transforms. Reuse a joint matrix
// across vertices, keeping Three's bind, weight order and inverse bind.
const strikeJoints: Matrix4[] = [];
const sampleStrikePose = (mesh: Mesh) => {
  if (
    !(mesh instanceof SkinnedMesh) ||
    mesh.getVertexPosition !== SkinnedMesh.prototype.getVertexPosition ||
    mesh.applyBoneTransform !== SkinnedMesh.prototype.applyBoneTransform ||
    mesh.geometry.morphAttributes.position?.length
  )
    return;
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  if (!position || !skinIndex || !skinWeight) return;
  const { bones, boneInverses } = mesh.skeleton;
  for (const [index, bone] of bones.entries()) {
    const inverse = boneInverses[index];
    if (!bone || !inverse) return;
    strikeJoints[index] ??= new Matrix4();
    strikeJoints[index].multiplyMatrices(bone.matrixWorld, inverse);
  }
  const base = new Vector4(),
    joint = new Vector4();
  return (i: number, target: Vector3) => {
    base
      .set(position.getX(i), position.getY(i), position.getZ(i), 1)
      .applyMatrix4(mesh.bindMatrix);
    target.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const weight = skinWeight.getComponent(i, k);
      if (weight === 0) continue;
      const index = skinIndex.getComponent(i, k);
      const matrix = strikeJoints[index];
      if (!matrix || index >= bones.length) return mesh.getVertexPosition(i, target);
      joint.copy(base).applyMatrix4(matrix);
      target.x += joint.x * weight;
      target.y += joint.y * weight;
      target.z += joint.z * weight;
    }
    return target.applyMatrix4(mesh.bindMatrixInverse);
  };
};

// Sample the idle defender once at the expected impact. A wing, foot or muzzle
// outside the knuckle path should not stop the punch short of the torso.
const punchDepth = (
  target: Fighter,
  attacker: Fighter,
  fist: { x: number; y: number; z: number },
  now: number,
  baseContact: number,
  projectFist: boolean,
  combinationId?: string,
) => {
  const motion = target.visual?.motion;
  if (
    !motion ||
    target.cue ||
    target.reaction ||
    target.arrival ||
    !motion.readyFor("combat")
  )
    return;
  const seconds = now / 1000 + target.phase;
  const source = attacker.visual?.motion;
  const jab = !!source?.guardDistance;
  const fitPunch = !!motion.humanBody || jab;
  if (
    fitPunch &&
    (!source?.humanBody ||
      !(jab || projectFist) ||
      combatFootprintScale(attacker.user) !== 1 ||
      combatFootprintScale(target.user) !== 1)
  )
    return;
  // Only a level, unarmed exchange can borrow the full stance for footwork.
  // Set the final impact before measuring the guard or releasing either rig.
  const timing = attacker.timing;
  if (
    combinationId &&
    jab &&
    timing?.impact &&
    motion.humanBody &&
    motion.guardDistance &&
    !source.bladeDistance &&
    !motion.bladeDistance
  ) {
    const combo = punchCombination(
      combinationId,
      timing.clipMs,
      timing.durationMs,
      timing.impact,
    );
    if (combo) {
      timing.combo = combo;
      timing.durationMs += combo.lead;
      timing.impact = combo.contact / timing.durationMs;
    }
  }
  const untilImpact = timing?.combo?.contact ?? baseContact;
  const impact = seconds + untilImpact / 1000;
  if (fitPunch && source?.humanBody) {
    if (motion.guardDistance) {
      holdDetail(attacker, now + untilImpact);
      holdDetail(target, now + untilImpact);
      if (jab && motion.jabGuard) {
        // Match the guard to the jab's authored frame, even when contact lands late.
        const sourceTiming = timing?.combo ?? timing;
        const rate =
          sourceTiming?.impact && untilImpact
            ? (sourceTiming.clipMs * sourceTiming.impact) / untilImpact
            : 1;
        target.brace = { attacker: attacker.user.userId, startedAt: now, rate };
        return {
          distance:
            motion.jabGuard[source.humanBody] +
            (source.barefoot ? 0.01 : 0) -
            (motion.barefoot ? 0.01 : 0),
          // A downhill jab carries the upper sleeve and forearm mirror across
          // the shorter guard's elbow. Finish the step after the elbow turns.
          approachPower:
            target.user.isAi &&
            motion.bladeDistance &&
            motion.humanBody === "female" &&
            source.humanBody === "male" &&
            attacker.root.position.y > target.root.position.y
              ? 3
              : 1.65,
          lateral: 0.15,
          front: 0,
          contact: 0,
          seconds: (untilImpact * rate) / 1000,
        };
      }
      const distance = motion.guardDistance(
        source.humanBody,
        impact,
        jab ? "jab" : "punch",
        target.detail === "distant",
        source.currentDetail?.(),
        source.barefoot,
      );
      // The cooper's cuff needs room to turn past the guard's forearm mirror.
      const guardLook = target.fitted?.drawnAppearance ?? target.user.spriteAppearance;
      const outsideMirror =
        jab &&
        attacker.user.spriteAppearance?.layers.some(
          ({ profile }) => profile === "cooper-regalia",
        ) &&
        guardLook?.body === "male" &&
        guardLook.layers.some(
          ({ slot, profile }) =>
            slot === "HAND_1" &&
            (profile === "axe" ||
              profile === "club" ||
              profile === "flail" ||
              profile === "hachiwara" ||
              profile === "sickle" ||
              profile === "whip"),
        ) &&
        guardLook.layers.some(({ profile }) => profile === "weapon-f08fab6aa1");
      const replyGrip =
        jab && guardLook ? primaryBlade(guardLook, "battle") : undefined;
      const linenJab =
        guardLook &&
        (guardLook.body === "female"
          ? replyGrip === "whip" || replyGrip === "hachiwara"
          : replyGrip === "paired-daggers") &&
        attacker.user.spriteAppearance?.layers.some(
          ({ profile }) => profile === "linen-wrappings",
        );
      const mirrorGuard =
        linenJab &&
        guardLook.body === "female" &&
        replyGrip === "hachiwara" &&
        guardLook.layers.some(({ profile }) => profile === "weapon-f08fab6aa1");
      // The reduced mirror sweeps in front of the fist midway through the outward guard.
      let reach = distance;
      if (mirrorGuard) {
        reach += 0.002;
        if (target.detail === "distant") {
          const duration = motion.duration("combat");
          const cycle = duration > 0 ? (impact % duration) / duration : 0;
          const arc = Math.abs(cycle - 0.27);
          reach += 0.013 * (1 - MathUtils.smoothstep(arc, 0.08, 0.19));
        }
      } else if (linenJab) {
        reach -= guardLook.body === "male" ? 0.009 : 0.005;
      }
      const secondGrip =
        replyGrip === "paired-daggers" &&
        guardLook?.body === "male" &&
        attacker.user.spriteAppearance?.layers.some(
          ({ profile }) => profile === "echo-fan" || profile === "daybreak-crown",
        );
      return {
        distance: reach,
        // Step across the line so the fist meets the raised guard before the forearm.
        lateral: secondGrip
          ? 0.17
          : outsideMirror
            ? 0.16
            : jab || source.humanBody === "male"
              ? 0.15
              : undefined,
        front: 0,
        contact: 0,
        seconds: impact,
      };
    }
    if (!jab) return;
    const appearance = resolveWorldActorAppearance(target.user);
    if (!appearance) return;
    const guard = equippedJabGuard(target.user, appearance);
    if (
      motion.humanBody &&
      !guard &&
      !(motion.hasStandardPunch?.() && unarmedGuard(appearance))
    )
      return;
    if (guard && guard !== "project") {
      holdDetail(attacker, now + untilImpact);
      holdDetail(target, now + untilImpact);
      const duration = motion.duration("combat");
      return {
        distance: sampleGuardSpacing(
          guard[source.humanBody],
          duration > 0 ? (impact % duration) / duration : 0,
        ),
        lateral:
          (source.humanBody === "female"
            ? (guard.femaleOffset ?? guard.offset)
            : guard.offset) / 1000,
        approachPower: guard.approachPower,
        recoveryPower: guard.recoveryPower,
        turn: guard.turnDegrees?.[source.humanBody],
        front: 0,
        contact: 0,
        seconds: impact,
      };
    }
  }
  // Measure the visible silhouette and cancel a pending zoom swap before posing it.
  if (jab || projectFist) {
    holdDetail(attacker, now + untilImpact);
    holdDetail(target, now + untilImpact);
  }
  const model = motion.root;
  try {
    if (!motion.render("combat", seconds + untilImpact / 1000, true)) return;
    updateCombatMatrices(model);
    const inverse = new Matrix4().copy(model.matrixWorld).invert(),
      transform = new Matrix4(),
      point = new Vector3();
    const reduced =
      !motion.humanBody && (target.detail === "medium" || target.detail === "distant");
    const faces = reduced || projectFist || jab;
    const level = projectFist ? source?.currentDetail?.() : undefined;
    let probes = knuckles;
    if (jab) probes = jabKnuckles;
    else if (source?.humanBody === "male") probes = maleKnuckles[level ?? "full"];
    else if (level && attacker.visual?.paddedFist) probes = paddedKnuckles[level];
    // A thin shell can meet the fist just behind the model origin.
    // Keep that signed contact distinct from a ray missing the target.
    const thinTarget =
      projectFist &&
      !jab &&
      !motion.humanBody &&
      combatFootprintScale(target.user) === 1;
    const checkStep = thinTarget && source?.humanBody === "female";
    // Project the outer knuckles on each side of a protruding muzzle or wing.
    const shortStep = checkStep ? 0.1 : 0.05;
    const wideStep = 0.2;
    const flankStep = 2 * wideStep;
    const outerStep = 0.85;
    const wristClearance = 0.07;
    const lane = (step: number) => ({
      step,
      surface: -Infinity,
      arm: -wristClearance,
      torso: 0,
      stance: 0,
    });
    const guards = thinTarget
      ? [-flankStep, flankStep, -0.55, 0.55, -0.7, 0.7, -outerStep, outerStep].map(lane)
      : [];
    // The shorter reach can meet a narrow crest inside the first two flanks.
    const inner = checkStep ? [lane(0.35), lane(0.5)] : [];
    const projections = checkStep ? guards.concat(inner) : guards;
    let reachesHand = false;
    let elbow = 0,
      hip = 0,
      flank = 0,
      across = 0,
      beside = 0,
      nearSide = 0;
    let depth = 0,
      leftFront = 0,
      rightFront = 0,
      stance = 0,
      outside = 0,
      front = 0,
      frontX = 0,
      frontY = 0,
      contact = thinTarget ? -punchInset : 0;
    const sample = (x: number, y: number, z: number) => {
      if (z <= depth) return;
      const radiusSq = x * x + y * y;
      if (radiusSq < 0.115 ** 2) depth = Math.max(depth, z - 10 * radiusSq);
    };
    model.traverseVisible((mesh) => {
      if (!(mesh instanceof Mesh)) return;
      transform.multiplyMatrices(inverse, mesh.matrixWorld);
      const n = mesh.geometry.getAttribute("position").count;
      const pose = sampleStrikePose(mesh);
      if (faces && punchVertices.length < n * 3)
        punchVertices = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        (pose ? pose(i, point) : mesh.getVertexPosition(i, point)).applyMatrix4(
          transform,
        );
        if (checkStep) {
          reachesHand ||= point.y >= fist.y + fistBounds.bottom;
          if (
            point.x > 0.065 &&
            point.x < 0.205 &&
            point.y > fist.y + 0.02 &&
            point.y < fist.y + 0.105
          )
            elbow = Math.max(elbow, point.z);
          if (Math.abs(point.x) < 0.18 && point.y >= 0.725 && point.y < 0.92)
            hip = Math.max(hip, point.z + 0.28);
          if (Math.abs(point.x) < 0.265 && Math.abs(point.y - fist.y) < 0.03)
            flank = Math.max(flank, point.z);
        }
        // A wide opponent may project much farther in the centre than
        // beside its wing. Measure clearance on each approach line.
        if (thinTarget && point.z > -wristClearance) {
          // Ignore a lone projection beside both shoulders. A broad face
          // spanning the path still blocks even if its corners lie outside.
          if (point.x < torsoClearance) leftFront = Math.max(leftFront, point.z);
          if (point.x > -torsoClearance) rightFront = Math.max(rightFront, point.z);
          const atHand = Math.abs(point.y - fist.y) < 0.12;
          if (checkStep && point.x < 0) {
            for (const guard of inner) {
              const x = Math.abs(point.x + guard.step);
              if (x < 0.34) guard.torso = Math.max(guard.torso, point.z);
              if (x < 0.12 && atHand) guard.arm = Math.max(guard.arm, point.z);
            }
          }
          // Opposite offsets are paired. Each guard is narrower than
          // its step, so only one side can contain this point.
          const positive = point.x > 0;
          for (let j = positive ? 0 : 1; j < guards.length; j += 2) {
            const guard = guards[j];
            if (!guard) continue;
            const x = point.x + guard.step;
            if (positive ? x <= -0.34 : x >= 0.36) break;
            if (x > -0.34 && x < 0.36) {
              guard.torso = Math.max(guard.torso, point.z);
              // Below the hip only the planted leg goes forward. Keep
              // clearance for it on the leading side of each step.
              if (point.y >= 0.85 || x < 0)
                guard.stance = Math.max(guard.stance, point.z);
            }
            if (Math.abs(x) < 0.16 && atHand) guard.arm = Math.max(guard.arm, point.z);
          }
        }
        if (point.z > front) {
          front = point.z;
          frontX = point.x;
          frontY = point.y;
        }
        // When the punch passes above a low target the leading leg can still
        // meet it. Both stances plant the shoe 20 cm to the side. Round the
        // knee across its 10 cm radius so an off-axis muzzle can pass beside it.
        if (thinTarget && point.z + 0.33 > stance) {
          const across = point.x + 0.2;
          if (point.y <= 0.15 && Math.abs(across) < 0.1) stance = point.z + 0.33;
          else if (point.y >= 0.35 && point.y <= 0.85 && Math.abs(across) < 0.2)
            stance = Math.max(stance, point.z + 0.3 - 5 * across * across);
        }
        // Opponents face each other, so their local X axes are reversed.
        point.x += fist.x;
        point.y -= fist.y;
        sample(point.x, point.y, point.z);
        if (faces) point.toArray(punchVertices, i * 3);
      }

      if (!faces) return;
      // Coarse faces can span the whole fist without a vertex in its path.
      // Reuse the posed endpoints to test edges without skinning them again.
      const index = characterContactGeometry(mesh.geometry).index;
      const vertices = punchVertices;
      const midpoint = (a: number, b: number) => {
        const z = ((vertices[a + 2] ?? 0) + (vertices[b + 2] ?? 0)) / 2;
        if (z > depth)
          sample(
            ((vertices[a] ?? 0) + (vertices[b] ?? 0)) / 2,
            ((vertices[a + 1] ?? 0) + (vertices[b + 1] ?? 0)) / 2,
            z,
          );
      };
      for (let i = 0, count = index?.count ?? n; i < count; i += 3) {
        const a = 3 * (index ? index.getX(i) : i);
        const b = 3 * (index ? index.getX(i + 1) : i + 1);
        const c = 3 * (index ? index.getX(i + 2) : i + 2);
        if (reduced) {
          midpoint(a, b);
          midpoint(b, c);
          midpoint(c, a);
        }
        if (!projectFist && !jab) continue;
        // Every probe lies in the same vertical band, including the centre line.
        const ay = vertices[a + 1] ?? 0,
          by = vertices[b + 1] ?? 0,
          cy = vertices[c + 1] ?? 0;
        if (
          Math.min(ay, by, cy) > fistBounds.top ||
          Math.max(ay, by, cy) < fistBounds.bottom
        )
          continue;
        contact = knuckleDepth(vertices, a, b, c, contact, probes);
        if (!thinTarget) continue;
        beside = knuckleDepth(vertices, a, b, c, beside, probes, shortStep);
        if (checkStep)
          outside = knuckleDepth(vertices, a, b, c, outside, insideKnuckle);
        nearSide = knuckleDepth(vertices, a, b, c, nearSide, probes, -wideStep);
        across = knuckleDepth(vertices, a, b, c, across, probes, wideStep);
        // The wing lanes start beyond the narrow probes. Most triangles
        // at hand height cannot reach either side.
        const ax = vertices[a] ?? 0,
          bx = vertices[b] ?? 0,
          cx = vertices[c] ?? 0;
        if (
          Math.min(ax, bx, cx) + (inner[0]?.step ?? flankStep) > fistBounds.right &&
          Math.max(ax, bx, cx) - flankStep < fistBounds.left
        )
          continue;
        for (const guard of projections)
          guard.surface = knuckleDepth(
            vertices,
            a,
            b,
            c,
            guard.surface,
            probes,
            guard.step,
          );
      }
    });
    // Knuckles need a small follow-through to meet a curved guard between probes.
    if (depth > 0 && contact > 0) depth = Math.max(depth, contact + punchInset);
    else if (thinTarget && contact > -punchInset) {
      // Only extend if the nearest part of the target leaves the torso clear.
      const surface = Math.max(depth, contact + punchInset);
      if (fist.z + surface - punchInset >= front + torsoClearance) {
        // Reserve 3 mm for wrist clearance just before impact.
        contact = surface;
        depth = surface + 0.003;
      }
    }
    // A projecting muzzle beside the knuckles can pass through the striking
    // arm before the hand reaches the chest. Step across to meet its tip
    // when it is inside the vertical reach of the closed fist.
    let lateral: number | undefined;
    if (
      thinTarget &&
      frontX > 0.06 &&
      frontX < 0.24 &&
      frontY > fist.y - 0.035 &&
      frontY < fist.y + 0.01 &&
      front > depth + 0.06
    ) {
      lateral = -frontX;
      contact = depth = front;
    } else if (
      outside > 0 &&
      contact > 0 &&
      stance > fist.z + depth - punchInset &&
      Math.abs(outside - (depth - punchInset)) < 0.008
    ) {
      // Only clear the knee sideways when the torso is still within reach
      // at the original depth. The punch keeps its measured follow-through.
      lateral = stepOut;
    }
    // When the straight line crosses a high projection, meet its near
    // side or step around it to reach the chest without burying the elbow.
    if (checkStep && lateral === undefined) {
      const gap = fist.z + depth - punchInset;
      if (
        flank > 0.55 &&
        flank > depth + 0.3 &&
        across > depth + 0.3 &&
        fist.z + across > front + torsoClearance
      ) {
        lateral = wideStep;
        contact = across;
        depth = contact + punchInset;
      } else if (elbow + 0.56 > gap && contact > 0 && elbow > depth + 0.15) {
        if (nearSide > depth + 0.2 && fist.z + nearSide > front + torsoClearance) {
          lateral = -wideStep;
          contact = nearSide;
          depth = contact + punchInset;
        } else if (
          beside > 0 &&
          Math.abs(beside - contact) < 0.075 &&
          fist.z + beside > stance + 0.04
        ) {
          lateral = shortStep;
          contact = beside;
          depth = contact + punchInset;
        }
      }
      // A knuckle can find the far shell behind an extended lower body.
      // In that case the lead knee still limits the lunge.
      if (lateral === undefined && gap < front) contact = 0;
      if (contact <= 0 && reachesHand) stance = Math.max(stance, hip);
    } else if (
      thinTarget &&
      !checkStep &&
      lateral === undefined &&
      contact > 0 &&
      frontX < 0 &&
      frontY < 0.85 &&
      frontY > 0.5 &&
      stance > fist.z + depth - punchInset &&
      beside > depth
    ) {
      lateral = shortStep;
      contact = beside;
      depth = contact + punchInset;
    }
    // A forked silhouette can leave the centre line empty. Prefer the
    // nearer step and only reach for a wider flank when it projects
    // at least half the step toward the attacker, clear of the torso.
    if (thinTarget && lateral === undefined) {
      const narrow = Math.max(nearSide, across);
      const left = guards[0]?.surface ?? 0,
        right = guards[1]?.surface ?? 0;
      const wide = Math.max(left, right);
      // A sloping guard can stop the arm well before the knuckles.
      // Step around it only with torso clearance or when the short
      // probe and the outside knuckle both find a raised surface.
      const blocked =
        depth > contact + 2 * punchInset &&
        (fist.z + contact > front + torsoClearance ||
          (beside > depth && across > depth));
      if (
        (contact <= 0 || blocked) &&
        narrow > depth &&
        fist.z + narrow > front + torsoClearance
      ) {
        lateral = narrow === nearSide ? -wideStep : wideStep;
        contact = narrow;
        depth = contact + punchInset;
      } else if (
        contact <= 0 &&
        wide > Math.max(depth, wideStep) &&
        fist.z + wide > front + torsoClearance
      ) {
        lateral = wide === left ? -flankStep : flankStep;
        contact = wide;
        depth = contact + punchInset;
      } else if (contact <= 0 || depth > contact + 3 * punchInset) {
        // Only step farther out for an empty or obstructed line. Keep the
        // leading knee behind the centre and the forearm clear of the rim.
        const first = Math.max(0, front + 0.16 - fist.z);
        let near: (typeof guards)[number] | undefined,
          outer: (typeof guards)[number] | undefined,
          planted: (typeof guards)[number] | undefined;
        for (const guard of guards) {
          // If the centre is empty, the back foot can stay behind a low
          // projection. Check the leading leg, wrist and shoulder separately.
          if (
            contact <= 0 &&
            !depth &&
            guard.surface > (planted?.surface ?? -2 * wristClearance) &&
            guard.arm < guard.surface + wristClearance + punchInset &&
            fist.z + guard.surface > guard.stance + torsoClearance + punchInset &&
            fist.z + guard.surface > front + (guard.surface < 0 ? torsoClearance : 0.16)
          )
            planted = guard;
          if (
            guard.arm >= guard.surface + wristClearance ||
            fist.z + guard.surface <= guard.torso + torsoClearance + punchInset
          )
            continue;
          if (
            Math.abs(guard.step) < outerStep &&
            guard.surface > (near?.surface ?? first)
          )
            near = guard;
          // An open centre can expose a wing just behind the origin.
          // If the forearm reaches behind it too, keep the shoulder
          // clear of the central mass throughout the step.
          else if (
            contact <= 0 &&
            !depth &&
            guard.surface > (outer?.surface ?? -Infinity) &&
            fist.z + guard.surface > front + (guard.arm < 0 ? torsoClearance : 0)
          )
            outer = guard;
        }
        let best = near ?? outer ?? planted;
        // A low projection can block the centre while leaving the leading
        // knee (33 cm forward) and the fist clear on the striking side.
        if (checkStep && !best && contact <= 0) {
          for (const guard of projections) {
            if (
              guard.step > 0 &&
              guard.surface > (best?.surface ?? 0) &&
              guard.arm < guard.surface + wristClearance + punchInset &&
              fist.z + guard.surface > guard.torso + 0.33 &&
              fist.z + guard.surface > front + 0.1
            )
              best = guard;
          }
        }
        if (best) {
          lateral = best.step;
          front = best.torso;
          contact = best.surface;
          depth = contact + punchInset;
        }
      }
    }
    const centre = Math.min(leftFront, rightFront);
    if (
      thinTarget &&
      lateral === undefined &&
      contact > 0 &&
      fist.z + contact >= centre + torsoClearance
    )
      front = centre;
    // A lateral step always has a measured surface, even at signed depth zero.
    const reached = contact > 0 || lateral !== undefined;
    // A low crest can graze the rounded fist probe without meeting a knuckle.
    // Recoil immediately and blend the poses only for a clear knuckle strike.
    let recoil: PunchRecoil | undefined;
    if (thinTarget && (reached || depth > 0))
      recoil =
        reached && fist.z + contact - punchInset >= front + torsoClearance
          ? "blended"
          : "direct";
    const reach = motion.humanBody ? contact : depth;
    // The reduced female glove shares its back edge with the wrist.
    // Stop the jab at the knuckles before this edge enters a sloping guard.
    const wristMargin =
      source?.humanBody === "female" && source.currentDetail?.() === "distant"
        ? 0.0036
        : 0;
    const inset = motion.humanBody
      ? 0
      : jab && contact > 0
        ? punchInset + Math.min(0.012, Math.max(0.008, contact * 0.02)) - wristMargin
        : punchInset;
    return {
      distance: reach > 0 || lateral !== undefined ? fist.z + reach - inset : 0,
      lateral,
      front,
      // Preserve the measured hand placement when a knuckle found the guard.
      stance: reached ? 0 : stance,
      contact,
      recoil,
      seconds: impact,
    };
  } finally {
    motion.render("combat", seconds, true);
    updateCombatMatrices(model);
  }
};

// Every occupied hex of a large opponent refers to the same body. Aim at
// the nearest surface at striking height, even when the selected hex is empty.
// The target pose is sampled once per melee cue, never during the lunge.
const largeTargetDirection = (attacker: Fighter, target: Fighter, scale: number) => {
  const model = target.visual?.motion?.root;
  if (!model) return;
  updateCombatMatrices(model);
  // Sample in battlefield coordinates even if the facing for this frame
  // has not yet been applied to the target's scene node.
  const toField = new Matrix4()
    .makeRotationY(target.yaw)
    .scale(target.art.scale)
    .setPosition(target.root.position)
    .multiply(new Matrix4().copy(model.matrixWorld).invert());
  const transform = new Matrix4(),
    point = new Vector3(),
    direction = new Vector3();
  let nearest = Infinity;
  model.traverseVisible((mesh) => {
    if (!(mesh instanceof Mesh)) return;
    transform.multiplyMatrices(toField, mesh.matrixWorld);
    const count = mesh.geometry.getAttribute("position").count;
    for (let i = 0; i < count; i++) {
      mesh
        .getVertexPosition(i, point)
        .applyMatrix4(transform)
        .sub(attacker.root.position);
      // Prefer the attacker's hand-height band over a closer toe or horn.
      const vertical = Math.max(0, scale - point.y, point.y - 1.6 * scale);
      const score = point.x ** 2 + point.z ** 2 + 100 * vertical ** 2;
      if (score < nearest) {
        nearest = score;
        direction.set(point.x, 0, point.z);
      }
    }
  });
  return Number.isFinite(nearest) ? direction : undefined;
};

const initialYaw = (user: ReturnedUserState) =>
  user.direction === "left" ? -Math.PI / 2 : Math.PI / 2;

// A descending stroke is planned against one isolated creature.
const downwardCut = (plan: FighterPlan | undefined) => {
  if (!plan?.downward) return;
  const target = plan.bladeTargets?.values().next().value;
  return typeof target === "object" ? target : undefined;
};

const gripMode = (cut: ReturnType<typeof downwardCut>) => {
  const grip = cut?.lowGrip;
  if (typeof grip === "object") {
    if ("inward" in grip) return grip.inward ? "inward-hook" : true;
    if ("steep" in grip) return grip.steep ? "steep-hook" : true;
    return grip.reverseOffhand ? "reverse-offhand" : true;
  }
  return grip;
};

// Opponents and contact distances may change without replacing the equipped motion.
const sameLiveGrip = (a?: FighterPlan, b?: FighterPlan) => {
  if (!a || !b) return a === b;
  const first = downwardCut(a);
  const second = downwardCut(b);
  return (
    !!a.kick === !!b.kick &&
    a.downward === b.downward &&
    first?.lashDip === second?.lashDip &&
    gripMode(first) === gripMode(second) &&
    a.cues.size === b.cues.size &&
    [...a.cues].every((cue) => b.cues.has(cue))
  );
};

/** Own independently posed fighters, movement/cue clocks and one shared resource/defeated-marker batch. */
export const createWorldCombatActors = (options: {
  sources?: CharacterModelSources;
  fittedFighters?: ReplayFighters | "live";
  grid: Grid<TerrainHex>;
  positions?: ReadonlyMap<TerrainHex, { x: number; z: number }>;
  camera?: Camera;
  modelCeiling?: () => CharacterModelDetail;
  pixelsPerMetre?: () => number;
  modelPixelRatio?: () => number;
  signal: AbortSignal;
  invalidate: () => void;
  onStep: (sound: TravelSound) => void;
  /** Optional media errors retain usable actors/targets and contribute to missingAssets. */
  onError: (error: unknown) => void;
}) => {
  options.signal.throwIfAborted();
  let fittedFighters = options.fittedFighters;
  let liveSheaths =
    fittedFighters === "live"
      ? { left: new Set<string>(), right: new Set<string>(), recheck: false }
      : undefined;
  const container = new Group(),
    records = new Map<string, Fighter>(),
    heldBlade = (id: string) => !!records.get(id)?.fitted?.bladeTargets,
    meleeMeasurements = new Map<string, { bounds: Box3; depths: Float32Array }>(),
    heldForms = new Set<string>(),
    pending = new Set<Promise<void>>(),
    paths = new PathCalculator(options.grid),
    maxima = createCombatMaxPoolCache(),
    meters = createWorldCombatMeters(),
    // Render above the translucent tile fills and below the team markers.
    contacts = createGroundContacts(container, 11),
    summons = createCombatSummons(container, (id) => !!records.get(id)?.visual),
    stepPoint = new Vector3(),
    screenUp = new Vector3(),
    groundUp = new Vector3(),
    groundPoint = new Vector3(),
    toCreature = new Vector3(),
    groundRotation = new Quaternion(),
    proxyGeometry = new BoxGeometry(0.75, 2, 0.75),
    proxyMaterial = new MeshBasicMaterial({ visible: false }),
    ringGeometry = new RingGeometry(0.38, 0.42, 32),
    distantRingGeometry = new RingGeometry(0.34, 0.42, 32),
    allyRing = new RingGeometry(0.34, 0.49, 24),
    enemyDiamond = new RingGeometry(0.37, 0.62, 4);
  container.add(meters.container);
  let snapshot: CombatActorSnapshot | undefined,
    disposed = false,
    animatedAt = 0,
    lastPixelsPerMetre = Infinity,
    uprightScale = 1,
    animating = false,
    expiry = Infinity,
    calculatedAt = 0;
  let graveLease: ReturnType<typeof acquireModelMedia> | undefined,
    graveSource: Awaited<ReturnType<typeof acquireModelMedia>["resource"]> | undefined,
    graves: ReturnType<typeof instanceWorldModel> | undefined,
    graveKey = "",
    graveRetry = 0,
    graveFailed = false;
  const track = (promise: Promise<void>, signal?: AbortSignal) => {
    // Shared media can finish decoding after an actor is reselected.
    // Readiness only waits for current combatants.
    if (signal) {
      const cancelled = new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      );
      promise = Promise.race([promise, cancelled]);
    }
    pending.add(promise);
    void promise.then(
      () => pending.delete(promise),
      () => pending.delete(promise),
    );
    return promise;
  };
  const point = (tile: TerrainHex) => {
    const at = options.positions?.get(tile) ?? worldGroundPoint(tile, tile.width);
    return new Vector3(at.x, worldGroundHeight(tile), at.z);
  };
  const release = (record: Fighter) => {
    if (record.arrival) heldForms.delete(record.arrival.fromId);
    record.retry?.cancel();
    record.occlusion?.dispose();
    record.root.visible = false;
    clearStar(record);
    record.pending?.controller.abort();
    record.visual?.controller.abort();
    record.ring.material.dispose();
    record.root.removeFromParent();
    meters.remove(record.user.userId);
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const record of records.values()) release(record);
    records.clear();
    meleeMeasurements.clear();
    graves?.dispose();
    graveLease?.release(options.signal);
    contacts.dispose();
    meters.dispose();
    summons.dispose();
    proxyGeometry.dispose();
    proxyMaterial.dispose();
    ringGeometry.dispose();
    distantRingGeometry.dispose();
    allyRing.dispose();
    enemyDiamond.dispose();
    container.removeFromParent();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  const loadGrave = () => {
    if (graveLease || disposed || performance.now() < graveRetry) return;
    const lease = acquireModelMedia(markers.defeated);
    graveLease = lease;
    track(
      lease.resource
        .then((source) => {
          if (!disposed) {
            graveSource = source;
            graveFailed = false;
            options.invalidate();
          }
        })
        .catch((error: unknown) => {
          if (disposed) return;
          lease.release();
          graveLease = undefined;
          graveFailed = true;
          graveRetry = performance.now() + 30000;
          options.onError(error);
        }),
    );
  };
  const projectedBodyHeight = (record: Fighter, pixelsPerMetre: number) =>
    1.8 *
    CHARACTER_SCALE *
    combatFootprintScale(record.user) *
    (record.upright ? uprightScale : 1) *
    pixelsPerMetre *
    (options.modelPixelRatio?.() ?? 1);
  const projectedDetail = (record: Fighter, height: number) =>
    characterModelDetail(
      height,
      record.pending?.detail ?? record.detail,
      options.modelCeiling?.(),
    );
  const departedGuard = (id: string, squad = false) =>
    (fittedFighters === "live" ? squad : fittedFighters?.has(id)) &&
    !snapshot?.battle.usersState.some((user) => user.userId === id && !user.leftBattle);

  // A replay can start loading the attacker before its targets. Wait for
  // each current guard, including a replacement requested during zoom.
  const guardsReady = async (
    attacker: string,
    targets: NonNullable<FighterPlan["bladeTargets"]>,
    signal: AbortSignal,
  ) => {
    for (const [id, distance] of targets) {
      // A seek or departure can remove a pending guard. Resolve its current
      // record on every retry, even if a new fighter now has the same ID.
      while (!signal.aborted) {
        const guard = records.get(id);
        const squad = records.get(attacker)?.fitted?.squad;
        if (
          fittedFighters === "live" &&
          (!guard || guard.user.leftBattle || !stillInBattle(guard.user))
        )
          break;
        if (!guard && departedGuard(id, squad)) break;
        if (!guard) return false;
        const drawn = guard.fitted?.bladeTargets;
        if (
          drawn &&
          (((targets.size !== 1 || drawn.size !== 1) &&
            !(guard.fitted?.squad && squad)) ||
            distance !== "fitted" ||
            drawn.get(attacker) !== "fitted")
        )
          return false;
        const pending = guard.pending;
        if (pending?.ready) {
          if (!drawn) {
            await pending.ready;
            continue;
          }
          // Reciprocal grips cannot wait for one another's entire request.
          const model = await Promise.race([pending.grip, pending.ready]);
          if (records.get(id) !== guard || guard.pending !== pending) continue;
          if (!model?.humanBody || !model.guardDistance || !model.bladeDistance)
            return false;
          break;
        }
        const motion = guard.visual?.motion;
        if (
          !motion ||
          (typeof distance === "object"
            ? !!motion.humanBody || !motion.readyFor("combat")
            : !motion.humanBody) ||
          (drawn && !motion.bladeDistance) ||
          (distance === "fitted") !== !!motion.guardDistance
        )
          return false;
        break;
      }
    }
    return !signal.aborted;
  };
  // Two players can depend on one another's sheaths. Start both fits in
  // parallel and propagate a rejected fit instead of waiting on each other.
  function reconcileSheaths() {
    let changed: boolean;
    do {
      changed = false;
      for (const record of records.values()) {
        if (!record.fitted || record.user.leftBattle) continue;
        const guards =
          record.fitted.sheathedGuards ?? liveSheaths?.[record.user.direction];
        if (!guards?.size) continue;
        for (const id of guards) {
          const guard = records.get(id);
          // Seeking before an arrival or past a departure removes the actor.
          if (!guard && departedGuard(id, record.fitted.squad)) continue;
          if (record.fitted.squad && guard?.user.leftBattle) continue;
          if (guard?.fitted && (guard.pending || guard.visual?.motion?.guardDistance))
            continue;
          record.fitted = undefined;
          record.starSpent = false;
          record.signature = canonicalJson(
            resolveWorldActorAppearance(record.user) ??
              record.user.avatar ??
              IMG_AVATAR_DEFAULT,
          );
          load(record);
          changed = true;
          break;
        }
      }
    } while (changed);
  }
  const load = (
    record: Fighter,
    height = projectedBodyHeight(
      record,
      options.pixelsPerMetre?.() ?? lastPixelsPerMetre,
    ),
    detail = projectedDetail(record, height),
  ) => {
    record.retry?.cancel();
    record.retry = undefined;
    record.pending?.controller.abort();
    const controller = new AbortController();
    const user = record.user,
      appearance = resolveWorldActorAppearance(user);
    const request: NonNullable<Fighter["pending"]> = {
      controller,
      detail: appearance ? detail : undefined,
    };
    record.pending = request;
    request.ready = track(
      (async () => {
        let visual: Fighter["visual"];
        let targetKey: string | undefined;
        const portrait = user.avatar || IMG_AVATAR_DEFAULT;
        if (appearance) {
          try {
            const setup = {
              detail,
              height,
              signal: controller.signal,
              invalidate: options.invalidate,
              onError: options.onError,
            };
            let motion: NonNullable<Fighter["visual"]>["motion"];
            let revisions: string | undefined;
            let paddedFist = false;
            const cues = record.fitted?.cues;
            if (cues && !user.isMasked) {
              const previous = record.visual?.motion?.rig;
              const cut = downwardCut(record.fitted);
              const fitted = loadFittedCombatMotion({
                ...setup,
                appearance:
                  record.fitted?.drawnAppearance ??
                  record.fitted?.star?.appearance ??
                  appearance,
                sources: options.sources,
                armedGuard: record.fitted?.armedGuard,
                lowStrike: !!record.fitted?.kick,
                downward: record.fitted?.downward,
                lashDip: cut?.lashDip,
                lowGrip: gripMode(cut),
                reuse: previous && {
                  ...previous,
                  unbind: (grip) => {
                    record.pose = createTravelPose(previous.root, grip);
                    previous.unbind();
                  },
                },
                cues,
              });
              if (record.fitted?.bladeTargets) request.grip = fitted;
              motion = await fitted;
            }
            const targets = record.fitted?.bladeTargets;
            if (
              motion &&
              targets &&
              !(await guardsReady(user.userId, targets, controller.signal))
            ) {
              motion.dispose();
              motion = undefined;
            }
            if (!motion) {
              if (controller.signal.aborted) return;
              // Only the fitted rig can hide a spent star without rebuilding.
              // A seek may have changed the belt while the fit was being checked.
              const current = resolveWorldActorAppearance(record.user) ?? appearance;
              if (record.fitted) {
                record.fitted = undefined;
                reconcileSheaths();
              }
              record.starSpent = false;
              record.signature = canonicalJson(current);
              paddedFist =
                current.body === "female" &&
                current.layers.some(
                  ({ profile }) =>
                    profile === "fingerless-gloves" ||
                    profile === "gloves" ||
                    profile === "armarmour",
                );
              const read = options.sources;
              motion = await createCharacterModelMotion({
                ...setup,
                sources:
                  read &&
                  (async () => {
                    const directory = await read();
                    // A later summon can use a revised body or held piece under the same name.
                    revisions ??= [
                      "body",
                      ...current.layers.map((layer) => layer.profile),
                    ]
                      .map((id) => directory[id]?.sha256 ?? "")
                      .join("/");
                    return directory;
                  }),
                appearance: current,
                animation: "combat",
                travel: true,
              });
            }
            if (controller.signal.aborted) {
              motion.dispose();
              return;
            }
            visual = { controller, motion, paddedFist };
            const posed = motion.render("combat", 0);
            // Only the opening pose is shared. In-flight contacts sample each target independently.
            if (posed && motion.meleeReach && (!options.sources || revisions))
              targetKey = `${detail}/${revisions ?? ""}/${record.signature}`;
            // Small shared clips warm behind the complete fighter rather than delaying readiness.
            for (const animation of ["walk", "hurt", "die"] as const)
              void motion.prepare(animation);
            if (record.cue) void motion.prepare(record.cue.animation);
          } catch (error) {
            if (controller.signal.aborted) return;
            request.detail = undefined;
            visual?.motion?.dispose();
            visual = undefined;
            options.onError(error);
          }
        }
        // A portrait is permanent for an unmapped actor, temporary for a failed model.
        // Leave an existing substitute on screen until its replacement has loaded.
        if (!visual && !(appearance && record.visual?.portrait === portrait)) {
          try {
            // Companion portraits have a transparent margin beneath their paws.
            // Anchor that margin to the tile and leave the master visible beside them.
            const fallback = await loadWorldBillboard(
              portrait,
              user.petId ? 1.45 : 2.4,
              controller.signal,
            );
            if (user.petId) fallback.sprite.center.y = 0.1;
            visual = { controller, fallback, portrait };
          } catch (error) {
            if (!controller.signal.aborted) options.onError(error);
          }
        }
        if (
          disposed ||
          controller.signal.aborted ||
          records.get(user.userId) !== record
        ) {
          controller.abort();
          visual?.motion?.dispose();
          visual?.fallback?.dispose();
          return;
        }
        record.pending = undefined;
        if (record.fitted && !visual?.motion?.guardDistance) {
          record.fitted = undefined;
          reconcileSheaths();
        }
        record.missing = appearance ? !visual?.motion : !visual;
        if (!visual) controller.abort();
        if (record.missing) record.retry = scheduleActorRetry(options.invalidate);
        if (visual) {
          clearStar(record);
          record.visual?.controller.abort();
          record.visual = visual;
          record.detail = request.detail;
          record.detailHeight = height;
          const art = visual.motion?.root ?? visual.fallback?.sprite;
          // A grip change reuses the standing bounds. The mounted rig already
          // includes the tile transform and the current attack pose.
          if (art && art.parent !== record.art) {
            const measured = targetKey ? meleeMeasurements.get(targetKey) : undefined;
            const bounds = measured?.bounds ?? new Box3();
            if (measured) {
              art.updateMatrixWorld(true);
              record.meleeDepths = measured.depths.slice();
            } else if (visual.motion?.meleeReach) {
              record.meleeDepths = measureMeleeTarget(art, bounds);
              if (targetKey)
                meleeMeasurements.set(targetKey, {
                  bounds,
                  depths: record.meleeDepths.slice(),
                });
            } else {
              record.meleeDepths = undefined;
              updateCombatMatrices(art);
              bounds.setFromObject(art);
            }
            record.modelHeight = bounds.isEmpty() ? 2 : Math.max(1.7, bounds.max.y);
            record.modelRadius = bounds.isEmpty()
              ? 0
              : Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z) / 2;
            record.art.add(art);
          }
        }
        options.invalidate();
      })(),
      controller.signal,
    );
  };
  const updateMeters = (record: Fighter) => {
    if (!snapshot) return;
    const user = record.user,
      pools = maxima(user, snapshot.battle, snapshot.battle.usersEffects),
      threat = snapshot.aggro?.get(user.userId);
    meters.set(user.userId, {
      health: getEffectiveCurPool(user, "Health") / pools.health,
      stamina:
        pools.stamina === undefined
          ? undefined
          : getEffectiveCurPool(user, "Stamina") / pools.stamina,
      chakra:
        pools.chakra === undefined
          ? undefined
          : getEffectiveCurPool(user, "Chakra") / pools.chakra,
      threat: threat?.ratio,
      highest: threat?.isHighest,
    });
  };
  const sync = (next: CombatActorSnapshot, seek = false) => {
    if (disposed) return;
    // Match the first model request to the fitted board before any pose is drawn.
    if (options.camera)
      uprightScale = projectedHumanScale(
        Math.abs(options.camera.matrixWorld.elements[5]),
      );
    if (seek) heldForms.clear();
    const previous = snapshot?.battle;
    const continuing =
      !seek &&
      previous &&
      previous.id === next.battle.id &&
      previous.version <= next.battle.version;
    if (!continuing) {
      summons.clear();
      if (liveSheaths) liveSheaths.recheck = false;
    }
    snapshot = next;
    // A replay seek never needs the departing form. During playback the scene
    // registers the handoff after sync, so keep its existing rig until update.
    const sources = next.battle.usersState.filter(
      (user) =>
        !user.hidden && (!user.leftBattle || (!seek && records.has(user.userId))),
    );
    // A seek can land on a killing blow or the last throw. The final
    // snapshot alone cannot identify the living guard or spent projectile.
    const replan =
      seek &&
      !!liveSheaths &&
      (next.recordedVersion !== undefined || !!next.completedFighters);
    if (replan && next.completedFighters) {
      fittedFighters = next.completedFighters;
      liveSheaths = undefined;
    }
    // The displayed frame can be far from the seek destination. Only the
    // contiguous recorded history proves a draw or the last spent projectile.
    const recordedUsers = (steps: number) => {
      const prior = next.recordedPrevious?.(steps);
      if (prior?.id === next.battle.id && prior.version + steps === next.battle.version)
        return prior.usersState;
    };
    const before = replan && liveSheaths ? recordedUsers(1) : undefined;
    liveSheaths?.left.clear();
    liveSheaths?.right.clear();
    // Spending the last projectile hides it on the existing carrier. Measure
    // the opposing guard against those straps until the outfit changes.
    const group = liveSheaths ? liveGuardGroup(sources) : sources;
    const guards =
      liveSheaths && continuing
        ? group.map((user) => {
            const fighter = records.get(user.userId);
            const star = fighter?.fitted?.star;
            if (
              !fighter ||
              !star ||
              !user.spriteAppearance ||
              user.spriteAppearance.layers.some((item) => item.slot === "THROWN") ||
              !keepsStarLoadout(user, true, fighter.starSpent, fighter.lastCue, star) ||
              canonicalJson(user.spriteAppearance) !== star.spent
            )
              return user;
            return { ...user, spriteAppearance: star.appearance };
          })
        : group;
    const isDrawn = replan ? undefined : heldBlade;
    const liveGuards = liveSheaths && {
      left: supportsLiveGuards(guards, "left", liveSheaths.left, isDrawn),
      right: supportsLiveGuards(guards, "right", liveSheaths.right, isDrawn),
    };
    const wanted = new Set(sources.map((user) => user.userId));
    for (const [id, record] of records)
      if (!wanted.has(id)) {
        summons.cancel(id);
        if (
          continuing &&
          record.user.isSummon &&
          !next.battle.usersState.some((user) => user.userId === id)
        ) {
          if (liveSheaths) liveSheaths.recheck = true;
          if (record.visual)
            summons.cue(record.user, record.root.position, previous, next.battle, true);
        }
        release(record);
        records.delete(id);
      }
    // A summon may stop participating before it leaves. Recheck the
    // pair when their exchange resumes, never midway through a strike.
    if (
      liveSheaths &&
      group !== sources &&
      continuing &&
      liveGuardGroup(previous.usersState).length > 2
    )
      liveSheaths.recheck = true;
    const regroup =
      liveSheaths?.recheck && !sources.some((user) => records.get(user.userId)?.cue);
    if (regroup && liveSheaths) liveSheaths.recheck = false;
    let departures: Map<TerrainHex, Fighter> | undefined;
    for (const source of sources) {
      const user =
          source.userId === next.viewer?.userId
            ? { ...source, ...next.viewer }
            : source,
        tile = options.grid.getHex({ col: user.longitude, row: user.latitude });
      if (!tile) continue;
      const hasLiveGuards = liveGuards?.[user.direction];
      let record = records.get(user.userId);
      const previousGrip = record?.fitted;
      const entering = !record || replan;
      if (!record) {
        if (!seek && !stillInBattle(user)) continue;
        const root = new Group(),
          art = new Group(),
          head = new Vector3(),
          proxy = new Mesh(proxyGeometry, proxyMaterial),
          ring = new Mesh(
            ringGeometry,
            new MeshBasicMaterial({
              color: 0xf0c56b,
              transparent: true,
              depthWrite: false,
            }),
          );
        root.name = user.userId;
        root.userData.actorId = user.userId;
        root.position.copy(point(tile));
        proxy.visible = false;
        art.scale.setScalar(CHARACTER_SCALE);
        ring.scale.setScalar(CHARACTER_SCALE);
        ring.rotation.x = -Math.PI / 2;
        // Draw above translucent targeting fills, with depth testing against feet and scenery.
        ring.renderOrder = 12;
        ring.position.y = 0.055;
        root.add(proxy, ring, art);
        container.add(root);
        record = {
          root,
          art,
          proxy,
          ring,
          user,
          tile,
          target: tile,
          head,
          hud: { id: user.userId, head, visible: true, show: false },
          modelHeight: 2,
          modelRadius: 0,
          phase: alea(user.userId)() * 2,
          pose: createTravelPose(),
          turn: createTravelTurn(),
          yaw: initialYaw(user),
          signature: "",
          missing: false,
          deathAt: seek && !stillInBattle(user) ? -Infinity : undefined,
        };
        records.set(user.userId, record);
        if (
          continuing &&
          user.isSummon &&
          !previous.usersState.some((before) => before.userId === user.userId)
        )
          summons.cue(user, root.position, previous, next.battle, false);
      }
      const recover =
        regroup &&
        !entering &&
        !previousGrip &&
        stillInBattle(user) &&
        !user.leftBattle;
      if (entering || recover) {
        const priorUsers = recover && continuing ? previous.usersState : before;
        const prior =
          priorUsers && user.spriteAction
            ? priorUsers.find((old) => old.userId === user.userId)
            : undefined;
        const fresh = prior && prior.spriteAction?.id !== user.spriteAction?.id;
        record.fitted =
          fittedFighters === "live"
            ? hasLiveGuards
              ? liveFighterActions(user, group, fresh ? priorUsers : undefined)
              : (liveKickPlan(user, sources) ?? liveCreatureBladePlan(user, sources))
            : fittedFighters?.get(user.userId);
        if (
          before &&
          hasLiveGuards &&
          group !== sources &&
          user.spriteAction?.animation === "spellcast"
        )
          record.fitted = bladeBeforeCast(user, group, recordedUsers) ?? record.fitted;
        // A cast or throw can consume the last projectile in its own snapshot.
        // Match the exact remaining kit before reusing its empty carrier.
        if (
          entering &&
          fresh &&
          (user.spriteAction?.animation === "throw" ||
            user.spriteAction?.animation === "spellcast") &&
          !record.fitted &&
          hasLiveGuards
        ) {
          const loaded = liveFighterActions(prior, before);
          if (
            loaded?.star &&
            keepsStarLoadout(user, true, false, prior.spriteAction?.id, loaded.star) &&
            canonicalJson(user.spriteAppearance) === loaded.star.spent
          )
            record.fitted = loaded;
        }
        if (entering) {
          record.lastCue = user.spriteAction?.id;
          record.starSpent = false;
        }
      }
      record.user = user;
      // Metadata can arrive after the throwing arm has recovered. Keep the
      // sampled hand position only while this actor's flight is presented.
      if (
        record.release &&
        (seek ||
          user.leftBattle ||
          !next.battle.groundEffects.some(
            (effect) =>
              effect.projectileOnly &&
              effect.creatorId === user.userId &&
              effect.id === record.release?.effectId,
          ))
      )
        record.release = undefined;
      if (user.isSummon && (user.leftBattle || !stillInBattle(user)))
        summons.cancel(user.userId);
      if (user.leftBattle) {
        // Hover can run between snapshot reconciliation and pose sampling.
        record.proxy.visible = false;
        continue;
      }
      const scale = CHARACTER_SCALE * combatFootprintScale(user);
      record.art.scale.setScalar(scale);
      record.ring.scale.setScalar(scale);
      if (seek) {
        record.arrival = undefined;
        record.snapPose = true;
      }
      const appearance = resolveWorldActorAppearance(user),
        current = canonicalJson(appearance ?? user.avatar ?? IMG_AVATAR_DEFAULT);
      record.steps = footfallsFor(
        appearance?.layers.find((layer) => layer.slot === "body")?.profile,
      );
      const star = record.fitted?.star;
      const spent = !!star && current === star.spent;
      const signature = spent ? canonicalJson(star.appearance) : current;
      const active = record.fitted;
      const sameOutfit = entering || recover || signature === record.signature;
      let changedGrip = false;
      if (active && sameOutfit) {
        const replay = fittedFighters !== "live" && fittedFighters?.get(user.userId);
        const change = replay
          ? replayGrip(replay, user, next.battle.version)
          : fittedFighters === "live" && user.spriteAction?.id !== record.lastCue
            ? liveGripChange(
                user,
                active,
                group,
                continuing ? previous.usersState : undefined,
                isDrawn,
              )
            : undefined;
        if (change && change !== active) {
          record.fitted = change;
          changedGrip = true;
        }
      }
      if (replan || recover) changedGrip = !sameLiveGrip(previousGrip, record.fitted);
      // A new outfit or an unsupported opponent invalidates both grips.
      const fitted = record.fitted;
      if (fitted && fittedFighters === "live") {
        record.fitted =
          (hasLiveGuards || fitted.bladeTargets || fitted.kick) &&
          keepsStarLoadout(user, spent, record.starSpent, record.lastCue, star) &&
          sameOutfit
            ? nextLiveFighter(
                user,
                fitted,
                group,
                record.lastCue,
                continuing ? previous.usersState : undefined,
                isDrawn,
              )
            : undefined;
      }
      const leaveFittedRig = !!fitted && !record.fitted;
      record.starSpent = spent && !leaveFittedRig;
      if (signature !== record.signature || leaveFittedRig || changedGrip) {
        record.signature = leaveFittedRig ? current : signature;
        record.upright = !!appearance && hasFittedBody(appearance);
        load(record);
      }
      if (user.spriteAction && user.spriteAction.id !== record.lastCue) {
        record.lastCue = user.spriteAction.id;
        // A move belongs to the path clock. Replaying it as a timed action
        // would start a second stride after the actor reaches the destination.
        clearStar(record);
        record.cue = strikeCue(user);
        record.timing = undefined;
        record.release = undefined;
        record.approach = undefined;
        if (record.cue && record.visual?.motion)
          void record.visual.motion.prepare(record.cue.animation);
      }
      if (record.target !== tile) {
        record.target = tile;
        const path = paths.getShortestPath(record.tile, tile) ?? [],
          tiles = path[0] === record.tile ? path.slice(1) : path;
        record.walk = makeWalk(
          record.root.position,
          tiles.length ? tiles : [tile],
          point,
          scale,
          record.visual?.motion?.strideLengths,
          record.walk?.cycles,
        );
        // Swaps exchange occupied tiles on impact. Let the strike recover,
        // then pass on opposite sides of the shared edge.
        if (
          record.walk.tiles.length === 1 &&
          options.grid.distance(record.tile, tile) === 1
        ) {
          departures ??= new Map();
          const other = departures.get(tile);
          if (other?.walk && other.target === record.tile) {
            const timing =
              record.timing?.contactAt !== undefined ? record.timing : other.timing;
            const until =
              timing?.contactAt === undefined
                ? 0
                : timing.startedAt + timing.durationMs;
            record.walk.exchangeAfter = other.walk.exchangeAfter = until;
            record.walk.partnerId = other.user.userId;
            other.walk.partnerId = user.userId;
          } else departures.set(record.tile, record);
        }
      }
      // A defeated fighter and any released gear keep their impact heading
      // when another opponent moves closer during the fall.
      const standing = stillInBattle(user);
      const opponent = standing && getFacingOpponent(user, next.battle.usersState),
        opponentTile =
          opponent &&
          options.grid.getHex({ col: opponent.longitude, row: opponent.latitude });
      if (opponentTile && !record.walk && !record.cue) {
        const to = point(opponentTile).sub(record.root.position);
        if (to.lengthSq() > 1e-8) record.yaw = Math.atan2(to.x, to.z);
      }
      if (!standing && user.isOriginal && !user.risesAgain) loadGrave();
      updateMeters(record);
    }
    reconcileSheaths();
    // Resolve the attack after all destinations are known. A closer bystander
    // must not turn a defender away from the fist during the landing update.
    if (!seek) faceIncomingMelee(records);
    expiry = Infinity;
    calculatedAt = Date.now();
    for (const effect of next.battle.usersEffects ?? [])
      if (effect.timedBuffExpiresAt && effect.timedBuffExpiresAt > calculatedAt)
        expiry = Math.min(expiry, effect.timedBuffExpiresAt);
  };
  return {
    container,
    records,
    sync,
    dispose,
    ready: async () => {
      while (pending.size) await Promise.all([...pending]);
    },
    get missingAssets() {
      return (
        [...records.values()].filter(
          (record) => record.missing || record.visual?.motion?.hasMissingAnimations(),
        ).length + Number(graveFailed)
      );
    },
    proxies: () =>
      [...records.values()]
        .filter((record) => record.root.visible && record.proxy.visible)
        .map((record) => record.proxy),
    hit: (object: Object3D) => {
      for (let node: Object3D | null = object; node; node = node.parent) {
        const record = records.get(node.userData.actorId);
        if (record?.root.visible && record.proxy.visible)
          return { userId: record.user.userId, tile: record.target };
      }
      return null;
    },
    position: (id: string) => records.get(id)?.root.position,
    projectileOrigin: (id: string) => records.get(id)?.release?.position,
    /** Keep the preceding form standing until the replacement's rig and arrival motion are ready. */
    transform: (id: string, fromId: string) => {
      const record = records.get(id);
      if (!record) return;
      // If another wave supersedes a form before it ever appeared, transfer
      // its hold to the new arrival. The skipped rig can be released normally.
      const source = records.get(fromId);
      const pending = source?.arrival;
      const visibleId =
        pending && pending.startedAt === undefined ? pending.fromId : fromId;
      if (source && pending) source.arrival = undefined;
      heldForms.add(visibleId);
      record.arrival = { fromId: visibleId, waitingAt: animatedAt };
      record.retreat = undefined;
      record.cue = undefined;
      record.timing = undefined;
      record.release = undefined;
      record.approach = undefined;
      record.reaction = undefined;
      if (record.visual?.motion) void record.visual.motion.prepare("spellcast");
    },
    meterHeightPixels: meters.heightPixels,
    headPosition: (id: string) =>
      records.get(id)?.root.visible ? records.get(id)?.head.clone() : undefined,
    hitDirection: (id: string, attackerId?: string) => {
      const target = records.get(id),
        attacker = attackerId && records.get(attackerId);
      const direction =
        target && attacker
          ? target.root.position.clone().sub(attacker.root.position)
          : new Vector3();
      direction.y = 0;
      direction.normalize();
      return { x: direction.x, z: direction.z };
    },
    react: (
      id: string,
      direction: { x: number; z: number },
      severity: HitSeverity,
      now: number,
    ) => {
      const record = records.get(id);
      if (!record?.root.visible) return;
      record.reaction = { at: now, ...direction, severity };
      if (record.visual?.motion) void record.visual.motion.prepare("hurt");
    },
    /** Only the matching visible action can extend playback past the loading timeout. */
    cueTiming: (id: string, cueId: string) => {
      const record = records.get(id);
      if (!record?.root.visible || record.cue?.id !== cueId) return;
      const timing = record.timing;
      if (!timing?.impact) return;
      const { startedAt, durationMs, impact } = timing;
      return { startedAt, durationMs, impact };
    },
    contact: (id: string, cueId: string, now: number, allowEquipmentFlight = false) => {
      const record = records.get(id);
      if (!record?.root.visible || record.cue?.id !== cueId || !record.timing?.impact)
        return;
      record.timing.contactAt = now;
      const cue = record.cue;
      const motion = record.visual?.motion;
      if (
        allowEquipmentFlight &&
        cue.animation === "throw" &&
        motion?.setStarEquipped &&
        motion.humanBody &&
        !record.starSpent &&
        equippedProjectile(motion.root)
      ) {
        const tile = options.grid.getHex({ col: cue.longitude, row: cue.latitude });
        if (tile && tile !== record.tile) {
          const duration = projectileTravelMs(record.user, cue);
          const target = point(tile);
          target.y += CHARACTER_SCALE;
          record.timing.flight = { target, duration };
          holdDetail(record, now + duration);
          return { arrivalAt: now + duration };
        }
      }
      const pose = record.timing.defender;
      if (pose) {
        const target = records.get(pose.id);
        if (target)
          target.contactPose = { at: now, seconds: pose.seconds, recoil: pose.recoil };
      }
    },
    finishCue: (id: string, cueId: string) => {
      const record = records.get(id);
      if (!record || (record.cue && record.cue.id !== cueId)) return;
      // A stalled walk can skip the windup entirely. Do not start it when
      // the landed snapshot or a late clip reaches the scene.
      record.lastCue = cueId;
      // The replay director can hand over to the next action while this
      // fighter is still stepping back. Keep the whole step, including its turn.
      const timing = record.timing;
      if (timing?.contactAt !== undefined && record.approach) {
        const remaining = timing.startedAt + timing.durationMs - animatedAt;
        if (remaining > 0 && record.art.position.lengthSq() > 0.0001)
          record.retreat = {
            from: record.art.position.clone(),
            rotation: record.art.quaternion.clone(),
            at: animatedAt,
            duration: Math.min(180, remaining),
          };
      }
      finishStrike(record);
    },
    cue: (id: string, cueId: string, now: number) => {
      const record = records.get(id);
      if (!record?.root.visible || record.cue?.id !== cueId) return 1;
      // A settled portrait or failed load has no animation clock.
      if (!record.timing)
        return record.visual?.motion || (!record.visual && record.pending) ? 0 : 1;
      const { startedAt, durationMs } = record.timing;
      return durationMs ? Math.min(1, (now - startedAt) / durationMs) : 1;
    },
    /** Settle movement and transient clocks after recorded seeks without changing authoritative battle state. */
    snap: (settle = false) => {
      if (settle) {
        heldForms.clear();
        summons.clear();
        meters.settle();
      }
      for (const record of records.values()) {
        record.tile = record.target;
        record.walk = undefined;
        record.snapPose = true;
        record.holdDetailUntil = undefined;
        record.root.position.copy(point(record.target));
        if (settle) {
          record.arrival = undefined;
          settleAction(record);
          record.lastCue = record.user.spriteAction?.id;
          // A seek with no visible opponent must not inherit a later path's heading.
          record.yaw = initialYaw(record.user);
          record.art.position.set(0, 0, 0);
        }
        const opponent =
            snapshot && getFacingOpponent(record.user, snapshot.battle.usersState),
          tile =
            opponent &&
            options.grid.getHex({ col: opponent.longitude, row: opponent.latitude });
        if (tile) {
          const to = point(tile).sub(record.root.position);
          if (to.lengthSq() > 1e-8) record.yaw = Math.atan2(to.x, to.z);
        }
      }
    },
    isAnimating: () => animating,
    /** Sample movement, attacks, falls and resources on the combat presentation clock. */
    update: (
      frame: GameFrame & { instant?: boolean },
      selectedId: string,
      hoveredId: string | undefined,
      camera: Camera,
      pixelsPerMetre: number,
    ) => {
      if (disposed || !snapshot) return false;
      animatedAt = frame.now;
      lastPixelsPerMetre = pixelsPerMetre;
      if (frame.reducedMotion || frame.instant) summons.clear();
      animating = summons.render(
        camera,
        frame.now,
        options.modelCeiling?.() === "distant",
      );
      let moving = false;
      const clock = Date.now();
      if (clock >= expiry || clock < calculatedAt) {
        for (const record of records.values()) updateMeters(record);
        expiry = Infinity;
        calculatedAt = clock;
        for (const effect of snapshot.battle.usersEffects ?? [])
          if (effect.timedBuffExpiresAt && effect.timedBuffExpiresAt > clock)
            expiry = Math.min(expiry, effect.timedBuffExpiresAt);
      }
      camera.updateWorldMatrix(true, false);
      screenUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
      uprightScale = projectedHumanScale(Math.abs(screenUp.y));
      // Use the inner half of the span for the head and shoulders so extended
      // arms and weapons do not push the bars far above the fighter.
      const viewDepth = Math.hypot(screenUp.x, screenUp.z) / 2,
        clearance = Math.max(0.25, 4 / Math.max(0.001, pixelsPerMetre));
      // Resolve teams from a visible participant only. Replays without a
      // viewpoint and duels need no extra markers.
      const viewpoint = records.size > 2 ? records.get(selectedId)?.user : undefined;
      const hud: CombatMeterFighter[] = [],
        fallen: Fighter[] = [];
      // Resolve replacements before visibility so source/arrival iteration order cannot produce an empty frame.
      for (const record of records.values()) {
        // A follow-up strike can read the defender before its own update.
        // Expire hurt poses for everyone before measuring any new attack.
        const hit = record.reaction;
        if (
          hit &&
          frame.now - hit.at >=
            Math.max(
              REACTIONS[hit.severity].ms,
              combatDuration(
                "hurt",
                (record.visual?.motion?.duration("hurt") ?? 0) * 1000,
              ),
            )
        )
          record.reaction = undefined;
        const arrival = record.arrival;
        if (!arrival) continue;
        // Keep the source visible while loading, even if the arrival pose is skipped.
        if (frame.reducedMotion) arrival.skipped = true;
        // A slow handoff can outlast the transformation banner. Let the next
        // action own the pose as soon as the replacement is visible.
        if (
          (record.visual || record.missing) &&
          (arrival.skipped ||
            record.cue ||
            record.walk ||
            record.reaction ||
            !stillInBattle(record.user))
        ) {
          heldForms.delete(arrival.fromId);
          record.arrival = undefined;
          continue;
        }
        if (arrival.startedAt !== undefined) continue;
        const ready =
          record.visual &&
          (!record.visual.motion || record.visual.motion.readyFor("spellcast"));
        if (
          ready ||
          record.missing ||
          (record.visual && frame.now - arrival.waitingAt >= 2000)
        ) {
          arrival.startedAt = frame.now;
          heldForms.delete(arrival.fromId);
        } else if (record.visual?.motion)
          void record.visual.motion.prepare("spellcast");
      }
      contacts.begin(records.size);
      let changedDetail = false;
      let creature: Fighter | undefined;
      for (const record of records.values()) {
        const { user, root, art, visual } = record,
          attackLook = record.fitted?.drawnAppearance ?? user.spriteAppearance,
          scale = CHARACTER_SCALE * combatFootprintScale(user),
          alive = stillInBattle(user),
          held = heldForms.has(user.userId),
          standing = held || alive || (user.isOriginal && user.risesAgain);
        if (user.leftBattle && !held) {
          release(record);
          records.delete(user.userId);
          continue;
        }
        root.visible = !user.hidden;
        if (record.starFlight) {
          if (
            frame.instant ||
            frame.reducedMotion ||
            user.hidden ||
            !record.starFlight.update(frame.now)
          )
            clearStar(record);
          else animating = true;
        }
        const height = projectedBodyHeight(record, pixelsPerMetre);
        const detail = projectedDetail(record, height);
        if (
          (record.pending?.detail && record.pending.detail !== detail) ||
          (record.retry && !record.pending && performance.now() >= record.retry.at)
        )
          load(record, height, detail);
        const motion = visual?.motion;
        // A displacement can arrive in the impact snapshot. Draw the measured
        // contact first, then carry the recoil along the path facing the blow.
        const landing = record.contactPose?.at === frame.now;
        const paused =
          !frame.reducedMotion &&
          !frame.instant &&
          (landing ||
            record.timing?.contactAt === frame.now ||
            (record.walk?.exchangeAfter ?? 0) > frame.now);
        const walk = paused ? undefined : record.walk;
        if (
          landing &&
          record.walk &&
          record.reaction?.at === frame.now &&
          record.walk.exchangeAfter === undefined
        )
          record.walk.recoil = true;
        const before = walk?.cycles ?? 0;
        let contact = record.target;
        const knockback = walk?.recoil && !!record.reaction;
        if (walk) {
          // A route may arrive before the fighter or while its rig is changing.
          if (motion?.strideLengths && walk.strideLengths !== motion.strideLengths) {
            const plan = planStride(
              walk.total,
              walk.tiles.length,
              scale,
              motion.strideLengths,
            );
            walk.strideLengths = motion.strideLengths;
            walk.stride = plan.stride;
            // Keep the interpolation clock continuous after the first step.
            if (!walk.elapsed) walk.duration = plan.duration;
          }
          let deltaMs = frame.delta * 1000;
          if (
            !frame.reducedMotion &&
            !knockback &&
            !walk.elapsed &&
            walk.waited < WALK_READY_GRACE_MS &&
            (waitingForGait(record) ||
              (walk.partnerId && waitingForGait(records.get(walk.partnerId))))
          ) {
            const wait = Math.min(deltaMs, WALK_READY_GRACE_MS - walk.waited);
            walk.waited += wait;
            deltaMs -= wait;
          }
          walk.elapsed += deltaMs;
          const travelled = frame.reducedMotion
            ? walk.total
            : walkProgress(walk.elapsed / walk.duration, walk.duration) * walk.total;
          // Track distance along the curve as the fighters pass each other.
          const step = travelled - walk.travelled;
          const tangent =
            walk.exchangeAfter === undefined || !walk.total
              ? 0
              : EXCHANGE_BEND * (1 - (travelled + walk.travelled) / walk.total);
          walk.cycles += characterWalkCycles(
            tangent ? step * Math.hypot(1, tangent) : step,
            scale,
            // A long route compresses the whole stride along with the movement.
            walk.stride ? Infinity : deltaMs / 1000,
            undefined,
            walk.stride,
            walk.strideLengths,
          );
          walk.travelled = travelled;
          while (
            walk.reached < walk.tiles.length &&
            travelled >= (walk.lengths[walk.reached] ?? 0)
          ) {
            const tile = walk.tiles[walk.reached++];
            if (tile) record.tile = tile;
          }
          const from = walk.points[walk.reached],
            to = walk.points[walk.reached + 1];
          if (from && to) {
            const start = walk.lengths[walk.reached - 1] ?? 0,
              end = walk.lengths[walk.reached] ?? walk.total,
              share = end > start ? (travelled - start) / (end - start) : 1;
            contact =
              share < 0.5 ? record.tile : (walk.tiles[walk.reached] ?? record.target);
            root.position.lerpVectors(from, to, share);
            if (!knockback) record.yaw = Math.atan2(to.x - from.x, to.z - from.z);
            if (walk.exchangeAfter !== undefined) {
              const arc = share * (1 - share) * EXCHANGE_BEND;
              root.position.x += (to.z - from.z) * arc;
              root.position.z -= (to.x - from.x) * arc;
              record.yaw += Math.atan(EXCHANGE_BEND * (1 - 2 * share));
            }
          } else {
            root.position.copy(point(record.target));
            record.tile = record.target;
            record.walk = undefined;
          }
        }
        moving ||= !!record.walk;
        if (frame.reducedMotion) settleAction(record);
        // A fatal counter interrupts the attack at its current displacement.
        // Return to the tile during the fall, before the body reaches the ground.
        if (!standing && record.cue) {
          if (record.approach) record.approach.copy(art.position);
          record.cue = undefined;
          record.timing = undefined;
        }
        const cue = record.cue;
        if (
          cue &&
          !record.walk &&
          !record.timing &&
          visual &&
          // A retained grip stays visible until the replacement loads. Only
          // the rig that will finish this strike can set its contact clock.
          (!record.pending || !motion?.guardDistance || !!record.fitted) &&
          !!motion?.bladeDistance === !!record.fitted?.bladeTargets &&
          (!motion || motion.readyFor(cue.animation))
        ) {
          // A preceding hit must not consume the windup of a counterattack.
          record.reaction = undefined;
          // Capture timing once. A detail change must not move an in-flight hit.
          const contact = motion?.contact?.(cue.animation);
          const clipMs = (motion?.duration(cue.animation) ?? 0) * 1000;
          record.timing = {
            startedAt: frame.now,
            clipMs,
            durationMs: combatDuration(cue.animation, clipMs),
            impact:
              contact && contact > 0 && contact < 1
                ? contact
                : CUE_IMPACT[cue.animation],
          };
          const target = options.grid.getHex({ col: cue.longitude, row: cue.latitude });
          if (target) {
            const direction = point(target).sub(root.position);
            const reach = motion?.meleeReach;
            const attack = cue.animation;
            if (
              (attack === "slash" || attack === "thrust" || attack === "punch") &&
              reach !== "stationary"
            ) {
              let separation = reach ? reach[attack] * scale : CHARACTER_SCALE;
              let surface: Vector3 | undefined;
              let advanceLimit = WORLD_HEX_RADIUS;
              let allowBackstep = false;
              let lateral = 0;
              let lean: number | undefined;
              let toeReach: number | undefined;
              for (const other of records.values()) {
                if (
                  other === record ||
                  other.walk ||
                  other.user.leftBattle ||
                  !stillInBattle(other.user)
                )
                  continue;
                if (combatFootprintRadius(other.user) > 0) {
                  if (!occupiesCombatTile(other.user, cue.longitude, cue.latitude))
                    continue;
                  if (combatFootprintDistance(user, other.user) === 1)
                    surface = largeTargetDirection(record, other, scale);
                  break;
                }
                if (other.target !== target) continue;
                const guard = other.visual?.motion;
                const kick = record.fitted?.kick;
                if (
                  attack === "punch" &&
                  motion?.humanBody &&
                  kick?.id === other.user.userId &&
                  guard?.readyFor("combat") &&
                  !other.reaction &&
                  !other.cue &&
                  !other.arrival &&
                  combatFootprintDistance(user, other.user) === 1
                ) {
                  const impact = kick.contact ?? kickContact;
                  const kickMs = combatDuration("punch", kickLength * 1000);
                  const seconds =
                    (frame.now + kickMs * (impact / kickLength)) / 1000 + other.phase;
                  const path = planKick(
                    motion.humanBody,
                    kick,
                    guard.currentDetail(),
                    seconds / guard.duration("combat"),
                    Math.hypot(direction.x, direction.z) / scale,
                  );
                  if (path) {
                    holdDetail(record, frame.now + kickMs);
                    holdDetail(other, frame.now + kickMs);
                    record.timing.durationMs = kickMs;
                    record.timing.clipMs = kickLength * 1000;
                    record.timing.impact = impact / kickLength;
                    record.timing.defender = {
                      id: other.user.userId,
                      seconds,
                      recoil: "blended",
                    };
                    record.timing.kick = path;
                    if (direction.y) record.approach = new Vector3(0, direction.y, 0);
                    // The planted-foot path already contains the entire step.
                    separation = Infinity;
                    break;
                  }
                }
                const bladeGuard = record.fitted?.bladeTargets?.get(other.user.userId);
                const cut =
                  attack !== "punch" &&
                  motion?.bladeDistance &&
                  !guard?.humanBody &&
                  typeof bladeGuard === "object"
                    ? bladeGuard
                    : undefined;
                let counter: GuardSpacing | undefined;
                if (
                  attack === "punch" &&
                  motion &&
                  !motion.humanBody &&
                  guard?.humanBody
                ) {
                  const opponent = other.fitted;
                  if (reach && opponent?.kick?.id === user.userId)
                    counter = kickCounter(guard.humanBody, opponent.kick);
                  else if (guard.bladeDistance) {
                    // A measured blade return supplies its own reach, even for
                    // rigs without a general melee profile.
                    const incoming = opponent?.bladeTargets?.get(user.userId);
                    if (typeof incoming === "object")
                      counter = fittedCreatureCounter(
                        user,
                        guard.humanBody,
                        incoming,
                        opponent?.drawnAppearance ?? other.user.spriteAppearance,
                      );
                  }
                }
                const step = cut ?? counter;
                if (
                  step &&
                  guard?.readyFor("combat") &&
                  record.timing.impact &&
                  !other.reaction &&
                  !other.cue &&
                  !other.arrival &&
                  record.timing.durationMs > 0 &&
                  user.direction !== other.user.direction &&
                  combatFootprintDistance(user, other.user) === 1
                ) {
                  // Sample the projected guard at contact, using the same clock
                  // as the recorded clip and the target's reaction.
                  const blade = cut && attackLook && primaryBlade(attackLook, "battle");
                  if (cut) record.timing.impact = ((cut.frame / 120) * 1000) / clipMs;
                  const contactAt =
                    frame.now + record.timing.durationMs * record.timing.impact;
                  const seconds = contactAt / 1000 + other.phase;
                  const duration = guard.duration("combat");
                  const cycle = duration ? (seconds % duration) / duration : 0;
                  holdDetail(record, contactAt);
                  holdDetail(other, contactAt);
                  record.timing.defender = {
                    id: other.user.userId,
                    seconds,
                    recoil: cut ? "guard" : "blended",
                    turn: step.turn,
                    // The short thrust holds its extension before the wrist
                    // turns. Step in later so the point meets the impact cue.
                    approachPower:
                      blade === "dagger" || blade === "paired-daggers"
                        ? 2
                        : step.approachPower,
                    // Withdraw from a turned descent before the guard begins its reply.
                    recoveryPower:
                      counter?.recoveryPower ?? (cut?.downward && cut.turn ? 4 : 3),
                  };
                  if (counter?.guardTurn && !frame.reducedMotion && !frame.instant) {
                    other.guardTurn = {
                      startedAt: frame.now,
                      durationMs: record.timing.durationMs,
                      radians: MathUtils.degToRad(counter.guardTurn),
                    };
                  }
                  separation = sampleGuardSpacing(step.mm, cycle) * scale;
                  lateral = ((step.lateralMm ?? 0) * scale) / 1000;
                  // Measured close returns can pass the tile midpoint to reach
                  // the body beside a raised wrist. Keep the guard separation.
                  if (cut || step.closeStep || other.fitted?.kick?.id === user.userId)
                    advanceLimit = Infinity;
                  if (step.lean && step.toeReach !== undefined) {
                    record.timing.slope = {
                      axis: new Vector3(direction.z, 0, -direction.x).normalize(),
                      lean: step.lean,
                      reach: step.toeReach * scale,
                      support: counter ? creatureSupport() : undefined,
                      plant: true,
                    };
                  }
                  if (cut) {
                    // A long downward cut can overshoot a broad guard even from
                    // the starting tile. Keep the measured gap on the back foot.
                    allowBackstep = !!cut.downward;
                    // A backstep keeps the lead foot on the starting tile.
                    // Aim the arc across the ledge from that foot.
                    if (
                      cut.downward &&
                      direction.y &&
                      (blade === "axe" ||
                        blade === "dagger" ||
                        (blade === "paired-daggers" && cut.lowGrip) ||
                        blade === "katana" ||
                        blade === "sword" ||
                        blade === "spear") &&
                      Math.hypot(direction.x, direction.z) <= separation
                    ) {
                      record.timing.slope = downwardCutSlope(
                        direction,
                        cut.frame,
                        blade === "axe",
                        scale,
                        cut.tip,
                      );
                      if (blade === "paired-daggers") record.timing.slope.plant = true;
                    }
                  }
                  break;
                }
                if (
                  attack !== "punch" &&
                  motion?.bladeDistance &&
                  bladeGuard !== undefined &&
                  typeof bladeGuard !== "object" &&
                  other.visual?.motion?.humanBody &&
                  (bladeGuard === "fitted") === !!other.visual.motion.guardDistance &&
                  record.timing.impact &&
                  user.direction !== other.user.direction &&
                  combatFootprintDistance(user, other.user) === 1
                ) {
                  const opponentLook =
                    other.fitted?.drawnAppearance ?? other.user.spriteAppearance;
                  const cut =
                    bladeGuard === "fitted" && attackLook && opponentLook
                      ? !user.isAi && !other.user.isAi
                        ? outsideCut(attackLook, opponentLook)
                        : encounterCut(
                            attackLook,
                            opponentLook,
                            user.isAi,
                            other.fitted?.bladeTargets?.get(user.userId) === "fitted",
                            outsideJabGrips(opponentLook),
                          )
                      : undefined;
                  lean = cut?.lean;
                  toeReach = cut?.toeReach;
                  if (cut?.seconds !== undefined && record.timing.durationMs > 0)
                    record.timing.impact = (cut.seconds * 1000) / clipMs;
                  const contactAt =
                    frame.now + record.timing.impact * record.timing.durationMs;
                  holdDetail(record, contactAt);
                  holdDetail(other, contactAt);
                  record.timing.defender = {
                    id: other.user.userId,
                    seconds: contactAt / 1000 + other.phase,
                    approachPower: cut?.approachPower,
                    recoveryPower: cut?.recoveryPower,
                  };
                  if (bladeGuard === "fitted") {
                    // Both guards may still have been loading when the cue
                    // arrived. Leave the preceding recoil before measuring.
                    if (!other.cue && !other.arrival) other.reaction = undefined;
                    const guard = other.visual.motion;
                    const body = other.visual.motion.humanBody;
                    const duration = guard.duration("combat");
                    const cycle = duration
                      ? (record.timing.defender.seconds % duration) / duration
                      : 0;
                    const reach = cut?.distance ?? motion.bladeDistance(body, cycle);
                    separation =
                      (typeof reach === "number"
                        ? reach
                        : sampleGuardSpacing(reach, cycle)) * scale;
                    lateral = (cut?.lateral ?? motion.bladeStep?.[body] ?? 0) * scale;
                  } else separation = bladeGuard * scale;
                  advanceLimit = Infinity;
                  break;
                }
                if (
                  attack === "punch" &&
                  motion?.punchContact &&
                  record.timing.impact &&
                  user.direction !== other.user.direction &&
                  combatFootprintDistance(user, other.user) === 1
                ) {
                  const pose = punchDepth(
                    other,
                    record,
                    motion.punchContact,
                    frame.now,
                    record.timing.durationMs * record.timing.impact,
                    scale === CHARACTER_SCALE && motion.hasStandardPunch?.() === true,
                    !frame.reducedMotion && !direction.y ? cue.id : undefined,
                  );
                  if (pose)
                    record.timing.defender = {
                      id: other.user.userId,
                      seconds: pose.seconds,
                      // Creature hurt clips can start far from the sampled guard.
                      // Ease into the clip without accelerating the jab's knockback.
                      recoil:
                        motion.guardDistance && !other.visual?.motion?.humanBody
                          ? "guard"
                          : pose.recoil,
                      approachPower: pose.approachPower,
                      turn: pose.turn,
                      recoveryPower: pose.recoveryPower,
                    };
                  if (pose?.stance)
                    advanceLimit = Math.min(
                      advanceLimit,
                      Math.max(
                        0,
                        Math.hypot(direction.x, direction.z) - pose.stance * scale,
                      ),
                    );
                  if (pose?.distance) {
                    separation = pose.distance * scale;
                    if (
                      pose.lateral !== undefined ||
                      other.visual?.motion?.guardDistance
                    ) {
                      lateral = (pose.lateral ?? 0) * scale;
                      advanceLimit = Infinity;
                    } else if (pose.contact > 0)
                      // Stop before the nearest part of the creature would touch the torso.
                      advanceLimit = Math.max(
                        advanceLimit,
                        Math.hypot(direction.x, direction.z) -
                          (pose.front + torsoClearance) * scale,
                      );
                    break;
                  }
                }
                if (!other.meleeDepths) continue;
                const angle =
                  Math.atan2(direction.x, direction.z) + Math.PI - other.yaw;
                const side = (Math.round((angle * 3) / Math.PI) + 6) % 6;
                const depth = other.meleeDepths[side] ?? 0;
                // The authored lunge already includes room for a human target.
                separation +=
                  Math.max(0, depth - (reach ? 0.3 : 0.62)) * CHARACTER_SCALE;
                break;
              }
              if (surface) {
                direction.copy(surface);
                // Strike the surface itself instead of allowing for a target's centre.
                separation = reach
                  ? Math.max(0, separation - 0.3 * scale)
                  : 0.88 * scale;
              }
              const distance = Math.hypot(direction.x, direction.z);
              if (
                (surface || distance <= WORLD_HEX_RADIUS * 2.01) &&
                (distance > separation || (allowBackstep && distance > 0))
              ) {
                const advance = surface
                  ? distance - separation
                  : Math.min(advanceLimit, distance - separation);
                record.approach = direction.clone().multiplyScalar(advance / distance);
                // A measured strike and guard share a common contact plane.
                // The logical tile stays put while the leading foot steps up.
                record.approach.y =
                  advance > 0 || record.timing.slope ? direction.y : 0;
                // Measure the step across the original line of attack.
                if (lateral) {
                  record.approach.x += (direction.z / distance) * lateral;
                  record.approach.z -= (direction.x / distance) * lateral;
                }
                const defender = record.timing.defender;
                if (
                  (record.approach.y < 0 || lean) &&
                  motion?.humanBody &&
                  defender &&
                  records.get(defender.id)?.visual?.motion?.humanBody
                ) {
                  const axis = new Vector3(
                    direction.z / distance,
                    0,
                    -direction.x / distance,
                  );
                  if (lean) {
                    // The thrust plants closer to the root. The slash reaches
                    // one millimetre farther on the medium detail rig.
                    const toe =
                      toeReach ??
                      (motion.currentDetail?.() === "medium" ? 0.488 : 0.487);
                    record.timing.slope = { axis, reach: toe * scale, lean };
                  } else {
                    const fist = attack === "punch" ? motion.punchContact : undefined;
                    const reach = fist ? fist.z * scale : separation;
                    // The jab plants both feet. A blade lunge already lifts the rear heel.
                    record.timing.slope = {
                      axis,
                      reach,
                      height: (fist?.y ?? 1.15) * scale,
                      span: (reach + 0.5 * scale) * (fist ? 1 : 2),
                    };
                  }
                }
              }
            }
            if (direction.lengthSq() > 1e-8)
              record.yaw = Math.atan2(direction.x, direction.z);
          }
        }
        const timing = record.timing;
        const duration = timing?.durationMs ?? 0;
        // A slow frame can step past the entire contact window. Sample the source
        // pose and lunge at contact together, then resume on the scene clock.
        const elapsedMs =
          timing?.contactAt === frame.now && timing.impact
            ? (timing.combo?.contact ?? timing.impact * duration)
            : Math.max(0, frame.now - (timing?.startedAt ?? frame.now));
        const acting = !!cue && !!timing && elapsedMs < duration;
        const combo = acting ? timing.combo : undefined;
        const accent = combo && combinationPose(combo, elapsedMs);
        const poseMs = !acting
          ? 0
          : accent && combo
            ? timing.clipMs * combo.impact * accent.extension
            : combatPoseTime(
                combo ?? timing,
                elapsedMs - (combo?.lead ?? 0),
                !!record.approach || !!timing.kick,
              );
        if (alive) record.deathAt = undefined;
        else if (
          !standing &&
          record.deathAt === undefined &&
          (!motion || motion.readyFor("die"))
        )
          record.deathAt = frame.now;
        const deathDuration =
            !standing && motion
              ? combatDuration("die", motion.duration("die") * 1000)
              : 0,
          falling =
            !standing &&
            record.deathAt !== undefined &&
            !frame.reducedMotion &&
            frame.now - record.deathAt < deathDuration;
        const grave =
          !standing &&
          record.deathAt !== undefined &&
          !falling &&
          user.isOriginal &&
          !!graveSource;
        art.visible =
          (!!standing ||
            falling ||
            (!!visual && record.deathAt === undefined) ||
            (!grave && user.isOriginal)) &&
          (!record.arrival || record.arrival.startedAt !== undefined);
        if (grave && root.visible) fallen.push(record);
        record.proxy.scale.set(
          grave ? 1 : scale,
          grave ? 0.55 : scale,
          grave ? 1 : scale,
        );
        // The departing body is only a visual stand-in. Picks must use the
        // active form's identity and footprint even while its rig is loading.
        record.proxy.visible =
          !held &&
          (record.arrival && record.arrival.startedAt === undefined
            ? !!records.get(record.arrival.fromId)?.visual
            : (!!visual && (art.visible || grave)) || record.missing);
        let strikeFloor: number | undefined;
        let strikeTurn = 0;
        art.rotation.set(0, 0, 0);
        art.position.set(0, 0, 0);
        if (!standing && record.approach && !frame.reducedMotion) {
          const elapsed = frame.now - (record.deathAt ?? frame.now);
          const remaining = Math.max(0, 1 - Math.max(0, elapsed) / 180);
          art.position.copy(record.approach).multiplyScalar(remaining * remaining);
          if (!remaining) record.approach = undefined;
        } else if (acting && cue && record.approach && !frame.reducedMotion) {
          // Withdraw a short thrust before the guard's other hand
          // or the returning weapon sweeps across the knuckles.
          const defender = timing.defender;
          if (
            timing.contactAt === frame.now &&
            defender &&
            defender.recoveryPower === undefined &&
            record.fitted?.bladeTargets?.get(defender.id) === "fitted" &&
            attackLook
          ) {
            const blade = primaryBlade(attackLook, "battle", user.isAi);
            const guard = records.get(defender.id);
            const highGuard =
              motion?.humanBody === "female" &&
              guard?.visual?.motion?.humanBody === "male";
            // The paired grip angles the thrust across the leading fist.
            // Withdraw before that fist returns to guard.
            const paired = blade === "paired-daggers";
            if (paired && highGuard) defender.recoveryPower = 2.8;
            // Keep the forearm clear of the lower guard as it rises from recoil.
            else if (
              blade === "hachiwara" &&
              !user.isAi &&
              !guard?.user.isAi &&
              motion?.humanBody === "female" &&
              guard?.visual?.motion?.humanBody === "female" &&
              isHookCarrier(attackLook)
            )
              defender.recoveryPower = 2;
            else if (blade === "dagger" || paired) {
              // A queued counter can draw the other grip during recovery.
              const guardLook =
                guard?.fitted?.drawnAppearance ?? guard?.user.spriteAppearance;
              const reply =
                guard &&
                guardLook &&
                primaryBlade(guardLook, "battle", guard.user.isAi);
              const armed =
                guard?.visual?.motion?.bladeDistance ||
                (fittedFighters === "live" && reply);
              // A knife on the forward wrist crosses the short return.
              // A straight sword leaves room for the full recovery.
              if (armed && (paired || reply === "paired-daggers")) {
                if (reply !== "sword") defender.recoveryPower = 3;
              } else if (armed) defender.recoveryPower = 2.4;
              else if (
                highGuard &&
                guard?.reaction?.at === frame.now &&
                guard.reaction.severity !== "crushing"
              )
                defender.recoveryPower = 2;
            }
          }
          const progress = poseMs / timing.clipMs,
            impact = combo?.impact ?? timing.impact ?? 0.5,
            // Clear the guard's returning hand or weapon after contact.
            recoveryPower = defender?.recoveryPower ?? 1.25,
            phase =
              progress < impact
                ? (progress / impact) ** (defender?.approachPower ?? 1.25)
                : ((1 - progress) / (1 - impact)) ** recoveryPower,
            share = accent?.advance ?? phase * phase * (3 - 2 * phase);
          art.position.copy(record.approach).multiplyScalar(share);
          if (accent?.lift) {
            strikeFloor = art.position.y;
            art.position.y += accent.lift * scale;
          }
          if (timing.slope) {
            // A backstep stays on the starting tile while the edge follows the rise.
            strikeFloor =
              timing.slope.plant && "height" in timing.slope ? 0 : art.position.y;
            aimAcrossStep(art, timing.slope, share);
          }
          // Turn with the step to reach beside a wing or claw. Keep the
          // actor’s facing independent of this one strike.
          if (defender?.turn) strikeTurn = ((defender.turn * Math.PI) / 180) * share;
        }
        // A fatal strike lands on the measured guard too. Hurt or defeat
        // resumes on its original clock after the contact frame.
        const contactPose = landing && !walk && !cue ? record.contactPose : undefined;
        // A creature can begin its hurt clip in a different stance. Carry the
        // sampled pose into recoil so the surface cannot jump through the fist.
        if (contactPose?.recoil && record.reaction?.at === frame.now)
          record.reaction.recoil = contactPose.recoil;
        record.contactPose = undefined;
        const hit = contactPose ? undefined : record.reaction,
          reaction = hit && REACTIONS[hit.severity],
          reactionElapsed = hit ? frame.now - hit.at : 0,
          reacting = !!hit && (!motion?.bladeDistance || motion.readyFor("hurt"));
        if (
          hit &&
          reaction &&
          motion?.meleeReach !== "stationary" &&
          !frame.reducedMotion
        ) {
          const progress = reactionElapsed / reaction.ms;
          // The hurt pose can lift a low surface into the extended fist.
          // Recoil fastest at impact, then ease to the same peak displacement.
          const share =
            progress >= 0.2
              ? Math.max(0, (1 - progress) / 0.8) ** 2
              : hit.recoil && hit.recoil !== "guard"
                ? 1 - (1 - progress / 0.2) ** 4
                : progress / 0.2;
          art.position.x += hit.x * share * reaction.reach;
          art.position.z += hit.z * share * reaction.reach;
        }
        const retreat = record.retreat;
        let retreatWeight = 0;
        if (retreat) {
          const { from, at, duration } = retreat;
          const elapsed = frame.now - at;
          if (
            elapsed < 0 ||
            elapsed >= duration ||
            record.snapPose ||
            frame.instant ||
            landing ||
            timing?.contactAt === frame.now
          )
            record.retreat = undefined;
          else {
            const remaining = 1 - elapsed / duration;
            retreatWeight = remaining * remaining * (2 - remaining);
            art.position.lerp(from, retreatWeight);
            animating = true;
          }
        }
        record.proxy.position.copy(art.position);
        record.proxy.position.y += grave ? 0.55 : scale;
        if (motion && art.visible) {
          // A warm model can still build its entire skin before the next paint.
          // Keep the current pose while zoom settles and re-evaluate the target
          // each frame so a reversed zoom never queues stale geometry.
          const held =
            record.holdDetailUntil !== undefined &&
            (record.holdDetailUntil >= frame.now ||
              record.timing?.contactAt === frame.now ||
              contactPose);
          if (!frame.instant && held) {
            // Keep the measured rig and grip, but let a closer camera restore
            // the fitted skin's fingers from its resident index buffer.
            if (
              motion.guardDistance &&
              record.detail &&
              height > (record.detailHeight ?? 0)
            ) {
              record.detailHeight = height;
              motion.setDetail(record.detail, height);
            }
            animating = true;
          } else if (!frame.instant && record.detail !== detail && changedDetail) {
            animating = true;
          } else {
            changedDetail ||= record.detail !== detail;
            record.detail = detail;
            record.detailHeight = height;
            motion.setDetail(detail, height);
          }
          // A zoom or hit can supersede the grip requested at sync. Keep the
          // windup queued until its layout is ready at the current detail.
          if (standing && cue && !record.walk && !record.timing)
            void motion.prepare(cue.animation);
          motion.setStarEquipped?.(!record.starSpent);
          const brace = record.brace;
          const bracing =
            brace &&
            motion.jabGuard &&
            !walk &&
            !cue &&
            !hit &&
            (contactPose ||
              records.get(brace.attacker)?.timing?.startedAt === brace.startedAt);
          if (!bracing || contactPose) record.brace = undefined;
          else if (!frame.reducedMotion) {
            const strike = records.get(brace.attacker)?.timing?.combo;
            if (strike) {
              // Give under the early blows without triggering another hurt event.
              const lean = bracePulse(strike, frame.now - brace.startedAt) * 0.095;
              art.rotation.set(
                -Math.cos(record.yaw) * lean,
                0,
                Math.sin(record.yaw) * lean,
              );
            }
          }
          const arriving = record.arrival?.startedAt !== undefined,
            animation = arriving
              ? "spellcast"
              : !standing && !contactPose
                ? "die"
                : !knockback &&
                    walk &&
                    (walk.elapsed > 0 || !walk.waited) &&
                    record.walk
                  ? "walk"
                  : reacting
                    ? "hurt"
                    : acting && cue
                      ? cue.animation
                      : bracing
                        ? "block"
                        : "combat",
            elapsed = arriving
              ? frame.now - (record.arrival?.startedAt ?? frame.now)
              : animation === "die"
                ? frame.now - (record.deathAt ?? frame.now)
                : reacting
                  ? reactionElapsed
                  : acting
                    ? poseMs
                    : contactPose
                      ? contactPose.seconds * 1000
                      : bracing
                        ? (frame.now - brace.startedAt) * brace.rate
                        : frame.now + record.phase * 1000;
          const walking = animation === "walk" && !!record.walk;
          const loop = animation === "combat" || animation === "walk";
          let seconds = elapsed / 1000;
          if (animation === "walk" && record.walk)
            seconds = record.walk.cycles * motion.duration("walk");
          else if (!Number.isFinite(elapsed)) seconds = motion.duration(animation);
          else if (animation === "die" || (reacting && animation === "hurt")) {
            const length = motion.duration(animation);
            if (length)
              seconds = (elapsed / combatDuration(animation, length * 1000)) * length;
          }
          const snap =
            frame.reducedMotion || !!record.snapPose || (!!retreat && !record.retreat);
          // Recoil and block have their own guard at both ends. Crossfade the
          // authored centre into the fighter's current stance, including interruptions.
          const blendActions = !!motion.finishPoseBlend;
          const guarded =
            blendActions && (animation === "block" || animation === "hurt");
          const recovery = guarded && seconds >= motion.duration(animation) - 0.3;
          // Finish the entry before contact, including on a fast jab or counter.
          const blendMs = recovery
            ? 95
            : animation === "hurt"
              ? 55
              : acting || guarded || animation === "die"
                ? 80
                : 130;
          if (
            animation === "punch" ||
            animation === "slash" ||
            animation === "thrust"
          ) {
            if (strikeTurn) art.rotateY(strikeTurn);
          } else if (timing?.slope) art.rotation.set(0, 0, 0);
          if (retreat && retreatWeight)
            art.quaternion.slerp(retreat.rotation, retreatWeight);
          // Lead with the open shoulder through contact, then face the opponent again.
          let facing = record.yaw;
          const turn = record.guardTurn;
          if (turn) {
            const progress = (frame.now - turn.startedAt) / turn.durationMs;
            if (progress >= 1 || progress < 0 || walking || cue)
              record.guardTurn = undefined;
            else
              facing +=
                turn.radians *
                MathUtils.smoothstep(Math.min(progress, 1 - progress), 0, 1 / 3);
          }
          const turning = record.turn(
            motion.root,
            facing,
            frame.now,
            snap || (!walking && !record.retreat),
          );
          const jabRecoil = animation === "hurt" && hit?.recoil === "guard";
          const blendRecoil =
            jabRecoil || (animation === "hurt" && hit?.recoil === "blended");
          // A second impact can interrupt the first before the guard returns.
          const poseKey = animation === "hurt" ? `hurt-${hit?.at}` : animation;
          // Sample the following cue on its own clock while the lunge and
          // final pose ease back together. Contact always uses the sampled pose.
          const blending = record.pose(
            motion.root,
            record.retreat
              ? "retreat"
              : recovery
                ? "recovery"
                : blendActions || blendRecoil
                  ? poseKey
                  : walking,
            frame.now,
            snap ||
              (blendActions
                ? timing?.contactAt === frame.now || !!(contactPose && bracing)
                : !loop && !blendRecoil && !record.retreat),
            () => {
              if (walking && record.walk?.stride)
                return motion.render("walk", seconds, true, record.walk.stride);
              if (recovery)
                return motion.render(
                  "combat",
                  frame.reducedMotion ? 0 : frame.now / 1000 + record.phase,
                  true,
                );
              const rendered =
                (timing?.kick || accent) && animation === "punch"
                  ? motion.render(
                      animation,
                      seconds,
                      false,
                      undefined,
                      accent ?? timing?.kick,
                    )
                  : motion.render(
                      animation,
                      frame.reducedMotion && loop
                        ? 0
                        : guarded
                          ? Math.max(0.22, seconds)
                          : seconds,
                      loop,
                    );
              if (
                rendered &&
                timing?.contactAt === frame.now &&
                cue?.animation === animation &&
                motion.humanBody
              ) {
                if (timing.flight) {
                  clearStar(record);
                  record.starFlight = createCombatStar(
                    motion.root,
                    timing.flight.target,
                    container,
                    frame.now,
                    timing.flight.duration,
                    motion.humanBody,
                  );
                }
                // Capture before the mixer advances. All projectiles in this
                // release share one hand position, even if art arrives late.
                const flight = snapshot?.battle.groundEffects.find(
                  (effect) => effect.projectileOnly && effect.creatorId === user.userId,
                );
                const hand = flight && projectileHand(motion.root, animation);
                if (flight && hand)
                  record.release = {
                    effectId: flight.id,
                    position: container.worldToLocal(
                      hand.getWorldPosition(new Vector3()),
                    ),
                  };
              }
              return rendered;
            },
            // Reach the authored recoil before the creature's first large swing.
            record.retreat?.duration ??
              (blendActions ? blendMs : jabRecoil ? 50 : undefined),
          );
          if (blending) motion.finishPoseBlend?.();
          // Follow the rotated soles through recovery. For creature counters,
          // only lift a penetrating foot so a hover or hop keeps its height.
          if (strikeFloor !== undefined && timing?.slope?.plant) {
            const floor = motion.rig?.fitted.soleHeight(root);
            if (floor !== undefined) art.position.y += strikeFloor - floor;
            else if (timing.slope.support) {
              const bottom = timing.slope.support(motion.root, root);
              art.position.y += Math.max(0, strikeFloor - bottom);
            }
          }
          // The stance rotates about the planted toe. Keep the ground ring
          // level at the step height while retaining its animated spin.
          const effect = motion.groundEffect;
          if (effect?.parent) {
            const parent = effect.parent;
            parent.getWorldQuaternion(groundRotation).invert();
            groundPoint.set(0, 1, 0).applyQuaternion(groundRotation);
            groundUp.set(0, 1, 0).applyQuaternion(effect.quaternion);
            effect.quaternion.premultiply(
              groundRotation.setFromUnitVectors(groundUp, groundPoint),
            );
            effect.getWorldPosition(groundPoint);
            groundPoint.y = root.position.y + (strikeFloor ?? art.position.y);
            effect.position.copy(parent.worldToLocal(groundPoint));
          }
          record.snapPose = false;
          animating ||= turning || blending;
        }
        const clone = isClone(user),
          selected = selectedId === user.userId,
          hovered = hoveredId === user.userId,
          teamMarker = viewpoint && !selected && !clone && !record.missing;
        if (!selected && record.occlusion) {
          record.occlusion.dispose();
          record.occlusion = undefined;
        }
        const { ring } = record;
        ring.visible =
          root.visible &&
          art.visible &&
          alive &&
          (selected || hovered || clone || record.missing || !!teamMarker);
        if (teamMarker) {
          const ally = areBattleAllies(user, viewpoint);
          ring.geometry = ally ? allyRing : enemyDiamond;
          if (ally) ring.material.color.setHex(hovered ? 0xb9f9ff : 0x41ceff);
          else ring.material.color.setHex(hovered ? 0xffc7ba : 0xff5040);
        } else {
          ring.geometry =
            record.detail === "distant" ? distantRingGeometry : ringGeometry;
          ring.material.color.setHex(
            record.missing
              ? 0xd97706
              : clone
                ? 0xd1d5db
                : selected
                  ? 0xf5ab37
                  : 0x73dee9,
          );
        }
        ring.material.opacity =
          selected && !frame.reducedMotion
            ? 0.75 + Math.sin((frame.now * Math.PI) / 900) * 0.2
            : teamMarker
              ? 0.95
              : 0.8;
        // Move, jutsu and exchanges all render the same walk. Sample the posing
        // foot after the animation, falling back to the path tile for portraits.
        if (
          walk &&
          record.steps &&
          root.visible &&
          !knockback &&
          !frame.reducedMotion
        ) {
          const feet = plantedFeet(record.steps, before, walk.cycles);
          if (feet) {
            const at = footPosition(stepPoint, motion?.root, feet, root.position);
            const tile = motion
              ? options.grid.pointToHex(sectorGroundPoint(at, record.tile.width), {
                  allowOutside: false,
                })
              : undefined;
            record.footfall = (record.footfall ?? 0) + 1;
            const sound: TravelSound = footfallSound(
              footfallSurface(tile ?? contact),
              record.footfall,
              (1000 * walk.total) / (walk.duration * scale),
              false,
            );
            if (options.camera)
              sound.pan = MathUtils.clamp(at.project(options.camera).x, -0.85, 0.85);
            options.onStep(sound);
          }
        }
        record.head.copy(root.position).add(art.position);
        if (motion && root.visible && art.visible && alive) {
          // A lunge can cross a shoreline before the logical tile changes.
          // Sample the surface under the model, independent of the attack pitch.
          const feet = record.head;
          const ground =
            walk || art.position.x || art.position.z
              ? options.grid.pointToHex(sectorGroundPoint(feet, record.tile.width), {
                  allowOutside: false,
                })
              : record.tile;
          if (ground) contacts.add(feet.x, worldGroundHeight(ground), feet.z, scale);
        }
        // The far shoulder projects above the crown when looking down on a bulky
        // fighter. A foot-anchored portrait always faces the camera instead.
        const projectedHeight = visual?.fallback
          ? visual.fallback.sprite.scale.y
          : record.modelHeight * screenUp.y + record.modelRadius * viewDepth;
        record.head.addScaledVector(screenUp, projectedHeight * scale + clearance);
        record.hud.visible = root.visible && art.visible && alive;
        record.hud.show = selected || hovered;
        hud.push(record.hud);
        animating ||= acting || falling || reacting || (!!record.arrival && !!visual);
        if (
          record.arrival?.startedAt !== undefined &&
          frame.now - record.arrival.startedAt >=
            (motion?.duration("spellcast") ?? 0) * 1000
        )
          record.arrival = undefined;
        if (cue && record.timing && !acting) finishStrike(record);
        const defenderId = record.timing?.defender?.id;
        if (
          defenderId &&
          record.hud.visible &&
          (selected || defenderId === selectedId)
        ) {
          const other = selected ? records.get(defenderId) : record;
          const opponent = other?.visual?.motion;
          if (other && opponent?.meleeReach && !opponent.humanBody) creature = other;
        }
      }
      // Large claws and flying opponents can cover the player at contact.
      // Resolve only the hidden pixels, after both fighters have posed.
      const player = records.get(selectedId);
      if (
        creature?.hud.visible &&
        player?.hud.visible &&
        player.visual?.motion?.humanBody &&
        player.detail !== "distant" &&
        // Skip the extra draw when the creature is on the far side.
        toCreature
          .subVectors(creature.root.position, player.root.position)
          .setY(0)
          .dot(groundPoint.setFromMatrixColumn(camera.matrixWorld, 2)) > 0
      ) {
        if (!player.occlusion) {
          player.occlusion = createCharacterOcclusion(player.art, "rim");
          container.add(player.occlusion.container);
        }
        player.occlusion.render(pixelsPerMetre);
      } else if (player?.occlusion) {
        player.occlusion.dispose();
        player.occlusion = undefined;
      }
      contacts.finish();
      const key = JSON.stringify(
        fallen.map((record) => [record.user.userId, ...record.root.position.toArray()]),
      );
      if (graveSource && key !== graveKey) {
        graveKey = key;
        graves?.dispose();
        graves = instanceWorldModel(
          graveSource.scene,
          fallen.map((record) =>
            new Matrix4().makeTranslation(
              record.root.position.x,
              record.root.position.y,
              record.root.position.z,
            ),
          ),
        );
        finishPropBatch(graves.container);
        container.add(graves.container);
      }
      animating =
        meters.render(
          hud,
          camera,
          pixelsPerMetre,
          frame.delta * 1000,
          frame.reducedMotion,
          options.modelPixelRatio?.(),
        ) || animating;
      return moving;
    },
  };
};

// The bow grip, crossbow support and casting palm are on the left.
const projectileHand = (root: Object3D, animation: SpriteAction["animation"]) => {
  if (animation === "shoot") {
    const arrow = root.getObjectByName("ArrowTip");
    if (arrow) return arrow;
  }
  const right = animation === "throw";
  if (
    !right &&
    animation !== "shoot" &&
    animation !== "crossbow" &&
    animation !== "spellcast"
  )
    return;
  const name = right ? "hand_r" : "hand_l";
  const alias = fittedHandBones.get(name);
  const hand =
    root.getObjectByName(name) ??
    (alias ? root.getObjectByName(alias) : undefined) ??
    root.getObjectByName(right ? "RightHand" : "LeftHand");
  return right ? (equippedProjectile(hand) ?? hand) : hand;
};

const faceIncomingMelee = (records: Map<string, Fighter>) => {
  for (const attacker of records.values()) {
    const { user, cue } = attacker;
    if (
      !cue ||
      user.leftBattle ||
      !stillInBattle(user) ||
      (cue.animation !== "punch" &&
        cue.animation !== "slash" &&
        cue.animation !== "thrust")
    )
      continue;
    for (const defender of records.values()) {
      const foe = defender.user;
      if (
        foe.longitude !== cue.longitude ||
        foe.latitude !== cue.latitude ||
        foe.direction === user.direction ||
        foe.leftBattle ||
        !stillInBattle(foe) ||
        defender.walk ||
        defender.cue ||
        defender.arrival ||
        combatFootprintRadius(foe) > 0 ||
        combatFootprintDistance(user, foe) !== 1
      )
        continue;
      const from = attacker.walk?.points.at(-1) ?? attacker.root.position,
        to = defender.root.position;
      // A follow-up can start while the previous hit is still playing.
      // Return to guard during windup so the predicted contact pose is reachable.
      if (
        (cue.animation === "punch" ||
          attacker.fitted?.bladeTargets ||
          attacker.visual?.motion?.bladeDistance) &&
        !attacker.timing &&
        (attacker.visual?.motion?.guardDistance ||
          defender.visual?.motion?.guardDistance)
      )
        defender.reaction = undefined;
      defender.yaw = Math.atan2(from.x - to.x, from.z - to.z);
    }
  }
};

// Cancel any pending model swap. The measured rig and the geometry
// shared by an in-flight weapon must stay resident until impact.
const holdDetail = (fighter: Fighter, until: number) => {
  const actor = fighter.visual?.motion;
  if (!actor?.currentDetail) return;
  fighter.detail = actor.currentDetail();
  actor.setDetail(fighter.detail);
  fighter.holdDetailUntil = until;
};

const clearStar = (record: Fighter) => {
  record.starFlight?.dispose();
  record.starFlight = undefined;
};

type StrikeSlope = {
  axis: Vector3;
  plant?: true;
  support?: ReturnType<typeof creatureSupport>;
  reach: number;
} & ({ height: number; span: number } | { lean: number });

// Approximate the measured edge depth and height across the 120 Hz
// downward arc. Pivot at the lead heel uphill and the toe downhill.
const downwardCutSlope = (
  direction: Vector3,
  frame: number,
  axe: boolean,
  scale: number,
  tip?: { reach: number; height: number },
): StrikeSlope => {
  const offset = Math.max(-2, Math.min(3, frame - 75));
  const reach = (tip?.reach ?? (axe ? 1.6 : 1.86) - 0.012 * offset ** 2) * scale;
  return {
    axis: new Vector3(direction.z, 0, -direction.x).normalize(),
    reach,
    height:
      (tip?.height ?? (axe ? 0.86 - 0.095 * offset : 0.74 - 0.136 * offset)) * scale,
    span: reach - (direction.y > 0 ? 0.46 : 0.78) * scale,
  };
};

// Pitch the rig around the point of contact so that the edge or fist
// follows the guard across the step while the supporting foot stays planted.
const aimAcrossStep = (art: Group, slope: StrikeSlope, share: number) => {
  const { axis, reach } = slope;
  const pitch =
    "lean" in slope ? slope.lean * share : Math.atan2(-art.position.y, slope.span);
  const height = "lean" in slope ? 0 : slope.height;
  const sin = Math.sin(pitch),
    shift = 1 - Math.cos(pitch);
  const along = reach * shift - height * sin;
  art.position.x -= axis.z * along;
  art.position.z += axis.x * along;
  art.position.y += height * shift + reach * sin;
  art.quaternion.setFromAxisAngle(axis, pitch);
};

const finishStrike = (record: Fighter) => {
  clearStar(record);
  record.cue = undefined;
  record.timing = undefined;
  record.approach = undefined;
  record.art.rotation.set(0, 0, 0);
};

/** Skipped actions stay finished when motion resumes. A fallen fighter
 * holds its last pose until the marker loads or the battle restores health. */
const settleAction = (record: Fighter) => {
  finishStrike(record);
  record.retreat = undefined;
  record.contactPose = undefined;
  record.brace = undefined;
  record.guardTurn = undefined;
  record.release = undefined;
  record.reaction = undefined;
  record.deathAt = stillInBattle(record.user) ? undefined : -Infinity;
};

const planStride = (
  total: number,
  steps: number,
  scale: number,
  strideLengths?: StrideLengths,
) => {
  // Keep the same supporting foot through the turns. Distance drives phase
  // during both ramps, so short paths need no mid-step gait changes.
  const stride = strideLengths
    ? travelStride((1000 * total) / (scale * walkDuration(steps)))
    : undefined;
  const pathCycles = stride
    ? characterWalkCycles(total, scale, Infinity, undefined, stride, strideLengths)
    : 0;
  const cruiseMs = (1000 * pathCycles) / MAX_STRIDE_CYCLES_PER_SECOND;
  return { stride, duration: Math.min(MAX_ROUTE_MS, walkDuration(steps, cruiseMs)) };
};

// Fighters exchanging places must enter their opposite arcs together
// even when only one walk clip is ready.
const waitingForGait = (fighter?: Fighter) => {
  if (!fighter?.walk || !fighter.root.visible) return false;
  const motion = fighter.visual?.motion;
  return motion
    ? !motion.readyFor("walk", fighter.walk.stride)
    : !fighter.visual && !!fighter.pending;
};

/** One acceleration curve covers the whole physical path, including every raised waypoint. */
const makeWalk = (
  from: Vector3,
  tiles: TerrainHex[],
  point: (tile: TerrainHex) => Vector3,
  scale: number,
  strideLengths?: StrideLengths,
  cycles = 0,
) => {
  const points = [from.clone(), ...tiles.map(point)];
  let total = 0;
  const lengths = tiles.map((_, index) => {
    const a = points[index],
      b = points[index + 1];
    total += a && b ? a.distanceTo(b) : 0;
    return total;
  });
  const { stride, duration } = planStride(total, tiles.length, scale, strideLengths);
  return {
    tiles,
    points,
    lengths,
    stride,
    strideLengths,
    total,
    cycles,
    travelled: 0,
    reached: 0,
    elapsed: 0,
    waited: 0,
    exchangeAfter: undefined as number | undefined,
    partnerId: undefined as string | undefined,
    recoil: false,
    duration,
  };
};

type PunchRecoil = "direct" | "blended" | "guard";

type Fighter = {
  /** Keep alternating feet across consecutive short moves. */
  footfall?: number;
  steps?: ReturnType<typeof footfallsFor>;
  occlusion?: ReturnType<typeof createCharacterOcclusion>;
  root: Group;
  art: Group;
  proxy: Mesh<BoxGeometry, MeshBasicMaterial>;
  ring: Mesh<RingGeometry, MeshBasicMaterial>;
  user: ReturnedUserState;
  tile: TerrainHex;
  target: TerrainHex;
  head: Vector3;
  hud: CombatMeterFighter;
  modelHeight: number;
  modelRadius: number;
  meleeDepths?: Float32Array;
  detail?: CharacterModelDetail;
  detailHeight?: number;
  phase: number;
  pose: ReturnType<typeof createTravelPose>;
  turn: ReturnType<typeof createTravelTurn>;
  snapPose?: boolean;
  holdDetailUntil?: number;
  yaw: number;
  signature: string;
  upright?: boolean;
  fitted?: FighterPlan;
  starSpent?: boolean;
  starFlight?: ReturnType<typeof createCombatStar>;
  pending?: {
    controller: AbortController;
    detail?: CharacterModelDetail;
    ready?: Promise<void>;
    grip?: ReturnType<typeof loadFittedCombatMotion>;
  };
  visual?: {
    controller: AbortController;
    motion?: Awaited<ReturnType<typeof createCharacterModelMotion>> & {
      rig?: FittedCombatOptions["reuse"];
      /** Refit the soles and skinned garment after easing between different action guards. */
      finishPoseBlend?: () => void;
      groundEffect?: Object3D;
      render: CombatRender;
      setStarEquipped?: (equipped: boolean) => void;
      barefoot?: boolean;
      guardDistance?: GuardDistance;
      jabGuard?: Record<CharacterBody, number>;
      bladeDistance?: BladeDistance;
      bladeStep?: BladeStep;
      /** Fraction including the rig's entry and recovery, when the clip specifies one. */
      contact?: (animation: SpriteAction["animation"]) => number | undefined;
    };
    paddedFist?: boolean;
    portrait?: string;
    fallback?: Awaited<ReturnType<typeof loadWorldBillboard>>;
  };
  missing: boolean;
  retry?: ReturnType<typeof scheduleActorRetry>;
  walk?: ReturnType<typeof makeWalk>;
  lastCue?: string;
  cue?: SpriteAction;
  timing?: {
    startedAt: number;
    durationMs: number;
    clipMs: number;
    impact?: number;
    contactAt?: number;
    kick?: KickPath;
    combo?: PunchCombination;
    slope?: StrikeSlope;
    flight?: { target: Vector3; duration: number };
    defender?: {
      id: string;
      seconds: number;
      recoil?: PunchRecoil;
      recoveryPower?: number;
      approachPower?: number;
      turn?: number;
    };
  };
  guardTurn?: { startedAt: number; durationMs: number; radians: number };
  brace?: { attacker: string; startedAt: number; rate: number };
  contactPose?: { at: number; seconds: number; recoil?: PunchRecoil };
  release?: { effectId: string; position: Vector3 };
  approach?: Vector3;
  retreat?: { from: Vector3; rotation: Quaternion; at: number; duration: number };
  deathAt?: number;
  arrival?: {
    fromId: string;
    waitingAt: number;
    startedAt?: number;
    skipped?: boolean;
  };
  reaction?: {
    at: number;
    x: number;
    z: number;
    severity: HitSeverity;
    recoil?: PunchRecoil;
  };
};
