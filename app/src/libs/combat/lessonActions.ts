import {
  ACADEMY_ACTION_IMAGES,
  ID_ACADEMY_CINDER_FIELD,
  ID_ANIMATION_HEAL,
  ID_ANIMATION_HIT,
} from "@/drizzle/constants";
import { oddQHexDistance } from "@/libs/hexgrid";
import { FleeTag, getTagSchema, type ZodAllTags } from "@/validators/combat";
import {
  type CombatLesson,
  curriculum,
  type LessonMove,
  type LessonPlan,
} from "./curriculum";
import type {
  ActionEffect,
  CombatAction,
  CompleteBattle,
  ReturnedBattle,
  ReturnedUserState,
} from "./types";
import { hasActiveEffectOfType } from "./util";

export const LESSON_CHAKRA_COST = 10;

export function lessonTag(
  type: ZodAllTags["type"],
  power: number,
  rounds = 3,
  options: Record<string, unknown> = {},
): ZodAllTags {
  return getTagSchema(type).parse({
    type,
    power,
    rounds,
    instant: true,
    ...options,
  }) as ZodAllTags;
}
const tag = lessonTag;
const hit = () =>
  tag("damage", 10, 0, {
    generalTypes: ["Highest"],
    appearAnimation: ID_ANIMATION_HIT,
  });
const self = { target: "SELF" };
const borrowed: Record<
  keyof typeof ACADEMY_ACTION_IMAGES,
  [string, CombatAction["target"], () => ZodAllTags[]]
> = {
  field: [
    "Cinder Field",
    "GROUND",
    () => [
      tag("damage", 2, 3, {
        calculation: "static",
        staticAssetPath: ID_ACADEMY_CINDER_FIELD,
        groundStyle: "DECAL",
        groundFeather: 0.06,
      }),
    ],
  ],
  tonic: [
    "Last Tonic",
    "SELF",
    () => [tag("heal", 45, 0, { appearAnimation: ID_ANIMATION_HEAL })],
  ],
  wave: ["Chakra Wave", "OTHER_USER", () => [hit()]],
  expose: ["Expose", "OTHER_USER", () => [tag("increasedamagetaken", 60)]],
  renew: ["Regeneration", "SELF", () => [tag("heal", 10, 2)]],
  bind: ["Bind", "OTHER_USER", () => [tag("stun", 100, 1, { apReduction: 100 })]],
  ward: [
    "Immunity",
    "SELF",
    () => [
      tag("immunity", 100, 3, { blocks: "buffprevent" }),
      tag("buffprevent", 100, 2),
    ],
  ],
  flash: ["Flash Focus", "SELF", () => [tag("increasedamagegiven", 50, 1)]],
  pierce: [
    "Pierce",
    "OTHER_USER",
    () => [
      tag("pierce", 10, 0, {
        generalTypes: ["Highest"],
        appearAnimation: ID_ANIMATION_HIT,
      }),
    ],
  ],
  ember: [
    "Ember Fang",
    "OTHER_USER",
    () => [hit(), tag("vamp", 30, 0), tag("afterburn", 10, 2)],
  ],
  feast: ["Feast", "SELF", () => [tag("lifesteal", 25), tag("consume", 25)]],
  mirror: ["Mirror Guard", "SELF", () => [tag("absorb", 30), tag("reflect", 25)]],
  siphon: ["Siphon", "SELF", () => [tag("siphon", 30)]],
  wound: [
    "Open Wound",
    "OTHER_USER",
    () => [hit(), tag("wound", 20), tag("damage", 2, 3, { calculation: "static" })],
  ],
  drain: ["Pool Drain", "OTHER_USER", () => [tag("drain", 3)]],
  // Prevention only applies to effects created after the casting round.
  seal: [
    "Heal Prevent",
    "OTHER_USER",
    () => [tag("healprevent", 100, 3, { instant: false })],
  ],
  guard: ["Heavy Guard", "SELF", () => [tag("decreasedamagetaken", 30)]],
  strike: ["Reckless Strike", "OTHER_USER", () => [hit(), tag("recoil", 80, 1, self)]],
};

