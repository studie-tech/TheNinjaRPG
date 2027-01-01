import { cosmeticSlotRelation } from "@/queries/cosmetic";
/**
 * Database access for profile; authorization and transaction scopes stay in callers.
 */

import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableName,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  notExists,
  notInArray,
  notLike,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { type AnyMySqlColumn, alias } from "drizzle-orm/mysql-core";
import { nanoid } from "nanoid";
import {
  ACTIVE_VOTING_SITES,
  ALLIANCEHALL_LAT,
  ALLIANCEHALL_LONG,
  COST_CHANGE_USERNAME,
  type CombatStatName,
  IMG_AVATAR_DEFAULT,
  ONLINE_WINDOW_MINUTES,
  STRONGEST_USERS_COUNT,
  type TavernColorPreset,
  type TimedMasteryName,
  type TrainingSpeed,
  type UserRole,
  UserRoles,
  VOTE_REWARD_REPUTATION,
} from "@/drizzle/constants";
import type { Quest } from "@/drizzle/schema";
import {
  abEvent,
  actionLog,
  battleHistory,
  craftingServiceRequest,
  farmPlot,
  historicalIp,
  item,
  jutsu,
  jutsuReskin,
  mpvpBattleQueue,
  notification,
  poll,
  quest,
  questHistory,
  questParty,
  raidParticipation,
  recruitmentRewards,
  sageMode,
  territoryWar,
  trainingLog,
  type UserRank,
  userAttribute,
  userBlackList,
  userData,
  userItem,
  userItemImbuement,
  userJutsu,
  userNindo,
  userPet,
  userPollVote,
  userQueue,
  userSkill,
  userUpload,
  userVote,
  village,
  villageStructure,
  war,
} from "@/drizzle/schema";
import { bloodrightSwapRefund } from "@/libs/bloodright";
import { petExperienceGainSql } from "@/libs/pets/experience";
import { servedUfsUrl } from "@/libs/uploadthing";
import {
  withoutActivityReservation,
  withoutCaravanEscort,
} from "@/queries/activityReservation";
import { floatColumnMatches } from "@/queries/concurrency";
import { visibleWorkItem } from "@/queries/craftingServices";
import { revisionSql } from "@/queries/definitionRevisions";
import { questPartyRelations } from "@/queries/questParty";
import { questRevisionColumns, questRevisionRelation } from "@/queries/questRevisions";
import { selectUnansweredSurveys } from "@/queries/survey";
import { userCardColumns } from "@/queries/userColumns";
import {
  activeWarAllyWhere,
  activeWarMercenaryWhere,
  warInvitationOpenWhere,
} from "@/queries/war";
import { serverError } from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { scopedRead } from "@/server/requestScope";
import {
  activityCompletionExtras,
  completedQuestHistoryRelation,
  userQuestHistoryRelation,
} from "@/server/utils/achievementObjectives";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";
import { fetchGameSettings } from "@/server/utils/caches/gameSettings";
import { hasOpenPoll } from "@/server/utils/caches/openPolls";
import { hasOpenSurvey } from "@/server/utils/caches/openSurveys";
import { fetchPvpExperienceAverage } from "@/server/utils/caches/pvpExperienceAverage";
import { hashIp } from "@/server/utils/ipHash";
import { resolveQuestRevisions } from "@/server/utils/questRevisions";
import { missingUserMessage } from "@/server/utils/sentry";
import { territoryWarBoostWindowsSql } from "@/server/utils/territoryWar";
import { displayTitleSql } from "@/server/utils/titleDisplay";
import { clampActionLogText } from "@/utils/actionLog";
import {
  canChangeContent,
  canModerate,
  getApprovalGroup,
  getContentRole,
} from "@/utils/permissions";
import { periodStart, secondsFromNow } from "@/utils/time";
import type { GetPublicUsersSchema, TavernColorChangeSchema } from "@/validators/user";

/** Players whose daily counters were not yet reset for the day starting at `dayStart`. */
export const dailyCountersPendingWhere = (dayStart: Date) =>
  lt(userData.dailyCountersResetAt, dayStart);

/**
 * Build the daily counter reset and prestige increment for one batch of players. Each row
 * records `dayStart`, so a retried run skips the players an earlier attempt already reset.
 */
export const updateUserDataForDailyCounters = (
  client: Pick<DrizzleClient, "update">,
  dayStart: Date,
  batch: string[],
) =>
  client
    .update(userData)
    .set({
      villagePrestige: sql`${userData.villagePrestige} + 1`,
      dailyArenaFights: 0,
      dailyMissions: 0,
      dailyErrands: 0,
      dailyMedicalMissions: 0,
      dailyPvpMissions: 0,
      dailyWarMissions: 0,
      dailyTrainings: 0,
      dailyOverworldQuestRolls: 0,
      dailySageActivations: 0,
      aiCalls: 0,
      dailyCountersResetAt: dayStart,
    })
    .where(and(inArray(userData.userId, batch), dailyCountersPendingWhere(dayStart)));

/** Build the `userVote` update for `GET`, setting `claimed`. */
export const updateUserVoteForGET = (client: Pick<DrizzleClient, "update">) =>
  client.update(userVote).set({
    claimed: false,
    ...Object.fromEntries(ACTIVE_VOTING_SITES.map((site) => [site, false])),
    // Preserve an early UTC-day vote only while its receipt remains unclaimed.
    topRankinGames: sql<boolean>`coalesce(${and(isNotNull(userVote.topRankinGamesVoteId), gte(userVote.topRankinGamesVotedAt, periodStart("daily", new Date())))}, false)`,
    shinobiRank: sql<boolean>`coalesce(${and(isNotNull(userVote.shinobiRankVoteId), gte(userVote.shinobiRankVotedAt, periodStart("daily", new Date())))}, false)`,
    webGameCharts: sql<boolean>`coalesce(${and(isNotNull(userVote.webGameChartsVoteId), gte(userVote.webGameChartsVotedAt, periodStart("daily", new Date())))}, false)`,
  });

/** Build the `userData` lookup for `GET`, selecting only `username`. */
export const findUserDataForGET = (client: Pick<DrizzleClient, "query">) =>
  client.query.userData.findFirst({
    columns: { username: true },
  });

/** Build the `userUpload` insert for `tavernUploader`. */
export const insertUserUploadForTavernUploader = (
  client: Pick<DrizzleClient, "insert">,
  metadata: { userId: string },
  file: Parameters<typeof servedUfsUrl>[0],
) =>
  client.insert(userUpload).values({
    id: nanoid(),
    userId: metadata.userId,
    imageUrl: servedUfsUrl(file),
  });

/** Build the `userVote` update for `handleVote`, setting `lastVoteAt`, using predicates on `secret`. */
export const updateUserVoteForHandleVote = (
  client: Pick<DrizzleClient, "update">,
  siteId: string,
  now: Date,
  secret: string,
) => {
  const site = VOTE_POSTBACK_SITES[siteId];
  return client
    .update(userVote)
    .set({ ...(site ? { [site]: true } : {}), lastVoteAt: now })
    .where(eq(userVote.secret, secret));
};

/** Postback site ids, as the vote sites send them, mapped to their UserVote column. */
const VOTE_POSTBACK_SITES: Record<string, (typeof ACTIVE_VOTING_SITES)[number]> = {
  mmohub: "mmoHub",
  arenaTop100: "arenaTop100",
  topWebGames: "topWebGames",
};

/**
 * Record one signed vote per UTC day, including while the previous day's flags or claim
 * await the daily reset. The receipt marks an unclaimed vote; retain the signed vote time
 * after a claim so retries cannot refill a set already claimed that day.
 */
export const updateUserVoteForTopRankinGames = (
  client: Pick<DrizzleClient, "update">,
  secret: string,
  voteId: string,
  votedAt: Date,
) =>
  client
    .update(userVote)
    .set({
      topRankinGames: true,
      topRankinGamesVoteId: voteId,
      topRankinGamesVotedAt: votedAt,
      lastVoteAt: new Date(),
    })
    .where(
      and(
        eq(userVote.secret, secret),
        // Validation may precede UTC midnight while the write follows the daily reset.
        sql`UTC_DATE() = ${votedAt.toISOString().slice(0, 10)}`,
        or(
          isNull(userVote.topRankinGamesVotedAt),
          lt(userVote.topRankinGamesVotedAt, periodStart("daily", votedAt)),
        ),
        or(
          isNull(userVote.topRankinGamesVoteId),
          ne(userVote.topRankinGamesVoteId, voteId),
        ),
      ),
    );

/**
 * Record one signed vote per UTC day, including while the previous day's flags or claim
 * await the daily reset. The receipt marks an unclaimed vote; retain the signed vote time
 * after a claim so retries cannot refill a set already claimed that day.
 */
export const updateUserVoteForShinobiRank = (
  client: Pick<DrizzleClient, "update">,
  secret: string,
  voteId: string,
  votedAt: Date,
) =>
  client
    .update(userVote)
    .set({
      shinobiRank: true,
      shinobiRankVoteId: voteId,
      shinobiRankVotedAt: votedAt,
      lastVoteAt: new Date(),
    })
    .where(
      and(
        eq(userVote.secret, secret),
        // Validation may precede UTC midnight while the write follows the daily reset.
        sql`UTC_DATE() = ${votedAt.toISOString().slice(0, 10)}`,
        or(
          isNull(userVote.shinobiRankVotedAt),
          lt(userVote.shinobiRankVotedAt, periodStart("daily", votedAt)),
        ),
        or(isNull(userVote.shinobiRankVoteId), ne(userVote.shinobiRankVoteId, voteId)),
      ),
    );

/**
 * Record one signed vote per UTC day, including while the previous day's flags or claim
 * await the daily reset. The receipt marks an unclaimed vote; retain the signed vote time
 * after a claim so retries cannot refill a set already claimed that day.
 */
export const updateUserVoteForWebGameCharts = (
  client: Pick<DrizzleClient, "update">,
  secret: string,
  voteId: string,
  votedAt: Date,
) =>
  client
    .update(userVote)
    .set({
      webGameCharts: true,
      webGameChartsVoteId: voteId,
      webGameChartsVotedAt: votedAt,
      lastVoteAt: new Date(),
    })
    .where(
      and(
        eq(userVote.secret, secret),
        // Validation may precede UTC midnight while the write follows the daily reset.
        sql`UTC_DATE() = ${votedAt.toISOString().slice(0, 10)}`,
        or(
          isNull(userVote.webGameChartsVotedAt),
          lt(userVote.webGameChartsVotedAt, periodStart("daily", votedAt)),
        ),
        or(
          isNull(userVote.webGameChartsVoteId),
          ne(userVote.webGameChartsVoteId, voteId),
        ),
      ),
    );

/**
 * Fetch a user by id
 * @param client - The database client
 * @param userId - The id of the user
 * @returns The user, never null or undefined
 * @throws A NOT_FOUND error if the user does not exist
 *
 * NOTE: This function is used across the codebase. Use fetchUpdatedUser
 * if more information is required on the user object, so that we keep this method "light"
 */
export const fetchUser = async (client: DrizzleClient, userId: string) => {
  const user = await client.query.userData.findFirst({
    where: eq(userData.userId, userId),
  });
  if (!user) {
    throw serverError("NOT_FOUND", missingUserMessage(userId));
  }
  return user;
};

/** Load persisted settings from the Runtime Cache, followed by the computed PvP average. */
export const fetchAllGameSettings = async (client: DrizzleClient) => {
  const [settings, average] = await Promise.all([
    fetchGameSettings(client),
    fetchPvpExperienceAverage(client),
  ]);
  return [...settings, average];
};

/*
 * Wars, shrine lobbies and raids gate actions or change with combat, so they stay fresh
 * per request: {@link scopedRead} shares one read across the tRPC batch and hands each
 * caller a clone for its own subset. The lobby and raid cutoffs are evaluated against
 * the first caller's `now`, which is well inside the minute-scale windows they describe.
 */

/** Request-scoped survey alerts use a small shared gate to avoid idle per-user reads. */
export const fetchHasUnansweredSurveys = (client: DrizzleClient, userId: string) =>
  scopedRead(`unansweredSurveys:${userId}`, async () => {
    if (!(await hasOpenSurvey(client))) return [];
    return selectUnansweredSurveys(client, userId);
  });

/**
 * Load a request-scoped active-poll lookup excluding polls already voted on by this user.
 * The cached open-poll listing skips the lookup while no poll is open; the lookup itself
 * decides which polls count.
 */
