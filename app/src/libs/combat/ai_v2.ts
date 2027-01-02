import type { Grid } from "honeycomb-grid";
import { spiral } from "honeycomb-grid";
import {
  ActionNotPossibleError,
  actionPointsAfterAction,
  availableUserActions,
  getActionPointCost,
  performBattleAction,
} from "@/libs/combat/actions";
import {
  canPlaceCombatant,
  combatFootprintDistance,
  combatFootprintRadius,
  combatFootprintTiles,
} from "@/libs/combat/footprint";
import { stillInBattle } from "@/libs/combat/inBattle";
import {
  type AimedAction,
  canReachOpponent,
  findLookAheadAction,
  hasUsedJutsuThisRound,
} from "@/libs/combat/lookAhead";
import { areBattleAllies } from "@/libs/combat/participants";
import { applyEffects } from "@/libs/combat/process";
import {
  finishPuppetPhase,
  puppetActionBlockedReason,
  resolvePuppetController,
} from "@/libs/combat/puppet";
import {
  type BattleReplayAction,
  captureBattleReplayAction,
} from "@/libs/combat/replay";
import {
  findSummonSource,
  hasLiveSummon,
  isSummonActionCastable,
  summonActionBlockedReason,
  usesPlayerAiRules,
} from "@/libs/combat/summon";
import type {
  ActionEffect,
  CombatAction,
  CompleteBattle,
  GroundEffect,
} from "@/libs/combat/types";
import {
  calcPoolCost,
  findBarrier,
  findUser,
  getAiProfile,
  getBarriersBetween,
  getEffectiveCurPool,
  getEffectiveMaxPool,
  isUserImmobilized,
  isUserSummonPrevented,
} from "@/libs/combat/util";
import type { Point2D, TerrainHex, UserLocation } from "@/libs/hexgrid";
import { findHex, PathCalculator } from "@/libs/hexgrid";
import { secureRandomInt } from "@/utils/math";
import type { ZodAllAiAction, ZodAllAiCondition } from "@/validators/ai";
import {
  ActionEndTurn,
  AI_BASIC_ACTION_IDS,
  aiRoundNumbersSchema,
  countCustomRules,
  enforceExtraRules,
  getBackupRules,
  isEnmityTarget,
} from "@/validators/ai";
import type { ZodAllTags } from "@/validators/combat";

/**
 * Choose and perform an AI-driven turn using profiles preloaded into battle state.
 * Target allegiance follows fixed battlefield sides in every mode, including
 * authored NPC allies, summons and players using auto combat.
 */
