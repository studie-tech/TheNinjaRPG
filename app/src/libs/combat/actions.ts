import type { Grid } from "honeycomb-grid";
import { nanoid } from "nanoid";
import type { AttackTarget, ElementName, UserRank } from "@/drizzle/constants";
import {
  BASIC_MOVE_AP_COST,
  ELEMENTAL_SEAL_AP_COST,
  ID_ANIMATION_HEAL,
  ID_ANIMATION_HIT,
  ID_SFX_CLEANSE,
  ID_SFX_CLEAR,
  ID_SFX_HEAL,
  ID_SFX_HIT,
  ID_SFX_MOVE,
  IMG_BASIC_ATTACK,
  IMG_BASIC_CLEANSE,
  IMG_BASIC_CLEAR,
  IMG_BASIC_DEFENSIVE_STANCE,
  IMG_BASIC_FLEE,
  IMG_BASIC_HEAL,
  IMG_BASIC_MEDITATE,
  IMG_BASIC_MOVE,
  IMG_BASIC_OFFENSIVE_STANCE,
  IMG_BASIC_REPLACEMENT_TECHNIQUE,
  IMG_BASIC_WAIT,
  NonActionItemTypes,
  PET_BATTLE_CONFIG,
  PRACTICE_BATTLE_TYPES,
  RankedBattleTypes,
  SAGE_MODE_ACTIVATION_JUTSU_ID,
  SAGE_MODE_DISABLED_BATTLES,
  TEMPORAL_AP_DELTA,
} from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import { applyBloodrightChanges } from "@/libs/bloodrightEffects";
import { spriteActionAnimation } from "@/libs/characterSprites/actions";
import { capturedActorAppearance } from "@/libs/characterSprites/actor";
import { withCapturedSpriteEquipment } from "@/libs/characterSprites/appearance";
import type { BattleJutsu } from "@/libs/combat/catalog";
import { BARRIER_DAMAGE_TAG_TYPES, COMBAT_SECONDS } from "@/libs/combat/constants";
import { resolveElementalDamage } from "@/libs/combat/elementalDamage";
import { combatFootprintRadius, occupiesCombatTile } from "@/libs/combat/footprint";
import { recordMasteryUsage } from "@/libs/combat/mastery";
import { areBattleAllies, fitsBattleUsage } from "@/libs/combat/participants";
import { hasInstantPotency, resolvePotencyTags } from "@/libs/combat/potency";
import { applyEffects, checkFriendlyFire } from "@/libs/combat/process";
import {
  consumePuppetAp,
  finishPuppetPhase,
  getPuppetRemainingAp,
  isActorPuppeted,
  isPuppetRedirectedBuff,
  resolvePuppetController,
} from "@/libs/combat/puppet";
import { SHARED_COOLDOWN_GROUPS } from "@/libs/combat/sharedCooldown";
import { getPower, realizeTag, updateStatUsage } from "@/libs/combat/tags";
import {
  calcApReduction,
  getTurnControl,
  hasNoAvailableActions,
} from "@/libs/combat/turn";
import type {
  BasicActions,
  BattleEffect,
  BattleUserItem,
  BattleUserJutsu,
  BattleUserState,
  CombatAction,
  CompleteBattle,
  GroundEffect,
  ReturnedBattle,
  ReturnedUserState,
  SharedCooldownLock,
  UserEffect,
} from "@/libs/combat/types";
import {
  calcPoolCost,
  findBarrier,
  getActionAffectedTiles,
  getActiveTargetEffects,
  getBarriersBetween,
  getEffectStackKey,
  getItem,
  getItemCombatLevel,
  getJutsu,
  getJutsuReskin,
  getUserElementalSeal,
  isEffectActive,
  isEffectEnabled,
  isUserDisarmed,
  isUserImmobilized,
  isUserStealthed,
  isUserSummonPrevented,
  wearBattleItem,
} from "@/libs/combat/util";
import { fortifiedEffects } from "@/libs/fortify";
import type { TerrainHex } from "@/libs/hexgrid";
import { getPossibleActionTiles, PathCalculator } from "@/libs/hexgrid";
import { calcCombatHealPercentage } from "@/libs/hospital";
import { applyLinkedJutsuReskin } from "@/libs/jutsu/reskins";
import { jutsuMasteryTypes } from "@/libs/jutsuMastery";
import { hasMasteryRequirements, hasUsableDurability } from "@/libs/mastery";
import { getSageDailyCap, getSageModeActivationCost } from "@/libs/sageMode";
import { hasRequiredSkill } from "@/libs/skillRequirements";
import { spriteActionKey } from "@/libs/spriteAnimations";
import {
  CleanseTag,
  ClearTag,
  DamageTag,
  DecreaseCooldownTag,
  DecreaseDamageTakenTag,
  FleeTag,
  HealTag,
  IncreaseCooldownTag,
  IncreaseDamageGivenTag,
  IncreaseRangeTag,
  InjectJutsusTag,
  MoveTag,
} from "@/validators/combat";
import { stillInBattle } from "./inBattle";
import { lessonActions, recordLessonMove } from "./lessonActions";

/** Distinguishes owned item copies in selection while retaining catalog action IDs. */
export const getActionSelectionId = (action: Pick<CombatAction, "id" | "userItemId">) =>
  action.userItemId ?? action.id;

/** History needs the wait icon and label even after the actor has spent their AP. */
const waitAction = (
  availableActionPoints: number,
  isPuppeted: boolean,
): CombatAction => ({
  id: "wait",
  name: isPuppeted ? "End Puppet Control" : "End Turn",
  image: IMG_BASIC_WAIT,
  battleDescription: isPuppeted
    ? "%user is released from puppet control"
    : "%user stands and does nothing",
  type: "basic",
  target: "SELF",
  method: "SINGLE",
  healthCost: 0,
  chakraCost: 0,
  staminaCost: 0,
  actionCostPerc: isPuppeted ? 0 : availableActionPoints,
  range: 0,
  updatedAt: Date.now(),
  cooldown: 0,
  originalCooldown: 0,
  effects: [],
});

const releaseText = " releases puppet control of ";

/**
 * Both end-turn and release are logged as wait. Only the public description
 * identifies an early release after control has returned to the player.
 */
export const recordedWait = (description: string) =>
  waitAction(0, description.includes(releaseText));

/**
 * Given a user, return a list of actions that the user can perform
 */