export const fetchHasUnvotedPolls = (
  client: DrizzleClient,
  userId: string,
  now: Date,
) =>
  scopedRead(`unvotedPolls:${userId}`, async () => {
    if (!(await hasOpenPoll(client, now))) return [];
    return client
      .select({ id: poll.id })
      .from(poll)
      .leftJoin(
        userPollVote,
        and(eq(userPollVote.pollId, poll.id), eq(userPollVote.userId, userId)),
      )
      .where(
        and(
          eq(poll.isActive, true),
          // Either endDate is null or endDate is in the future
          or(isNull(poll.endDate), gt(poll.endDate, now)),
          // User hasn't voted on this poll
          isNull(userPollVote.id),
        ),
      )
      .limit(1);
  });

/**
 * All active wars, for enemy_village sector type resolution. Accepted contracts and the
 * open-window columns resolve a player's mercenary appointment without a read of its own.
 */
export const fetchAllActiveWars = (client: DrizzleClient) =>
  scopedRead("allActiveWars", () =>
    client.query.war.findMany({
      where: isNull(war.endedAt),
      columns: {
        id: true,
        type: true,
        status: true,
        defenderShrineHp: true,
        attackerVillageId: true,
        defenderVillageId: true,
        sector: true,
        rules: true,
        combatStartedAt: true,
        endedAt: true,
        attackerWarHealth: true,
        defenderWarHealth: true,
      },
      with: {
        attackerVillage: { columns: { id: true, name: true, sector: true } },
        defenderVillage: { columns: { id: true, name: true, sector: true } },
        participants: {
          columns: { villageId: true, warHealth: true, eliminatedAt: true },
          with: { village: { columns: { sector: true } } },
        },
        warAllies: { where: activeWarAllyWhere() },
        warMercenaries: {
          columns: { userId: true, sideVillageId: true },
          where: activeWarMercenaryWhere(),
        },
      },
    }),
  );

/**
 * Shrine battle lobbies whose battle has not started and that are not yet stale, with the
 * columns the profile's shrine alerts read.
 */
export const fetchActiveShrineLobbies = (client: DrizzleClient, staleBefore: Date) =>
  scopedRead("activeShrineLobbies", () =>
    client.query.mpvpBattleQueue.findMany({
      columns: {
        id: true,
        sector: true,
        attackerEntityId: true,
        defenderEntityId: true,
      },
      where: and(
        eq(mpvpBattleQueue.battleType, "SHRINE_BATTLE"),
        isNull(mpvpBattleQueue.battleId),
        gt(mpvpBattleQueue.createdAt, staleBefore),
      ),
    }),
  );

/**
 * All raids whose boss is still standing and whose window has not closed. Raids are read
 * as revisions and resolved to cached definitions; a concurrent edit repeats the read
 * with the definitions selected.
 */
export const fetchActiveRaids = (client: DrizzleClient, now: Date) =>
  scopedRead("activeRaids", async () => {
    const revisions = await client
      .select(questRevisionColumns)
      .from(quest)
      .where(activeRaidWhere(now));
    const resolve = await resolveQuestRevisions(client, revisions);
    if (!resolve) return client.select().from(quest).where(activeRaidWhere(now));
    return revisions.map(resolve);
  });

/** Visible raids whose boss is still standing and whose window is open at `now`. */
const activeRaidWhere = (now: Date) =>
  and(
    eq(quest.questType, "raid"),
    eq(quest.hidden, false),
    gte(quest.raidBossCurrentHealth, 1),
    or(isNull(quest.raidEndsAt), gte(quest.raidEndsAt, now)),
  );

/** Build the filtered and ordered public-user row query. The caller must authorize IP searches and redact returned IPs. */
export const listPublicUserRows = (
  client: DrizzleClient,
  input: GetPublicUsersSchema,
  skip: number,
  includeEffects?: boolean,
) => {
  const getOrder = () => {
    switch (input.orderBy) {
      case "Online":
        return [desc(userData.updatedAt)];
      case "Strongest":
        return [desc(userData.level), desc(userData.experience)];
      case "Weakest":
        return [asc(userData.level), asc(userData.experience)];
      case "Crafting":
        return [desc(userData.craftingExperience), desc(userData.experience)];
      case "Farming":
        return [desc(userData.farmingExperience), desc(userData.experience)];
      case "Medical":
        return [desc(userData.medicalExperience), desc(userData.experience)];
      case "PvP":
        // Rank by PvP XP, with character XP as the tie-breaker.
        return [desc(userData.pvpExperience), desc(userData.experience)];
      case "Ranked":
        return [desc(userData.rankedLp), desc(userData.experience)];
      case "Staff":
        return [desc(userData.tavernMessages)];
      case "Outlaws":
        return [desc(userData.villagePrestige)];
      case "Community":
        return [desc(userData.tavernMessages)];
      case "Dailies":
        return [
          desc(
            sql`${userData.dailyArenaFights} + ${userData.dailyMissions} + ${userData.dailyErrands}`,
          ),
          desc(userData.experience),
        ];
      case "Recruiters":
        // Most efficient: use denormalized counter maintained on userData
        return [desc(userData.nRecruited), desc(userData.experience)];
    }
  };
  return client.query.userData.findMany({
    where: and(
      eq(userData.isAi, input.isAi),
      ...(input.username !== undefined
        ? [like(userData.username, `%${input.username}%`)]
        : []),
      ...(input.bloodline !== undefined
        ? [eq(userData.bloodlineId, input.bloodline)]
        : []),
      ...(input.ip ? [like(userData.lastIp, `%${input.ip}%`)] : []),
      ...(input.village !== undefined ? [eq(userData.villageId, input.village)] : []),
      ...(input.occupation !== undefined
        ? [eq(userData.occupation, input.occupation)]
        : []),
      ...(input.recruiterId ? [eq(userData.recruiterId, input.recruiterId)] : []),
      // A positive role list lets the planner range-scan the few staff rows on UserData_role_idx.
      ...(input.orderBy === "Staff" ? [inArray(userData.role, STAFF_ROLES)] : []),
      ...(input.orderBy === "Outlaws" ? [eq(userData.isOutlaw, true)] : []),
      ...(input.inArena !== undefined ? [eq(userData.inArena, !!input.inArena)] : []),
      ...(input.isEvent !== undefined ? [eq(userData.isEvent, !!input.isEvent)] : []),
      ...(input.isWarCamp !== undefined
        ? [eq(userData.isWarCamp, !!input.isWarCamp)]
        : []),
      ...(input.isGauntlet !== undefined
        ? [eq(userData.isGauntlet, input.isGauntlet)]
        : []),
      ...(input.isCypherBoss !== undefined
        ? [eq(userData.isCypherBoss, !!input.isCypherBoss)]
        : []),
      ...(input.isCaravanAi !== undefined
        ? [eq(userData.isCaravanAi, !!input.isCaravanAi)]
        : []),
      ...(input.isSummon !== undefined
        ? [eq(userData.isSummon, !!input.isSummon)]
        : []),
      ...(input.inShrines !== undefined
        ? [eq(userData.inShrines, !!input.inShrines)]
        : []),
      ...(input.minLevel !== undefined ? [gte(userData.level, input.minLevel)] : []),
      ...(input.maxLevel !== undefined ? [lte(userData.level, input.maxLevel)] : []),
      ...(input.activeWithinMinutes !== undefined
        ? [gte(userData.updatedAt, secondsFromNow(-input.activeWithinMinutes * 60))]
        : []),
    ),
    columns: {
      avatar: true,
      avatarLight: true,
      experience: true,
      nRecruited: true,
      inArena: true,
      inShrines: true,
      isAi: true,
      isEvent: true,
      isWarCamp: true,
      isCypherBoss: true,
      isCaravanAi: true,
      isGauntlet: true,
      isOutlaw: true,
      isSummon: true,
      lastIp: true,
      level: true,
      pvpExperience: true,
      rankedLp: true,
      rank: true,
      isElder: true,
      reputationPointsTotal: true,
      role: true,
      updatedAt: true,
      userId: true,
      username: true,
      villageId: true,
      craftingExperience: true,
      farmingExperience: true,
      medicalExperience: true,
      villagePrestige: true,
      tavernMessages: true,
      dailyArenaFights: true,
      dailyMissions: true,
      dailyErrands: true,
      effects: true,
    },
    // If AI, also include relations information
    with: {
      village: { columns: { name: true } },
      ...(input.isAi && includeEffects
        ? {
            jutsus: {
              columns: { level: true },
              with: {
                jutsu: {
                  columns: {
                    name: true,
                    effects: true,
                  },
                },
              },
            },
            items: {
              columns: {
                itemId: true,
              },
              with: {
                item: {
                  columns: {
                    effects: true,
                  },
                },
              },
            },
          }
        : {}),
    },
    offset: skip,
    limit: input.limit,
    orderBy: getOrder(),
  });
};

/** Every non-player role, listed on the leaderboard's Staff tab. */
const STAFF_ROLES = UserRoles.filter((role) => role !== "USER");

/** Load the named attribute values belonging to one account. */
export const fetchAttributes = async (client: DrizzleClient, userId: string) => {
  return await client.query.userAttribute.findMany({
    where: eq(userAttribute.userId, userId),
  });
};

/** Table alias for imbued item joins, keeping its columns distinct from other participants. */
const imbuedItem = alias(item, "imbuedItem");

/** Table alias for recruiter data joins, keeping its columns distinct from other participants. */
const recruiterData = alias(userData, "recruiter");

/**
 * Build the `raidParticipation` listing for `getDashboard`, selecting row fields
 * `damageDealt` and `rewardsClaimed`, using predicates on `userId`.
 */
export const listRaidParticipationForGetDashboard = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.raidParticipation.findMany({
    where: eq(raidParticipation.userId, ctx.userId),
    columns: {
      damageDealt: true,
      rewardsClaimed: true,
    },
    with: {
      quest: {
        columns: { id: true, name: true },
        with: {
          raidDamageThresholds: {
            columns: { id: true, damageRequired: true },
          },
        },
      },
    },
  });

/** Build the `userJutsu` selection for `fetchJutsuTimers`, using predicates on `userId` and `finishTraining`. */
export const selectUserJutsuForFetchJutsuTimers = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
  now: SQL<unknown>,
) =>
  client
    .select({
      name: sql<string>`COALESCE(${jutsuReskin.name}, ${jutsu.name})`,
      level: userJutsu.level,
      jutsuRank: jutsu.jutsuRank,
      requiredRank: jutsu.requiredRank,
      trainingStartedAt: userJutsu.trainingStartedAt,
      finishTraining: userJutsu.finishTraining,
      senseiId: userData.senseiId,
      rank: userData.rank,
    })
    .from(userJutsu)
    .innerJoin(jutsu, eq(userJutsu.jutsuId, jutsu.id))
    .innerJoin(userData, eq(userJutsu.userId, userData.userId))
    .leftJoin(jutsuReskin, eq(userJutsu.reskinId, jutsuReskin.id))
    .where(and(eq(userJutsu.userId, ctx.userId), gt(userJutsu.finishTraining, now)))
    .orderBy(asc(userJutsu.finishTraining))
    .limit(1);

/** Show the earliest active personal craft or accepted crafting service. */
export const selectUserItemForGetSidebarTimers = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
  now: SQL<unknown>,
) =>
  client
    .select({
      itemName: item.name,
      craftingStartedAt: userItem.createdAt,
      craftingFinishedAt: userItem.craftingFinishedAt,
    })
    .from(userItem)
    .innerJoin(item, eq(userItem.itemId, item.id))
    .where(and(visibleWorkItem(ctx.userId), gt(userItem.craftingFinishedAt, now)))
    .unionAll(
      client
        .select({
          itemName: craftingServiceRequest.itemName,
          craftingStartedAt: sql<Date>`COALESCE(${craftingServiceRequest.startedAt}, ${craftingServiceRequest.createdAt})`,
          craftingFinishedAt: craftingServiceRequest.finishesAt,
        })
        .from(craftingServiceRequest)
        .where(
          and(
            eq(craftingServiceRequest.crafterId, ctx.userId),
            eq(craftingServiceRequest.status, "ACTIVE"),
            gt(craftingServiceRequest.finishesAt, now),
            eq(craftingServiceRequest.service, "CRAFT"),
          ),
        ),
    )
    .orderBy(sql`craftingFinishedAt`)
    .limit(1);