export const performAIaction = (
  battle: CompleteBattle,
  grid: Grid<TerrainHex>,
  aiUserId: string,
) => {
  // New stats to return
  const nextActionEffects: ActionEffect[] = [];
  const aiDescriptions: string[] = [];
  let replayAction: BattleReplayAction | undefined;
  let repeatedFreeAction = false;
  let nextBattle = battle;
  const returnBattle = cloneBattleForTurn(battle);

  // Find users whose turns are AI-driven: actual AIs, humans on auto combat,
  // and any combatant currently driven by an AI or auto-combat puppeteer.
  const aiUsers = nextBattle.usersState.filter((user) => {
    const puppet = resolvePuppetController(nextBattle, user.userId);
    if (puppet) return !puppet.isHumanControlled;
    return user.isAi || user.isAutoCombat;
  });

  // Next action bookkeeping
  let nextAction: AimedAction | undefined;

  // Rule sets that only inspect pools or end the turn need no paths.
  let astar: PathCalculator | undefined;
  const getAstar = () =>
    (astar ??= new PathCalculator(updateGridWithObstacles(grid, nextBattle)));
  const movingUser = nextBattle.usersState.find((user) => user.userId === aiUserId);
  let hasActionGrid = false;
  const getActionAstar = () => {
    if (!hasActionGrid) {
      resetGridFromObstacles(grid);
      if (movingUser)
        grid.forEach((tile) => {
          if (
            !canPlaceCombatant(
              movingUser,
              tile.col,
              tile.row,
              nextBattle.usersState,
              nextBattle.groundEffects,
              nextBattle,
            )
          )
            tile.cost = 100;
        });
      astar = new PathCalculator(grid);
      hasActionGrid = true;
    }
    return getAstar();
  };
  const hasBarriers = nextBattle.groundEffects.some(
    (effect) => effect.type === "barrier",
  );

  // Find the AI user
  const user = aiUsers.find((user) => user.userId === aiUserId);
  if (user) {
    const activePuppet = resolvePuppetController(nextBattle, user.userId);
    // Is it a user or an AI
    const isUser = user.userId.includes("user_");
    // Action discovery adds injected jutsu to the actor. Use the battle that
    // executes the action so its cooldown is recorded on the same jutsu.
    const affordableActions = availableUserActions(
      returnBattle,
      user.userId,
      true,
      true,
    ).filter((action) => {
      const costs = calcPoolCost(action, nextBattle.usersEffects, user);
      // A player who is away did not choose to spend consumables or gear durability.
      if (user.isAwayTakeover && action.type === "item") return false;
      if (user.curHealth < costs.hpCost) return false;
      if (user.curChakra < costs.cpCost) return false;
      if (user.curStamina < costs.spCost) return false;
      // Keep guaranteed no-op summons and capped pure-puppet casts out of candidates.
      if (!isSummonActionCastable(action, nextBattle)) return false;
      if (puppetActionBlockedReason(action, user, nextBattle)) return false;
      return true;
    });
    // Check AP once per candidate. The end_turn fallback also considers actions
    // that cost more AP than the actor has left.
    const eligibleActions = affordableActions.filter(
      (action) => actionPointsAfterAction(user, nextBattle, action).canAct,
    );
    let availActions = eligibleActions;
    let namedActions = eligibleActions;
    const hasPlayerRules = usesPlayerAiRules(user);
    if (hasPlayerRules) {
      // Player searches and random picks leave jumps and summons to named rules.
      availActions = eligibleActions.filter(
        (action) =>
          action.id === "move" ||
          !action.effects.some((e) => e.type === "move" || e.type === "summon"),
      );
      // availableUserActions filters blocked jumps and summons on jutsu. Named items
      // need the same checks before the AI spends the player's resources.
      const isImmobilized = isUserImmobilized(user.userId, nextBattle.usersEffects);
      const skipSummons =
        nextBattle.battleType === "KAGE_PVP" ||
        isUserSummonPrevented(user.userId, nextBattle.usersEffects);
      namedActions = eligibleActions.filter((action) => {
        if (isImmobilized && action.effects.some((e) => e.type === "move"))
          return false;
        if (!action.effects.some((e) => e.type === "summon")) return true;
        return (
          !skipSummons &&
          !summonActionBlockedReason(action, user, nextBattle.usersState)
        );
      });
    }
    // Player rules must match the picker. Combos accept either jutsu or items,
    // while authored NPC profiles resolve actions by ID alone.
    const findNamedAction = (id: string, type?: "jutsu" | "item") =>
      namedActions.find((action) => {
        if (action.id !== id) return false;
        if (!hasPlayerRules) return true;
        return type ? action.type === type : action.type !== "basic";
      });
    // A use_basic_action rule names one allow-listed basic action, so a player's
    // own rule may pick Replacement Technique, which every human can use too.
    const availBasicActions = eligibleActions.filter(
      (action) =>
        action.type === "basic" && AI_BASIC_ACTION_IDS.some((id) => id === action.id),
    );
    // User hex
    const origin = findHex(grid, user);
    // Prepare living combatants once from the state after earlier actions.
    const combatants = nextBattle.usersState
      .filter((u) => stillInBattle(u))
      .map((u) => ({ ...u, hex: findHex(grid, u) }));
    const allegianceOwner = activePuppet?.creator ?? user;
    const configuredProfile = activePuppet
      ? (getAiProfile(battle, "Default") ?? getAiProfile(battle, user.aiProfileId))
      : getAiProfile(battle, user.aiProfileId);
    const allEnemies = combatants.filter((u) => !areBattleAllies(u, allegianceOwner));
    const protectedIds = nextBattle.extraState.protection?.allyIds;
    const protectedEnemies =
      protectedIds && allEnemies.filter((u) => protectedIds.includes(u.userId));
    // Keep default movement and attack rules focused when a profile opts into protection.
    const huntsProtected =
      protectedEnemies &&
      !activePuppet &&
      user.direction === "right" &&
      configuredProfile?.rules.some(
        ({ action }) => "target" in action && action.target === "PROTECTED_ALLY",
      );
    const enemies = huntsProtected ? protectedEnemies : allEnemies;
    const allies = combatants.filter((u) => areBattleAllies(u, allegianceOwner));
    // Derived for convenience
    const userWithDistance = { ...user, path: undefined, distance: 0 };
    const randomEnemy = enemies.length
      ? enemies[secureRandomInt(enemies.length)]
      : undefined;
    const randomAlly = allies.length
      ? allies[secureRandomInt(allies.length)]
      : undefined;
    const distances = new Map<TerrainHex, number>();
    const getDistance = (target: {
      hex?: TerrainHex;
      distance?: number;
      longitude?: number;
      latitude?: number;
      isAi?: boolean;
      battleFootprintRadius?: number;
    }) => {
      if (
        target.longitude !== undefined &&
        target.latitude !== undefined &&
        (combatFootprintRadius(user) > 0 || combatFootprintRadius(target) > 0)
      )
        return combatFootprintDistance(user, {
          ...target,
          longitude: target.longitude,
          latitude: target.latitude,
        });
      if (target.distance !== undefined) return target.distance;
      if (!origin || !target.hex) return 0;
      const cached = distances.get(target.hex);
      if (cached !== undefined) return cached;
      const distance = getAstar().getShortestPath(origin, target.hex)?.length ?? 0;
      distances.set(target.hex, distance);
      return distance;
    };
    // Length-guarded rather than bare reduces: a turn still routes through here
    // once the last opponent has fallen -- the caller settles the battle on the
    // same tick -- and reducing the now-empty list would throw instead. The
    // targeting below already treats a missing closest-* as "no target", the
    // same way it treats the random-* picks.
    const closestTarget = (candidates: typeof combatants) =>
      candidates.length
        ? candidates.reduce((prev, current) =>
            getDistance(prev) < getDistance(current) ? prev : current,
          )
        : undefined;
    let closestEnemy: (typeof enemies)[number] | undefined;
    let closestAlly: (typeof allies)[number] | undefined;
    const getClosestEnemy = () => (closestEnemy ??= closestTarget(enemies));
    const getClosestAlly = () => (closestAlly ??= closestTarget(allies));
    const metricTarget = (
      candidates: typeof allies,
      metric: "current" | "max",
      highest: boolean,
    ) =>
      candidates.reduce<(typeof allies)[number] | undefined>((best, candidate) => {
        const value = (target: (typeof allies)[number]) =>
          metric === "max"
            ? getEffectiveMaxPool(target, nextBattle.usersEffects, "Health")
            : getEffectiveCurPool(target, "Health");
        if (!best) return candidate;
        return (
          highest
            ? value(candidate) > value(best)
            : value(candidate) < value(best)
        )
          ? candidate
          : best;
      }, undefined);
    let barriers: ReturnType<typeof mapDistancesToTarget<GroundEffect>>[] | undefined;
    const getBlockingBarriers = () => {
      if (barriers) return barriers;
      if (!hasBarriers) {
        barriers = [];
        return barriers;
      }
      const targetHex = getClosestEnemy()?.hex;
      const clearAstar = new PathCalculator(resetGridFromObstacles(grid));
      barriers = getBarriers(
        clearAstar,
        nextBattle.groundEffects,
        origin,
        targetHex,
      ).map((barrier) => mapDistancesToTarget(grid, clearAstar, barrier, origin));
      // Calculators snapshot both paths and a cost-based heuristic. Rebuild after
      // changing costs; barrier distances above deliberately use the cleared grid.
      hasActionGrid = false;
      getActionAstar();
      return barriers;
    };

    // Get AI profile from static data - clone to avoid mutating the shared reference.
    // A summon whose profile is missing from extraState (e.g. a template loaded by
    // a path that dropped its profile) falls back to the Default profile rather
    // than running no rules at all and giving up on its first turn.
    const aiProfileRef =
      configuredProfile ??
      (user.isSummon && !activePuppet ? getAiProfile(battle, "Default") : undefined);
    const aiProfile = aiProfileRef
      ? { ...aiProfileRef, rules: structuredClone(aiProfileRef.rules) }
      : activePuppet
        ? { id: "puppet-default", rules: getBackupRules(), includeDefaultRules: true }
        : undefined;

    // An away player's AI picks one jutsu per turn by looking ahead, once none of the rules they
    // wrote applies. The limit keeps it weaker than a good set of own rules. The shared Default
    // profile and the backup rules are not theirs, so these come after it.
    const looksAhead = !!user.isAwayTakeover && !activePuppet;
    const ownRuleCount =
      aiProfileRef && aiProfileRef.id !== "Default"
        ? countCustomRules(aiProfileRef.rules)
        : 0;

    // If this is a user AI, add the backup rules
    if (aiProfile && (isUser || aiProfile.includeDefaultRules)) {
      const backupRules = getBackupRules();
      enforceExtraRules(aiProfile.rules, backupRules);
    }

    // Auto-combat actors, actors with a configured Basic Attack replacement, and
    // actors with an affordable action outside nonEffectActions get a trailing
    // end_turn rule. A replacement's cooldown or use gates must not make an NPC
    // give up when only utility actions remain. The configured ID also covers
    // battle snapshots without the replacement ownership flag.
    const nonEffectActions = [
      "basicHeal",
      "meditate",
      "flee",
      "wait",
      "move",
      "replacementTechnique",
      "cleanse",
      "clear",
    ];
    if (
      aiProfile &&
      (!!activePuppet ||
        user.isAutoCombat ||
        user.basicAttackJutsuId ||
        affordableActions.find((a) => !nonEffectActions.includes(a.id)))
    ) {
      aiProfile.rules.push({
        conditions: [],
        action: ActionEndTurn.parse({}),
      });
    }

    // Convenience for getting path to target
    const getPath = (origin?: TerrainHex, target?: { hex?: TerrainHex }) => {
      // Movement uses the normalized combat costs, after distance-based rule
      // selection. A new calculator is required whenever costs are lowered.
      return (
        origin && target?.hex && getActionAstar().getShortestPath(origin, target.hex)
      );
    };

    // Convenience for getting targetable tiles
    const getTargetableTiles = (
      origin?: TerrainHex,
      action?: CombatAction,
      nearestSelf = false,
    ) => {
      if (!origin) return undefined;
      if (!action) return undefined;
      const targetHex = nearestSelf ? origin : getClosestEnemy()?.hex;
      if (!targetHex) return undefined;
      const f = spiral<TerrainHex>({
        start: [origin.q, origin.r],
        radius:
          action.range +
          (action.effects.some((effect) => effect.type === "move")
            ? 0
            : combatFootprintRadius(user)),
      });
      const tiles = grid
        .traverse(f)
        .toArray()
        .filter((hex) =>
          action.effects.some((effect) => effect.type === "move")
            ? hex !== origin &&
              canPlaceCombatant(
                user,
                hex.col,
                hex.row,
                nextBattle.usersState,
                nextBattle.groundEffects,
                nextBattle,
              )
            : !findUser(nextBattle.usersState, hex.col, hex.row) &&
              !findBarrier(nextBattle.groundEffects, hex.col, hex.row),
        )
        .map((hex) => {
          const distance = grid.distance(hex, targetHex);
          return { hex, distance };
        })
        .sort((a, b) => a.distance - b.distance);
      return tiles;
    };

    // Convenience for getting target
    const getTarget = (
      entry: ZodAllAiCondition | ZodAllAiAction,
      action?: CombatAction,
    ) => {
      if (!("target" in entry)) return undefined;
      switch (entry?.target) {
        case "COORDINATE": {
          if (!("coordinates" in entry) || !entry.coordinates) return undefined;
          const { longitude, latitude } = entry.coordinates;
          if (!Number.isInteger(longitude) || !Number.isInteger(latitude))
            return undefined;
          const hex = grid.getHex({ col: longitude, row: latitude });
          if (!hex) return undefined;
          return { longitude, latitude, hex };
        }
        case "RANDOM_OPPONENT":
          return randomEnemy;
        case "PROTECTED_ALLY":
          return protectedEnemies && closestTarget(protectedEnemies);
        case "CLOSEST_OPPONENT":
          return getClosestEnemy();
        case "RANDOM_ALLY":
          return randomAlly;
        case "CLOSEST_ALLY":
          return getClosestAlly();
        case "HIGHEST_ENMITY_OPPONENT":
        case "LOWEST_ENMITY_OPPONENT": {
          const rank = entry.enmityRank ?? 1;
          if (!Number.isSafeInteger(rank) || rank < 1) return undefined;
          // Stable sorting preserves battle order for ties without mutating enemies.
          const direction = entry.target === "HIGHEST_ENMITY_OPPONENT" ? -1 : 1;
          return [...enemies].sort(
            (a, b) => direction * ((a.enmity ?? 0) - (b.enmity ?? 0)),
          )[rank - 1];
        }
        case "HIGHEST_MAX_HEALTH_ALLY":
          return metricTarget(allies, "max", true);
        case "HIGHEST_MAX_HEALTH_OPPONENT":
          return metricTarget(enemies, "max", true);
        case "LOWEST_HEALTH_OPPONENT":
          return metricTarget(enemies, "current", false);
        case "LOWEST_MAX_HEALTH_ALLY":
          return metricTarget(allies, "max", false);
        case "BARRIER_BLOCKING_CLOSEST_OPPONENT":
          return getBlockingBarriers()[0];
        case "SELF":
          return userWithDistance;
        case "EMPTY_GROUND_CLOSEST_TO_OPPONENT":
        case "EMPTY_GROUND_CLOSEST_TO_SELF": {
          const target = getTargetableTiles(
            origin,
            action,
            entry.target === "EMPTY_GROUND_CLOSEST_TO_SELF",
          )?.[0];
          if (target) {
            return {
              hex: target.hex,
              distance: target.distance,
              longitude: target.hex.col,
              latitude: target.hex.row,
            };
          }
          break;
        }
      }
      return undefined;
    };

    // A large summon can relocate anywhere on the field. Failed rules leave the
    // board unchanged, so each footprint needs at most one search per decision.
    let summonFitsByRadius: boolean[] | undefined;
    const canSpawnSummon = (aiId: string) => {
      const { usersState, groundEffects } = nextBattle;
      const source = findSummonSource(usersState, aiId);
      if (!source) return false;
      const radius = combatFootprintRadius(source);
      if (!radius) return true;
      const cached = summonFitsByRadius?.[radius];
      if (cached !== undefined) return cached;
      const spawn = { ...source, userId: undefined };
      summonFitsByRadius ??= [];
      summonFitsByRadius[radius] = grid
        .toArray()
        .some(({ col, row }) =>
          canPlaceCombatant(spawn, col, row, usersState, groundEffects, nextBattle),
        );
      return summonFitsByRadius[radius];
    };

    /** Carry out a chosen action; one that is not possible leaves the turn to the next rule. */
    const performChoice = ({ action, long, lat }: AimedAction) => {
      const apCost = getActionPointCost(user.userId, returnBattle, action);
      const publicAction = captureBattleReplayAction(action, apCost, user.hidden);
      // Action insertion uses the weighted grid to determine barrier interception,
      // even when the selected rule itself needed no paths.
      if (hasBarriers) getActionAstar();
      const result = attemptBattleAction({
        battle: returnBattle,
        action,
        grid,
        actorId: user.userId,
        longitude: long,
        latitude: lat,
      });
      if (!result) return false;
      repeatedFreeAction = apCost === 0 && action.lastUsedRound === battle.round;
      replayAction = publicAction;
      nextBattle = result.newBattle;
      nextActionEffects.push(...result.actionEffects);
      aiDescriptions.push(action.battleDescription);
      return true;
    };

    /** Play an action on a copy of the battle, to see what it would do. */
    const simulateChoice = ({ action, long, lat }: AimedAction) => {
      if (hasBarriers) getActionAstar();
      try {
        return performBattleAction({
          battle: cloneBattleForTurn(returnBattle),
          // Performing an action writes its log line into it
          action: { ...action },
          grid,
          actorId: user.userId,
          longitude: long,
          latitude: lat,
        }).newBattle;
      } catch (error) {
        // One broken jutsu must not cost an away player the whole turn
        if (!(error instanceof ActionNotPossibleError))
          console.error(`Could not look ahead with ${action.name}:`, error);
        return undefined;
      }
    };

    /** Whether the actor would fall to an action but not to ending the turn. */
    const killsActor = (choice: AimedAction) => {
      const falls = (aimed: AimedAction) => {
        const actor = simulateChoice(aimed)?.usersState.find(
          (u) => u.userId === user.userId,
        );
        return !!actor && !stillInBattle(actor);
      };
      const wait = availActions.find((action) => action.id === "wait");
      return (
        falls(choice) &&
        !(wait && falls({ action: wait, long: user.longitude, lat: user.latitude }))
      );
    };

    // Go through rules
    let postponedAction: AimedAction | undefined;
    for (const [index, rule] of (aiProfile?.rules ?? []).entries()) {
      if (
        looksAhead &&
        index === ownRuleCount &&
        !hasUsedJutsuThisRound(user, nextBattle)
      ) {
        const best = findLookAheadAction({
          battle: returnBattle,
          grid,
          user,
          actions: availActions,
          opponents: enemies,
          allyIds: new Set(allies.map((ally) => ally.userId)),
          simulate: simulateChoice,
        });
        // Out of reach, the turn goes into walking up first. The best jutsu is kept for when
        // there is no way closer.
        if (!canReachOpponent(user, affordableActions, enemies)) postponedAction = best;
        else if (best) {
          nextAction = best;
          if (performChoice(nextAction)) break;
          nextAction = undefined;
        }
      }
      if (postponedAction && rule.action.type === "end_turn") {
        nextAction = postponedAction;
        if (performChoice(nextAction)) break;
        nextAction = undefined;
      }
      /** ************************ */
      /** CHECK CONDITIONS         */
      /** ************************ */
      const effects = nextBattle.usersEffects;
      const checked = rule.conditions.every((condition) => {
        const target = getTarget(condition);
        if (
          "target" in condition &&
          (isEnmityTarget(condition.target) || condition.target === "PROTECTED_ALLY") &&
          !target
        )
          return false;
        switch (condition.type) {
          case "health_below": {
            const curHealth = getEffectiveCurPool(user, "Health");
            const maxHealth = getEffectiveMaxPool(user, effects, "Health");
            return (curHealth / maxHealth) * 100 < condition.value;
          }
          case "distance_higher_than":
            return target ? getDistance(target) >= condition.value : false;
          case "distance_lower_than":
            return target ? getDistance(target) <= condition.value : false;
          case "player_within_range":
          case "summon_within_range":
            return (
              !!origin &&
              allEnemies.some((enemy) => {
                const matches =
                  condition.type === "summon_within_range"
                    ? enemy.isSummon
                    : !enemy.isAi && !enemy.isSummon;
                if (!matches || !enemy.hex) return false;
                const distance = combatFootprintDistance(user, enemy);
                return distance >= condition.minRange && distance <= condition.maxRange;
              })
            );
          case "specific_round": {
            // Stored battle snapshots can carry a scalar single-round condition.
            const rounds = aiRoundNumbersSchema.safeParse(condition.value);
            return rounds.success && rounds.data.includes(nextBattle.round);
          }
          case "round_greater_than":
            return nextBattle.round > condition.value;
          case "round_lower_than":
            return nextBattle.round < condition.value;
          case "does_not_have_summon":
            // Same predicate as the one-per-controller cap in summon(), so the
            // AI's re-summon gate can never drift from what blocks the cast.
            return !hasLiveSummon(nextBattle.usersState, user.userId);
          case "has_effect":
            if (condition.threshold === 0) return true;
            return reachesEffectPower(nextBattle.usersEffects, user.userId, condition);
          case "target_has_effect": {
            if (condition.threshold === 0) return true;
            if (!target) return false;
            const targetUser =
              "userId" in target
                ? target
                : findUser(nextBattle.usersState, target.longitude, target.latitude);
            return (
              !!targetUser && reachesEffectPower(effects, targetUser.userId, condition)
            );
          }
          default:
            return true;
        }
      });
      /** ************************ */
      /** PROCESS ACTION           */
      /** ************************ */
      if (checked) {
        // Convenience method for checking if rule action has a given effect
        const getHighestPowerAction = (actions: CombatAction[]) => {
          const hasEffect = (e: ZodAllTags) => {
            return "effect" in rule.action && e.type === rule.action.effect;
          };
          return actions
            .filter((a) => a.effects.find((e) => hasEffect(e)))
            .sort((a, b) => {
              const prev = a.effects.find((e) => hasEffect(e));
              const current = b.effects.find((e) => hasEffect(e));
              return prev && current ? current.power - prev.power : 0;
            })[0];
        };
        // Aim a selected action at the rule's target, when both exist
        const aimAction = (action?: CombatAction) => {
          if (!action) return undefined;
          const isPlayerJutsuOrItem = hasPlayerRules && action.type !== "basic";
          if (
            isPlayerJutsuOrItem &&
            action.effects.some(
              (tag) => tag.type === "summon" && !canSpawnSummon(tag.aiId),
            )
          )
            return undefined;
          const target = getTarget(rule.action, action);
          if (!target) return undefined;
          const fighter =
            "userId" in target
              ? nextBattle.usersState.find((entry) => entry.userId === target.userId)
              : undefined;
          const tile =
            fighter && origin && fighter.userId !== user.userId
              ? combatFootprintTiles(fighter).sort(
                  (a, b) => grid.distance(origin, a) - grid.distance(origin, b),
                )[0]
              : undefined;
          const long = tile?.col ?? target.longitude;
          const lat = tile?.row ?? target.latitude;
          // Jumps with damage or buffs can still be useful on the caster's tile.
          if (
            isPlayerJutsuOrItem &&
            long === user.longitude &&
            lat === user.latitude &&
            action.effects.some((tag) => tag.type === "move") &&
            action.effects.every((tag) => tag.type === "move" || tag.type === "visual")
          )
            return undefined;
          return { action, long, lat };
        };
        // Go through different actions
        if (rule.action.type === "move_towards_opponent") {
          const target = getTarget(rule.action);
          const move = availActions.find((a) => a.id === "move");
          if (move) {
            const path = getPath(origin, target);
            const hex = path?.[1];
            // Entity targets stop beside their tile; coordinate targets reach it.
            const minimumPathLength = rule.action.target === "COORDINATE" ? 1 : 2;
            if (path && hex && path.length > minimumPathLength && hex.cost < 100) {
              nextAction = { action: move, long: hex.col, lat: hex.row };
            }
          }
        } else if (rule.action.type === "use_specific_jutsu") {
          nextAction = aimAction(findNamedAction(rule.action.jutsuId, "jutsu"));
        } else if (rule.action.type === "use_specific_item") {
          nextAction = aimAction(findNamedAction(rule.action.itemId, "item"));
        } else if (rule.action.type === "use_basic_action") {
          const { actionId } = rule.action;
          const basic = availBasicActions.find((a) => a.id === actionId);
          // Stances, heals and Cleanse act on the actor whatever the rule targets.
          nextAction =
            basic?.target === "SELF"
              ? { action: basic, long: user.longitude, lat: user.latitude }
              : aimAction(basic);
        } else if (rule.action.type === "use_random_jutsu") {
          const jutsus = availActions.filter((a) => a.type === "jutsu");
          nextAction = aimAction(
            jutsus.length ? jutsus[secureRandomInt(jutsus.length)] : undefined,
          );
        } else if (rule.action.type === "use_random_item") {
          const items = availActions.filter((a) => a.type === "item");
          nextAction = aimAction(
            items.length ? items[secureRandomInt(items.length)] : undefined,
          );
        } else if (rule.action.type === "use_highest_power_action") {
          nextAction = aimAction(getHighestPowerAction(availActions));
        } else if (rule.action.type === "use_highest_power_jutsu") {
          nextAction = aimAction(
            getHighestPowerAction(availActions.filter((a) => a.type === "jutsu")),
          );
        } else if (rule.action.type === "use_highest_power_item") {
          nextAction = aimAction(
            getHighestPowerAction(availActions.filter((a) => a.type === "item")),
          );
        } else if (rule.action.type === "use_combo_action") {
          const userActions = user.usedActions.map((a) => a.id);
          const nextId = getNextComboId(rule.action.comboIds, userActions);
          if (nextId) {
            nextAction = aimAction(findNamedAction(nextId));
          }
        } else if (rule.action.type === "end_turn") {
          // An auto-combat human about to idle on drained pools meditates back
          // to fighting shape instead — without this, a player whose attacks
          // all became unaffordable would wait forever (any human would
          // meditate here). Strategic end-turns at healthy pools are untouched.
          const drainedPools =
            user.curStamina < 0.3 * user.maxStamina ||
            user.curChakra < 0.3 * user.maxChakra;
          const meditate =
            user.isAutoCombat && !activePuppet && drainedPools
              ? availActions.find((a) => a.id === "meditate")
              : undefined;
          if (meditate) {
            nextAction = { action: meditate, long: user.longitude, lat: user.latitude };
          } else {
            const wait = availActions.find((a) => a.id === "wait");
            if (wait) {
              nextAction = { action: wait, long: user.longitude, lat: user.latitude };
            }
          }
        }
      }
      // The shared rules do not weigh the cost, so they must not sacrifice an away player.
      const isSacrifice =
        looksAhead && index >= ownRuleCount && !!nextAction && killsActor(nextAction);
      if (nextAction && !isSacrifice && performChoice(nextAction)) break;
      nextAction = undefined;
    }
    /** ******************************* */
    /** If not final action, end the AI */
    /** ******************************* */
    // Auto-combat humans are excluded: their turn simply times out and passes,
    // letting the player take back control rather than dying to a stuck rule set.
    // Summons and clones are a player's resource, not an opponent to defeat: one
    // that cannot act forfeits the rest of its turn instead of dying. Raid bosses
    // do the same: their HP is shared across battles, so zeroing it would credit
    // the whole remaining raid HP as damage dealt.
    if (!nextAction && activePuppet) {
      finishPuppetPhase(nextBattle, user.userId);
      nextBattle.roundStartAt = new Date();
      aiDescriptions.push(
        `${activePuppet.controller.username} releases puppet control of ${user.username}`,
      );
    } else if (!nextAction && !user.isPiloted && !user.isAutoCombat) {
      if (user.isSummon || battle.battleType === "RAID") {
        aiDescriptions.push(`${user.username} hesitates and ends its turn`);
        // Still resolve the effects a normal action would have ticked on this
        // actor (e.g. damage over time); applyEffects guards repeats per round.
        const ticked = applyEffects(nextBattle, user.userId);
        nextBattle = ticked.newBattle;
        nextActionEffects.push(...ticked.actionEffects);
        const stuckUser = nextBattle.usersState.find((u) => u.userId === user.userId);
        if (stuckUser) stuckUser.actionPoints = 0;
      } else {
        aiDescriptions.push(`${user.username} is exhausted and has to give up`);
        user.curHealth = 0;
      }
    }
  }

  // Reset grid from obstacles
  resetGridFromObstacles(grid);

  // Return the new state
  const nextActionId = nextAction?.action?.id ?? undefined;
  return {
    nextBattle,
    nextActionEffects,
    aiDescriptions,
    nextActionId,
    replayAction,
    repeatedFreeAction,
  };
};