export const availableUserActions = (
  battle: ReturnedBattle | undefined | null,
  userId: string | undefined,
  basicMoves = true,
  hideCooldowned = false,
): CombatAction[] => {
  const usersState = battle?.usersState;
  const user = usersState?.find((u) => u.userId === userId);
  const { availableActionPoints } = actionPointsAfterAction(user, battle);
  const isStealth = isUserStealthed(userId, battle?.usersEffects);
  const isStudent = user?.rank === "STUDENT";
  const isSummonPrevented = isUserSummonPrevented(userId, battle?.usersEffects);
  const isDisarmed = isUserDisarmed(userId, battle?.usersEffects);
  const isImmobilized = isUserImmobilized(userId, battle?.usersEffects);
  const elementalSeal = getUserElementalSeal(userId, battle?.usersEffects);
  const basicActions = getActiveBasicActions(battle, user);
  // Initiation distinguishes missing content from replacements removed by use gates.
  // Older snapshots resolve existence from their equipped record and catalog.
  const replacesBasicAttack =
    !!user?.isAi &&
    !user.isVillageDutyCopy &&
    !!user.basicAttackJutsuId &&
    (user.hasBasicAttackReplacement ??
      (!!battle &&
        !!getJutsu(battle, user.basicAttackJutsuId) &&
        user.jutsus?.some(
          (jutsu) => jutsu.jutsuId === user.basicAttackJutsuId && jutsu.equipped,
        )));
  const isRankedBattle = !!battle && RankedBattleTypes.includes(battle.battleType);
  // Ranked and authored AI loadouts bypass mastery gates even when penalties or
  // level scaling lower their battle masteries below the requirements.
  const skipsMasteryGates = (user?.isAi && !user.isVillageDutyCopy) || isRankedBattle;
  // A player-piloted summon or puppeted opponent must not hand its controller
  // an extra basic Clear/Cleanse on an independent cooldown. Gated here so the
  // UI and the server-side action lookup in the combat router both lose it.
  const isPilotedSummon = !!user?.isSummon && !!user?.isPiloted;
  const isPuppeted = !!battle && !!userId && isActorPuppeted(battle, userId);
  // War Camp commanders are AI: PvE-only content is allowed there (content filter only).
  const aiEncounter = !!battle?.extraState.aiEncounter;

  // Keep granted records for cooldown bookkeeping; only enabled grants expose actions.
  if (battle && user) {
    user.jutsus = handleInjectedJutsus(battle, user);
  }
  const enabledInjectedJutsuIds = new Set(
    battle?.usersEffects
      .filter(
        (effect) =>
          effect.type === "injectjutsus" &&
          effect.targetId === userId &&
          isEffectEnabled(effect, battle.usersEffects),
      )
      .flatMap((effect) => InjectJutsusTag.parse(effect).jutsuIds),
  );

  // Concatenate all actions
  let availableActions = [
    ...(basicMoves && !isStealth && !replacesBasicAttack
      ? [basicActions.basicAttack]
      : []),
    ...(basicMoves && !isStealth ? [basicActions.basicMeditate] : []),
    ...(!isImmobilized ? [basicActions.basicMove] : []),
    ...(basicMoves && !isStealth && !isStudent
      ? [
          basicActions.basicHeal,
          ...(!isPilotedSummon && !isPuppeted
            ? [basicActions.basicClear, basicActions.basicCleanse]
            : []),
          basicActions.basicOffensiveStance,
          basicActions.basicDefensiveStance,
        ]
      : []),
    ...(!isImmobilized && !isStudent ? [basicActions.basicReplacementTechnique] : []),
    ...(basicMoves &&
    !isStealth &&
    !isStudent &&
    !battle?.extraState.dungeon &&
    !isPuppeted
      ? [basicActions.basicFlee]
      : []),
    ...(availableActionPoints && availableActionPoints > 0
      ? [waitAction(availableActionPoints, isPuppeted)]
      : []),
    ...(user?.jutsus && battle
      ? user.jutsus
          .filter((userjutsu) => {
            const jutsu = getJutsu(battle, userjutsu.jutsuId);
            if (!jutsu) return false;
            // Sage Activation is granted by equipped-mode eligibility, not an inject tag.
            if (
              userjutsu.origin === "injected" &&
              jutsu.id !== SAGE_MODE_ACTIVATION_JUTSU_ID &&
              !enabledInjectedJutsuIds.has(jutsu.id)
            )
              return false;
            // Separate companion balance from every player, AI and summon loadout,
            // including injected actions and snapshots saved before content edits.
            if ((jutsu.jutsuType === "PETS") !== Boolean(user.petId)) return false;
            if (
              jutsu.requiredPetSpeciesId &&
              jutsu.requiredPetSpeciesId !== user.petSpeciesId
            )
              return false;

            if (!fitsBattleUsage(battle.battleType, jutsu.battleUsageType, aiEncounter))
              return false;
            // Stealth prevents all jutsu, including defensive and support actions.
            if (isStealth) return false;
            // Puppeted opponents cannot be forced to flee or burn daily Sage Mode activations.
            if (isPuppeted) {
              if (jutsu.id === SAGE_MODE_ACTIVATION_JUTSU_ID) return false;
              if (jutsu.effects.some((e: { type: string }) => e.type === "flee"))
                return false;
            }
            // Filter out summon jutsu when summonPrevent is active
            if (isSummonPrevented) {
              const hasSummonTag = jutsu.effects.some(
                (e: { type: string }) => e.type === "summon",
              );
              if (hasSummonTag) return false;
            }
            // Filter out weapon-required jutsu when disarmed
            if (isDisarmed && jutsu.jutsuWeapon !== "NONE") {
              return false;
            }
            if (!skipsMasteryGates && !hasMasteryRequirements(user, jutsu)) {
              return false;
            }
            // Filter out movement and swap jutsu when immobilized
            if (isImmobilized) {
              const hasMoveTag = jutsu.effects.some(
                (e: { type: string }) => e.type === "move" || e.type === "swap",
              );
              if (hasMoveTag) return false;
            }
            // Elemental Seal hides jutsu costing exactly ELEMENTAL_SEAL_AP_COST that
            // are elemental by classification, an elementaldamage tag or any
            // non-None tag element.
            if (!elementalSeal || jutsu.actionCostPerc !== ELEMENTAL_SEAL_AP_COST)
              return true;
            const isElemental =
              (jutsu.elementClassification != null &&
                jutsu.elementClassification !== "None") ||
              jutsu.effects.some(
                (effect) =>
                  effect.type === "elementaldamage" ||
                  ("elements" in effect &&
                    effect.elements?.some((element) => element !== "None")),
              );
            return !isElemental;
          })
          .map((uj) => {
            const action = userJutsuToAction(uj, battle, user.userId);
            if (uj.jutsuId === SAGE_MODE_ACTIVATION_JUTSU_ID && user.sageModeId) {
              const mode = battle.extraState.sageModes?.[user.sageModeId];
              action.image = mode?.image ?? action.image;
              // Nullish, not ||: a low per-mode cost is legitimate, and an undefined
              // actionCostPerc would make the action free rather than fall back.
              action.actionCostPerc = mode?.actionCostPerc ?? action.actionCostPerc;
              // Per-mode activation line; blank/null falls back to the injected default.
              action.battleDescription =
                mode?.battleDescription || action.battleDescription;
            }
            return action;
          })
      : []),
    ...(user?.items && battle
      ? user.items
          .filter((ui) => {
            if (ui.quantity <= 0) return false;
            const item = getItem(battle, ui.itemId);
            if (!item) return false;
            if (item.preventBattleUsage) return false;
            if (isPuppeted && item.destroyOnUse) return false;
            if (!fitsBattleUsage(battle.battleType, item.battleUsageType, aiEncounter))
              return false;
            if (NonActionItemTypes.includes(item.itemType)) return false;
            if (ui.equipped === "NONE") return false;
            if (!skipsMasteryGates && !hasMasteryRequirements(user, item)) {
              return false;
            }
            const itemEffects = [...item.effects, ...(ui.imbuementEffects ?? [])];
            if (
              isImmobilized &&
              itemEffects.some((e: { type: string }) => e.type === "swap")
            ) {
              return false;
            }
            if (
              isPuppeted &&
              itemEffects.some((e: { type: string }) => e.type === "flee")
            ) {
              return false;
            }
            if (item.itemType === "WEAPON") {
              // Hide weapons when disarmed
              if (isDisarmed) return false;
              return hasUsableDurability(ui, item);
            }
            return true;
          })
          .map((ui) => userItemToAction(ui, user, battle))
      : []),
  ];
  // Surface the sage-mode Activation inline with the basic actions. It stays a
  // jutsu-typed action (combat lookup/processing depends on that); only its list
  // position moves — out of the jutsu tail, to the end of the basic-action region.
  const sageActivationIdx = availableActions.findIndex(
    (a) => a.id === SAGE_MODE_ACTIVATION_JUTSU_ID,
  );
  if (sageActivationIdx > -1) {
    const [sageActivation] = availableActions.splice(sageActivationIdx, 1);
    if (sageActivation) {
      // Insert right after the last basic action (i.e. before the first non-basic entry)
      // so it stays with the basics even when the user has no other jutsu/item.
      const firstNonBasicIdx = availableActions.findIndex((a) => a.type !== "basic");
      availableActions.splice(
        firstNonBasicIdx === -1 ? availableActions.length : firstNonBasicIdx,
        0,
        sageActivation,
      );
    }
  }
  // If we only have move & end turn action, also add basic attack
  // If only 'move' and 'endTurn' actions are available, also add 'basicAttack'
  if (
    !isStealth &&
    !replacesBasicAttack &&
    availableActions.length === 2 &&
    availableActions.some((a) => a.id === "move") &&
    availableActions.some((a) => a.id === "wait")
  ) {
    availableActions.push(basicActions.basicAttack);
  }
  if (battle?.extraState.combatLesson && user)
    availableActions = lessonActions(
      battle.extraState.combatLesson,
      battle.round,
      user,
      availableActions,
      availableActionPoints ?? 0,
    );
  // If we hide cooldowns, hide then
  if (hideCooldowned) {
    availableActions = availableActions.filter((a) => {
      if (a.cooldown && a.cooldown > 0 && a.lastUsedRound) {
        const roundsPassed = (battle?.round || 0) - a.lastUsedRound;
        return roundsPassed >= a.cooldown;
      }
      return true;
    });
  }
  // If cooldowns are up, then update cooldown setting to original value
  availableActions = availableActions.map((a) => {
    if (a.cooldown && a.cooldown > 0 && a.lastUsedRound) {
      const roundsPassed = (battle?.round || 0) - a.lastUsedRound;
      if (roundsPassed >= a.cooldown) {
        a.cooldown = a.originalCooldown;
        a.lastUsedRound = -a.originalCooldown;
        const entry =
          a.type === "jutsu"
            ? user?.jutsus?.find((j) => j.jutsuId === a.id)
            : a.type === "item"
              ? user?.items?.find((i) => i.id === a.userItemId)
              : undefined;
        if (entry) {
          entry.originalCooldown = a.originalCooldown;
          entry.lastUsedRound = -a.originalCooldown;
        }
      }
    }
    // AI selection and action previews need actor-specific elements without changing the catalog.
    return user
      ? {
          ...a,
          // Preserve authored types, including this owned item's imbuements, for cooldown matching.
          sharedCooldownTags: a.effects.map((tag) => tag.type),
          effects: a.effects.map((tag) => resolveElementalDamage(tag, user)),
        }
      : a;
  });
  // A stale companion in a disabled or non-PvE battle may only yield its turn.
  if (
    user?.petId &&
    (!PET_BATTLE_CONFIG.enabled ||
      !battle ||
      !PET_BATTLE_CONFIG.battleTypes.includes(battle.battleType))
  ) {
    return availableActions.filter((action) => action.id === "wait");
  }
  return availableActions;
};

/**
 * Get the active basic actions for a user. This includes several overrides of the "default" basic actions
 * @param user - The user to get the active basic actions for
 * @returns The active basic actions for the user
 */