/** Show the earliest active personal imbuement or accepted crystal service. */
export const selectUserItemImbuementForGetSidebarTimers = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
  now: SQL<unknown>,
) =>
  client
    .select({
      service: sql<"IMBUE" | "DISIMBUE">`'IMBUE'`,
      imbuedName: imbuedItem.name,
      targetName: item.name,
      craftingStartedAt: userItemImbuement.createdAt,
      craftingFinishedAt: userItemImbuement.craftingFinishedAt,
    })
    .from(userItemImbuement)
    .innerJoin(userItem, eq(userItemImbuement.userItemId, userItem.id))
    .innerJoin(item, eq(userItem.itemId, item.id))
    .innerJoin(imbuedItem, eq(userItemImbuement.imbuementItemId, imbuedItem.id))
    .where(
      and(visibleWorkItem(ctx.userId), gt(userItemImbuement.craftingFinishedAt, now)),
    )
    .unionAll(
      client
        .select({
          service: sql<"IMBUE" | "DISIMBUE">`${craftingServiceRequest.service}`,
          imbuedName: sql<string>`COALESCE(${imbuedItem.name}, 'crystal')`,
          targetName: craftingServiceRequest.itemName,
          craftingStartedAt: sql<Date>`COALESCE(${craftingServiceRequest.startedAt}, ${craftingServiceRequest.createdAt})`,
          craftingFinishedAt: sql<Date>`${craftingServiceRequest.finishesAt}`,
        })
        .from(craftingServiceRequest)
        .leftJoin(imbuedItem, eq(craftingServiceRequest.crystalItemId, imbuedItem.id))
        .where(
          and(
            eq(craftingServiceRequest.crafterId, ctx.userId),
            eq(craftingServiceRequest.status, "ACTIVE"),
            gt(craftingServiceRequest.finishesAt, now),
            inArray(craftingServiceRequest.service, ["IMBUE", "DISIMBUE"]),
          ),
        ),
    )
    .orderBy(sql`craftingFinishedAt`)
    .limit(1);

/**
 * Build the `userData` update for `updateBattleDescription`, setting
 * `showBattleDescription`, using predicates on `userId`.
 */
export const updateUserDataForUpdateBattleDescription = (
  client: Pick<DrizzleClient, "update">,
  input: { showBattleDescription: false | true },
  ctx: { userId: string },
) =>
  client
    .update(userData)
    .set({ showBattleDescription: input.showBattleDescription })
    .where(eq(userData.userId, ctx.userId));

/** Build the `userData` update for `updateTutorialStep`, setting `tutorialStep`, using predicates on `userId`. */
export const updateUserDataForUpdateTutorialStep = (
  client: Pick<DrizzleClient, "update">,
  input: { step: number },
  ctx: { userId: string },
) =>
  client
    .update(userData)
    .set({ tutorialStep: input.step })
    .where(eq(userData.userId, ctx.userId));

/** Build the `abEvent` lookup for `updateTutorialStep`, using predicates on `ipHash`, `experiment`, `event`. */
export const findAbEventForUpdateTutorialStep = (
  client: Pick<DrizzleClient, "query">,
  ipHash: string,
  experiment: { experiment: string },
) =>
  client.query.abEvent.findFirst({
    where: and(
      eq(abEvent.ipHash, ipHash),
      eq(abEvent.experiment, experiment.experiment),
      eq(abEvent.event, "loaded"),
    ),
  });

/** Build the `abEvent` insert for `updateTutorialStep`, updating duplicate keys. */
export const insertAbEventForUpdateTutorialStep = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  experiment: { experiment: string },
  abLoadedEvent: { variant: string; source: null | string; userAgent: null | string },
  ipHash: string,
) =>
  client
    .insert(abEvent)
    .values({
      id: nanoid(),
      userId: ctx.userId,
      experiment: experiment.experiment,
      variant: abLoadedEvent.variant,
      event: "success",
      source: abLoadedEvent.source,
      ipHash,
      userAgent: abLoadedEvent.userAgent,
    })
    .onDuplicateKeyUpdate({ set: { id: sql`id` } });

/** Build the `userData` update for `updatePreferences`, using predicates on `userId`. */
export const updateUserDataForUpdatePreferences = (
  client: Pick<DrizzleClient, "update">,
  input: import("@/validators/user").UpdateUserPreferencesSchema,
  ctx: { userId: string },
) => client.update(userData).set(input).where(eq(userData.userId, ctx.userId));

/**
 * Record that the player has seen a system's one-time introduction. Guarded on the
 * id being absent, so two tabs dismissing the same banner add it once.
 */
export const updateUserDataForMarkIntroSeen = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
  intro: string,
) =>
  client
    .update(userData)
    .set({ seenIntros: sql`JSON_ARRAY_APPEND(${userData.seenIntros}, '$', ${intro})` })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        sql`NOT JSON_CONTAINS(${userData.seenIntros}, JSON_QUOTE(${intro}))`,
      ),
    );

/** Build the `userBlackList` listing for `getBlacklist`, using predicates on `creatorUserId`. */
export const listUserBlackListForGetBlacklist = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.userBlackList.findMany({
    where: eq(userBlackList.creatorUserId, ctx.userId),
    with: {
      target: { columns: { username: true, userId: true, avatar: true } },
    },
  });

/** Build the `userBlackList` lookup for `toggleBlacklistEntry`, using predicates on `creatorUserId` and `targetUserId`. */
export const findUserBlackListForToggleBlacklistEntry = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
  input: { userId: string },
) =>
  client.query.userBlackList.findFirst({
    where: and(
      eq(userBlackList.creatorUserId, ctx.userId),
      eq(userBlackList.targetUserId, input.userId),
    ),
  });

/** Build a full user-row lookup by ID; unlike fetchUser, a missing account yields undefined. */
export const findUserById = (client: Pick<DrizzleClient, "query">, userId: string) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
  });

/** Build the `userBlackList` insert for `toggleBlacklistEntry`. */
export const insertUserBlackListForToggleBlacklistEntry = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  input: { userId: string },
) =>
  client.insert(userBlackList).values({
    creatorUserId: ctx.userId,
    targetUserId: input.userId,
  });

/** Build the `userBlackList` deletion for `toggleBlacklistEntry`, using predicates on `creatorUserId` and `targetUserId`. */
export const deleteUserBlackListForToggleBlacklistEntry = (
  client: Pick<DrizzleClient, "delete">,
  ctx: { userId: string },
  input: { userId: string },
) =>
  client
    .delete(userBlackList)
    .where(
      and(
        eq(userBlackList.creatorUserId, ctx.userId),
        eq(userBlackList.targetUserId, input.userId),
      ),
    );

/** Build the `userData` listing for `getAllAiNames`, including predicates on `isAi`, `rank`, `inArena`. */
export const listUserDataForGetAllAiNames = (
  client: Pick<DrizzleClient, "query">,
  input: { arenaOnly?: undefined | false | true } | undefined | null,
) =>
  client.query.userData.findMany({
    where: and(
      eq(userData.isAi, true),
      eq(userData.isElder, false),
      input?.arenaOnly ? eq(userData.inArena, true) : undefined,
      input?.arenaOnly ? eq(userData.isSummon, false) : undefined,
    ),
    columns: {
      userId: true,
      username: true,
      level: true,
      avatar: true,
      isSummon: true,
      inArena: true,
      aiProfileId: true,
    },
    orderBy: asc(userData.level),
  });

/** Build the `userData` selection for `levelUp`, using predicates on `userId`. */
export const selectUserDataForLevelUp = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
) =>
  client
    .select({
      pvpExperience: recruiterData.pvpExperience,
      weeklyPvpKills: recruiterData.weeklyPvpKills,
      weeklyPvpKillsAt: recruiterData.weeklyPvpKillsAt,
      isAi: recruiterData.isAi,
    })
    .from(userData)
    .innerJoin(recruiterData, eq(userData.recruiterId, recruiterData.userId))
    .where(eq(userData.userId, ctx.userId));

/** Build the `recruitmentRewards` insert for `levelUp`. */
export const insertRecruitmentRewardsForLevelUp = (
  client: Pick<DrizzleClient, "insert">,
  user: { recruiterId: string },
  ctx: { userId: string },
  amount: number,
) =>
  client.insert(recruitmentRewards).values({
    id: nanoid(),
    userId: user.recruiterId,
    recruitedUserId: ctx.userId,
    amount: amount,
    type: "MONEY",
  });

/**
 * Build the `questParty` listing of the caller's invitations for `getUser`, with the
 * tracker its invitation filter reads, using predicates on `invitedUserIds`.
 * `questRevisionRelation` reads each quest's revision for `withQuestDefinitions`; `true`
 * joins the definitions.
 */
export const listQuestPartyForGetUser = <
  QuestRelation extends true | typeof questRevisionRelation,
>(
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
  questRelation: QuestRelation,
) =>
  client.query.questParty.findMany({
    columns: { id: true, tracker: true },
    where: sql`JSON_CONTAINS(${questParty.invitedUserIds}, JSON_QUOTE(${ctx.userId}))`,
    with: { quest: questRelation },
  });

/** Claim only the loaded announcement counters so competing delivery or new feedback cannot be erased. */
export const claimUserAnnouncements = (
  client: Pick<DrizzleClient, "update">,
  user: {
    userId: string;
    unreadNotifications: number;
    unreadNotificationIds: number[];
    unreadRecruitRewards: number;
  },
  claimedAt: Date,
) =>
  client
    .update(userData)
    .set({
      unreadNotifications: 0,
      unreadNotificationIds: [],
      unreadRecruitRewards: 0,
      updatedAt: claimedAt,
    })
    .where(
      and(
        eq(userData.userId, user.userId),
        eq(userData.unreadNotifications, user.unreadNotifications),
        sql`${userData.unreadNotificationIds} = CAST(${JSON.stringify(user.unreadNotificationIds)} AS JSON)`,
        eq(userData.unreadRecruitRewards, user.unreadRecruitRewards),
      ),
    );

/** Load only explicitly addressed, live announcements; feed `userId` identifies the author. */
export const listNotificationForGetUser = (
  client: Pick<DrizzleClient, "select">,
  user: { unreadNotificationIds: number[] },
) =>
  client
    .select({
      id: notification.id,
      content: notification.content,
      expiresAt: notification.expiresAt,
    })
    .from(notification)
    .leftJoin(territoryWar, eq(territoryWar.id, notification.territoryWarId))
    .leftJoin(war, eq(war.id, notification.invitationWarId))
    .where(
      and(
        inArray(notification.id, user.unreadNotificationIds),
        or(isNull(notification.expiresAt), gt(notification.expiresAt, new Date())),
        or(
          isNull(notification.territoryWarId),
          and(
            isNotNull(territoryWar.id),
            isNull(territoryWar.resolvedAt),
            gt(territoryWar.endsAt, new Date()),
          ),
        ),
        or(isNull(notification.invitationWarId), warInvitationOpenWhere(client)),
      ),
    )
    .orderBy(desc(notification.id));

/** Build the `userData` lookup for `getAi`, using predicates on `userId` and `isAi`. */
export const findUserDataForGetAi = (
  client: Pick<DrizzleClient, "query">,
  input: { userId: string },
) =>
  client.query.userData.findFirst({
    where: and(eq(userData.userId, input.userId), eq(userData.isAi, true)),
    with: { jutsus: { with: { jutsu: true } }, items: { with: { item: true } } },
  });

/** Build the `userData` insert for `create`. */
export const insertUserDataForCreate = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
) =>
  client.insert(userData).values({
    userId: id,
    username: `New AI - ${id}`,
    gender: "Unknown",
    avatar: IMG_AVATAR_DEFAULT,
    avatarLight: IMG_AVATAR_DEFAULT,
    villageId: null,
    approvedTos: true,
    sector: 0,
    level: 100,
    isAi: true,
  });

/** Build the jutsu listing for a user. */
export const listUserJutsuByUserId = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userJutsu.findMany({
    where: eq(userJutsu.userId, userId),
  });

/** Build the item listing for a user. */
export const listUserItemsByUserId = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) => client.query.userItem.findMany({ where: eq(userItem.userId, userId) });

/** Usernames among `candidates` that are already taken, for `cloneAi`. */
export const listTakenUsernamesForCloneAi = async (
  client: Pick<DrizzleClient, "query">,
  candidates: string[],
) =>
  (
    await client.query.userData.findMany({
      columns: { username: true },
      where: inArray(userData.username, candidates),
    })
  ).map((row) => row.username);