const replyEffects = (lesson: CombatLesson, round: number) => {
  if (lesson === "Layering" && round % 2 === 1) return [tag("clear", 100, 0)];
  if (lesson === "Nanu" || (lesson === "Raccoon" && round === 2))
    return [tag("heal", 100, 0, { ...self, appearAnimation: ID_ANIMATION_HEAL })];
  if (lesson === "Adaptation" || (lesson === "Raccoon" && round >= 3))
    return [tag("decreasedamagetaken", 90, 3, self)];
  return [];
};

/** Both the action picker and the authoritative server lookup use this practice loadout. */
export function lessonActions(
  lesson: CombatLesson,
  round: number,
  user: ReturnedUserState,
  actions: CombatAction[],
  ap: number,
) {
  const plan = curriculum[lesson];
  const moves = new Set([...plan.steps.map(([move]) => move), ...(plan.choices ?? [])]);
  const result = actions.filter(
    (a) =>
      ["wait", "move", "basicAttack"].includes(a.id) ||
      (!user.isAi && (moves.has(a.id as LessonMove) || (a.id === "flee" && ap > 0))),
  );
  if (user.isAi) {
    const attack = result.find((a) => a.id === "basicAttack");
    if (attack) attack.effects = [...attack.effects, ...replyEffects(lesson, round)];
    return result;
  }
  const exit = result.find((a) => a.id === "flee");
  if (exit)
    Object.assign(exit, {
      name: "Leave lesson",
      healthCost: 0,
      actionCostPerc: ap,
      effects: [FleeTag.parse({ power: 100, rounds: 0 })],
    });
  for (const id of moves) {
    const action = borrowedLessonAction(id, user);
    if (action && (action.type !== "item" || (action.lastUsedRound ?? 0) <= 0))
      result.push(action);
  }
  return result;
}

/** Practice supplies still have a history entry after they leave the action bar. */
export function borrowedLessonAction(
  id: string,
  user: ReturnedUserState,
): CombatAction | undefined {
  if (!Object.hasOwn(borrowed, id)) return;
  const key = id as keyof typeof borrowed;
  const lastUsedRound =
    user.basicActions?.find((a) => a.id === id)?.lastUsedRound ?? -10;
  const item = id === "tonic";
  const [name, target, effects] = borrowed[key];
  return {
    id,
    name,
    image: ACADEMY_ACTION_IMAGES[key],
    target,
    effects: effects(),
    // Only a move against another fighter needs a name alongside the tile.
    battleDescription:
      target === "OTHER_USER" ? `%user uses ${name} on %target` : `%user uses ${name}`,
    type: item ? "item" : "jutsu",
    quantity: item ? 1 : undefined,
    description: item
      ? "One dose per attempt. Using it consumes your only supply."
      : undefined,
    method: "SINGLE",
    range: target === "SELF" ? 0 : 4,
    healthCost: 0,
    chakraCost: item ? 0 : LESSON_CHAKRA_COST,
    staminaCost: 0,
    actionCostPerc: 20,
    updatedAt: 0,
    cooldown: item ? 0 : 2,
    originalCooldown: item ? 0 : 2,
    lastUsedRound,
    level: user.level,
  };
}

/** The crossing drill leaves space for a final step before striking. */
export const lessonJumpDistance = (lesson: CombatLesson) =>
  lesson === "Crossing" ? 2 : 1;