/**
 * Copy a battle so an action can change it. Catalogs and settlement snapshots are read-only
 * during turns and stay shared. Bloodlines, summon templates and private wave/run state still
 * need independent mutable copies.
 */
const cloneBattleForTurn = (battle: CompleteBattle): CompleteBattle => {
  const {
    jutsus,
    items,
    userQuests,
    completedQuests,
    questData,
    settings,
    villages,
    relations,
    wars,
    anbuSquads,
    clans,
    bounties,
    bountySignups,
    jutsuReskins,
    ...mutableExtraState
  } = battle.extraState;
  const clonedBattle = structuredClone({ ...battle, extraState: mutableExtraState });
  return {
    ...clonedBattle,
    extraState: {
      ...clonedBattle.extraState,
      jutsus,
      items,
      userQuests,
      completedQuests,
      questData,
      settings,
      villages,
      relations,
      wars,
      anbuSquads,
      clans,
      bounties,
      bountySignups,
      jutsuReskins,
    },
  };
};

/**
 * Perform an AI-chosen action, or return undefined when it cannot be carried out.
 *
 * The rules pick actions without checking the target is in reach (e.g. a range-1
 * attack while every tile next to the opponent is taken). Such a pick has to fall
 * through to the next rule: letting it throw would abort the whole turn, which the
 * client then re-fires every second until the round timer passes the turn on. A
 * rejected action leaves the battle state untouched, so the next rule can reuse it.
 */