/** Build the `userData` insert for `cloneAi`. */
export const insertUserDataForCloneAi = (
  client: Pick<DrizzleClient, "insert">,
  aiData: import("@/drizzle/schema").UserData,
) => client.insert(userData).values(aiData);

/** Build the `userJutsu` insert for `cloneAi`. */
export const insertUserJutsuForCloneAi = (
  client: Pick<DrizzleClient, "insert">,
  jutsuData: import("@/drizzle/schema").UserJutsu[],
  aiData: { userId: string },
) =>
  client.insert(userJutsu).values(
    jutsuData.map((jutsu) => ({
      id: nanoid(),
      userId: aiData.userId,
      jutsuId: jutsu.jutsuId,
      level: jutsu.level,
      equipped: jutsu.equipped,
    })),
  );

/** Build the `userItem` insert for `cloneAi`. */
export const insertUserItemForCloneAi = (
  client: Pick<DrizzleClient, "insert">,
  itemData: import("@/drizzle/schema").UserItem[],
  aiData: { userId: string },
) =>
  client.insert(userItem).values(
    itemData.map((item) => ({
      id: nanoid(),
      userId: aiData.userId,
      itemId: item.itemId,
      quantity: item.quantity,
    })),
  );

/** Build the `userNindo` insert for `cloneAi`, copying the content onto the clone. */
export const insertUserNindoForCloneAi = (
  client: Pick<DrizzleClient, "insert">,
  nindoData: { content: string },
  aiData: { userId: string },
) =>
  client
    .insert(userNindo)
    .values({ id: nanoid(), userId: aiData.userId, content: nindoData.content });

// getPublicUser omits stacks whose catalog entry is missing. Staff can only review those it shows.
const hasCatalogItem = (client: Pick<DrizzleClient, "select">) =>
  inArray(userItem.itemId, client.select({ id: item.id }).from(item));

/** Load ownership for a profile or AI edit, scoping staff inventory edits to the reviewed catalog. */
export const findUserDataForUpdateUser = (
  client: Pick<DrizzleClient, "query" | "select">,
  input: { id: string },
  catalogItemsOnly = false,
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, input.id),
    with: {
      jutsus: { columns: { jutsuId: true } },
      items: {
        columns: { id: true, itemId: true, quantity: true },
        where: catalogItemsOnly ? hasCatalogItem(client) : undefined,
      },
    },
  });

/** Build the `sageMode` lookup for `updateUser`, selecting only `id`, using predicates on `id`. */
export const findSageModeForUpdateUser = (
  client: Pick<DrizzleClient, "query">,
  input: { data: { sageModeId: string } },
) =>
  client.query.sageMode.findFirst({
    where: eq(sageMode.id, input.data.sageModeId),
    columns: { id: true },
  });

/** Build the `actionLog` insert for `updateUser`. */
export const insertActionLogForUpdateUser = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  target: { userId: string; avatarLight: null | string },
  input: { data: { reason: string } },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "user",
    // relatedMsg is clamped to the column width; keep the full reason here.
    changes: [`Rejected reason: ${input.data.reason}`],
    relatedId: target.userId,
    relatedMsg: clampActionLogText(
      `Updated attempted. Reason rejected by AI: ${input.data.reason}`,
    ),
    relatedImage: target.avatarLight,
  });

/** Build the `userData` update for `updateUser`, setting `userId`, using predicates on `userId`. */
export const updateUserDataForUpdateUser = (
  client: Pick<DrizzleClient, "update">,
  target: { userId: string; isElder: boolean; villageId: string | null },
  usernameChanged: false | true,
  input: {
    data: {
      username: string;
      bloodlineId: null | string;
      villageId: null | string;
      rank: UserRank;
      isElder?: boolean;
      bloodlineReskinId?: undefined | null | string;
      sageModeId: null | string;
      staffAccount?: undefined | false | true;
      rankedLp?: undefined | number;
      role: UserRole;
    };
  },
  bloodlineChanged: false | true,
  villageChanged: false | true,
  rankChanged: false | true,
  bloodlineReskinChanged: false | true,
  sageModeChanged: false | true,
  staffAccountChanged: false | true,
  rankedLpChanged: false | true,
  roleChanged: false | true,
  targetVillage: {
    type: "VILLAGE" | "OUTLAW" | "SAFEZONE" | "HIDEOUT" | "STRONGHOLD";
    sector: number;
  },
) =>
  client
    .update(userData)
    .set({
      userId: target.userId,
      ...(usernameChanged ? { username: input.data.username } : {}),
      ...(bloodlineChanged
        ? {
            ...bloodrightSwapRefund(input.data.bloodlineId),
            bloodlineId: input.data.bloodlineId,
          }
        : {}),
      ...(villageChanged
        ? {
            villageId: input.data.villageId,
            villageDutyVillageId: null,
            villageDutyStartedAt: null,
          }
        : {}),
      ...(rankChanged ? { rank: input.data.rank } : {}),
      ...(input.data.isElder !== undefined && input.data.isElder !== target.isElder
        ? { isElder: input.data.isElder }
        : {}),
      ...(villageChanged ? { isElder: false } : {}),
      ...(bloodlineReskinChanged
        ? { bloodlineReskinId: input.data.bloodlineReskinId ?? null }
        : {}),
      ...(sageModeChanged ? { sageModeId: input.data.sageModeId } : {}),
      ...(staffAccountChanged ? { staffAccount: input.data.staffAccount } : {}),
      ...(rankedLpChanged ? { rankedLp: input.data.rankedLp } : {}),
      ...(roleChanged ? { role: input.data.role } : {}),
      ...(villageChanged
        ? {
            isOutlaw: targetVillage.type === "OUTLAW",
            sector: targetVillage.sector,
            longitude: ALLIANCEHALL_LONG,
            latitude: ALLIANCEHALL_LAT,
          }
        : {}),
    })
    .where(
      and(
        eq(userData.userId, target.userId),
        // An appointment must still belong to the village whose office was reviewed.
        input.data.isElder === true && !target.isElder
          ? and(
              isNull(userData.anbuId),
              target.villageId
                ? eq(userData.villageId, target.villageId)
                : isNull(userData.villageId),
              sql`NOT EXISTS (SELECT 1 FROM ${village} WHERE ${village.id} = ${target.villageId} AND ${village.kageId} = ${userData.userId})`,
            )
          : undefined,
        // A village move cannot silently remove an office granted while the form was open.
        villageChanged && input.data.isElder !== false
          ? eq(userData.isElder, false)
          : undefined,
      ),
    );

/** Build the `actionLog` insert for `updateUser`. */
export const insertActionLogForUpdateUser2 = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  diff: string[],
  target: { userId: string; avatarLight: null | string },
  input: { data: { reason: string } },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "user",
    // relatedMsg is clamped to the column width; keep the full reason in
    // changes when it would otherwise be cut off.
    changes:
      clampActionLogText(input.data.reason) === input.data.reason
        ? diff
        : [...diff, `Reason: ${input.data.reason}`],
    relatedId: target.userId,
    relatedMsg: clampActionLogText(input.data.reason),
    relatedImage: target.avatarLight,
  });

/** Build the `userData` lookup for `updateAi`, selecting only `userId`, using predicates on `username` and `userId`. */
export const findUserDataForUpdateAi = (
  client: Pick<DrizzleClient, "query">,
  newUsername: string,
  input: { id: string },
) =>
  client.query.userData.findFirst({
    columns: { userId: true },
    where: and(eq(userData.username, newUsername), ne(userData.userId, input.id)),
  });

/** Build the `userData` update for `updateAi`, using predicates on `userId`. */
export const updateUserDataForUpdateAi = (
  client: Pick<DrizzleClient, "update">,
  newAi: import("@/drizzle/schema").UserData,
  input: { id: string },
) => client.update(userData).set(newAi).where(eq(userData.userId, input.id));

/** Build the `actionLog` insert for `updateAi`. */
export const insertActionLogForUpdateAi = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  diff: string[],
  ai: { userId: string; username: string; avatar: null | string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "ai",
    changes: diff,
    relatedId: ai.userId,
    relatedMsg: `Update: ${ai.username}`,
    relatedImage: ai.avatar,
  });

/** Build the `userItem` update for `updateAi`, setting `dropChancePerc`, using predicates on `userId` and `itemId`. */
export const updateUserItemForUpdateAi = (
  client: Pick<DrizzleClient, "update">,
  chance: number,
  ai: { userId: string },
  id: string,
) =>
  client
    .update(userItem)
    .set({ dropChancePerc: chance })
    .where(and(eq(userItem.userId, ai.userId), eq(userItem.itemId, id)));

/** Look up username and user ID by username; execution stays with the caller. */
export const findUserDataForGetUsername = (
  client: Pick<DrizzleClient, "query">,
  input: { username: string },
) =>
  client.query.userData.findFirst({
    columns: { username: true, userId: true },
    where: eq(userData.username, input.username),
  });

/** Build the `userData` lookup for `updateUsername`, selecting only `username`, using predicates on `username`. */
export const findUserDataForUpdateUsername = (
  client: Pick<DrizzleClient, "query">,
  input: { username: string },
) =>
  client.query.userData.findFirst({
    columns: { username: true },
    where: eq(userData.username, input.username),
  });

/**
 * Build the `userData` update for `updateUsername`, setting `username` and
 * `reputationPoints`, using predicates on `userId`, `username`, `reputationPoints`.
 */
export const updateUserDataForUpdateUsername = (
  client: Pick<DrizzleClient, "update">,
  input: { username: string },
  ctx: { userId: string },
  user: { username: string; reputationPoints: number },
) =>
  client
    .update(userData)
    .set({
      username: input.username,
      reputationPoints: sql`${userData.reputationPoints} - ${COST_CHANGE_USERNAME}`,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        eq(userData.username, user.username),
        floatColumnMatches(userData.reputationPoints, user.reputationPoints),
        gte(userData.reputationPoints, COST_CHANGE_USERNAME),
      ),
    );

/** Build the `actionLog` insert for `updateUsername`. */
export const insertActionLogForUpdateUsername = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  user: { username: string; avatarLight: null | string },
  input: { username: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "user",
    changes: [`Username changed from ${user.username} to ${input.username}`],
    relatedId: ctx.userId,
    relatedMsg: `Update: ${user.username} -> ${input.username}`,
    relatedImage: user.avatarLight,
  });

/**
 * Build the `userData` update for `updateTavernColor`, setting `reputationPoints`,
 * including predicates on `userId`, `isBanned`, `tavernUsernameColor`.
 */
export const updateUserDataForUpdateTavernColor = (
  client: Pick<DrizzleClient, "update">,
  colorUpdate:
    | {
        tavernUsernameColor: TavernColorPreset;
        tavernTitleColor?: undefined;
      }
    | {
        tavernTitleColor: TavernColorPreset;
        tavernUsernameColor?: undefined;
      },
  cost: number,
  ctx: { userId: string },
  input: {
    target: "username" | "title";
    currentColor: TavernColorPreset;
  },
) =>
  client
    .update(userData)
    .set({
      ...colorUpdate,
      reputationPoints: sql`${userData.reputationPoints} - ${cost}`,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        eq(userData.isBanned, false),
        eq(
          input.target === "username"
            ? userData.tavernUsernameColor
            : userData.tavernTitleColor,
          input.currentColor,
        ),
        // FLOAT balances do not round-trip through exact SQL equality. The
        // floor and SQL debit preserve concurrent earnings and prevent overspending.
        gte(userData.reputationPoints, cost),
      ),
    );

/** Build the `actionLog` insert for `updateTavernColor`. */
export const insertActionLogForUpdateTavernColor = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  input: TavernColorChangeSchema,
  cost: number,
  user: { username: string; avatarLight: null | string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "user",
    changes: [
      `Tavern ${input.target} color changed from ${input.currentColor} to ${input.color} (-${cost} reputation)`,
    ],
    relatedId: ctx.userId,
    relatedMsg: `${user.username} changed their tavern ${input.target} color`,
    relatedImage: user.avatarLight,
  });

/** Build the `userAttribute` insert for `insertAttribute`, updating duplicate keys. */
export const insertUserAttributeForInsertAttribute = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  name: string,
) =>
  client
    .insert(userAttribute)
    .values({
      id: nanoid(),
      userId: ctx.userId,
      attribute: name,
    })
    .onDuplicateKeyUpdate({ set: { id: sql`id` } });