export const getActiveBasicActions = (
  battle: ReturnedBattle | undefined | null,
  user: ReturnedUserState | undefined,
): BasicActions => {
  const userId = user?.userId;
  const tracking = user?.basicActions; // Slim BattleBasicAction[] for lastUsedRound tracking
  const base = getDefaultBasicActions(user);

  // Helper to merge lastUsedRound and cooldown override from tracking data into full action
  const mergeTracking = (action: CombatAction): CombatAction => {
    const trackingData = tracking?.find((ba) => ba.id === action.id);
    if (trackingData) {
      return {
        ...action,
        lastUsedRound: trackingData.lastUsedRound,
        // Apply cooldown override from GCD if set, otherwise use base cooldown
        cooldown: trackingData.cooldown ?? action.cooldown,
      };
    }
    return action;
  };

  // Build active actions using base (full CombatAction) merged with tracking data
  const active: BasicActions = {
    basicAttack: mergeTracking(base.basicAttack),
    basicOffensiveStance: mergeTracking(base.basicOffensiveStance),
    basicDefensiveStance: mergeTracking(base.basicDefensiveStance),
    basicHeal: mergeTracking(base.basicHeal),
    basicMeditate: mergeTracking(base.basicMeditate),
    basicMove: mergeTracking(base.basicMove),
    basicReplacementTechnique: mergeTracking(base.basicReplacementTechnique),
    basicClear: mergeTracking(base.basicClear),
    basicCleanse: mergeTracking(base.basicCleanse),
    basicFlee: mergeTracking(base.basicFlee),
  };

  // Collect active, targeted effects once
  const userActiveEffects =
    battle?.usersEffects?.filter(
      (e) => e.targetId === userId && isEffectEnabled(e, battle?.usersEffects),
    ) ?? [];

  // Range bonuses from increaserange tags (per-action)
  const rangeBonusMap: Record<string, number> = userActiveEffects
    .filter((e) => e.type === "increaserange")
    .reduce(
      (acc, e) => {
        const parsed = IncreaseRangeTag.parse(e);
        const { power } = getPower(e);
        parsed.actionsAffected?.forEach((act) => {
          acc[act] = Math.max(acc[act] ?? 0, power);
        });
        return acc;
      },
      {} as Record<string, number>,
    );

  // Apply bonuses to relevant basic actions
  Object.entries(rangeBonusMap).forEach(([aid, bonus]) => {
    if (bonus === 0) return;
    const ba = Object.values(active).find((a) => a.id === aid);
    if (ba?.range !== undefined && ba.range > 0) {
      ba.range += bonus;
    }
  });

  // Cooldown modifications from increasecooldown/decreasecooldown tags (per-action)
  const cooldownModifierMap: Record<string, number> = userActiveEffects
    .filter((e) => e.type === "increasecooldown" || e.type === "decreasecooldown")
    .reduce(
      (acc, e) => {
        const { power } = getPower(e);
        const val = e.type === "increasecooldown" ? power : -power;
        const parsed =
          e.type === "increasecooldown"
            ? IncreaseCooldownTag.parse(e)
            : DecreaseCooldownTag.parse(e);
        parsed.actionsAffected?.forEach((act) => {
          const prev = acc[act];
          acc[act] = prev === undefined ? val : Math.min(val, prev);
        });
        return acc;
      },
      {} as Record<string, number>,
    );

  // Apply modifiers to relevant basic actions
  Object.entries(cooldownModifierMap).forEach(([aid, mod]) => {
    if (mod === 0) return;
    const ba = Object.values(active).find((a) => a.id === aid);
    if (ba) {
      // A basic-action GCD must remain a full shared lock even under cooldown reductions.
      const sharedCooldown = tracking?.find(
        (action) => action.id === aid && action.cooldown !== undefined,
      );
      ba.cooldown = Math.max(sharedCooldown?.cooldown ?? 0, ba.cooldown + mod);
    }
  });

  return active;
};

/**
 * Get the default basic actions for a user
 * @param user - The user to get the basic actions for
 * @returns The basic actions for the user
 */
export const getDefaultBasicActions = (
  user:
    | {
        level?: number;
        basicActions?: { id: string; lastUsedRound?: number }[];
        medicalExperience?: number;
        rank?: UserRank;
      }
    | undefined,
): BasicActions => {
  const healPower = calcCombatHealPercentage(user);
  const basicAttackCooldown = user?.rank === "STUDENT" ? 0 : 1;
  const lastUsed = (id: string, def = -10) =>
    user?.basicActions?.find((ba) => ba.id === id)?.lastUsedRound ?? def;

  return {
    basicAttack: {
      id: "basicAttack",
      name: "Basic Attack",
      image: IMG_BASIC_ATTACK,
      battleDescription: "%user performs a basic physical strike against %target",
      type: "basic" as const,
      target: "OTHER_USER" as const,
      method: "SINGLE" as const,
      healthCost: 0,
      chakraCost: 0,
      staminaCost: 10,
      actionCostPerc: 20,
      range: 1,
      updatedAt: Date.now(),
      cooldown: basicAttackCooldown,
      originalCooldown: basicAttackCooldown,
      lastUsedRound: lastUsed("basicAttack"),
      level: user?.level,
      effects: [
        DamageTag.parse({
          power: 10,
          powerPerLevel: 0.05,
          generalTypes: ["Highest"],
          rounds: 0,
          appearAnimation: ID_ANIMATION_HIT,
          appearSfx: ID_SFX_HIT,
        }),
      ],
    },
    basicOffensiveStance: {
      id: "offensiveStance",
      name: "Offensive Stance",
      image: IMG_BASIC_OFFENSIVE_STANCE,
      battleDescription:
        "%user takes an offensive stance, increasing their offence damage",
      type: "basic" as const,
      target: "SELF" as const,
      method: "SINGLE" as const,
      healthCost: 0,
      chakraCost: 0,
      staminaCost: 0,
      actionCostPerc: 20,
      range: 0,
      updatedAt: Date.now(),
      cooldown: 1,
      originalCooldown: 1,
      lastUsedRound: lastUsed("offensiveStance"),
      level: user?.level,
      effects: [
        IncreaseDamageGivenTag.parse({
          power: 15,
          powerPerLevel: 0,
          calculation: "percentage",
          rounds: 1,
        }),
      ],
    },
    basicDefensiveStance: {
      id: "defensiveStance",
      name: "Defensive Stance",
      image: IMG_BASIC_DEFENSIVE_STANCE,
      battleDescription: "%user takes a defensive stance, reducing damage taken",
      type: "basic" as const,
      target: "SELF" as const,
      method: "SINGLE" as const,
      healthCost: 0,
      chakraCost: 0,
      staminaCost: 0,
      actionCostPerc: 20,
      range: 0,
      updatedAt: Date.now(),
      cooldown: 1,
      originalCooldown: 1,
      lastUsedRound: lastUsed("defensiveStance"),
      level: user?.level,
      effects: [
        DecreaseDamageTakenTag.parse({
          power: 15,
          powerPerLevel: 0,
          calculation: "percentage",
          rounds: 1,
        }),
      ],
    },
    basicHeal: {
      id: "basicHeal",
      name: "Basic Heal",
      image: IMG_BASIC_HEAL,
      battleDescription: "%user uses Basic Heal",
      type: "basic" as const,
      target: "SELF" as const,
      method: "SINGLE" as const,
      healthCost: 0,
      chakraCost: 10,
      staminaCost: 0,
      actionCostPerc: 60,
      range: 0,
      updatedAt: Date.now(),
      cooldown: 5,
      originalCooldown: 5,
      lastUsedRound: lastUsed("basicHeal"),
      level: user?.level,
      effects: [
        HealTag.parse({
          power: healPower,
          powerPerLevel: 0.0,
          calculation: "static",
          rounds: 0,
          poolsAffected: ["Health"],
          appearAnimation: ID_ANIMATION_HEAL,
          appearSfx: ID_SFX_HEAL,
        }),
      ],
    },
    basicMeditate: {
      id: "meditate",
      name: "Meditate",
      image: IMG_BASIC_MEDITATE,
      battleDescription: "%user meditates to restore their chakra and stamina",
      type: "basic" as const,
      target: "SELF" as const,
      method: "SINGLE" as const,
      healthCost: 0,
      chakraCost: 0,
      staminaCost: 0,
      actionCostPerc: 20,
      range: 0,
      updatedAt: Date.now(),
      cooldown: 4,
      originalCooldown: 4,
      lastUsedRound: lastUsed("meditate"),
      level: user?.level,
      effects: [
        HealTag.parse({
          power: 30,
          powerPerLevel: 0.0,
          calculation: "static",
          rounds: 0,
          poolsAffected: ["Chakra", "Stamina"],
          appearAnimation: ID_ANIMATION_HEAL,
          appearSfx: ID_SFX_HEAL,
        }),
      ],
    },
    basicMove: {
      id: "move",
      name: "Move",
      image: IMG_BASIC_MOVE,
      battleDescription: "%user moves on the battlefield",
      type: "basic" as const,
      target: "EMPTY_GROUND" as const,
      method: "SINGLE" as const,
      range: 1,
      updatedAt: Date.now(),
      cooldown: 0,
      originalCooldown: 0,
      lastUsedRound: lastUsed("move", 0),
      healthCost: 0,
      chakraCost: 0,
      staminaCost: 0,
      actionCostPerc: BASIC_MOVE_AP_COST,
      effects: [MoveTag.parse({ power: 100, appearSfx: ID_SFX_MOVE })],
    },
    basicReplacementTechnique: {
      id: "replacementTechnique",
      name: "Replacement Technique",
      image: IMG_BASIC_REPLACEMENT_TECHNIQUE,
      battleDescription:
        "%user uses the replacement technique to reposition on the battlefield",
      type: "basic" as const,
      target: "EMPTY_GROUND" as const,
      method: "SINGLE" as const,
      range: 5,
      updatedAt: Date.now(),
      cooldown: 2,
      originalCooldown: 2,
      lastUsedRound: lastUsed("replacementTechnique"),
      healthCost: 0,
      chakraCost: 0,
      staminaCost: 0,
      actionCostPerc: 20,
      effects: [MoveTag.parse({ power: 100, appearSfx: ID_SFX_MOVE })],
    },
    basicCleanse: {
      id: "cleanse",
      name: "Cleanse",
      image: IMG_BASIC_CLEANSE,
      battleDescription: "%user cleanses all negative effects from self",
      type: "basic" as const,
      target: "SELF" as const,
      method: "SINGLE" as const,
      range: 4,
      updatedAt: Date.now(),
      cooldown: 10,
      originalCooldown: 10,
      lastUsedRound: lastUsed("cleanse"),
      healthCost: 0,
      chakraCost: 0,
      staminaCost: 0,
      actionCostPerc: 60,
      effects: [CleanseTag.parse({ power: 100, appearSfx: ID_SFX_CLEANSE })],
    },
    basicClear: {
      id: "clear",
      name: "Clear",
      image: IMG_BASIC_CLEAR,
      battleDescription: "%user clears all positive effects from %target",
      type: "basic" as const,
      target: "OTHER_USER" as const,
      method: "SINGLE" as const,
      range: 4,
      updatedAt: Date.now(),
      cooldown: 10,
      originalCooldown: 10,
      lastUsedRound: lastUsed("clear"),
      healthCost: 0,
      chakraCost: 0,
      staminaCost: 0,
      actionCostPerc: 60,
      effects: [ClearTag.parse({ power: 100, appearSfx: ID_SFX_CLEAR })],
    },
    basicFlee: {
      id: "flee",
      name: "Flee",
      image: IMG_BASIC_FLEE,
      battleDescription: "%user attempts to flee the battle",
      type: "basic" as const,
      target: "SELF" as const,
      method: "SINGLE" as const,
      range: 0,
      updatedAt: Date.now(),
      cooldown: 0,
      originalCooldown: 0,
      lastUsedRound: lastUsed("flee", 0),
      healthCost: 0.1,
      chakraCost: 0,
      staminaCost: 0,
      actionCostPerc: 100,
      effects: [FleeTag.parse({ power: 20, rounds: 0 })],
    },
  };
};

