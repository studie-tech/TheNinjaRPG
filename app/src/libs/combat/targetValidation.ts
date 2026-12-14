import type { Grid } from "honeycomb-grid";
import {
  actionPointsAfterAction,
  calcActiveUser,
  getRemainingCooldown,
} from "@/libs/combat/actions";
import {
  combatFootprintDistance,
  combatFootprintRadius,
  combatFootprintTiles,
} from "@/libs/combat/footprint";
import { resolvePuppetController } from "@/libs/combat/puppet";
import { getTurnControl } from "@/libs/combat/turn";
import type {
  CombatAction,
  ReturnedBattle,
  ReturnedUserState,
} from "@/libs/combat/types";
import { getActionAffectedTiles } from "@/libs/combat/util";
import type { TerrainHex } from "@/libs/hexgrid";
import {
  getPossibleActionTiles,
  isActionRangeLimited,
  oddQHexDistance,
} from "@/libs/hexgrid";

/** Shared by interaction and highlights so desktop and touch use identical target rules. */
export const validateActionTarget = (
  info: TargetCheck,
): {
  isValid: boolean;
  origin?: TerrainHex;
  possibleTiles?: Grid<TerrainHex>;
  greenTiles?: Set<TerrainHex>;
  redTiles?: Set<TerrainHex>;
} => {
  if (!canUseNow(info)) return { isValid: false };
  return aimAction(info);
};

/**
 * Why a tap on the field did nothing, when the selected action's reach is the reason: on the
 * actor's turn, with an action they can use now that reaches only so far, the tapped fighter
 * stands wholly beyond that reach, or, with no fighter tapped, the tapped tile lies beyond it.
 * A fighter's sprite rises over the tiles behind it, so a tap on it is judged by where it
 * stands. `distance` counts tiles from the actor's edge to the fighter's edge, or to the tile.
 * Undefined for a tap within reach.
 */
export const getReachMiss = (info: TargetCheck, fighterId?: string) => {
  const { user, battle, action, grid, target } = info;
  if (!action || !isActionRangeLimited(action) || !canUseNow(info)) return undefined;
  const origin = grid.getHex({ col: user.longitude, row: user.latitude });
  const radius = combatFootprintRadius(user);
  const reach = getPossibleActionTiles(action, origin, grid, radius);
  if (!reach) return undefined;
  const fighter = fighterId
    ? battle.usersState.find((state) => state.userId === fighterId)
    : undefined;
  const tapped = fighter
    ? combatFootprintTiles(fighter).map((tile) => grid.getHex(tile))
    : [target];
  if (tapped.some((tile) => tile && reach.hasHex(tile))) return undefined;
  return {
    range: action.range,
    distance: fighter
      ? combatFootprintDistance(user, fighter)
      : Math.max(
          0,
          oddQHexDistance(user.longitude, user.latitude, target.col, target.row) -
            radius,
        ),
    fighterName: fighter?.username,
  };
};

/**
 * Whether the actor, on their turn, aims the selected action at a fighter: the action reaches
 * the fighter's tile even when the actor lacks the action points or the action cools down.
 * Outside the actor's turn nothing is aimed.
 */
export const actionAimsAtFighter = (info: TargetCheck, fighterId: string) => {
  const { user, battle, grid, timeDiff } = info;
  if (!info.action) return false;
  const { actor } = calcActiveUser(battle, user.userId, timeDiff, {
    precomputedUserId: info.precomputedUserId,
    precomputedActions: info.precomputedActions,
  });
  if (actor.userId !== user.userId) return false;
  if (
    info.sessionUserId &&
    !getTurnControl(actor, info.sessionUserId, battle).isUserTurn
  ) {
    return false;
  }
  const fighter = battle.usersState.find((state) => state.userId === fighterId);
  return (
    !!fighter &&
    combatFootprintTiles(fighter).some((coordinate) => {
      const target = grid.getHex(coordinate);
      return !!target && aimAction({ ...info, target }).isValid;
    })
  );
};

/** Share target geometry without turn, action-point or cooldown availability gates. */
const aimAction = (info: TargetCheck) => {
  const { user, battle, action, grid, target } = info;
  if (!action) return { isValid: false };

  // Get user's current position
  const origin = grid.getHex({ col: user.longitude, row: user.latitude });
  if (!origin) return { isValid: false };

  // Get possible tiles for the action
  const possibleTiles = getPossibleActionTiles(
    action,
    origin,
    grid,
    combatFootprintRadius(user),
  );
  if (!possibleTiles) return { isValid: false };

  // Check if target is in possible tiles
  const targetInPossible = possibleTiles.filter((t) => t === target).size > 0;
  if (!targetInPossible) return { isValid: false };

  // Get affected tiles (green = valid, red = invalid)
  const activePuppet = resolvePuppetController(battle, user.userId);
  const { green: greenTiles, red: redTiles } = getActionAffectedTiles({
    preview: true,
    a: origin,
    b: target,
    action,
    grid,
    restrictGrid: possibleTiles,
    ground: battle.groundEffects,
    userId: user.userId,
    users: battle.usersState,
    allianceUser: activePuppet?.creator,
  });

  // Target must be in green set and not in red set
  const hasCoordinatePattern =
    action.method === "COORDINATES" ||
    action.effects.some((tag) => tag.target === "COORDINATES");
  const isValid =
    greenTiles.size > 0 && (hasCoordinatePattern || !redTiles.has(target));

  return { isValid, origin, possibleTiles, greenTiles, redTiles };
};

/**
 * Whether the actor can use the selected action right now: it is their turn (a piloted
 * summon's own, for its controller), they have the action points for it and it has recharged.
 */
const canUseNow = (info: TargetCheck) => {
  const { user, battle, action, timeDiff } = info;

  // No action selected
  if (!action) return false;

  // Check if user is the active actor. `user` here is the actor the human
  // controls (self, or piloted summon on its turn — callers pass the controlled
  // actor), and precomputedUserId is keyed to that same actor, so this correctly
  // permits a piloted summon to target on its own turn.
  const { actor } = calcActiveUser(battle, user.userId, timeDiff, {
    precomputedUserId: info.precomputedUserId,
    precomputedActions: info.precomputedActions,
  });
  if (actor.userId !== user.userId) return false;
  if (
    info.sessionUserId &&
    !getTurnControl(actor, info.sessionUserId, battle).isUserTurn
  ) {
    return false;
  }

  // Check if user has enough action points
  if (!actionPointsAfterAction(user, battle, action).canAct) return false;

  // Check action cooldown
  return getRemainingCooldown(action, battle.round) <= 0;
};

type TargetCheck = {
  user: ReturnedUserState;
  battle: ReturnedBattle;
  action: CombatAction | undefined;
  grid: Grid<TerrainHex>;
  target: TerrainHex;
  timeDiff: number;
  precomputedUserId?: string;
  precomputedActions?: CombatAction[];
  /** Session viewer ID; when provided, enforces puppet turn ownership. */
  sessionUserId?: string;
};