/** Remove selected attribute rows for one account, including replaced exclusive choices. */
export const deleteUserAttributeForDeleteAttribute = (
  client: Pick<DrizzleClient, "delete">,
  names: readonly string[],
  ctx: { userId: string },
) =>
  client
    .delete(userAttribute)
    .where(
      and(
        inArray(userAttribute.attribute, [...names]),
        eq(userAttribute.userId, ctx.userId),
      ),
    );

/**
 * Build eligible prefix or non-prefix substring search results, shortest usernames first.
 * The covering username index supplies eligibility before the result limit, so hidden
 * matches cannot displace selectable users or require full user-row scans.
 */
export const listUserDataForSearchUsers = (
  client: Pick<DrizzleClient, "query" | "select">,
  input: { username: string; showAi: false | true; showYourself: false | true },
  ctx: { userId: string },
  match: "prefix" | "contains",
  limit: number,
) => {
  const term = input.username.replace(/[\\%_]/g, "\\$&");
  const matchesTerm = (column: typeof searchCandidate.username) =>
    match === "prefix"
      ? like(column, `${term}%`)
      : and(like(column, `%${term}%`), notLike(column, `${term}%`));
  const candidates = client
    .select({ userId: searchCandidate.userId })
    .from(searchCandidate, { forceIndex: "UserData_username_approvedTos_isAi_idx" })
    .where(
      and(
        matchesTerm(searchCandidate.username),
        eq(searchCandidate.approvedTos, true),
        ...(input.showAi ? [] : [eq(searchCandidate.isAi, false)]),
        ...(input.showYourself ? [] : [ne(searchCandidate.userId, ctx.userId)]),
      ),
    )
    .orderBy(sql`LENGTH(${searchCandidate.username}) ASC`)
    .limit(limit)
    .as("candidates");
  return client.query.userData.findMany({
    extras: (table) => ({
      displayTitle: displayTitleSql(table).as("displayTitle"),
    }),
    columns: {
      ...userCardColumns,
      isAi: true,

      nRecruited: true,
      tavernMessages: true,
      tavernUsernameColor: true,
      tavernTitleColor: true,
    },
    with: {
      village: {
        columns: { name: true, hexColor: true, kageId: true },
      },
    },
    where: inArray(
      userData.userId,
      client.select({ userId: candidates.userId }).from(candidates),
    ),
    orderBy: [sql`LENGTH(${userData.username}) ASC`],
    limit,
  });
};

/** Results returned by one user search. */
export const USER_SEARCH_LIMIT = 5;

/** Table alias for the username-index candidate scan in user search. */
const searchCandidate = alias(userData, "searchCandidate");

/** Build the `userData` lookup for `getPublicUser`, including predicates on `userId`, `attackedId`, `battleType`. */
export const findUserDataForGetPublicUser2 = (
  client: Pick<DrizzleClient, "query">,
  input: { userId: string },
  isSelf: boolean,
) =>
  client.query.userData.findFirst({
    where: and(eq(userData.userId, input.userId)),
    extras: (table) => ({
      displayTitle: displayTitleSql(table).as("displayTitle"),
    }),
    columns: {
      occupation: true,
      aiProfileId: true,
      avatar: true,
      avatarLight: true,
      bloodlineId: true,
      sageModeId: true,
      curChakra: true,
      curHealth: true,
      curStamina: true,

      deletionAt: true,
      earnedExperience: true,
      experience: true,
      federalStatus: true,
      gender: true,
      isAi: true,
      isBanned: true,
      isSilenced: true,
      isOutlaw: true,
      lastIp: true,
      level: true,
      maxChakra: true,
      maxHealth: true,
      maxStamina: true,
      movedTooFastCount: true,
      pveFights: true,
      pvpWins: true,
      pvpLosses: true,
      showPvpRecord: true,
      rank: true,
      isElder: true,
      rankedLp: true,
      reputationPoints: true,
      role: true,
      senseiId: true,
      status: true,
      userId: true,
      username: true,
      villageId: true,
      tavernMessages: true,
      staffAccount: true,
      bloodlineReskinId: true,
      bracketImmunityLiftedUntil: true,
      warParticipantUntil: true,
    },
    with: {
      // Only the names a profile shows; treasury, leadership and settings stay private.
      village: { columns: { id: true, name: true } },
      bloodline: true,
      sageMode: true,
      nindo: true,
      clan: { columns: { id: true, name: true } },
      jutsus: { with: { jutsu: { columns: { id: true, name: true } } } },
      items: { with: { item: { columns: { id: true, name: true } } } },
      badges: { with: { badge: true } },
      activeReskin: true,
      recruitedUsers: {
        columns: {
          userId: true,
          username: true,
          level: true,
          rank: true,
          isElder: true,
          isOutlaw: true,
          avatar: true,
        },
      },
      students: {
        columns: {
          userId: true,
          username: true,
          level: true,
          rank: true,
          isElder: true,
          isOutlaw: true,
          avatar: true,
        },
      },
      sensei: {
        columns: {
          userId: true,
          username: true,
        },
      },
      anbuSquad: {
        columns: {
          name: true,
        },
      },
      battleHistory: {
        columns: {
          battleType: true,
          createdAt: true,
        },
        where: and(
          eq(battleHistory.attackedId, input.userId),
          isSelf ? undefined : eq(battleHistory.privateWarCamp, false),
          notInArray(battleHistory.battleType, ["SPARRING", "COMBAT"]),
          gte(battleHistory.createdAt, periodStart("daily", new Date())),
        ),
      },
    },
  });

/** Build the `userData` update for `getPublicUser`, setting `avatarLight`, using predicates on `userId`. */
export const updateUserDataForGetPublicUser = (
  client: Pick<DrizzleClient, "update">,
  thumbnail: null | string,
  user: { userId: string },
) =>
  client
    .update(userData)
    .set({ avatarLight: thumbnail })
    .where(eq(userData.userId, user.userId));

/** Build the `userData` selection for `countOnlineUsers`, using predicates on `updatedAt`. */
export const selectUserDataForCountOnlineUsers = (
  client: Pick<DrizzleClient, "select">,
) =>
  client
    .select({ count: count() })
    .from(userData)
    .where(updatedSince(secondsFromNow(-ONLINE_WINDOW_MINUTES * 60)));

/** Build the active-account count using a rolling one-day updatedAt cutoff. */
export const countUsersActiveInLastDay = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({ count: count() })
    .from(userData)
    .where(updatedSince(secondsFromNow(-3600 * 24)));

/**
 * Matches every account, AI included, updated since `cutoff`. Naming both `isAi`
 * values lets `UserData_isAi_updatedAt_idx` serve the cutoff as two index ranges
 * instead of a scan of every row.
 */
const updatedSince = (cutoff: Date) =>
  and(inArray(userData.isAi, [false, true]), gte(userData.updatedAt, cutoff));

/** Build the `userData` listing for `getStrongestUsers`, using predicates on `isAi`. */
export const listUserDataForGetStrongestUsers = (
  client: Pick<DrizzleClient, "query">,
) =>
  client.query.userData.findMany({
    extras: (table) => ({
      displayTitle: displayTitleSql(table).as("displayTitle"),
    }),
    columns: {
      userId: true,
      username: true,
      avatar: true,
      avatarLight: true,
      rankedLp: true,
    },
    where: eq(userData.isAi, false),
    orderBy: [desc(userData.rankedLp), desc(userData.experience)],
    limit: STRONGEST_USERS_COUNT,
  });

/** Build the `recruitmentRewards` listing for `getRecruitmentRewards`, using predicates on `userId`. */
export const listRecruitmentRewardsForGetRecruitmentRewards = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
  skip: number,
  input: { limit: number },
) =>
  client.query.recruitmentRewards.findMany({
    where: eq(recruitmentRewards.userId, ctx.userId),
    with: {
      recruitedUser: {
        columns: { userId: true, username: true, avatar: true },
      },
    },
    offset: skip,
    limit: input.limit,
    orderBy: desc(recruitmentRewards.createdAt),
  });

/**
 * Build a timer-only update from the caller's authorized snapshot.
 * Concurrent toggles can restart or cancel the reversible wait; permanent deletion
 * remains a separate guarded operation.
 */
export const updateUserDataForToggleDeletionTimer = (
  client: Pick<DrizzleClient, "update">,
  deletionAt: null | Date,
  input: { userId: string },
) =>
  client
    .update(userData)
    .set({
      deletionAt,
    })
    .where(eq(userData.userId, input.userId));

/** Build the `userVote` lookup for `claimVotes`, using predicates on `userId`. */
export const findUserVoteForClaimVotes = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.userVote.findFirst({
    where: eq(userVote.userId, ctx.userId),
  });

/**
 * Execute the claim of a completed vote set together with its reputation credit. One
 * guarded multi-table UPDATE flips `claimed` and credits the voter atomically, so only the
 * request that claims the votes is credited; zero affected rows means nothing was claimed.
 * Consume the signed receipt so the daily reset cannot restore a vote already credited.
 */
export const executeClaimVotes = (
  client: Pick<DrizzleClient, "execute">,
  secret: string,
  ctx: { userId: string },
) =>
  client.execute(sql`
    UPDATE ${userVote} INNER JOIN ${userData} ON ${userData.userId} = ${userVote.userId}
    SET ${userVote.claimed} = true,
        ${userVote.topRankinGamesVoteId} = NULL,
        ${userVote.shinobiRankVoteId} = NULL,
        ${userVote.webGameChartsVoteId} = NULL,
        ${userVote.totalClaims} = ${userVote.totalClaims} + 1,
        ${userVote.secret} = ${secret},
        ${userData.reputationPoints} = ${userData.reputationPoints} + ${VOTE_REWARD_REPUTATION},
        ${userData.reputationPointsTotal} = ${userData.reputationPointsTotal} + ${VOTE_REWARD_REPUTATION}
    WHERE ${and(
      eq(userVote.userId, ctx.userId),
      eq(userVote.claimed, false),
      ...ACTIVE_VOTING_SITES.map((site) => eq(userVote[site], true)),
    )}
  `);

/** Build the `userPet` listing for `getPetImageGenerationForStaff`, using predicates on `userId`. */
export const listUserPetForGetPetImageGenerationForStaff = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.userPet.findMany({
    where: eq(userPet.userId, input.id),
    columns: {
      id: true,
      name: true,
      generationStatus: true,
      generationAttempts: true,
    },
  });

/** Build a pet lookup constrained to its owner. */
export const findOwnedUserPet = (
  client: Pick<DrizzleClient, "query">,
  petId: string,
  userId: string,
) =>
  client.query.userPet.findFirst({
    where: and(eq(userPet.id, petId), eq(userPet.userId, userId)),
  });