/**
 * Convert a user item to a combat action
 * @param useritem - The user item to convert
 * @param user - The user to convert the item for
 * @param battle - The battle for looking up item data
 * @returns The combat action
 */
export const userItemToAction = (
  useritem: BattleUserItem,
  user: ReturnedUserState,
  battle: ReturnedBattle | CompleteBattle,
) => {
  const item = getItem(battle, useritem.itemId);
  if (!item) throw new Error(`Item not found: ${useritem.itemId}`);
  const level = getItemCombatLevel(useritem, user);
  return {
    id: item.id,
    userItemId: useritem.id,
    name: useritem.variantName ?? item.name,
    image: useritem.variantImage ?? item.image,
    battleDescription: useritem.variantBattleDescription ?? item.battleDescription,
    type: "item" as const,
    target: item.target,
    method: item.method,
    coordinateTargeting: item.coordinateTargeting,
    methodSize: item.methodSize,
    range: item.range,
    updatedAt: Date.now(),
    cooldown: useritem.originalCooldown,
    originalCooldown: useritem.originalCooldown,
    lastUsedRound: useritem.lastUsedRound,
    level,
    healthCost: Math.max(0, item.healthCost - item.healthCostReducePerLvl * level),
    chakraCost: Math.max(0, item.chakraCost - item.chakraCostReducePerLvl * level),
    staminaCost: Math.max(0, item.staminaCost - item.staminaCostReducePerLvl * level),
    actionCostPerc: item.actionCostPerc,
    fortification: useritem.fortification,
    // The catalog item is shared by everyone holding this template; imbuements are per row.
    effects: [
      ...fortifiedEffects(item.effects, useritem.fortification),
      ...(useritem.imbuementEffects ?? []),
    ],
    quantity: useritem.quantity,
    data: item,
    durability: useritem.durability,
    maxDurability: item.maxDurability,
  };
};

/**
 * Convert a user jutsu to a combat action
 * @param userjutsu - The user jutsu to convert
 * @param battle - The battle for looking up jutsu data
 * @returns The combat action
 */
export const userJutsuToAction = (
  userjutsu: BattleUserJutsu,
  battle: ReturnedBattle | CompleteBattle,
  userId?: string,
) => {
  const base = getJutsu(battle, userjutsu.jutsuId);
  if (!base) throw new Error(`Jutsu not found: ${userjutsu.jutsuId}`);
  const inherited = applyLinkedJutsuReskin(
    base,
    userjutsu.linkedReskinId ? getJutsu(battle, userjutsu.linkedReskinId) : null,
  );
  const changes = userId
    ? battle.extraState.bloodrightChanges?.[userId]?.[base.id]
    : undefined;
  const effects = changes ? applyBloodrightChanges(inherited.effects, changes) : null;
  const jutsu = effects ? { ...inherited, effects } : inherited;

  // Personal reskins override text and images while retaining linked effect cosmetics.
  const reskin = getJutsuReskin(battle, userjutsu.reskinId);
  const name = reskin?.name || jutsu.name;
  const image = reskin?.image || jutsu.image;
  const battleDescription = reskin?.battleDescription || jutsu.battleDescription;

  return {
    id: jutsu.id,
    name,
    image,
    battleDescription,
    type: "jutsu" as const,
    target: jutsu.target,
    method: jutsu.method,
    coordinateTargeting: jutsu.coordinateTargeting,
    methodSize: jutsu.methodSize,
    range: jutsu.range,
    updatedAt: Date.now(),
    cooldown: userjutsu.originalCooldown,
    originalCooldown: userjutsu.originalCooldown,
    lastUsedRound: userjutsu.lastUsedRound,
    healthCost: Math.max(
      0,
      jutsu.healthCost - jutsu.healthCostReducePerLvl * userjutsu.level,
    ),
    chakraCost: Math.max(
      0,
      jutsu.chakraCost - jutsu.chakraCostReducePerLvl * userjutsu.level,
    ),
    staminaCost: Math.max(
      0,
      jutsu.staminaCost - jutsu.staminaCostReducePerLvl * userjutsu.level,
    ),
    actionCostPerc: jutsu.actionCostPerc,
    effects: jutsu.effects,
    level: userjutsu.level,
    data: jutsu,
  };
};

/**
 * Handle injected jutsus from all active inject effects, plus the sage Activation
 * jutsu when the user has an equipped mode, is under the daily cap, can afford
 * the mode's CP/SP cost, and the battle type allows sage mode.
 * - Union of jutsus from ALL active inject effects (multiple injects stack).
 * - Remove only expired injected records; separately learned copies remain.
 * - Preserve existing injected jutsu objects so lastUsedRound/cooldown is kept,
 *   including while a grant is sealed. Action selection hides disabled grants.
 */
export const handleInjectedJutsus = (
  battle: ReturnedBattle,
  user: ReturnedUserState,
) => {
  const injectEffects = battle?.usersEffects
    ?.filter((e) => e.targetId === user.userId && isEffectActive(e))
    ?.filter((e) => e.type === "injectjutsus");

  const allJutsus = battle?.extraState.jutsus ?? {};
  const userCurrentExtraJutsuIds =
    user?.jutsus?.filter((j) => j.origin === "injected").map((j) => j.jutsuId) ?? [];

  // Union of all jutsu IDs from all active inject effects (don't remove jutsus from other effects)
  const allInjectedJutsuIdsFromEffects = new Set<string>();
  const toBeAddedJutsuPower: Record<string, number> = {};
  for (const e of injectEffects ?? []) {
    const jutsuIds = InjectJutsusTag.parse(e).jutsuIds;
    const tagJutsus = jutsuIds
      .map((id) => allJutsus[id])
      .filter((j): j is Jutsu => j !== undefined);
    for (const j of tagJutsus) {
      if (!canUseSkillGatedJutsu(j, user)) continue;
      allInjectedJutsuIdsFromEffects.add(j.id);
      if (!userCurrentExtraJutsuIds.includes(j.id)) {
        toBeAddedJutsuPower[j.id] = e.power ?? 1;
      }
    }
  }

  const sageActivationId = SAGE_MODE_ACTIVATION_JUTSU_ID;
  if (
    user.sageModeId &&
    !isActorPuppeted(battle, user.userId) &&
    !SAGE_MODE_DISABLED_BATTLES.includes(battle.battleType) &&
    user.sageModeUsedThisBattle !== true &&
    (user.dailySageActivations ?? 0) <
      getSageDailyCap(user.sageMasteryExperience ?? 0) &&
    allJutsus[sageActivationId]
  ) {
    // Only offer Activation when the user can pay its chakra/stamina cost. Those pool
    // costs live on the SageMode row and are charged by the processor, so the normal
    // action-cost pipeline can't gate them — without this check a low-pool user could
    // select Activation, lose their action points, and get no activation. The mode's
    // AP cost needs no check here; it rides on the action and the pipeline gates it.
    // If the mode data is unavailable we fall back to offering it (the processor
    // still refuses).
    const equippedSageMode = battle.extraState.sageModes?.[user.sageModeId];
    const canAffordActivation = equippedSageMode
      ? (() => {
          const { cpCost, spCost } = getSageModeActivationCost(
            equippedSageMode,
            user.maxChakra,
            user.maxStamina,
          );
          return user.curChakra >= cpCost && user.curStamina >= spCost;
        })()
      : true;
    if (
      canAffordActivation &&
      canUseSkillGatedJutsu(allJutsus[sageActivationId]!, user)
    ) {
      allInjectedJutsuIdsFromEffects.add(sageActivationId);
      if (!userCurrentExtraJutsuIds.includes(sageActivationId)) {
        toBeAddedJutsuPower[sageActivationId] = 1;
      }
    }
  }

  // Remove only injected jutsus that are no longer granted by any active effect (e.g. effect expired)
  const toBeRemovedIds = userCurrentExtraJutsuIds.filter(
    (id) => !allInjectedJutsuIdsFromEffects.has(id),
  );
  const toBeAddedIds = [...new Set(Object.keys(toBeAddedJutsuPower))];

  // A newly granted jutsu starts under the longest global cooldown running on one of its
  // tags (or any tag sharing a GCD group with it), as it would had it been in the loadout
  // when the lock started.
  const runningLock = (jutsu: Jutsu) =>
    jutsu.effects.reduce<SharedCooldownLock | undefined>((longest, effect) => {
      for (const tag of getSharedCooldownGroup(effect.type)) {
        const lock = user.sharedCooldownLocks?.[tag];
        if (!lock || lock.round + lock.rounds - battle.round <= 0) continue;
        if (!longest || lock.round + lock.rounds > longest.round + longest.rounds) {
          longest = lock;
        }
      }
      return longest;
    }, undefined);

  // Define the user available jutsus
  const activeJutsus = [
    ...(user?.jutsus?.filter(
      (j) => j.origin !== "injected" || !toBeRemovedIds.includes(j.jutsuId),
    ) ?? []),
    ...toBeAddedIds
      .map((id) => allJutsus[id])
      .filter((j): j is Jutsu => j !== undefined)
      .map((jutsu) => {
        const lock = runningLock(jutsu);
        return {
          id: nanoid(),
          jutsuId: jutsu.id,
          level: toBeAddedJutsuPower[jutsu.id] ?? 1,
          experience: 0,
          equipped: true,
          origin: "injected" as const,
          lastUsedRound: lock ? lock.round : -jutsu.cooldown,
          originalCooldown: lock ? lock.rounds : jutsu.cooldown,
          reskinId: null,
        };
      }),
  ];
  return activeJutsus;
};

