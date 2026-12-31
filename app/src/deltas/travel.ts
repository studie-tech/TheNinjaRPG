import type { RouterOutputs } from "@/app/_trpc/client";
import type { UserData } from "@/drizzle/schema";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { getPublicQuestUser } from "@/libs/quest/projection";
import type { SectorUser } from "@/libs/sector-map/world-types";
import type { UserWithRelations } from "@/server/api/routers/profile";

/** Capture the single active field timer before travel can interrupt it. */
export const getDepartureFieldTimerId = (trackers: UserData["questData"] | undefined) =>
  trackers?.find((t) => t.fieldWork?.timer)?.fieldWork?.timer?.id;

/** Interrupt only the field timer and sector mission active at departure. */
export const getTravelPositionPatch =
  <T extends { sector: number }>(position: T, fieldTimerId?: string) =>
  (current: Pick<UserData, "sector" | "warMission" | "questData">) => {
    const patch =
      current.sector !== position.sector &&
      current.warMission?.sector === current.sector
        ? { ...position, warMission: null }
        : position;
    if (!fieldTimerId || !current.questData) return patch;
    const tracker = current.questData.find(
      (t) => t.fieldWork?.timer?.id === fieldTimerId,
    );
    if (!tracker?.fieldWork) return patch;
    const stopped = {
      ...tracker,
      fieldWork: { ...tracker.fieldWork, timer: undefined },
    };
    return {
      ...patch,
      questData: current.questData.map((t) => (t === tracker ? stopped : t)),
    };
  };

/** Project confirmed robbery credits and faction counters when no live stealth roll can change the actor. */
export const getRobPlayerUserUpdate = ({
  user,
  stolenAmount,
  prestigeGain,
  now,
}: {
  user: Pick<UserData, "stealthActive" | "clanId">;
  stolenAmount: number;
  prestigeGain: number;
  now: Date;
}) => ({
  userPatch: user.stealthActive ? undefined : { immunityUntil: now },
  userDelta: user.stealthActive
    ? undefined
    : {
        money: stolenAmount,
        villagePrestige: prestigeGain,
        ...(user.clanId
          ? { clan: { id: user.clanId, points: 1, activityPoints: 1 } }
          : {}),
      },
});

/**
 * Project awake arrival, cleared travel time and public quest trackers. Include the claimed
 * revision only after successful arrival ownership.
 */
export const getFinishGlobalMoveUserUpdate = ({
  claimSuccess,
  claimClaimedAt,
  arrival,
  trackers,
}: {
  claimSuccess: boolean;
  claimClaimedAt: Date;
  arrival: NonNullable<UserWithRelations>;
  trackers: NonNullable<UserData["questData"]>;
}) => {
  const publicArrival = getPublicQuestUser({ ...arrival, questData: trackers });
  return {
    userDelta: {},
    userPatch: {
      status: "AWAKE" as const,
      travelFinishAt: null,
      ...(claimSuccess ? { updatedAt: claimClaimedAt } : {}),
      userQuests: publicArrival.userQuests,
      questData: publicArrival.questData,
    },
  };
};

/**
 * Refresh only the loaded caller's public map row from an accepted profile update.
 * Unbound quest landmarks do not depend on the caller's tile. NPCs need an authoritative
 * refresh because movement patches postpone polling; bound placements and identity changes do too.
 */
export const getSectorUserUpdate = (
  current: RouterOutputs["travel"]["getSectorData"],
  user: UserWithRelations | undefined,
): RouterOutputs["travel"]["getSectorData"] | undefined => {
  if (current.sectorData === null) return;
  if (
    !user ||
    user.status !== "AWAKE" ||
    (current.sectorData && current.sectorData.sector !== user.sector) ||
    current.overworldAis?.length ||
    current.questPlacements?.length ||
    user.userQuests.some((entry) =>
      entry.quest.content.objectives.some(
        (objective) => objective.overworldPlacementId,
      ),
    )
  )
    return;
  const previous = current.users.find((row) => row.userId === user.userId);
  if (
    !previous ||
    previous.sector !== user.sector ||
    previous.isMasked ||
    previous.villageId !== user.villageId ||
    previous.anbuId !== user.anbuId ||
    previous.isOutlaw !== user.isOutlaw
  )
    return;
  return {
    ...current,
    users: current.users.map((row) =>
      row.userId !== user.userId
        ? row
        : {
            ...row,
            status: "AWAKE" as const,
            battleId: user.battleId,
            sector: user.sector,
            longitude: user.longitude,
            latitude: user.latitude,
            location: user.location,
            curHealth: user.curHealth,
            maxHealth: user.maxHealth,
            level: user.level,
            experience: user.experience,
            rank: user.rank,
            isElder: user.isElder,
            updatedAt: user.updatedAt,
            immunityUntil: user.immunityUntil,
            robImmunityUntil: user.robImmunityUntil,
            stealthActive: user.stealthActive,
            stealthActivatedAt: user.stealthActivatedAt,
            spriteAppearance: resolveSpriteAppearance(user),
          },
    ),
  };
};

const sectorPresenceFields = [
  "longitude",
  "latitude",
  "sector",
  "status",
  "battleId",
  "location",
  "villageId",
  "level",
  "experience",
  "rank",
  "isElder",
  "curHealth",
  "maxHealth",
] as const;

/** Project defined public presence changes without replacing authenticated identity or artwork. */
export const getSectorPresenceUpdate = (user: Partial<SectorUser>) =>
  Object.fromEntries(
    sectorPresenceFields
      .filter((field) => user[field] !== undefined)
      .map((field) => [field, user[field]]),
  ) as Partial<Pick<SectorUser, (typeof sectorPresenceFields)[number]>>;

/**
 * Add authenticated arrivals while retaining existing players' live public presence and
 * excluding departures. Names, artwork and viewer-specific disguises stay server-formatted.
 */
export const addSectorArrivals = (
  current: RouterOutputs["travel"]["getSectorData"],
  arrivals: RouterOutputs["travel"]["getSectorUsers"],
  liveUsers: ReadonlyMap<string, SectorUser>,
): RouterOutputs["travel"]["getSectorData"] => {
  // A viewer who cannot scout has an empty snapshot, which no arrival changes.
  if (current.warData === null || arrivals.length === 0) return current;
  const arrived = new Map(arrivals.map((row) => [row.userId, row]));
  const users = current.users
    .filter((row) => liveUsers.has(row.userId) || arrived.has(row.userId))
    .map((row) => {
      const replacement = arrived.get(row.userId);
      if (replacement) {
        arrived.delete(row.userId);
        return replacement;
      }
      const live = liveUsers.get(row.userId);
      return live ? { ...row, ...getSectorPresenceUpdate(live) } : row;
    });
  return { ...current, users: [...users, ...arrived.values()] };
};
