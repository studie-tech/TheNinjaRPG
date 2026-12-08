import { AutoBattleTypes, type BattleType } from "@/drizzle/constants";
import { stillInBattle } from "@/libs/combat/inBattle";
import type {
  BattleUserState,
  CombatAction,
  ReturnedUserState,
  UserEffect,
} from "@/libs/combat/types";
import { getActiveTargetEffects, isEffectEnabled } from "@/libs/combat/util";
import { isPositiveUserEffect, type ZodAllTags } from "@/validators/combat";

/** Structural battle slice shared by server, client, masking, and test helpers. */
export type PuppetBattleContext = {
  usersState: ReturnedUserState[];
  usersEffects?: UserEffect[];
  round?: number;
  activeUserId?: string | null;
  battleType?: BattleType;
  extraState?: {
    tournamentAiOnly?: boolean;
    kageMatch?: { ai?: boolean };
  };
};

/** Whether an AI combatant has the staff-configured puppet immunity flag enabled. */
export const isPuppetImmune = (
  target: Pick<BattleUserState, "isAi" | "preventPuppet">,
): boolean => Boolean(target.isAi && target.preventPuppet);

/** Resolve the caster and effective controller behind a puppet effect, or null if gone. */
export const resolvePuppetCreator = (
  usersState: ReturnedUserState[],
  casterId: string,
): { creator: ReturnedUserState; controller: ReturnedUserState } | null => {
  const creator = usersState.find((u) => u.userId === casterId);
  if (!creator || !stillInBattle(creator) || creator.leftBattle) return null;
  if (creator.isSummon && creator.isPiloted) {
    const owner = usersState.find((u) => u.userId === creator.controllerId);
    if (!owner || !stillInBattle(owner) || owner.leftBattle) return null;
    return { creator, controller: owner };
  }
  return { creator, controller: creator };
};

/** Whether this puppet controller drives the puppet manually rather than via AI rules. */
export const isPuppetHumanControlled = (
  battle: Pick<PuppetBattleContext, "battleType" | "extraState">,
  controller: Pick<BattleUserState, "isAi" | "isAutoCombat">,
): boolean =>
  !controller.isAi &&
  !controller.isAutoCombat &&
  (!battle.battleType || !AutoBattleTypes.includes(battle.battleType)) &&
  !battle.extraState?.tournamentAiOnly &&
  !battle.extraState?.kageMatch?.ai;

const PUPPET_NON_BUFF_POSITIVE_TYPES = new Set(["move", "summon"]);
const PUPPET_EXTRA_BUFF_TYPES = new Set([
  "cleanse",
  "clearprevent",
  "diffuse",
  "finalstand",
  "injectjutsus",
]);

/**
 * Whether a SELF-targeted effect cast by a puppeted combatant is a beneficial buff
 * or heal that should resolve on the puppeteer instead of the puppet.
 */
export const isPuppetRedirectedBuff = (tag: ZodAllTags): boolean => {
  if (PUPPET_NON_BUFF_POSITIVE_TYPES.has(tag.type)) return false;
  if ("power" in tag && typeof tag.power === "number" && tag.power < 0) return false;
  return isPositiveUserEffect(tag) || PUPPET_EXTRA_BUFF_TYPES.has(tag.type);
};

/** Clamp an effect's configured control AP into PuppetTag's valid [10, 100] range. */
export const getPuppetApBudget = (effect: UserEffect): number => {
  const raw =
    "apControl" in effect && typeof effect.apControl === "number"
      ? effect.apControl
      : 10;
  return Math.min(100, Math.max(10, Math.floor(raw)));
};

/**
 * Whether `controllerUserId` already holds an unexpired puppet effect (including a
 * pending non-instant cast from this round) on any living combatant.
 */
export const hasActivePuppetByController = (
  battle: PuppetBattleContext,
  controllerUserId: string,
  excludeEffectId?: string,
): boolean => {
  const effects = battle.usersEffects ?? [];
  return effects.some((effect) => {
    if (effect.type !== "puppet" || effect.isNew || effect.id === excludeEffectId) {
      return false;
    }
    if (effect.rounds !== undefined && effect.rounds <= 0) return false;
    if (!isEffectEnabled(effect, effects)) return false;
    const target = battle.usersState.find((u) => u.userId === effect.targetId);
    if (!target || !stillInBattle(target) || target.leftBattle) return false;
    const resolved = resolvePuppetCreator(battle.usersState, effect.creatorId);
    return resolved?.controller.userId === controllerUserId;
  });
};

/**
 * True when an action's non-visual, non-self tags are exclusively `puppet`.
 * Mixed actions (e.g. Damage + Puppet) still resolve their other tags even when
 * the puppeteer cap refuses the puppet portion.
 */
export const isPurePuppetAction = (action: Pick<CombatAction, "effects">): boolean => {
  const activeTags = action.effects.filter(
    (tag) => tag.type !== "visual" && tag.target !== "SELF",
  );
  return activeTags.length > 0 && activeTags.every((tag) => tag.type === "puppet");
};

/**
 * Pre-cast guard refusing a pure-puppet action when the caster already holds an
 * active puppet, so the cast spends no pools or AP. Mirrors summonActionBlockedReason.
 */
export const puppetActionBlockedReason = (
  action: Pick<CombatAction, "effects">,
  actor: Pick<BattleUserState, "userId">,
  battle: PuppetBattleContext,
): string | null => {
  if (!isPurePuppetAction(action)) return null;
  const resolved = resolvePuppetCreator(battle.usersState, actor.userId);
  if (!resolved) return null;
  if (hasActivePuppetByController(battle, resolved.controller.userId)) {
    return "You can only control one puppet at a time";
  }
  return null;
};