/** Validate a combat action and insert its costs and effects into the preloaded battle. */
export const insertAction = (info: {
  battle: CompleteBattle;
  grid: Grid<TerrainHex>;
  action: CombatAction;
  actorId: string;
  longitude: number;
  latitude: number;
}) => {
  // Destruct
  const { battle, grid, action, actorId, longitude, latitude } = info;
  const { usersState, usersEffects, groundEffects } = battle;

  // Convenience
  usersState.forEach((u) => {
    u.hex = grid.getHex({ col: u.longitude, row: u.latitude });
  });
  const alive = usersState.filter(stillInBattle);
  const user = alive.find((u) => u.userId === actorId);
  const targetTile = grid.getHex({ col: longitude, row: latitude });

  // Check if user was found
  if (!user) {
    throw new Error("User performing action not found");
  }

  // Can only perform action if battle started
  if (battle.createdAt.getTime() > Date.now()) {
    throw new Error("Battle has not started yet");
  }

  // Check if the user can perform the action
  const userHex = user.hex;
  if (!userHex || !targetTile) return false;
  // A stale action must not let a puppeteer spend the victim's consumable inventory.
  const activePuppet = resolvePuppetController(battle, actorId);
  if (activePuppet && action.type === "item") {
    const userItem = user.items.find((item) => item.id === action.userItemId);
    if (userItem && getItem(battle, userItem.itemId)?.destroyOnUse) return false;
  }
  // Check pools cost
  const { hpCost, cpCost, spCost } = calcPoolCost(action, usersEffects, user);
  if (user.curHealth < hpCost) throw new Error("Not enough health");
  if (user.curChakra < cpCost) throw new Error("Not enough chakra");
  if (user.curStamina < spCost) throw new Error("Not enough stamina");
  // How much time passed since last action
  const { apAvailableAfter, apAfter } = actionPointsAfterAction(user, battle, action);
  if (apAvailableAfter < 0) return false;
  // Early puppet release ends only the puppet phase and preserves the target's unspent AP.
  if (action.id === "wait" && activePuppet) {
    finishPuppetPhase(battle, actorId);
    const now = new Date();
    user.updatedAt = now;
    battle.roundStartAt = now;
    action.battleDescription = `${activePuppet.controller.username}${releaseText}${user.username}`;
    return true;
  }
  // Get the possible action squares
  const highlights = getPossibleActionTiles(
    action,
    userHex,
    grid,
    combatFootprintRadius(user),
  );
  // Given this action, get the affected tiles
  const { green: affectedTiles, effectTiles } = getActionAffectedTiles({
    a: userHex,
    b: targetTile,
    action,
    grid: grid,
    restrictGrid: highlights,
    users: alive,
    ground: groundEffects,
    userId: actorId,
    allianceUser: activePuppet?.creator,
  });
  if (affectedTiles.size === 0) return false;
  // Bookkeeping
  let targetUsernames: string[] = [];
  let targetGenders: string[] = [];
  const appliedEffects = new Set<string>();
  const groundCastId = nanoid();
  const barrierAttacks = new Set<string>();
  const puppeteerTarget = activePuppet
    ? alive.find((u) => u.userId === activePuppet.creator.userId)
    : undefined;
  const applyToCasterOnce = (effect: UserEffect) => {
    const redirectToPuppeteer = !!puppeteerTarget && isPuppetRedirectedBuff(effect);
    const recipient = redirectToPuppeteer ? puppeteerTarget : user;
    effect.targetId = recipient.userId;
    if (redirectToPuppeteer) {
      effect.puppeteerId = puppeteerTarget.userId;
      effect.puppeteerDirection = puppeteerTarget.direction;
      effect.longitude = puppeteerTarget.longitude;
      effect.latitude = puppeteerTarget.latitude;
    }
    const idx = getEffectStackKey(effect);
    if (!appliedEffects.has(idx) && checkFriendlyFire(effect, recipient, alive)) {
      usersEffects.push(effect);
      appliedEffects.add(idx);
    }
  };
  // Path finder on grid
  const aStar = new PathCalculator(grid);
  // Skip per-tile A* pathfinding when no barriers exist on the field
  const hasBarriers = groundEffects.some((g) => g.type === "barrier");
  const EMPTY_BARRIER_RESULT = { barriers: [] as BattleEffect[], totalAbsorb: 0 };
  // Ground projections are discarded after processing, so snapshot the caster's
  // current tile before this cast inserts any new effects.
  const groundPotency: UserEffect[] = groundEffects
    .filter(
      (effect) =>
        (effect.type === "increasepotency" || effect.type === "decreasepotency") &&
        occupiesCombatTile(user, effect.longitude, effect.latitude) &&
        !effect.isNew &&
        isEffectActive(effect) &&
        checkFriendlyFire(effect, user, usersState) &&
        !usersEffects.some((userEffect) => userEffect.id === effect.id),
    )
    .filter(
      (effect, index, effects) =>
        !effect.footprintEffectId ||
        effects.findIndex(
          (other) => other.footprintEffectId === effect.footprintEffectId,
        ) === index,
    )
    .map((effect) => ({ ...effect, targetId: actorId, fromGround: true }));
  // Raw actions can bypass selection; resolve elements before element-specific potency.
  const elementalAction = {
    ...action,
    effects: action.effects.map((tag) => resolveElementalDamage(tag, user)),
  };
  // Same-cast potency waits for Clear and its normal resistance roll during resolution.
  const castTags = hasInstantPotency(action)
    ? structuredClone(elementalAction.effects)
    : resolvePotencyTags(elementalAction, [...usersEffects, ...groundPotency], actorId);
  // Each tag uses its own resolved tiles, or the shared parent pattern.
  affectedTiles.forEach((tile) => {
    // Calculate how many barriers are between origin & target
    const { barriers, totalAbsorb } = hasBarriers
      ? getBarriersBetween(actorId, aStar, groundEffects, userHex, tile)
      : EMPTY_BARRIER_RESULT;

    castTags.forEach((tag, tagIndex) => {
      // SELF tags apply once per accepted cast, even when the parent pattern is empty.
      if (tag.target !== "SELF" && !effectTiles[tagIndex]?.has(tile)) return;
      // ADD EFFECTS
      if (
        action.target === "GROUND" ||
        action.target === "EMPTY_GROUND" ||
        tag.target === "COORDINATES"
      ) {
        // ADD GROUND EFFECTS
        const target = getTargetUser(alive, "CHARACTER", tile, user.userId);
        // If it is a move effect, use the target tile instead of AOE tile
        const effectTile = tag.type === "move" ? targetTile : tile;
        // Target conditions
        if (tag.target === "SELF") {
          const effect = realizeTag({
            tag: tag as UserEffect,
            user: user,
            actionId: action.id,
            level: action.level,
            round: battle.round,
            barrierAbsorb: totalAbsorb,
          });
          effect.fromType = action.type;
          applyToCasterOnce(effect);
        } else if (
          !tag.target ||
          tag.target === "INHERIT" ||
          tag.target === "COORDINATES"
        ) {
          const effect = realizeTag({
            tag: tag as GroundEffect,
            user: user,
            actionId: action.id,
            level: action.level,
            round: battle.round,
            barrierAbsorb: totalAbsorb,
          });
          if (activePuppet) {
            effect.puppeteerId = activePuppet.creator.userId;
            effect.puppeteerDirection = activePuppet.creator.direction;
          }
          effect.fromType = action.type;
          effect.footprintEffectId = `${groundCastId}:${tagIndex}`;
          effect.longitude = effectTile.col;
          effect.latitude = effectTile.row;
          groundEffects.push({ ...effect });
          if (
            target &&
            effect.type !== "move" &&
            checkFriendlyFire(effect, target, alive)
          ) {
            targetUsernames.push(target.username);
            targetGenders.push(target.gender);
          }
        }
      } else {
        // ADD USER EFFECTS
        const target = getTargetUser(
          alive,
          action.target,
          tile,
          user.userId,
          activePuppet?.creator,
        );
        const effect = realizeTag({
          tag: tag as UserEffect,
          user: user,
          actionId: action.id,
          level: action.level,
          round: battle.round,
          barrierAbsorb: totalAbsorb,
        });
        const redirectSelfBuff =
          !!puppeteerTarget &&
          action.target === "SELF" &&
          (!tag.target || tag.target === "INHERIT") &&
          isPuppetRedirectedBuff(effect);
        const resolvedTarget = redirectSelfBuff ? puppeteerTarget : target;
        if (
          activePuppet &&
          (redirectSelfBuff || (tag.target !== "SELF" && action.target !== "SELF"))
        ) {
          effect.puppeteerId = activePuppet.creator.userId;
          effect.puppeteerDirection = activePuppet.creator.direction;
        }
        effect.longitude = redirectSelfBuff ? puppeteerTarget.longitude : tile.col;
        effect.latitude = redirectSelfBuff ? puppeteerTarget.latitude : tile.row;
        effect.fromType = action.type;
        if (resolvedTarget && (!tag.target || tag.target === "INHERIT")) {
          // Apply UserEffect to target
          if (checkFriendlyFire(effect, resolvedTarget, alive)) {
            targetUsernames.push(resolvedTarget.username);
            targetGenders.push(resolvedTarget.gender);
            // Check for stealth
            const isStealthed = isUserStealthed(resolvedTarget.userId, usersEffects);
            // Allow self-targeting abilities (and redirected puppet buffs) even when stealthed
            if (
              isStealthed &&
              resolvedTarget.userId !== user.userId &&
              !redirectSelfBuff
            ) {
              action.battleDescription +=
                ". The target is stealthed and cannot be targeted";
            } else {
              effect.targetId = resolvedTarget.userId;
              const key = `${tagIndex}:${resolvedTarget.userId}`;
              if (!appliedEffects.has(key)) {
                usersEffects.push(effect);
                appliedEffects.add(key);
              }
            }
          }
        } else if (tag.target === "SELF") {
          applyToCasterOnce(effect);
        }
        // Extra: apply damage to barriers
        if (BARRIER_DAMAGE_TAG_TYPES.has(tag.type)) {
          const addBarrierHit = (barrier: BattleEffect, absorbFraction?: number) => {
            const idx = `${barrier.id}-${tagIndex}`;
            if (barrierAttacks.has(idx)) return;
            barrierAttacks.add(idx);
            targetUsernames.push("barrier");
            targetGenders.push("it");
            const barrierEffect = structuredClone(effect);
            barrierEffect.targetType = "barrier";
            barrierEffect.targetId = barrier.id;
            barrierEffect.id = nanoid();
            if (absorbFraction !== undefined) {
              barrierEffect.barrierAbsorb = absorbFraction;
            }
            usersEffects.push(barrierEffect);
          };
          if (action.method === "SINGLE") {
            // SINGLE: damage barriers on the A* path (projectile-in-path).
            // getBarriersBetween replaced absorbPercentage with the 0-1 fraction of the
            // hit each barrier absorbs after the barriers before it.
            barriers.forEach((barrier) => {
              addBarrierHit(
                barrier,
                "absorbPercentage" in barrier ? barrier.absorbPercentage : undefined,
              );
            });
          } else {
            // AOE: only damage barriers directly ON this affected tile
            const barrierOnTile = findBarrier(groundEffects, tile.col, tile.row);
            if (barrierOnTile && barrierOnTile.creatorId !== actorId) {
              addBarrierHit(
                barrierOnTile,
                "absorbPercentage" in barrierOnTile
                  ? barrierOnTile.absorbPercentage / 100
                  : undefined,
              );
            }
          }
        }
      }
    });
  });
  // Get uniques only
  targetUsernames = [...new Set(targetUsernames)];
  targetGenders = [...new Set(targetGenders)];
  // Update local battle history in terms of usage of action, effects, etc.
  action.effects.forEach((effect) => {
    updateStatUsage(user, effect as UserEffect);
  });
  recordMasteryUsage(user, action);
  user.usedActions.push({
    id: action.id,
    type: action.type,
    ...(action.type === "jutsu" && action.data
      ? { masteryTypes: jutsuMasteryTypes(action.data) }
      : {}),
  });
  // Combat logs outlive summons and clones; retain definitions of revealed
  // actions even when their caster is removed from usersState.
  if (action.type === "jutsu" || action.type === "item") {
    battle.extraState.revealedActions ??= { jutsuIds: [], itemIds: [] };
    const revealed = battle.extraState.revealedActions;
    const ids = action.type === "jutsu" ? revealed.jutsuIds : revealed.itemIds;
    if (!ids.includes(action.id)) ids.push(action.id);
  }
  // If this was an item, check if we should destroy on use
  if (action.type === "item") {
    const useritem = user.items.find((i) => i.id === action.userItemId);
    const itemData = useritem ? getItem(battle, useritem.itemId) : undefined;
    if (
      useritem &&
      itemData?.destroyOnUse &&
      !PRACTICE_BATTLE_TYPES.includes(battle.battleType)
    ) {
      useritem.quantity -= 1;
    }
  }
  // Update pools & action timer based on action
  user.curChakra -= cpCost;
  user.curChakra = Math.max(0, user.curChakra);
  user.curStamina -= spCost;
  user.curStamina = Math.max(0, user.curStamina);
  user.curHealth -= hpCost;
  user.curHealth = Math.max(0, user.curHealth);
  user.updatedAt = new Date();
  user.actionPoints = apAfter;
  if (activePuppet) {
    const { puppetEnded } = consumePuppetAp(
      battle,
      actorId,
      getActionPointCost(actorId, battle, action),
    );
    if (puppetEnded) {
      battle.roundStartAt = user.updatedAt;
    }
  }
  if (action.battleDescription === "") {
    action.battleDescription = `%user uses ${action.name}`;
  }
  action.battleDescription = `${action.name}: ${action.battleDescription} ${targetTile?.name ? `on <b>${targetTile.name}</b>` : ""}`;
  if (activePuppet) {
    action.battleDescription = `${action.battleDescription.trimEnd()} (controlled by ${activePuppet.controller.username})`;
  }
  action.battleDescription = replacePronouns(
    action.battleDescription,
    "%user",
    user.gender,
  );
  action.battleDescription = action.battleDescription.replaceAll(
    "%user",
    user.username,
  );
  // Update generic descriptions
  action.battleDescription = action.battleDescription.replaceAll(
    "%location",
    `[${targetTile.row}, ${targetTile.col}]`,
  );
  // Update target descriptions
  if (targetGenders.length > 0) {
    action.battleDescription = replacePronouns(
      action.battleDescription,
      "%target",
      targetGenders.length === 1 ? targetGenders[0] : undefined,
    );
  }
  if (targetUsernames.length > 0) {
    action.battleDescription = action.battleDescription.replaceAll(
      "%target",
      targetUsernames.join(", "),
    );
  }
  // Successful action
  return true;
};