/** Build the `userPet` update for `resetPetImageGeneration`, using predicates on `id`, `userId`, `revision`. */
export const updateUserPetForResetPetImageGeneration = (
  client: Pick<DrizzleClient, "update">,
  pet: {
    generationStatus: "PENDING" | "GENERATING" | "READY" | "FAILED";
    avatar: null | string;
    artRank: number;
    rank: number;
    id: string;
    revision: number;
  },
  now: Date,
  input: { userId: string },
) =>
  client
    .update(userPet)
    .set({
      generationAttempts: 0,
      generationStartedAt: null,
      generationToken: null,
      // Expired redraws retain usable art; unfinished evolutions remain retryable.
      generationStatus:
        pet.generationStatus === "GENERATING"
          ? pet.avatar && pet.artRank === pet.rank
            ? "READY"
            : "FAILED"
          : pet.generationStatus,
      revision: sql`${userPet.revision} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(userPet.id, pet.id),
        eq(userPet.userId, input.userId),
        eq(userPet.revision, pet.revision),
      ),
    );

/** Build the `actionLog` insert for `resetPetImageGeneration`. */
export const insertActionLogForResetPetImageGeneration = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  input: { userId: string; reason: string },
  pet: { name: string; id: string; generationAttempts: number; avatar: null | string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "user",
    relatedId: input.userId,
    relatedMsg: clampActionLogText(input.reason),
    changes: [
      `Reset companion image attempts for ${pet.name} (${pet.id}) from ${pet.generationAttempts} to 0`,
    ],
    relatedImage: pet.avatar,
  });

/**
 * Build the `userData` lookup for `getSeichiSilverForStaff`, selecting only
 * `seichiSilver`, using predicates on `userId`.
 */
export const findUserDataForGetSeichiSilverForStaff = (
  client: Pick<DrizzleClient, "query">,
  input: { userId: string },
) =>
  client.query.userData.findFirst({
    columns: { seichiSilver: true },
    where: eq(userData.userId, input.userId),
  });

/** Build the `actionLog` insert for `adjustSeichiSilver`. */
export const insertActionLogForAdjustSeichiSilver = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  target: { userId: string; avatarLight: null | string },
  input: { reason: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "user",
    changes: [],
    relatedId: target.userId,
    relatedMsg: clampActionLogText(
      `Seichi Silver adjustment rejected by AI: ${input.reason}`,
    ),
    relatedImage: target.avatarLight,
  });

/** Build the `actionLog` insert for `adjustSeichiSilver`. */
export const insertActionLogForAdjustSeichiSilver2 = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  change: string,
  target: { userId: string; avatarLight: null | string },
  input: { reason: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "user",
    changes: [change],
    relatedId: target.userId,
    relatedMsg: clampActionLogText(input.reason),
    relatedImage: target.avatarLight,
  });

/**
 * Build the `userData` update for `awardExperience`, setting `earnedExperience` and
 * `petExperience`, using predicates on `userId`.
 */
export const updateUserDataForAwardExperience = (
  client: Pick<DrizzleClient, "update">,
  input: { amount: number; targetUserId: string },
) =>
  client
    .update(userData)
    .set({
      earnedExperience: sql`${userData.earnedExperience} + ${input.amount}`,
      petExperience: petExperienceGainSql(input.amount),
    })
    .where(eq(userData.userId, input.targetUserId));

/** Build the `actionLog` insert for `awardExperience`. */
export const insertActionLogForAwardExperience = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  input: { amount: number },
  target: { userId: string; username: string; avatarLight: null | string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "user",
    changes: [`Awarded ${input.amount} experience points`],
    relatedId: target.userId,
    relatedMsg: `Experience awarded to ${target.username}`,
    relatedImage: target.avatarLight,
  });

/** Build the `userData` update for `awardExperienceToAll`, setting `earnedExperience` and `petExperience`. */
export const updateUserDataForAwardExperienceToAll = (
  client: Pick<DrizzleClient, "update">,
  input: { amount: number },
) =>
  client.update(userData).set({
    earnedExperience: sql`${userData.earnedExperience} + ${input.amount}`,
    petExperience: petExperienceGainSql(input.amount),
  });

/** Build the `actionLog` insert for `awardExperienceToAll`. */
export const insertActionLogForAwardExperienceToAll = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  input: { amount: number },
  awarder: { avatarLight: null | string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "user",
    changes: [`Mass awarded ${input.amount} experience points to all users`],
    relatedId: null,
    relatedMsg: `Mass experience awarded`,
    relatedImage: awarder.avatarLight,
  });

/** Build a user’s nindo lookup. */
export const findUserNindoByUserId = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userNindo.findFirst({
    where: eq(userNindo.userId, userId),
  });

/**
 * Build the public nindo lookup for a character. `userNindo` also stores clan,
 * ANBU and kage orders keyed by their order id, so the join on `userData`
 * restricts the lookup to a character's own nindo.
 */
export const findCharacterNindoContent = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select({ content: userNindo.content })
    .from(userNindo)
    .innerJoin(userData, eq(userData.userId, userNindo.userId))
    .where(eq(userNindo.userId, userId))
    .limit(1);

/** Build the `userNindo` update for `updateNindo`, setting `content`, using predicates on `userId`. */
export const updateUserNindoForUpdateNindo = (
  client: Pick<DrizzleClient, "update">,
  sanitized: string,
  userId: string,
) =>
  client
    .update(userNindo)
    .set({ content: sanitized })
    .where(eq(userNindo.userId, userId));

/** Build the `userNindo` insert for `updateNindo`. */
export const insertUserNindoForUpdateNindo = (
  client: Pick<DrizzleClient, "insert">,
  userId: string,
  sanitized: string,
) =>
  client.insert(userNindo).values({
    id: nanoid(),
    userId: userId,
    content: sanitized,
  });

/** Build the `jutsu` listing for `computeUserContentChanges`, selecting only `id` and `name`, using predicates on `id`. */
export const listJutsuForComputeUserContentChanges = (
  client: Pick<DrizzleClient, "query">,
  oldJutsuIds: string[],
  newJutsuIds: string[],
) =>
  client.query.jutsu.findMany({
    where: inArray(jutsu.id, oldJutsuIds.concat(newJutsuIds)),
    columns: { id: true, name: true },
  });

/** Build the `item` listing for `computeUserContentChanges`, selecting only `id` and `name`, using predicates on `id`. */
export const listItemForComputeUserContentChanges = (
  client: Pick<DrizzleClient, "query">,
  oldItemIds: string[],
  newItemIds: string[],
) =>
  client.query.item.findMany({
    where: inArray(item.id, oldItemIds.concat(newItemIds)),
    columns: { id: true, name: true, trackHistory: true },
  });

/** Build the `userJutsu` deletion for `applyUserContentChanges`, using predicates on `userId` and `jutsuId`. */
export const deleteUserJutsuForApplyUserContentChanges = (
  client: Pick<DrizzleClient, "delete">,
  userId: string,
  deletedJutsuIds: string[],
) =>
  client
    .delete(userJutsu)
    .where(
      and(eq(userJutsu.userId, userId), inArray(userJutsu.jutsuId, deletedJutsuIds)),
    );

/** Build the `userItem` deletion for `applyUserContentChanges`, using predicates on `userId` and `itemId`. */
export const deleteUserItemForApplyUserContentChanges = (
  client: Pick<DrizzleClient, "delete">,
  userId: string,
  deletedItemIds: string[],
) =>
  client
    .delete(userItem)
    .where(and(eq(userItem.userId, userId), inArray(userItem.itemId, deletedItemIds)));

/** Only remove the copies a staff member reviewed. Concurrent grants must survive the edit. */
export const deleteReviewedUserItems = (
  client: Pick<DrizzleClient, "delete" | "select">,
  userId: string,
  rows: { id: string; itemId: string; quantity: number }[],
) =>
  client
    .delete(userItem)
    .where(
      and(
        eq(userItem.userId, userId),
        hasCatalogItem(client),
        rows.length
          ? or(
              ...rows.map((row) =>
                and(
                  eq(userItem.id, row.id),
                  eq(userItem.itemId, row.itemId),
                  eq(userItem.quantity, row.quantity),
                ),
              ),
            )
          : sql`false`,
      ),
    );

/** Build the `userJutsu` insert for `applyUserContentChanges`, updating duplicate keys. */
export const insertUserJutsuForApplyUserContentChanges = (
  client: Pick<DrizzleClient, "insert">,
  insertedJutsuIds: string[],
  userId: string,
) =>
  client
    .insert(userJutsu)
    .values(
      insertedJutsuIds.map((jutsuId) => ({
        id: nanoid(),
        userId: userId,
        jutsuId: jutsuId,
        level: 1,
        equipped: true,
      })),
    )
    .onDuplicateKeyUpdate({ set: { id: sql`id` } });

/** Build the `userItem` insert for `applyUserContentChanges`. */
export const insertUserItemForApplyUserContentChanges = (
  client: Pick<DrizzleClient, "insert">,
  insertedItemIds: string[],
  userId: string,
) =>
  client.insert(userItem).values(
    insertedItemIds.map((itemId) => ({
      id: nanoid(),
      userId: userId,
      itemId: itemId,
      equipped: "CHEST" as const,
    })),
  );

/**
 * Build the profile snapshot with content revisions in place of quest, item and village
 * structure definitions; see `fetchProfileUser`.
 */
export const findUserDataForQueryUpdatedUser = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
  reads: ProfileReads = {},
) => findProfileUser(client, userId, definitionRevisions, reads);

/** Read one joined snapshot when a concurrent definition edit prevents cache hydration. */
export const findProfileUserWithDefinitions = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
  reads: ProfileReads = {},
) => findProfileUser(client, userId, joinedDefinitions, reads);

/** Opt-in columns of the profile read; each is null unless requested. */
export type ProfileReads = {
  /** Select `questBootstrap` and `rolledBloodlineIds`. */
  progression?: boolean;
  /** Select `alertCounts` as of this time and day-cycle start. */
  alerts?: { now: Date; currentDayCycleStartedAt: Date };
  /** Select `hasIsolatedPyramid`. */
  isolation?: boolean;
};

/** Build the `userData` lookup for `queryUpdatedUser`, including predicates on `userId`, `equipped`, `quantity`. */
const findProfileUser = <
  QuestRelation extends true | (typeof definitionRevisions)["quest"],
  ItemRelation extends true | (typeof definitionRevisions)["item"],
  StructureRelation extends true | (typeof definitionRevisions)["structure"],
>(
  client: Pick<DrizzleClient, "query">,
  userId: string,
  definitions: {
    quest: QuestRelation;
    item: ItemRelation;
    structure: StructureRelation;
  },
  reads: ProfileReads,
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    extras: (table) => ({
      territoryWarBoostWindows: territoryWarBoostWindowsSql(table).as(
        "territoryWarBoostWindows",
      ),
      ...activityCompletionExtras(table.userId),
      displayTitle: displayTitleSql(table).as("displayTitle"),
      questBootstrap: (reads.progression
        ? questBootstrapSql(table.userId)
        : sql<QuestBootstrapCandidate[] | null>`NULL`
      ).as("questBootstrap"),
      rolledBloodlineIds: (reads.progression
        ? rolledBloodlineIdsSql(table.userId)
        : sql<string[] | null>`NULL`
      ).as("rolledBloodlineIds"),
      alertCounts: (reads.alerts
        ? alertCountsSql(table, reads.alerts)
        : sql<ProfileAlertCounts | null>`NULL`
      ).as("alertCounts"),
      hasIsolatedPyramid: (reads.isolation
        ? isolatedPyramidSql(table.userId)
        : sql<number | string | null>`NULL`
      ).as("hasIsolatedPyramid"),
    }),
    with: {
      attributes: true,
      bloodline: true,
      questParty: { with: questPartyRelations },
      sageMode: true,
      activeReskin: true,
      clan: true,
      village: {
        with: {
          structures: definitions.structure,
          relationshipA: true,
          relationshipB: true,
          sectors: {
            columns: { sector: true, boostLockedUntil: true, shrineLevel: true },
          },
        },
      },
      anbuSquad: {
        columns: { id: true, name: true, points: true, stealthLevel: true },
      },
      loadout: {
        columns: { jutsuIds: true },
      },
      jutsus: {
        columns: { jutsuId: true },
        where: eq(userJutsu.equipped, true),
      },
      promotions: {
        limit: 1,
      },
      cosmeticSlots: cosmeticSlotRelation,
      items: {
        where: and(ne(userItem.equipped, "NONE"), gt(userItem.quantity, 0)),
        with: {
          activeVariant: true,
          item: definitions.item,
          imbuements: { with: { item: definitions.item } },
        },
      },
      userQuests: {
        ...userQuestHistoryRelation,
        with: { quest: definitions.quest },
        orderBy: sql`FIELD(${questHistory.questType}, 'daily', 'tier') ASC`,
      },
      completedQuests: completedQuestHistoryRelation,
      votes: true,
      titles: { with: { title: true } },
      userSkills: { where: eq(userSkill.activated, true), with: { skill: true } },
      cookingJobs: true,
      raidBuffs: true,
      // Every queue entry, in the same query: users without queues pay nothing extra.
      serviceRequests: {
        where: inArray(craftingServiceRequest.status, ["PENDING", "ACTIVE"]),
      },
      outgoingServiceRequests: {
        where: inArray(craftingServiceRequest.status, ["PENDING", "ACTIVE"]),
      },
      queue: { orderBy: asc(userQueue.position) },
    },
  });

/** Item and village structure rows are cached whole, so profile reads take only their id. */
const definitionIdColumn = { id: true } as const;

const itemRevisionSql = revisionSql(item);
const structureRevisionSql = revisionSql(villageStructure);

/** The structure relation of a village read that resolves definitions by revision. */
export const structureRevisionRelation = {
  columns: definitionIdColumn,
  extras: (table: (typeof villageStructure)["_"]["columns"]) => ({
    revision: structureRevisionSql(table).as("revision"),
  }),
};

/** The relations `fetchProfileUser` hydrates from cached definitions. */
const definitionRevisions = {
  quest: questRevisionRelation,
  item: {
    columns: definitionIdColumn,
    extras: (table: (typeof item)["_"]["columns"]) => ({
      revision: itemRevisionSql(table).as("revision"),
    }),
  },
  structure: structureRevisionRelation,
};
const joinedDefinitions = { quest: true, item: true, structure: true } as const;

/** The quest types fetchUpdatedUser tries to start a user on when they hold none. */
export const BOOTSTRAP_QUEST_TYPES = ["tier", "exam"] as const;

/** A tier or exam quest, with this user's history `completed` count or null without a row. */
export type QuestBootstrapCandidate = Pick<
  Quest,
  "id" | "questType" | "requiredLevel" | "maxLevel"
> & { completed: number | null };

/**
 * `selectQuestForFetchQuestBootstrap` as a profile column: the same left join on questId and
 * userId, aggregated to one JSON value.
 */
const questBootstrapSql = (userIdColumn: AnyMySqlColumn) =>
  sql<QuestBootstrapCandidate[] | null>`COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT(
    'id', bootstrap_quest.id, 'questType', bootstrap_quest.questType,
    'requiredLevel', bootstrap_quest.requiredLevel, 'maxLevel', bootstrap_quest.maxLevel,
    'completed', bootstrap_history.completed))
    FROM Quest bootstrap_quest
    LEFT JOIN QuestHistory bootstrap_history ON bootstrap_history.questId = bootstrap_quest.id
      AND bootstrap_history.userId = ${outerColumn(userIdColumn)}
    WHERE bootstrap_quest.questType IN (${sql.join(
      BOOTSTRAP_QUEST_TYPES.map((questType) => sql`${questType}`),
      sql`, `,
    )})), JSON_ARRAY())`.mapWith(parseJsonColumn<QuestBootstrapCandidate[]>);

/** `fetchBloodlineCollectionRolls` as a profile column of rolled bloodline ids. */
const rolledBloodlineIdsSql = (userIdColumn: AnyMySqlColumn) =>
  sql<string[] | null>`COALESCE((SELECT JSON_ARRAYAGG(collection_roll.bloodlineId)
    FROM BloodlineRolls collection_roll
    WHERE collection_roll.userId = ${outerColumn(userIdColumn)}
      AND collection_roll.bloodlineId IS NOT NULL), JSON_ARRAY())`.mapWith(
    parseJsonColumn<string[]>,
  );

/**
 * The profile's display-only alert counts: the player's planted farm plots that are ready
 * to harvest or still growing and unwatered this day cycle, the join requests waiting on a
 * clan the player leads or co-leads, and, for staff whose role shows them, the open
 * moderation, support, application and content review queues.
 */
export type ProfileAlertCounts = {
  readyFarmPlots: number;
  waterableFarmPlots: number;
  /** Pending join requests to the player's clan, as its Requests tab lists them; 0 unless leader or co-leader. */
  clanJoinRequests: number;
  userReports: number | null;
  supportTickets: number | null;
  staffApplications: number | null;
  contentProposals: number | null;
};

/** The roles whose staff alerts the profile counts, with the approval group of each. */
const MODERATOR_ROLES = UserRoles.filter(canModerate);
const CONTENT_REVIEWER_ROLES = UserRoles.filter(canChangeContent);
const APPROVAL_GROUP_ROLES = UserRoles.flatMap((role) => {
  const group = getApprovalGroup(role);
  return group ? [{ role, group }] : [];
});

/** A SQL list of string literals, bound as parameters. */
const sqlList = (values: readonly string[]) =>
  sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );

/**
 * `ProfileAlertCounts` as a profile column, with the predicates of the farm and staff
 * alert reads. A staff queue is counted only when the outer role shows it; the other
 * roles never run its subquery.
 */
const alertCountsSql = (
  table: (typeof userData)["_"]["columns"],
  { now, currentDayCycleStartedAt }: NonNullable<ProfileReads["alerts"]>,
) => {
  const role = outerColumn(table.role);
  const userId = outerColumn(table.userId);
  const clanId = outerColumn(table.clanId);
  const at = sql.param(now, farmPlot.finishAt);
  const cycleStart = sql.param(currentDayCycleStartedAt, farmPlot.lastWateredAt);
  const plantedPlots = sql`FROM FarmPlot alert_plot WHERE alert_plot.userId = ${userId}
    AND alert_plot.seedItemId IS NOT NULL AND alert_plot.finishAt IS NOT NULL`;
  const approvalGroup = sql`CASE ${role} ${sql.join(
    APPROVAL_GROUP_ROLES.map((entry) => sql`WHEN ${entry.role} THEN ${entry.group}`),
    sql` `,
  )} END`;
  return sql<ProfileAlertCounts>`JSON_OBJECT(
    'readyFarmPlots', (SELECT COUNT(*) ${plantedPlots} AND alert_plot.finishAt <= ${at}),
    'waterableFarmPlots', (SELECT COUNT(*) ${plantedPlots} AND alert_plot.finishAt > ${at}
      AND (alert_plot.lastWateredAt IS NULL OR alert_plot.lastWateredAt < ${cycleStart})),
    'clanJoinRequests', (SELECT COUNT(*) FROM Clan alert_clan
      INNER JOIN UserRequest alert_request ON alert_request.receiverId = alert_clan.leaderId
        AND alert_request.type = 'CLAN' AND alert_request.status = 'PENDING'
      WHERE alert_clan.id = ${clanId} AND ${userId} IN (alert_clan.leaderId,
        alert_clan.coLeader1, alert_clan.coLeader2, alert_clan.coLeader3)),
    'userReports', CASE WHEN ${role} IN (${sqlList(MODERATOR_ROLES)}) THEN (
      SELECT COUNT(*) FROM UserReport alert_report
      INNER JOIN UserData alert_reported ON alert_reported.userId = alert_report.reportedUserId
      WHERE alert_report.status IN ('UNVIEWED', 'BAN_ESCALATED')) END,
    'supportTickets', CASE WHEN ${role} IN (${sqlList(MODERATOR_ROLES)}) THEN (
      SELECT COUNT(*) FROM SupportTicket alert_ticket
      WHERE alert_ticket.status IN ('OPEN', 'IN_PROGRESS', 'WAITING_FOR_STAFF')) END,
    'staffApplications', CASE WHEN ${role} IN (${sqlList(
      APPROVAL_GROUP_ROLES.map((entry) => entry.role),
    )}) THEN (
      SELECT COUNT(*) FROM StaffApplication alert_application
      WHERE alert_application.state = 'PENDING' AND NOT EXISTS (
        SELECT 1 FROM StaffApplicationApproval alert_approval
        WHERE alert_approval.applicationId = alert_application.id
          AND alert_approval.\`group\` = ${approvalGroup}
          AND alert_approval.approverUserId = ${userId})) END,
    'contentProposals', CASE WHEN ${role} IN (${sqlList(CONTENT_REVIEWER_ROLES)}) THEN (
      SELECT COUNT(*) FROM ContentProposal alert_proposal
      WHERE alert_proposal.status = 'PENDING') END
  )`.mapWith(parseJsonColumn<ProfileAlertCounts>);
};

/**
 * `fetchIsolatedPyramid` as a profile column: whether persisted history holds an open
 * isolated run, including runs whose quest is hidden or whose tracker was discarded.
 * Relational extras return the raw 0 or 1, as a number or a string.
 */
const isolatedPyramidSql = (userIdColumn: AnyMySqlColumn) =>
  sql<number | string>`EXISTS (SELECT 1 FROM QuestHistory isolated_run
    WHERE isolated_run.userId = ${outerColumn(userIdColumn)}
      AND isolated_run.isolated = TRUE
      AND isolated_run.${sql.identifier(questHistory.endAt.name)} IS NULL
      AND isolated_run.completed = 0)`;

/** Relational extras strip column qualifiers; identifiers keep the outer user alias. */
const outerColumn = (column: AnyMySqlColumn) =>
  sql`${sql.identifier(getTableName(column.table))}.${sql.identifier(column.name)}`;

/** Drivers return JSON columns as text or parsed values. */
const parseJsonColumn = <Value>(value: unknown) =>
  (typeof value === "string" ? JSON.parse(value) : value) as Value;

/** Build the `villageStructure` selection of complete rows and their revisions for `structureDefinitions`. */
export const selectStructureDefinitions = (
  client: Pick<DrizzleClient, "select">,
  structureIds: string[],
) =>
  client
    .select({
      definition: villageStructure,
      revision: structureRevisionSql(),
    })
    .from(villageStructure)
    .where(inArray(villageStructure.id, structureIds));

/** Build the `userVote` insert for `fetchUpdatedUserOnce`. */
export const insertUserVoteForFetchUpdatedUserOnce = (
  client: Pick<DrizzleClient, "insert">,
  user: { userId: string },
  smallNanoid: (size?: number) => string,
) =>
  client.insert(userVote).values({
    id: nanoid(),
    userId: user.userId,
    lastVoteAt: new Date(),
    secret: smallNanoid(),
  });

/**
 * Build the `questHistory` update for `fetchUpdatedUserOnce`, setting `endAt`,
 * including predicates on `id`, `userId`, `isolated`.
 */
export const updateQuestHistoryForFetchUpdatedUserOnce = (
  client: Pick<DrizzleClient, "update" | "select">,
  now: Date,
  orphanedIsolatedIds: string[],
  userId: string,
) =>
  client
    .update(questHistory)
    .set({ endAt: now })
    .where(
      and(
        inArray(questHistory.id, orphanedIsolatedIds),
        eq(questHistory.userId, userId),
        eq(questHistory.isolated, true),
        eq(questHistory.completed, 0),
        isNull(questHistory.endAt),
        notExists(
          client
            .select({ one: sql`1` })
            .from(quest)
            .where(eq(quest.id, questHistory.questId)),
        ),
      ),
    );

/** Build the `questHistory` selection for `where`, including predicates on `userId`, `isolated`, `completed`. */
export const selectQuestHistoryForWhere = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select({ one: sql`1` })
    .from(questHistory)
    .innerJoin(quest, eq(quest.id, questHistory.questId))
    .where(
      and(
        eq(questHistory.userId, userId),
        eq(questHistory.isolated, true),
        eq(questHistory.completed, 0),
        isNull(questHistory.endAt),
      ),
    );

/**
 * Build the `userData` lookup for `fetchUpdatedUserOnce`, selecting only
 * `bracketImmunityLiftedUntil` and `bracketImmunityPausedAt`, using predicates on
 * `userId`.
 */
export const findUserDataForFetchUpdatedUserOnce = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    columns: { bracketImmunityLiftedUntil: true, bracketImmunityPausedAt: true },
    where: eq(userData.userId, userId),
  });