const attemptBattleAction = (props: Parameters<typeof performBattleAction>[0]) => {
  try {
    return performBattleAction(props);
  } catch (error) {
    if (error instanceof ActionNotPossibleError) return undefined;
    throw error;
  }
};

/** Whether a user's effects of one type carry at least the condition's summed power. */
const reachesEffectPower = (
  effects: CompleteBattle["usersEffects"],
  userId: string,
  { effectType, threshold }: { effectType: string; threshold: number },
) => {
  const matching = effects.filter(
    (e) => e.targetId === userId && e.type === effectType,
  );
  if (matching.length === 0) return false;
  return matching.reduce((sum, effect) => sum + effect.power, 0) >= threshold;
};

const getBarriers = (
  aStar: PathCalculator,
  groundEffects: GroundEffect[],
  origin?: TerrainHex,
  target?: TerrainHex,
) => {
  const barrierCheck =
    origin &&
    target &&
    getBarriersBetween("no-filter", aStar, groundEffects, origin, target);
  const barriers = barrierCheck ? barrierCheck.barriers : [];
  return barriers;
};

/**
 * Maps distances to a target object from a given origin within a grid using the A* pathfinding algorithm.
 *
 * @template T - The type of the target object, which extends either Point2D or UserLocation.
 * @param origin - The starting hex from which distances are calculated.
 * @param grid - The grid containing TerrainHex objects.
 * @param astar - The A* pathfinding algorithm instance used to calculate the shortest path.
 * @param obj - The target object for which the distance is calculated.
 * @returns - The target object extended with the hex it is located in and the distance from the origin.
 */