const PRONOUNS = {
  subject: { Male: "he", Female: "she", it: "it", plural: "they" },
  object: { Male: "him", Female: "her", it: "it", plural: "them" },
  posessive: { Male: "his", Female: "hers", it: "its", plural: "theirs" },
  reflexive: { Male: "himself", Female: "herself", it: "itself", plural: "themselves" },
} as const;

/**
 * Replace `${prefix}_subject|object|posessive|reflexive` placeholders.
 * A missing gender selects the plural forms; any gender other than "Male" or the
 * barrier's "it" uses the female forms.
 */
const replacePronouns = (text: string, prefix: string, gender: string | undefined) => {
  const form = !gender
    ? "plural"
    : gender === "Male" || gender === "it"
      ? gender
      : "Female";
  return Object.entries(PRONOUNS).reduce(
    (result, [kind, words]) => result.replaceAll(`${prefix}_${kind}`, words[form]),
    text,
  );
};

/**
 * Resolve a tile occupant eligible for the action's target category.
 * ALLY includes the allegiance owner's team; OPPONENT selects the other team.
 * OTHER_USER accepts any combatant except the allegiance owner (so a puppeteer can
 * force a puppet to hit itself while excluding the puppeteer).
 */
export const getTargetUser = (
  users: BattleUserState[],
  target: AttackTarget,
  tile: TerrainHex,
  userId: string,
  allianceUser?: Pick<BattleUserState, "userId" | "direction">,
) => {
  let result: BattleUserState | undefined;
  const user = users.find((u) => u.userId === userId);
  if (user) {
    const allegianceOwner = allianceUser ?? user;
    if (target === "SELF") {
      result = users.find(
        (u) => u.userId === user.userId && occupiesCombatTile(u, tile.col, tile.row),
      );
    } else if (target === "OPPONENT") {
      result = users.find(
        (u) =>
          !areBattleAllies(u, allegianceOwner) &&
          occupiesCombatTile(u, tile.col, tile.row),
      );
    } else if (target === "ALLY") {
      result = users.find(
        (u) =>
          areBattleAllies(u, allegianceOwner) &&
          occupiesCombatTile(u, tile.col, tile.row),
      );
    } else if (target === "OTHER_USER") {
      const excludedUserId = areBattleAllies(user, allegianceOwner)
        ? user.userId
        : allegianceOwner.userId;
      result = users.find(
        (u) => u.userId !== excludedUserId && occupiesCombatTile(u, tile.col, tile.row),
      );
    } else if (target === "CHARACTER") {
      result = users.find((u) => occupiesCombatTile(u, tile.col, tile.row));
    }
  }
  return result;
};

/**
 * Thrown by performBattleAction when the action cannot be carried out from the
 * actor's position (no valid target in reach, not enough action points). The
 * battle state is left unchanged, so callers such as the AI can try another action.
 */
export class ActionNotPossibleError extends Error {}