/** Build the `village` lookup for `fetchUpdatedUserOnce`, using predicates on `type`. */
export const findVillageForFetchUpdatedUserOnce = (
  client: Pick<DrizzleClient, "query">,
) =>
  client.query.village.findFirst({
    where: eq(village.type, "OUTLAW"),
    with: { structures: true },
  });

/** Record a due session heartbeat without changing the gameplay snapshot or overwriting newer activity. */
export const updateUserActivity = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  now: Date,
  staleBefore: Date,
) =>
  client
    .update(userData)
    .set({ lastActiveAt: now })
    .where(
      and(
        eq(userData.userId, userId),
        or(isNull(userData.lastActiveAt), lt(userData.lastActiveAt, staleBefore)),
      ),
    );

/**
 * Build the village expulsion `userData` update for `fetchUpdatedUserOnce`, guarded on the
 * expulsion condition (`villagePrestige < 0`, `isOutlaw`, village). Sets an explicit
 * `kickUpdate.villagePrestige` when provided (such as Kage expulsion) and otherwise flips
 * prestige with `ABS(villagePrestige)` in SQL. `villagePrestige` is a single-precision MySQL
 * FLOAT whose stored binary value can differ from its JS decimal representation, so exact
 * equality checks against a read value do not reliably match the stored row.
 */
export const updateUserDataForFetchUpdatedUserOnce = (
  client: Pick<DrizzleClient, "update">,
  kickUpdate: {
    villageId: string;
    isOutlaw: false | true;
    joinedVillageAt: Date;
    villagePenaltyExempt: boolean;
    villagePenaltyWaivers: number;
    villagePrestige?: number;
  },
  user: { userId: string },
  expectedVillage: SQL<unknown>,
) =>
  client
    .update(userData)
    .set({
      ...kickUpdate,
      villagePrestige:
        kickUpdate.villagePrestige ?? sql`ABS(${userData.villagePrestige})`,
    })
    .where(
      and(
        eq(userData.userId, user.userId),
        lt(userData.villagePrestige, 0),
        eq(userData.isOutlaw, false),
        expectedVillage,
      ),
    );

