import {
  type BattleType,
  type BattleUsageType,
  QuestBattleTypes,
} from "@/drizzle/constants";
import {
  COMBAT_BORDER_BOTTOM,
  COMBAT_BORDER_LEFT,
  COMBAT_BORDER_RIGHT,
  COMBAT_BORDER_TOP,
} from "@/libs/combat/constants";
import { planCombatPlacements } from "@/libs/combat/footprint";
import { shuffle } from "@/utils/array";
import { secureRandomInt } from "@/utils/math";

/**
 * Whether quest content may add NPC templates to the initiating player's team.
 * QUEST objectives and quest-bound OVERWORLD fights carry these authored allies;
 * This is narrower than QuestBattleTypes, which also includes raids and random
 * encounters. It controls authored NPC eligibility, not combat allegiance.
 */
export const supportsNpcAllies = (battleType: BattleType): boolean =>
  battleType === "QUEST" || battleType === "OVERWORLD";

/**
 * Whether PvE-only or PvP-only jutsu and items may be used in a battle type.
 * Quest fights exclude PvP-only content. Battle Arena fights (ARENA, TRAINING)
 * and Territory War guardian fights are against NPCs, so they also allow PvE-only
 * content next to PvP-only content. `aiEncounter` marks a fight whose battle type
 * is shared with PvP but whose opponent is a strategic AI (a War Camp's War
 * Commander in SHRINE_WAR); it only widens content, never rewards or war scoring.
 * Every other fight excludes PvE-only content.
 */
export const fitsBattleUsage = (
  battleType: BattleType,
  usage: BattleUsageType,
  aiEncounter = false,
): boolean => {
  const isQuestBattle = QuestBattleTypes.includes(battleType);
  if (usage === "PVP") return !isQuestBattle;
  if (usage === "PVE") {
    return (
      isQuestBattle ||
      aiEncounter ||
      battleType === "ARENA" ||
      battleType === "TRAINING" ||
      battleType === "TERRITORY_WAR" ||
      battleType === "TRIAL"
    );
  }
  return true;
};

/**
 * Each battle has two fixed teams, stored as its left/right side at initiation.
 * Movement never changes this side; summons and clones inherit their creator's.
 * Village, clan and controller identity do not determine combat allegiance.
 */
export const areBattleAllies = (
  first: { direction: "left" | "right" },
  second: { direction: "left" | "right" },
): boolean => first.direction === second.direction;

type HumanOpponentCandidate = {
  direction: "left" | "right";
  isAi: boolean;
  isSummon: boolean;
};

/** A human on the other team; summons never count, whoever controls them. */
export const isHumanOpponent = (
  user: { direction: "left" | "right" },
  candidate: HumanOpponentCandidate,
): boolean =>
  !candidate.isAi && !candidate.isSummon && !areBattleAllies(user, candidate);

/** Detect whether the opposing fixed team includes a human combatant. */
export const hasHumanOpponent = (
  usersState: HumanOpponentCandidate[],
  user: { direction: "left" | "right" },
): boolean => usersState.some((candidate) => isHumanOpponent(user, candidate));

/** Frozen copy identity also lets already-active battles settle their legacy controller IDs. */
export const villageDutyBattleActorId = (duty?: {
  userId: string;
  actorId?: string;
}) => (duty ? (duty.actorId ?? `duty:${duty.userId}`) : undefined);

/** PvP points include the reserved original duty copy, without treating other AI or summons as players. */
export const isPvpRewardOpponent = (
  user: { direction: "left" | "right"; villageId: string | null },
  candidate: HumanOpponentCandidate & {
    controllerId: string;
    villageId: string | null;
    isVillageDutyCopy?: true;
  },
  dutyActorId?: string,
) =>
  isHumanOpponent(user, candidate) ||
  (!!dutyActorId &&
    candidate.controllerId === dutyActorId &&
    candidate.isVillageDutyCopy === true &&
    !candidate.isSummon &&
    !areBattleAllies(user, candidate) &&
    candidate.villageId !== user.villageId);

/**
 * Enumerate distinct spawn cells within one team's combat borders.
 * Capacity validation and placement share this finite list so an overcrowded
 * team is rejected instead of retrying occupied cells indefinitely. Small fields
 * retain the columns allowed by the combat border bounds, including inverted bounds.
 */
export const getBattleSpawnLocations = (
  width: number,
  height: number,
  direction: "left" | "right",
) => {
  const halfWidth = Math.floor(width / 2);
  const min = direction === "left" ? 1 : halfWidth + 1;
  const max = direction === "left" ? halfWidth : width - 3;
  const firstX = min + COMBAT_BORDER_LEFT;
  const lastX = max - COMBAT_BORDER_RIGHT;
  // When the borders leave no column on a narrow field (firstX > lastX), use the
  // columns from lastX + 1 to firstX.
  const minX = Math.min(firstX, lastX + 1);
  const maxX = Math.max(firstX, lastX);
  const locations: { x: number; y: number }[] = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = 1 + COMBAT_BORDER_BOTTOM; y <= height - COMBAT_BORDER_TOP - 1; y++) {
      locations.push({ x, y });
    }
  }
  return locations;
};

/** Content cannot start a battle when its complete footprints do not fit. */
export const battlePlacementCause = Symbol("battlePlacement");

/** Reserve larger footprints first, keeping the caller's participant/team order intact. */
export const allocateBattleSpawnLocations = (
  users: {
    userId: string;
    longitude: number;
    latitude: number;
    isAi?: boolean;
    battleFootprintRadius?: number;
  }[],
  side: (index: number) => "left" | "right",
  width: number,
  height: number,
) => {
  // Shuffle once so backtracking revisits the same candidates without new rolls.
  const candidates = users.map((_, index) =>
    shuffle(getBattleSpawnLocations(width, height, side(index)), secureRandomInt),
  );
  const locations = planCombatPlacements(users, candidates, [], { width, height });
  if (!locations)
    throw new Error(
      "This team's battlefield footprints do not fit. Please report this encounter to staff.",
      { cause: battlePlacementCause },
    );
  return new Map(locations.map((location, index) => [index, location]));
};