/** Apply an action and resolve its effects entirely within the preloaded battle state. */
export const performBattleAction = (props: {
  battle: CompleteBattle;
  action: CombatAction;
  grid: Grid<TerrainHex>;
  actorId: string;
  longitude: number;
  latitude: number;
}) => {
  // Destructure
  const { battle, grid, action, actorId, longitude, latitude } = props;
  // Ensure that the userId we're trying to move is valid
  const user = battle.usersState.find((u) => u.userId === actorId);
  if (!user) throw new Error("This is not your user");

  // Perform action, get latest status effects
  // Note: this mutates usersEffects, groundEffects in place
  const check = insertAction({ battle, grid, action, actorId, longitude, latitude });
  if (!check) {
    throw new ActionNotPossibleError(
      `Action ${action.name} no longer possible for ${user.username}`,
    );
  }

  // Read the public grip before durability or consumption removes the attacking item.
  const animation = spriteActionAnimation(
    action,
    action.id === "basicAttack"
      ? capturedActorAppearance(user)?.layers.find((layer) => layer.slot === "HAND_1")
          ?.profile
      : "userItemId" in action && typeof action.userItemId === "string"
        ? user.spriteEquipment?.[action.userItemId]?.profile
        : undefined,
  );

  // Track weapon durability usage
  if (action.type === "item") {
    const used = user.items.find((i) => i.id === action.userItemId);
    const usedItem = used ? getItem(battle, used.itemId) : undefined;
    if (used && usedItem?.itemType === "WEAPON") {
      wearBattleItem(battle, used, usedItem, 3);
    }
  }

  applyActionCooldowns(battle, user, action);

  // Apply relevant effects, and get back new state + active effects
  const { newBattle, actionEffects } = applyEffects(battle, actorId, action);
  if (newBattle.extraState.combatLesson)
    recordLessonMove(newBattle, actorId, action, longitude, latitude, actionEffects);

  // Recompose from captured layers so consumed/broken gear restores clothing without a database read.
  for (const wearer of newBattle.usersState) {
    if (
      wearer.spriteBaseAppearance &&
      wearer.spriteEquipment &&
      !wearer.isMasked &&
      wearer.username !== "ANBU Member"
    ) {
      wearer.spriteAppearance = withCapturedSpriteEquipment(
        wearer.spriteBaseAppearance,
        wearer.items,
        wearer.spriteEquipment,
      );
    }
  }
  const animated = newBattle.usersState.find((entry) => entry.userId === actorId);
  // Batched auto turns can end with wait/stance bookkeeping after the visible attack.
  if (animated && animation !== "idle")
    animated.spriteAction = {
      id: nanoid(),
      animation,
      longitude,
      latitude,
    };
  // Effects replace participant objects; attach the event to the returned state,
  // using a fresh ID so repeated casts of the same action can restart playback.
  const animatedActor = newBattle.usersState.find((actor) => actor.userId === actorId);
  if (
    animatedActor?.spriteAnimations &&
    Object.keys(animatedActor.spriteAnimations).length > 0
  ) {
    animatedActor.spriteAnimationEvent = {
      id: nanoid(),
      actionKey: spriteActionKey(action),
    };
  }

  return { newBattle, actionEffects };
};

/** Resolve the shared AP-denial bucket used when applying cooldowns. */
const getSharedCooldownGroup = (tag: string): readonly string[] =>
  SHARED_COOLDOWN_GROUPS.find((group) => group.includes(tag)) ?? [tag];

const getSharedCooldownRounds = (config: Record<string, number>, tag: string): number =>
  getSharedCooldownGroup(tag).reduce(
    (longest, member) => Math.max(longest, config[member] ?? 0),
    0,
  );

/**
 * Record that `user` performed `action` this round and apply the global cooldown (GCD).
 *
 * The performed action restarts its own base cooldown, dropping any GCD override it
 * carried. Every other action sharing one of its shared-cooldown tags (or a tag in the
 * same shared-cooldown group) is then locked for the longest matching tag duration,
 * unless it is already locked for longer. "Longer" is judged against the effective
 * cooldown, including a previous GCD override and active basic-action modifiers, as
 * availableUserActions enforces.
 */
export const applyActionCooldowns = (
  battle: CompleteBattle,
  user: BattleUserState,
  action: CombatAction,
) => {
  const { round } = battle;
  const config = battle.extraState.sharedCooldowns ?? {};
  const performedTags =
    action.sharedCooldownTags ?? action.effects.map((effect) => effect.type);
  const sharedTags = new Set<string>(
    performedTags.flatMap((tag) => getSharedCooldownGroup(tag)),
  );
  const sharedRounds = (effects: { type: string }[]) =>
    effects.reduce(
      (longest, effect) =>
        sharedTags.has(effect.type)
          ? Math.max(longest, getSharedCooldownRounds(config, effect.type))
          : longest,
      0,
    );
  // Mirrors availableUserActions, which treats a falsy lastUsedRound as never used
  const lockedFor = (lastUsedRound: number, cooldown: number) =>
    lastUsedRound ? lastUsedRound + cooldown - round : 0;

  // Remember each running lock, so jutsu injected while it runs start under it.
  const locks = Object.fromEntries(
    Object.entries(user.sharedCooldownLocks ?? {}).filter(
      ([, lock]) => lockedFor(lock.round, lock.rounds) > 0,
    ),
  );
  new Set(performedTags.map((tag) => getSharedCooldownGroup(tag)[0] ?? tag)).forEach(
    (lockKey) => {
      const rounds = getSharedCooldownRounds(config, lockKey);
      const current = locks[lockKey];
      if (
        rounds > 0 &&
        (!current || lockedFor(current.round, current.rounds) < rounds)
      ) {
        locks[lockKey] = { round, rounds };
      }
    },
  );
  if (Object.keys(locks).length > 0) user.sharedCooldownLocks = locks;
  else delete user.sharedCooldownLocks;

  user.jutsus.forEach((uj) => {
    const jutsu = getJutsu(battle, uj.jutsuId);
    if (!jutsu) return;
    if (uj.jutsuId === action.id && action.type === "jutsu") {
      uj.lastUsedRound = round;
      uj.originalCooldown = jutsu.cooldown;
    } else if (sharedRounds(jutsu.effects) > 0) {
      const rounds = sharedRounds(jutsu.effects);
      if (lockedFor(uj.lastUsedRound, uj.originalCooldown) < rounds) {
        uj.lastUsedRound = round;
        uj.originalCooldown = rounds;
      }
    }
  });

  user.items.forEach((ui) => {
    const item = getItem(battle, ui.itemId);
    if (!item) return;
    if (ui.itemId === action.id && action.type === "item") {
      ui.lastUsedRound = round;
      ui.originalCooldown = item.cooldown;
    } else if (sharedRounds([...item.effects, ...(ui.imbuementEffects ?? [])]) > 0) {
      const rounds = sharedRounds([...item.effects, ...(ui.imbuementEffects ?? [])]);
      if (lockedFor(ui.lastUsedRound, ui.originalCooldown) < rounds) {
        ui.lastUsedRound = round;
        ui.originalCooldown = rounds;
      }
    }
  });

  Object.values(getActiveBasicActions(battle, user)).forEach((ba) => {
    let tracking = user.basicActions.find((t) => t.id === ba.id);
    if (ba.id === action.id && action.type === "basic") {
      if (!tracking) return;
      tracking.lastUsedRound = round;
      delete tracking.cooldown;
    } else if (sharedRounds(ba.effects) > 0) {
      const rounds = sharedRounds(ba.effects);
      const lastUsedRound = tracking?.lastUsedRound ?? ba.lastUsedRound ?? 0;
      const cooldown = ba.cooldown;
      if (lockedFor(lastUsedRound, cooldown) < rounds) {
        if (!tracking) {
          tracking = { id: ba.id, lastUsedRound };
          user.basicActions.push(tracking);
        }
        tracking.lastUsedRound = round;
        tracking.cooldown = rounds;
      }
    }
  });
};

/**
 * Calculate how many action points the user has left after performing an action
 */
export const actionPointsAfterAction = (
  user?: { userId: string; updatedAt: string | Date; actionPoints: number },
  battle?: ReturnedBattle | null,
  action?: CombatAction,
) => {
  if (!user || !battle)
    return { apAfter: 0, apAvailableAfter: 0, canAct: false, availableActionPoints: 0 };
  const stunReduction = calcApReduction(battle, user.userId);
  const baseAvailableAp = Math.max(0, user.actionPoints - stunReduction);
  const puppetRemainingAp = getPuppetRemainingAp(battle, user.userId);
  const availableActionPoints =
    puppetRemainingAp !== null
      ? Math.min(baseAvailableAp, puppetRemainingAp)
      : baseAvailableAp;

  // If no action is provided, just return current available AP
  if (!action) {
    return {
      apAfter: user.actionPoints,
      apAvailableAfter: availableActionPoints,
      canAct: availableActionPoints > 0,
      availableActionPoints,
    };
  }

  // Releasing puppet control early does not deduct unspent puppet AP from the target.
  if (action.id === "wait" && puppetRemainingAp !== null) {
    return {
      apAfter: user.actionPoints,
      apAvailableAfter: 0,
      canAct: availableActionPoints > 0,
      availableActionPoints,
    };
  }

  const actionCost = getActionPointCost(user.userId, battle, action);
  const apAfter = Math.max(0, user.actionPoints - actionCost); // stored AP after spending
  const apAvailableAfter = availableActionPoints - actionCost; // gating with stun/puppet etc.
  return {
    apAfter,
    apAvailableAfter,
    canAct: apAvailableAfter >= 0,
    availableActionPoints,
  };
};

const elementsFromJutsuTags = (tags: CombatAction["effects"]): ElementName[] =>
  tags.flatMap((eff) =>
    "elements" in eff && eff.elements && eff.elements.length > 0 ? eff.elements : [],
  );