/** Read the prestige committed by the expulsion update, which flips the stored value in SQL. */
export const selectUserDataPrestigeForFetchUpdatedUserOnce = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select({ villagePrestige: userData.villagePrestige })
    .from(userData)
    .where(eq(userData.userId, userId))
    .limit(1);

/**
 * Assign the replacement Kage and clear a human successor's Elder office together.
 * AI fallback offices are retained. A departed successor skips the assignment,
 * leaving the incumbent and tenure unchanged. Drizzle's MySQL update builder
 * cannot update both joined tables in one statement.
 */
export const updateVillageForFetchUpdatedUserOnce = (
  client: Pick<DrizzleClient, "execute">,
  elder: { userId: string },
  previousVillageId: string,
) =>
  client.execute(sql`
  UPDATE ${village}
  INNER JOIN ${userData} ON ${userData.userId} = ${elder.userId}
    AND ${userData.villageId} = ${village.id}
  SET ${village.kageId} = ${elder.userId},
      ${village.leaderUpdatedAt} = ${new Date()},
      ${userData.isElder} = IF(${userData.isAi}, ${userData.isElder}, false)
  WHERE ${village.id} = ${previousVillageId}
`);

/** Build the `historicalIp` upsert recording that a user was seen on an IP. */
export const upsertHistoricalIp = (
  client: Pick<DrizzleClient, "insert">,
  userId: string,
  userIp: string,
) =>
  client
    .insert(historicalIp)
    .values({
      userId,
      ip: userIp,
      ipHash: hashIp(userIp),
    })
    .onDuplicateKeyUpdate({
      set: { usedAt: new Date(), ipHash: hashIp(userIp) },
    });

/** Build the `trainingLog` insert for `persistPassiveRegenToDb`. */
export const insertTrainingLogForPersistPassiveRegenToDb = (
  client: Pick<DrizzleClient, "insert">,
  queuedTraining: {
    completed: {
      stat: CombatStatName;
      amount: number;
      speed?: TrainingSpeed;
    }[];
  },
  userId: string,
  user: { trainingSpeed: TrainingSpeed },
  claim: { claimedAt: Date },
) =>
  client.insert(trainingLog).values(
    queuedTraining.completed.map((entry) => ({
      userId,
      stat: entry.stat,
      amount: entry.amount,
      speed: entry.speed ?? user.trainingSpeed,
      trainingFinishedAt: claim.claimedAt,
    })),
  );

/** Build the `trainingLog` insert for `persistPassiveRegenToDb`. */
export const insertTrainingLogForPersistPassiveRegenToDb2 = (
  client: Pick<DrizzleClient, "insert">,
  queuedMastery: {
    completed: {
      stat: TimedMasteryName;
      amount: number;
      minutes: number;
      speed: TrainingSpeed;
      finishedAt: Date;
    }[];
  },
  userId: string,
) =>
  client.insert(trainingLog).values(
    queuedMastery.completed.map((entry) => ({
      userId,
      stat: entry.stat,
      amount: entry.amount,
      speed: entry.speed,
      trainingFinishedAt: entry.finishedAt,
    })),
  );

/** Build the `quest` selection for `fetchQuestBootstrap`, using predicates on `questType`. */
export const selectQuestForFetchQuestBootstrap = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select({
      id: quest.id,
      questType: quest.questType,
      requiredLevel: quest.requiredLevel,
      maxLevel: quest.maxLevel,
      completed: questHistory.completed,
    })
    .from(quest)
    .leftJoin(
      questHistory,
      and(eq(questHistory.questId, quest.id), eq(questHistory.userId, userId)),
    )
    .where(inArray(quest.questType, [...BOOTSTRAP_QUEST_TYPES]));

/** Build deletion of all attributes belonging to one user. */
export const deleteUserAttributes = (
  client: Pick<DrizzleClient, "delete">,
  userId: string,
) => client.delete(userAttribute).where(eq(userAttribute.userId, userId));

/** Claim queue admission, guarding local parties against travel since the actor was read. */
export const queueAwakeUser = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string; sector?: number },
  readiness?: ActionReadinessWrite,
) =>
  client
    .update(userData)
    .set({ ...readiness?.set, status: "QUEUED" })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        ctx.sector !== undefined ? eq(userData.sector, ctx.sector) : undefined,
        readiness?.where ?? eq(userData.status, "AWAKE"),
        withoutCaravanEscort(),
      ),
    );

/** Build a wake-up update guarded by the user still being queued. */
export const wakeQueuedUser = (client: Pick<DrizzleClient, "update">, userId: string) =>
  client
    .update(userData)
    .set({ status: "AWAKE" })
    .where(
      and(
        eq(userData.userId, userId),
        eq(userData.status, "QUEUED"),
        withoutActivityReservation(),
      ),
    );

/** Build an atomic money increment for one user. */
export const incrementUserMoney = (
  client: Pick<DrizzleClient, "update">,
  amount: number,
  userId: string,
) =>
  client
    .update(userData)
    .set({ money: sql`${userData.money} + ${amount}` })
    .where(eq(userData.userId, userId));

/** Build a lookup of the user's live ryo balance. */
export const selectUserMoney = (client: Pick<DrizzleClient, "query">, userId: string) =>
  client.query.userData.findFirst({
    columns: { money: true },
    where: eq(userData.userId, userId),
  });

/** Build a money debit guarded by the user’s available balance. */
export const debitUserMoney = (
  client: Pick<DrizzleClient, "update">,
  amountRyo: number,
  ctx: { userId: string },
  readiness?: ActionReadinessWrite,
) =>
  client
    .update(userData)
    .set({ ...readiness?.set, money: sql`${userData.money} - ${amountRyo}` })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        gte(userData.money, amountRyo),
        readiness?.where,
      ),
    );

/** Build the `userData` lookup, using predicates on `userId`. */
export const findUserWithBloodline = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, ctx.userId),
    with: { bloodline: true },
  });

/** Build an account-existence lookup selecting only userId, without loading the full profile. */
export const findUserIdentityById = (
  client: Pick<DrizzleClient, "query">,
  targetUserId: string,
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, targetUserId),
    columns: { userId: true },
  });

/** Build a role-only account lookup for server-side permission checks; a missing account yields undefined. */
export const findUserRoleById = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    columns: { role: true, playsAsPlayer: true },
    where: eq(userData.userId, userId),
  });

/**
 * Build the lookup deciding which unreleased bloodline or sage mode a viewer may open:
 * their role and the definitions their character wears. A missing account yields undefined.
 */
export const findDefinitionViewerById = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    columns: { role: true, bloodlineId: true, sageModeId: true },
    where: eq(userData.userId, userId),
  });

/**
 * Role of a possibly signed-out viewer of a public endpoint. Defaults to "USER" so an
 * unauthenticated visitor is treated exactly like an ordinary player.
 */
export const fetchViewerRole = async (
  client: Pick<DrizzleClient, "query">,
  userId: string | null | undefined,
): Promise<UserRole> => {
  if (!userId) return "USER";
  const viewer = await findUserRoleById(client, userId);
  return viewer?.role ?? "USER";
};

/** Whether a public catalogue may list unreleased content for the viewer's content role. */
export const fetchCanListHiddenContent = async (
  client: Pick<DrizzleClient, "query">,
  userId: string | null | undefined,
): Promise<boolean> => canChangeContent(await fetchContentViewerRole(client, userId));

/** The viewer's content role; signed-out viewers see released content only. */
export const fetchContentViewerRole = async (
  client: Pick<DrizzleClient, "query">,
  userId: string | null | undefined,
): Promise<UserRole> => {
  if (!userId) return "USER";
  const viewer = await findUserRoleById(client, userId);
  return viewer ? getContentRole(viewer) : "USER";
};

/** Build a public-profile row by ID with its display title and village; callers apply indexability checks. */
export const findPublicProfileById = (
  client: Pick<DrizzleClient, "query">,
  userid: string,
) =>
  client.query.userData.findFirst({
    extras: (table) => ({ displayTitle: displayTitleSql(table).as("displayTitle") }),
    columns: {
      username: true,
      level: true,
      rank: true,
      isElder: true,
      isOutlaw: true,
      avatar: true,

      updatedAt: true,
      isAi: true,
      isBanned: true,
      deletionAt: true,
    },
    with: { village: { columns: { name: true } } },
    where: eq(userData.userId, userid),
  });

/**
 * Build a public-profile row for a URI-decoded username, including its ID, display
 * title and village. Malformed encodings retain decodeURIComponent errors.
 */
export const findPublicProfileByUsername = (
  client: Pick<DrizzleClient, "query">,
  username: string,
) =>
  client.query.userData.findFirst({
    extras: (table) => ({ displayTitle: displayTitleSql(table).as("displayTitle") }),
    columns: {
      userId: true,
      username: true,
      level: true,
      rank: true,
      isElder: true,
      isOutlaw: true,
      avatar: true,

      updatedAt: true,
      isAi: true,
      isBanned: true,
      deletionAt: true,
    },
    with: { village: { columns: { name: true } } },
    where: eq(userData.username, decodeURIComponent(username)),
  });

/**
 * Thin userData fetch for the loadout endpoints: only the columns needed to
 * derive the federal loadout allowance and read the active-loadout pointers,
 * instead of the full row that fetchUser returns.
 */
export const fetchLoadoutUser = async (client: DrizzleClient, userId: string) => {
  return await client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    columns: {
      userId: true,
      federalStatus: true,
      staffAccount: true,
      itemLoadout: true,
      jutsuLoadout: true,
    },
  });
};

/** Build deletion of a user’s nindo by owner ID; moderation and account cleanup keep their guards in callers. */
export const deleteUserNindo = (
  client: Pick<DrizzleClient, "delete">,
  userId: string,
) => client.delete(userNindo).where(eq(userNindo.userId, userId));

/** Build an atomic reputation-points refund to one user; callers determine the amount and eligibility. */
export const refundUserReputationPoints = (
  client: Pick<DrizzleClient, "update">,
  amount: number,
  userId: string,
) =>
  client
    .update(userData)
    .set({ reputationPoints: sql`${userData.reputationPoints} + ${amount}` })
    .where(eq(userData.userId, userId));

/** Build an atomic village-prestige increment for one user; callers determine reward or transfer eligibility. */
export const incrementUserVillagePrestige = (
  client: Pick<DrizzleClient, "update">,
  amount: number,
  userId: string,
) =>
  client
    .update(userData)
    .set({ villagePrestige: sql`${userData.villagePrestige} + ${amount}` })
    .where(eq(userData.userId, userId));

/** Take up or leave the outlaw-only Bandit profession; experience is kept. */
export const updateUserBanditProfession = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  enabled: boolean,
) =>
  client
    .update(userData)
    .set({ isBandit: enabled })
    .where(
      and(
        eq(userData.userId, userId),
        enabled ? eq(userData.isOutlaw, true) : undefined,
      ),
    );

/**
 * Build the completion of a returning player's unfinished Academy Trials for Express
 * Trials, guarded on the attempt still being open.
 */
export const updateQuestHistoryForExpressTrials = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  questId: string,
) =>
  client
    .update(questHistory)
    .set({ completed: 1, endAt: new Date() })
    .where(
      and(
        eq(questHistory.userId, userId),
        eq(questHistory.questId, questId),
        eq(questHistory.completed, 0),
        isNull(questHistory.endAt),
      ),
    );

/**
 * Build the grant of a jutsu Express Trials hand out in place of its lesson, learned at
 * level 1 and equipped when `equipped` says so. A jutsu the player already owns stays as
 * it is and reports no affected row.
 */
export const insertUserJutsuForExpressTrials = (
  client: Pick<DrizzleClient, "insert">,
  row: { id: string; userId: string; jutsuId: string; equipped: boolean },
) =>
  client
    .insert(userJutsu)
    .values(row)
    .onDuplicateKeyUpdate({ set: { id: sql`id` } });

/** Build the lookup of whether the player owns any copy of an item, carried or stored. */
export const selectUserItemForExpressTrials = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  itemId: string,
) =>
  client
    .select({ id: userItem.id })
    .from(userItem)
    .where(and(eq(userItem.userId, userId), eq(userItem.itemId, itemId)))
    .limit(1);