/**
 * Return the active, unfinished `puppet` effect currently controlling `targetId`
 * for `battle.round`, or null when the target is not in an active puppet phase.
 */
export const getActivePuppetEffect = (
  battle: PuppetBattleContext | null | undefined,
  targetId: string | null | undefined,
): UserEffect | null => {
  if (!battle?.usersEffects || !targetId) return null;
  const round = battle.round ?? 0;
  const candidates = getActiveTargetEffects(battle.usersEffects, targetId, "puppet");
  for (const effect of candidates) {
    if (effect.rounds !== undefined && effect.rounds <= 0) continue;
    if (effect.creatorId === targetId) continue;
    if (effect.puppetState?.round === round && effect.puppetState.finished) continue;
    if (!resolvePuppetCreator(battle.usersState, effect.creatorId)) continue;
    return effect;
  }
  return null;
};

/** Resolve active puppet control metadata for `targetId`, or null when unpuppeted. */
export const resolvePuppetController = (
  battle: PuppetBattleContext | null | undefined,
  targetId: string | null | undefined,
): {
  effect: UserEffect;
  creator: ReturnedUserState;
  controller: ReturnedUserState;
  isHumanControlled: boolean;
} | null => {
  if (!battle) return null;
  const effect = getActivePuppetEffect(battle, targetId);
  if (!effect) return null;
  const resolved = resolvePuppetCreator(battle.usersState, effect.creatorId);
  if (!resolved) return null;
  return {
    effect,
    creator: resolved.creator,
    controller: resolved.controller,
    isHumanControlled: isPuppetHumanControlled(battle, resolved.controller),
  };
};

/** Remaining puppet control AP for `targetId` this round, or null when not puppeted. */
export const getPuppetRemainingAp = (
  battle: PuppetBattleContext | null | undefined,
  targetId: string | null | undefined,
): number | null => {
  const effect = getActivePuppetEffect(battle, targetId);
  if (!effect || !battle) return null;
  const round = battle.round ?? 0;
  if (effect.puppetState?.round === round) {
    return Math.max(0, effect.puppetState.remainingAp);
  }
  return getPuppetApBudget(effect);
};

/** Whether `targetId` is currently in an active, unfinished puppet phase. */
export const isActorPuppeted = (
  battle: PuppetBattleContext | null | undefined,
  targetId: string | null | undefined,
): boolean => getActivePuppetEffect(battle, targetId) !== null;

/**
 * Whether `viewerUserId` is manually controlling `targetId` as a puppet right now.
 * Scoped to `battle.activeUserId === targetId` so opponent loadouts stay masked
 * outside the active puppet phase.
 */
export const isPuppetControlledBy = (
  battle: PuppetBattleContext | null | undefined,
  targetId: string | null | undefined,
  viewerUserId: string | null | undefined,
): boolean => {
  if (!battle || !targetId || !viewerUserId) return false;
  if (battle.activeUserId !== targetId) return false;
  const puppet = resolvePuppetController(battle, targetId);
  return (
    !!puppet && puppet.isHumanControlled && puppet.controller.userId === viewerUserId
  );
};

/** Deduct spent AP from the active puppet budget for the current round. */
export const consumePuppetAp = (
  battle: PuppetBattleContext,
  targetId: string,
  actionCost: number,
): { puppetEnded: boolean } => {
  const effect = getActivePuppetEffect(battle, targetId);
  if (!effect) return { puppetEnded: false };
  const round = battle.round ?? 0;
  const current =
    effect.puppetState?.round === round
      ? effect.puppetState.remainingAp
      : getPuppetApBudget(effect);
  const nextRemaining = Math.max(0, current - Math.max(0, actionCost));
  const finished = nextRemaining <= 0;
  effect.puppetState = {
    round,
    remainingAp: nextRemaining,
    finished,
  };
  return { puppetEnded: finished };
};

/** End the active puppet phase for the current round, returning remaining AP to the target. */
export const finishPuppetPhase = (
  battle: PuppetBattleContext,
  targetId: string,
): boolean => {
  const effect = getActivePuppetEffect(battle, targetId);
  if (!effect) return false;
  effect.puppetState = {
    round: battle.round ?? 0,
    remainingAp: 0,
    finished: true,
  };
  return true;
};

/**
 * Expire active puppet effects whose creator has died, fled, left, or vanished,
 * returning target and creator names for the battle log. Mirrors spliceOrphanedSummons.
 */
export const expireOrphanedPuppets = (
  battle: PuppetBattleContext,
): { targetUsername: string; creatorUsername: string }[] => {
  const effects = battle.usersEffects ?? [];
  const freed: { targetUsername: string; creatorUsername: string }[] = [];
  for (const effect of effects) {
    if (effect.type !== "puppet") continue;
    if (effect.rounds !== undefined && effect.rounds <= 0) continue;
    if (resolvePuppetCreator(battle.usersState, effect.creatorId)) continue;
    effect.rounds = 0;
    const target = battle.usersState.find((u) => u.userId === effect.targetId);
    const creator = battle.usersState.find((u) => u.userId === effect.creatorId);
    if (target && stillInBattle(target)) {
      freed.push({
        targetUsername: target.username,
        creatorUsername: creator?.username ?? "their puppeteer",
      });
    }
  }
  return freed;
};