/** Union of classification and tag elements, including embedded jutsu data. */
const collectJutsuActionElements = (action: CombatAction): Set<ElementName> => {
  const acc = new Set(elementsFromJutsuTags(action.effects));
  const classification =
    action.data && "elementClassification" in action.data
      ? action.data.elementClassification
      : undefined;
  if (classification && classification !== "None") {
    acc.add(classification);
  }
  if (action.data && "effects" in action.data && Array.isArray(action.data.effects)) {
    for (const el of elementsFromJutsuTags(action.data.effects)) {
      acc.add(el);
    }
  }
  return acc;
};

/**
 * Return one AP adjustment per enabled temporal type, limited by element scope.
 * Restored bloodline and temporary jutsu tags can overlap before effect processing.
 */
const getTemporalApDelta = (
  battle: ReturnedBattle,
  userId: string,
  action: CombatAction,
  type: "timecompression" | "timedilation",
) => {
  // Time dilation and time compression should not affect basic actions or items
  if (action.type === "basic" || action.type === "item") return 0;
  const effects = getActiveTargetEffects(battle.usersEffects, userId, type);
  const appliesByElements = (effect: UserEffect) => {
    // No elements specified on the effect -> applies to all actions
    if (!effect.elements || effect.elements.length === 0) {
      return true;
    }
    // Element-scoped temporal effects only apply to jutsu that declare matching elements
    if (action.type !== "jutsu") {
      return true;
    }
    const actionElements = collectJutsuActionElements(action);
    if (actionElements.size === 0) {
      return false;
    }
    return effect.elements.some((el: ElementName) => actionElements.has(el));
  };
  // Seal expiry can restore a bloodline before overlapping jutsu are removed.
  return effects.some(appliesByElements) ? TEMPORAL_AP_DELTA : 0;
};

/** Rounds until an action can be used again; a falsy lastUsedRound means it never was. */
export const getRemainingCooldown = (
  action: { cooldown?: number; lastUsedRound?: number },
  round: number | undefined,
) => {
  if (!action.cooldown || !action.lastUsedRound || round === undefined) return 0;
  return Math.max(action.cooldown - (round - action.lastUsedRound), 0);
};

export const getActionPointCost = (
  userId?: string | null,
  battle?: ReturnedBattle | null,
  action?: CombatAction,
) => {
  if (!userId || !battle || !action) {
    return Math.max(0, action?.actionCostPerc || 0);
  }

  // Releasing control preserves the victim's AP, including for stale action previews.
  if (action.id === "wait" && isActorPuppeted(battle, userId)) return 0;

  const timeCompressionApIncrease = getTemporalApDelta(
    battle,
    userId,
    action,
    "timecompression",
  );
  const timeDilationApDecrease = getTemporalApDelta(
    battle,
    userId,
    action,
    "timedilation",
  );

  return Math.max(
    0,
    (action.actionCostPerc || 0) + timeCompressionApIncrease - timeDilationApDecrease,
  );
};

/**
 * Resolve the next live combatant in ring order. When `activeUserId` is no
 * longer `stillInBattle`:
 * - Mid-round (`!progressRound`), walk forward from its slot for the next live
 *   combatant that has not yet acted this round.
 * - At a round boundary (`progressRound`), walk forward when a summon/clone
 *   died on its own turn so round-start priority stays on the next combatant
 *   instead of jumping to index 0; otherwise fall back to `fallbackNextUserId`
 *   (removed orphan) or `inBattleUserIds[0]`.
 */
const findNextInBattleUserId = (
  battle: ReturnedBattle,
  inBattleUserIds: string[],
  activeUserId: string | null | undefined,
  progressRound: boolean,
  fallbackNextUserId?: string,
): string | undefined => {
  const { usersState, round: battleRound } = battle;
  const curIdx = inBattleUserIds.indexOf(activeUserId ?? "");
  // A protection wave can join behind the active fighter in initiative order.
  // Walk past completed turns when wrapping around to those reinforcements.
  if (curIdx >= 0 && (progressRound || !battle.extraState?.protection)) {
    return inBattleUserIds[(curIdx + 1) % inBattleUserIds.length];
  }
  if (activeUserId) {
    const rawIdx = usersState.findIndex((u) => u.userId === activeUserId);
    const rawUser = rawIdx >= 0 ? usersState[rawIdx] : undefined;
    if (rawIdx >= 0 && rawUser) {
      if (!progressRound) {
        for (let offset = 1; offset < usersState.length; offset++) {
          const candidate = usersState[(rawIdx + offset) % usersState.length];
          if (candidate && stillInBattle(candidate) && candidate.round < battleRound) {
            return candidate.userId;
          }
        }
      } else if (rawUser.isSummon) {
        for (let offset = 1; offset < usersState.length; offset++) {
          const candidate = usersState[(rawIdx + offset) % usersState.length];
          if (candidate && stillInBattle(candidate)) return candidate.userId;
        }
      }
    }
  }
  if (fallbackNextUserId && inBattleUserIds.includes(fallbackNextUserId)) {
    return fallbackNextUserId;
  }
  return inBattleUserIds[0];
};

/** Students can take as long as they need on their own tutorial turns. */
export const isUntimedTurn = (battle: ReturnedBattle, actor: ReturnedUserState) =>
  !!(battle.extraState?.tutorialGuided || battle.extraState?.combatLesson) &&
  !actor.isAi;

/**
 * Calculate (based on current time), which user is currently the one to perform a move
 */
export const calcActiveUser = (
  battle: ReturnedBattle,
  userId?: string | null,
  timeDiff = 0,
  options?: {
    precomputedUserId?: string | null;
    precomputedActions?: CombatAction[];
    fallbackNextUserId?: string;
    /** Set once the AI had its chance: the running turn may then time out. */
    canAiTimeOut?: boolean;
  },
) => {
  const syncedTime = Date.now() - timeDiff;
  const mseconds = syncedTime - new Date(battle.roundStartAt).getTime();
  const secondsLeft = COMBAT_SECONDS - mseconds / 1000;
  const usersInBattle = battle.usersState.filter((u) => stillInBattle(u));
  const inBattleuserIds = usersInBattle.map((u) => u.userId);
  let activeUserId = battle.activeUserId ? battle.activeUserId : userId;
  let progressRound = false;
  // Check 1: AI-driven turns wait for a fighter's client to run them, so
  // staying away cannot skip the opponent.
  let check1 = !!battle.activeUserId && secondsLeft <= 0;
  if (check1 && !options?.canAiTimeOut) {
    const activeUser = battle.usersState.find((u) => u.userId === battle.activeUserId);
    if (activeUser) {
      check1 =
        !isUntimedTurn(battle, activeUser) &&
        !getTurnControl(activeUser, userId ?? "", battle).isAITurn;
    }
  }
  // Check 2: We have an active user, but he/she does not have any more action points
  const check2 =
    activeUserId &&
    hasNoAvailableActions(
      battle,
      activeUserId,
      options?.precomputedUserId === activeUserId
        ? options?.precomputedActions
        : undefined,
    );
  // Check 3: Current active userID is not in active user array
  const check3 = activeUserId && !inBattleuserIds.includes(activeUserId);
  // If a puppet phase times out or runs out of affordable actions within its AP
  // budget while the victim is still alive, signal a puppet-phase handoff rather
  // than skipping the victim's own remaining AP for this round.
  const puppetPhaseExpired = Boolean(
    activeUserId &&
      !check3 &&
      isActorPuppeted(battle, activeUserId) &&
      (check1 || check2),
  );
  // Progress to next user in case of any checks went through
  if (
    !puppetPhaseExpired &&
    inBattleuserIds.length > 1 &&
    (check1 || check2 || check3)
  ) {
    const curUser = usersInBattle.find((u) => u.userId === activeUserId);
    if (curUser) curUser.round = battle.round;
    if (usersInBattle.every((u) => u.round >= battle.round)) progressRound = true;
    activeUserId =
      findNextInBattleUserId(
        battle,
        inBattleuserIds,
        activeUserId,
        progressRound,
        options?.fallbackNextUserId,
      ) || userId;
  } else if (!puppetPhaseExpired && inBattleuserIds.length === 1) {
    activeUserId = inBattleuserIds[0];
    // Survivors still need round ticks while waiting for preloaded encounter waves.
    if (battle.extraState?.encounter && (check1 || check2)) progressRound = true;
  }

  // Find the user in question, and return him
  const actor = battle.usersState.find((u) => u.userId === activeUserId);
  if (!actor) {
    throw new Error(`
      No active user: ${activeUserId}. 
      Initial userId: ${userId}. 
      Check 1/2/3: ${check1}/${check2}/${check3}.
      BattleRound: ${battle.round}.
      BattleType: ${battle.battleType}.
      activeUserId: ${battle.activeUserId}.
      usersInBattle: ${usersInBattle.length}.
    `);
  }
  // Check if we have a new active user
  const changedActor = actor.userId !== battle.activeUserId;
  // Return info; the untimed flag describes the returned actor's turn
  return {
    actor,
    changedActor,
    progressRound,
    mseconds,
    secondsLeft,
    isUntimedTurn: isUntimedTurn(battle, actor),
    puppetPhaseExpired,
  };
};

/** Masked users carry catalog availability instead of their private skill build. */
const canUseSkillGatedJutsu = (
  jutsu: Pick<BattleJutsu, "id" | "requiredSkillId">,
  user: ReturnedUserState,
) =>
  user.activeSkillIds === undefined
    ? !user.skillLockedJutsuIds?.includes(jutsu.id)
    : hasRequiredSkill(jutsu, user);