/** Keep the instructor and scorer on the same step when a one-round boost expires. */
export function currentLessonProgress(
  battle: CompleteBattle | ReturnedBattle,
  playerId: string,
) {
  const { combatLesson, lessonProgress } = battle.extraState;
  if (!combatLesson || !lessonProgress || battle.activeUserId !== playerId)
    return lessonProgress;
  const { steps, stanceFinish } = curriculum[combatLesson];
  if (!stanceFinish) return lessonProgress;
  const strike = steps.length - 1;
  if (lessonProgress.step !== strike) return lessonProgress;
  const ready =
    hasActiveEffectOfType(playerId, battle.usersEffects, "increasedamagegiven") &&
    (stanceFinish === "boost" ||
      hasActiveEffectOfType(
        battle.usersState.find((user) => user.isAi)?.userId,
        battle.usersEffects,
        "increasedamagetaken",
      ));
  if (ready) return lessonProgress;
  return {
    step: steps.findIndex(([move]) => move === "offensiveStance"),
    feedback:
      "Your boost wore off. Take Offensive Stance again, then strike on your next turn.",
  };
}

/** Record only resolved actions. Aim and position matter even when the action itself was legal. */
export function recordLessonMove(
  battle: CompleteBattle,
  actorId: string,
  action: CombatAction,
  x: number,
  y: number,
  effects: ActionEffect[],
) {
  const lesson = battle.extraState.combatLesson;
  const player = battle.usersState.find((u) => u.userId === actorId);
  const foe = battle.usersState.find((u) => u.isAi);
  if (!lesson || !player || !foe) return;
  const plan = curriculum[lesson];
  const step = currentLessonProgress(battle, actorId)?.step ?? 0;
  const expected = plan.steps[step]?.[0];
  // In the counter drill handing over the turn only invites a hit. Lemu can spend
  // her turn moving, and the student may already have a shield from a prior hit.
  if (player.isAi) {
    if (
      lesson === "Counters" &&
      expected === "wait" &&
      action.id === "basicAttack" &&
      effects.some(({ hp }) => hp?.userId === actorId && hp.amount < 0) &&
      hasActiveEffectOfType(
        battle.usersState.find((u) => !u.isAi)?.userId,
        battle.usersEffects,
        "siphon",
      )
    )
      battle.extraState.lessonProgress = { step: step + 1 };
    return;
  }
  if (action.type !== "basic") {
    player.basicActions = player.basicActions.filter((a) => a.id !== action.id);
    player.basicActions.push({ id: action.id, lastUsedRound: battle.round });
  }
  if (lesson === "Counters" && expected === "wait") return;
  const distance = oddQHexDistance(x, y, foe.longitude, foe.latitude);
  const valid =
    action.id === expected &&
    (expected !== "field" || distance === 0) &&
    (expected !== "move" || (lesson === "Recovery" ? distance > 1 : distance === 1)) &&
    (expected !== "replacementTechnique" || distance === lessonJumpDistance(lesson));
  // Spending the last AP hands the turn to Lemu just like pressing End Turn.
  const next = step + Number(valid);
  const autoEnd =
    lesson !== "Counters" &&
    player.actionPoints === 0 &&
    action.id !== "wait" &&
    action.id !== "flee" &&
    plan.steps[next]?.[0] === "wait";
  const feedback =
    valid || autoEnd || !expected
      ? undefined
      : lessonFeedback(action.id, plan, expected);
  battle.extraState.lessonProgress = { step: next + Number(autoEnd), feedback };
}

function lessonFeedback(id: string, plan: LessonPlan, expected: LessonMove) {
  switch (id) {
    case "field":
      return expected === "field"
        ? "The field missed. Target the tile under the rival."
        : plan.tip;
    case "move":
      // Closing a replay gap is part of the current step. Keep its specific hint.
      return expected === "move" ? plan.goal : undefined;
    case "replacementTechnique":
      return `Check the distance to your rival. ${plan.goal}`;
    case "cleanse":
      return "Cleanse only removes penalties on you. Inspect the rival's benefits.";
    case "clear":
      return "Clear only removes benefits on the rival. Check your own penalties.";
    case "bind":
      return "Inspect Stun Prevent before spending AP on control.";
    case "wait":
      // Lemu has already replied by the time the player sees the next hint.
      return undefined;
    default:
      return plan.practiceTip ?? plan.tip;
  }
}