const mapDistancesToTarget = <T extends Point2D | UserLocation>(
  grid: Grid<TerrainHex>,
  astar: PathCalculator,
  obj: T,
  origin?: TerrainHex,
) => {
  const hex = findHex(grid, obj);
  const path = hex && origin ? astar.getShortestPath(origin, hex) : undefined;
  return {
    ...obj,
    hex: hex,
    distance: path?.length ? path.length : 0,
  };
};

/**
 * Sets the cost of every tile occupied by a user or a barrier to 100.
 *
 * Costs change in place on the hexes of `grid`; the returned Grid holds the same
 * hexes. Action insertion builds its barrier-interception path calculator from
 * `grid`, so it reads the costs left here.
 *
 * @param grid - The battle grid whose tile costs are updated.
 * @param battle - The current state of the battle, containing information about users and ground effects.
 * @returns A Grid of the same, updated hexes.
 */
const updateGridWithObstacles = (grid: Grid<TerrainHex>, battle: CompleteBattle) => {
  return grid.map((tile) => {
    if (
      findUser(battle.usersState, tile.col, tile.row) ||
      findBarrier(battle.groundEffects, tile.col, tile.row)
    ) {
      tile.cost = 100;
    }
    return tile;
  });
};

/**
 * Resets the cost of all tiles in the given grid to 1, removing obstacle weights.
 *
 * Costs change in place on the hexes of `grid`; the returned Grid holds the same
 * hexes, so callers may ignore it.
 *
 * @param grid - The battle grid whose tile costs are reset.
 * @returns A Grid of the same, reset hexes.
 */
const resetGridFromObstacles = (grid: Grid<TerrainHex>) => {
  return grid.map((tile) => {
    tile.cost = 1;
    return tile;
  });
};

/**
 * Returns the next combo ID to use given the latest actions: the step after the
 * longest in-progress prefix of the combo, or the first step otherwise.
 *
 * @param comboIds - The sequence of combo IDs.
 * @param latestActions - The latest actions performed.
 */
export const getNextComboId = (
  comboIds: string[],
  latestActions: string[],
): string | undefined => {
  const N = comboIds.length;
  const M = latestActions.length;

  let maxMatchLength = 0;

  const maxK = Math.min(N, M);
  for (let K = maxK; K >= 1; K--) {
    let match = true;
    for (let i = 0; i < K; i++) {
      if (latestActions[M - K + i] !== comboIds[i]) {
        match = false;
        break;
      }
    }
    if (match) {
      maxMatchLength = K;
      break;
    }
  }

  return comboIds[maxMatchLength > 0 && maxMatchLength < N ? maxMatchLength : 0];
};
