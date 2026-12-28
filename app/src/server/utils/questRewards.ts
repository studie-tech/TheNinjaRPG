import * as Sentry from "@sentry/nextjs";
import { sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { RECRUIT_PRESTIGE_SHARE, VILLAGE_WAR_TYPES } from "@/drizzle/constants";
import { type UserData, userData } from "@/drizzle/schema";
import { getGatheringItemDrops } from "@/libs/gathering";
import { getHuntingItemDrops } from "@/libs/hunting";
import { getEffectiveStackSize, splitIntoStacks } from "@/libs/item";
import { getWarSide } from "@/libs/objectiveWar";
import { boostPvpGain, boostPvpRewards, getPvpBoost } from "@/libs/pvpExperience";
import {
  filterQuestTrackersForDbPersist,
  getNewTrackers,
  type QuestCounterFieldName,
} from "@/libs/quest";
import type { GetRewardResult } from "@/libs/quest/rewards";
import type { RewardItemRoll } from "@/libs/rewards";
import { incrementAnbuPoints } from "@/queries/anbu";
import { incrementUserVillagePrestige } from "@/queries/profile";
import {
  findUserPvpRewardState,
  insertBloodlineRollsForUpdateRewards,
  insertRecruitmentRewardsForUpdateRewards,
  insertSageModeRollsForUpdateRewards,
  insertUserBadgeForUpdateRewards,
  insertUserJutsuForUpdateRewards,
  insertUserRewardsForUpdateRewards,
  selectBadgeForUpdateRewards,
  selectBloodlineForUpdateRewards,
  selectItemForUpdateRewards,
  selectJutsuForUpdateRewards,
  selectMaterialsForUpdateRewards,
  selectSageModeForUpdateRewards,
  selectTitleForUpdateRewards,
  selectVillageForUpdateRewards,
  updateClanForUpdateRewards,
  updateUserDataForUpdateRewards,
  updateWarDamageForUpdateRewards,
  updateWarHealingForUpdateRewards,
  userRewardDataUpdate,
} from "@/queries/quests";
import { deleteRequests } from "@/queries/sparring";
import { incrementVillageTokens } from "@/queries/village";
import { healWorldWarParticipantHealth } from "@/queries/worldWar";
import type { UserWithRelations } from "@/routers/profile";
import { fetchActiveWars } from "@/routers/war";
import type { DrizzleClient } from "@/server/db";
import { fetchPvpExperienceAverage } from "@/server/utils/caches/pvpExperienceAverage";
import { runRewardTasks } from "@/server/utils/concurrency";
import { scheduleDiscordSync } from "@/server/utils/discord/sync";
import { grantUserItems } from "@/server/utils/itemGrants";
import { type ItemHistoryEntry, recordItemHistory } from "@/server/utils/itemHistory";
import { awardRecruitRankMilestonesSafely } from "@/server/utils/recruitment";
import { grantTitles } from "@/server/utils/titleGrants";
import { getRandomElement } from "@/utils/array";
import type { QuestTrackerType } from "@/validators/objectives";

/**
 * Callers must win an endpoint-specific idempotency / CAS claim before invoking
 * this helper. `updateRewards` itself does not provide replay protection.
 *
 * Money/XP-style scalars use SQL increments on `userData` columns so parallel grants compose.
 *
 * Pet XP combines positive player XP and dedicated pet rewards in this same account update;
 * the shared SQL helper checks live pet eligibility without another database round trip.
 *
 * Sage: `reward_sage_modes` rolls and records a not-yet-owned mode only when the
 * player has no equipped `sageModeId`. Already-equipped players skip the grant so
 * a mode is not burned into history they can never wear.
 *
 * Titles retain their first acquisition snapshot and advance the account version to fence recovery.
 */
export const updateRewards = async (info: {
  /** Transaction sessions execute one statement at a time; ordinary callers keep parallel phases. */
  inTransaction?: boolean;
  client: DrizzleClient;
  user: UserData;
  reason: string;
  rewards: GetRewardResult;
  /** Optional audit context for immediate quest payouts and frozen reward offers. */
  questId?: string;
  getMaterialQuestId?: (itemId: string) => string | undefined;
  referenceId?: string;
  itemRolls?: RewardItemRoll[];
  /** A choice claim covers both authored items and materials rolled during payout. */
  itemRewardKind?: "REWARD" | "GRANT";
  /** A tracked debit sharing this reward's receipt transaction, even if no items drop. */
  consumptionHistory?: ItemHistoryEntry[];
  /** Skip for existing treasury transfers or rewards with their boost already applied. */
  pvpBoostApplied?: boolean;
  questCounterField?: QuestCounterFieldName;
  questFinishedAt?: Date;
  // Fully-hydrated user (with quest relations) passed ONLY by callers whose gathering drops
  // advance the herbs_gathered tracker; an explicit opt-in so other callers never increment it.
  questUser?: NonNullable<UserWithRelations>;
  /** Captured by the completed collection; ordinary rewards without a snapshot use base yield. */
  gatheringBonusQuantity?: number;
  // Extra userData columns folded into the single UPDATE below, so a caller that must also patch
  // this user's row on the reward-claim path (e.g. release an NPC-mission slot) does it in the
  // same round-trip instead of a trailing sequential write. Values may be raw scalars or `sql`
  // expressions and win over the reward keys on any name clash.
  postClaimUserDataPatch?: Record<string, unknown>;
  // Quest this payout terminally completes, if any. The herbs fold below recomputes trackers
  // from `questUser`, whose in-memory history row still reads active (the completion CAS only
  // touched the DB), so without this it would rebuild a tracker the caller just dropped.
  dropTrackerForQuestId?: string;
  // Write `user.questData` back (default). A caller that did not claim the user snapshot passes
  // false so its possibly stale read cannot overwrite trackers another request committed.
  persistQuestData?: boolean;
}) => {
  // Destructure
  const {
    inTransaction = false,
    client,
    user,
    rewards,
    questCounterField,
    questFinishedAt,
    reason,
    questUser,
    postClaimUserDataPatch,
    dropTrackerForQuestId,
    persistQuestData = true,
    itemRewardKind = "REWARD",
    pvpBoostApplied = false,
  } = info;
  // Check if we need to fetch war data
  const hasWarRewards =
    (rewards.reward_war_damage > 0 || rewards.reward_war_healing > 0) && user.villageId;

  // Count item occurrences before the query (rewards.reward_items may contain duplicates for quantity)
  const itemIdCounts = new Map<string, number>();
  for (const id of rewards.reward_items ?? []) {
    itemIdCounts.set(id, (itemIdCounts.get(id) ?? 0) + 1);
  }
  // Include misses and unclaimed offers in the same catalog read; only actual grants have counts.
  const uniqueItemIds = new Set(itemIdCounts.keys());
  for (const { entry } of info.itemRolls ?? []) {
    for (const id of entry.ids ?? []) uniqueItemIds.add(id);
  }
  const hasRecruiterPrestige = !!user.recruiterId && rewards.reward_prestige > 0;

  // Fetch names from the database
  const [
    pvpAverage,
    recruiter,
    villageData,
    hunterItems,
    gatheringItems,
    items,
    jutsus,
    bloodlines,
    badges,
    titles,
    activeWars,
    sageModes,
  ] = await runRewardTasks(inTransaction)([
    () =>
      hasRecruiterPrestige || (!pvpBoostApplied && (user.pvpExperience ?? 0) > 0)
        ? fetchPvpExperienceAverage(client)
        : undefined,
    () =>
      hasRecruiterPrestige && user.recruiterId
        ? findUserPvpRewardState(client, user.recruiterId)
        : undefined,
    () =>
      rewards.reward_village_membership !== "NONE"
        ? selectVillageForUpdateRewards(client, {
            reward_village_membership: rewards.reward_village_membership,
          }).then((v) => v[0])
        : undefined,
    () =>
      rewards.reward_hunter_items && user.occupation === "HUNTER"
        ? selectMaterialsForUpdateRewards(client, "canBeHunted")
        : undefined,
    () =>
      rewards.reward_gathering_items && user.occupation === "GATHERING"
        ? selectMaterialsForUpdateRewards(client, "canBeGathered")
        : undefined,
    async () => {
      if (!uniqueItemIds.size) return [];
      try {
        return await selectItemForUpdateRewards(client, [...uniqueItemIds]);
      } catch (error) {
        // A standalone claim has already committed. A lookup solely for offer
        // and miss history must not prevent delivery of the remaining rewards.
        if (inTransaction || itemIdCounts.size > 0) throw error;
        Sentry.captureException(error, {
          tags: { operation: "selectItemForRewardHistory" },
        });
        return [];
      }
    },
    () =>
      (rewards.reward_jutsus?.length ?? 0) > 0
        ? selectJutsuForUpdateRewards(client, user, rewards)
        : [],
    () =>
      (rewards.reward_bloodlines?.length ?? 0) > 0
        ? selectBloodlineForUpdateRewards(client, user, rewards)
        : [],
    () =>
      (rewards.reward_badges?.length ?? 0) > 0
        ? selectBadgeForUpdateRewards(client, user, rewards)
        : [],
    () =>
      (rewards.reward_titles?.length ?? 0) > 0
        ? selectTitleForUpdateRewards(client, user, rewards)
        : [],
    () =>
      hasWarRewards && user.villageId
        ? fetchActiveWars(client, user.villageId, user.userId, true)
        : undefined,
    () =>
      (rewards.reward_sage_modes?.length ?? 0) > 0
        ? selectSageModeForUpdateRewards(client, user, rewards)
        : [],
  ]);

  if (!pvpBoostApplied) {
    // Keep the caller's payout object aligned with the amounts displayed in its response.
    boostPvpRewards(
      rewards,
      getPvpBoost(user, pvpAverage ? [pvpAverage] : []).totalPercent,
      true,
    );
  }

  // Copy the authored rolls so material rolls cannot suppress direct grant history.
  const itemRolls = [...(info.itemRolls ?? [])];
  const droppedHunterItems = getHuntingItemDrops(
    user.huntingExperience,
    hunterItems || [],
    rewards.reward_hunter_items_ids,
    itemRolls,
  );
  const droppedGatheringItems = getGatheringItemDrops(
    user.gatheringExperience,
    gatheringItems || [],
    rewards.reward_gathering_items_ids,
    info.gatheringBonusQuantity ?? 0,
    itemRolls,
  );

  // Expand reward items based on quantities, respecting stack sizes
  const expandedRewardItems: { id: string; name: string; quantity: number }[] = [];
  for (const itemData of items) {
    const count = itemIdCounts.get(itemData.id);
    if (!count) continue;
    for (const quantity of splitIntoStacks(count, getEffectiveStackSize(itemData))) {
      expandedRewardItems.push({ id: itemData.id, name: itemData.name, quantity });
    }
  }

  // Material drops are expanded per unit, preserving inventory stack limits.
  const itemsToInsert = [
    ...expandedRewardItems,
    ...(droppedHunterItems || []).map((i) => ({ id: i.id, name: i.name, quantity: 1 })),
    ...(droppedGatheringItems || []).map((i) => ({
      id: i.id,
      name: i.name,
      quantity: 1,
    })),
  ];

  /** Keep audit writes behind successful delivery. Offers and misses need no inventory change. */
  const grantItems = async () => {
    if (!itemsToInsert.length && !itemRolls.length && !info.consumptionHistory?.length)
      return;
    const { history, referenceId } = getItemHistory();
    if (itemsToInsert.length > 0) {
      await grantUserItems(
        client,
        user.userId,
        itemsToInsert.map(({ id, quantity }) => ({
          itemId: id,
          quantity,
          questId: info.questId,
        })),
        {
          inTransaction,
          referenceId,
          historyKind: itemRewardKind,
          deliveryHistory: history.filter(({ kind }) => kind === itemRewardKind),
        },
      ).catch(async (error: unknown) => {
        // Standalone offers and misses survive a failed grant. grantUserItems
        // records any stack top-ups that already committed.
        if (!inTransaction) {
          const rolls = history.filter(
            ({ kind }) => kind === "OFFER" || kind === "ROLL_MISS",
          );
          if (rolls.length) await recordItemHistory(client, rolls);
        }
        throw error;
      });
    }
    if (history.length) await recordItemHistory(client, history, inTransaction);
  };

  /** Build tracked events from the loaded catalogs and rolls for this payout. */
  const getItemHistory = () => {
    const tracked = new Set<string>();
    for (const catalog of [items, hunterItems, gatheringItems]) {
      for (const row of catalog ?? []) if (row.trackHistory) tracked.add(row.id);
    }
    if (!tracked.size && !info.consumptionHistory?.length) {
      return { history: [], referenceId: info.referenceId };
    }
    const context = {
      userId: user.userId,
      questId: info.questId,
      referenceId: info.referenceId ?? nanoid(),
      detail: reason,
    };
    const history: ItemHistoryEntry[] = [...(info.consumptionHistory ?? [])];
    for (const { entry, kind, roll, questId } of itemRolls) {
      // A choice has one card per distinct ID. Immediate grants repeat duplicate IDs.
      const ids = kind === "OFFER" ? new Set(entry.ids) : entry.ids;
      for (const itemId of ids ?? []) {
        if (!tracked.has(itemId)) continue;
        history.push({
          ...context,
          itemId,
          kind: kind === "REWARD" ? itemRewardKind : kind,
          questId: questId ?? context.questId ?? info.getMaterialQuestId?.(itemId),
          quantity: Math.max(1, Math.floor(entry.quantity ?? 1)),
          roll,
          chance: roll === null ? null : (entry.number ?? 100),
        });
      }
    }
    // Direct grants from callers without authored rolls still need history.
    if (!info.itemRolls?.length) {
      for (const [itemId, quantity] of itemIdCounts) {
        if (tracked.has(itemId))
          history.push({ ...context, itemId, quantity, kind: itemRewardKind });
      }
    }
    return { history, referenceId: context.referenceId };
  };

  // Fold the herbs-gathered tracker into this single questData write (avoids a second UPDATE in
  // the caller). Only the gathering-claim path drops gatherer items AND opts in via `questUser`.
  // Tracker computation starts from `user.questData` (the
  // authoritative snapshot this function writes) so it stays correct even if `questUser` carries
  // a staler questData than the row being updated.
  if (droppedGatheringItems.length > 0 && questUser) {
    const { trackers } = getNewTrackers({ ...questUser, questData: user.questData }, [
      { task: "herbs_gathered", increment: droppedGatheringItems.length },
    ]);
    const persisted = filterQuestTrackersForDbPersist(trackers, questUser);
    user.questData = dropTrackerForQuestId
      ? removeQuestTrackerByQuestId(persisted, dropTrackerForQuestId)
      : persisted;
  }

  // Update userdata
  const getNewRank = rewards.reward_rank !== "NONE";
  const getNewVillage = rewards.reward_village_membership !== "NONE";

  // Roll ONE not-yet-owned candidate only when the player has no equipped mode.
  // Recording history without equipping would permanently burn that id (no swap path).
  // COALESCE still protects an empty-slot race from double-equipping.
  const rolledSageMode =
    !user.sageModeId && sageModes.length > 0 ? getRandomElement(sageModes) : undefined;

  const updatedUserData: Record<string, unknown> = {
    ...userRewardDataUpdate(rewards),
    ...(persistQuestData ? { questData: user.questData } : {}),
    // Only write membership grants; echoing a snapshot would undo a concurrent village change.
    ...(getNewVillage && villageData
      ? {
          isElder: sql`CASE WHEN ${userData.villageId} <=> ${villageData.id} THEN ${userData.isElder} ELSE false END`,
          villageId: villageData.id,
        }
      : {}),
    ...(rolledSageMode
      ? { sageModeId: sql`COALESCE(${userData.sageModeId}, ${rolledSageMode.id})` }
      : {}),
  };
  if (questCounterField) {
    updatedUserData.questFinishAt = questFinishedAt ?? new Date();
    updatedUserData[questCounterField] = sql`${userData[questCounterField]} + 1`;
  }
  // Fold any caller-supplied column patch into the same UPDATE (independent per-column, so it
  // does not disturb the atomic reward increments above).
  if (postClaimUserDataPatch) {
    Object.assign(updatedUserData, postClaimUserDataPatch);
  }

  // Recruitment logic
  const prestigeReward = Math.floor(
    boostPvpGain(
      Math.ceil(rewards.reward_prestige * RECRUIT_PRESTIGE_SHARE),
      getPvpBoost(recruiter ?? {}, pvpAverage ? [pvpAverage] : []).totalPercent,
    ),
  );

  // Update database
  await runRewardTasks(inTransaction)([
    () => updateUserDataForUpdateRewards(client, updatedUserData, user),
    // A character recorded as its own recruiter earns no recruiter share of itself.
    ...(user.recruiterId && user.recruiterId !== user.userId && prestigeReward > 0
      ? [
          incrementUserVillagePrestige(client, prestigeReward, user.recruiterId),
          insertRecruitmentRewardsForUpdateRewards(
            client,
            { recruiterId: user.recruiterId, userId: user.userId },
            prestigeReward,
          ),
        ]
      : []
    ).map((task) => () => task),
    () => (getNewRank ? deleteRequests(client, user.userId) : undefined),
    () =>
      rewards.reward_reputation > 0 &&
      insertUserRewardsForUpdateRewards(client, user, rewards, reason),
    () =>
      rewards.reward_tokens > 0 && user.villageId
        ? incrementVillageTokens(client, rewards.reward_tokens, user.villageId)
        : undefined,
    () =>
      rewards.reward_clanpoints > 0 && user.clanId
        ? updateClanForUpdateRewards(client, rewards, { clanId: user.clanId })
        : undefined,
    () =>
      rewards.reward_anbupoints > 0 && user.anbuId
        ? incrementAnbuPoints(client, rewards.reward_anbupoints, user.anbuId)
        : undefined,
    () => jutsus.length > 0 && insertUserJutsuForUpdateRewards(client, jutsus, user),
    () =>
      bloodlines.length > 0 &&
      insertBloodlineRollsForUpdateRewards(client, bloodlines, user),
    () =>
      rolledSageMode
        ? insertSageModeRollsForUpdateRewards(client, user, rolledSageMode)
        : undefined,
    grantItems,
    () => badges.length > 0 && insertUserBadgeForUpdateRewards(client, badges, user),
    () =>
      grantTitles(
        client,
        user.userId,
        titles.map((entry) => entry.id),
        inTransaction,
      ),
    ...(() => {
      if (!activeWars || activeWars.length === 0) return [];
      const warUpdates: Promise<unknown>[] = [];

      // Process each war the user is involved in (VILLAGE_WAR, WAR_RAID, or WORLD_WAR)
      for (const activeWar of activeWars) {
        const warSide = getWarSide(activeWar, user.villageId, user.userId);
        if (!warSide) continue;
        if (activeWar.type === "WORLD_WAR") {
          if (rewards.reward_war_healing > 0) {
            warUpdates.push(
              healWorldWarParticipantHealth(
                client,
                activeWar.id,
                warSide,
                rewards.reward_war_healing,
              ),
            );
          }
          continue;
        }
        if (!VILLAGE_WAR_TYPES.includes(activeWar.type)) continue;
        const onAttackerSide = warSide === activeWar.attackerVillageId;

        // War damage hits the opponent's war health
        if (rewards.reward_war_damage > 0) {
          warUpdates.push(
            updateWarDamageForUpdateRewards(
              client,
              activeWar.id,
              onAttackerSide ? "defender" : "attacker",
              rewards.reward_war_damage,
            ),
          );
        }

        // War healing restores the player's own side, under its own raid guard check
        if (rewards.reward_war_healing > 0) {
          warUpdates.push(
            updateWarHealingForUpdateRewards(
              client,
              activeWar.id,
              onAttackerSide ? "attacker" : "defender",
              rewards.reward_war_healing,
            ),
          );
        }
      }

      return warUpdates;
    })().map((task) => () => task),
  ]);
  // A rank reward is a promotion: record the recruiter's rank milestones once it has landed.
  if (getNewRank && user.recruiterId) {
    await awardRecruitRankMilestonesSafely({
      client,
      recruitUserId: user.userId,
      recruiterId: user.recruiterId,
      rank: rewards.reward_rank,
    });
  }
  // A new rank or village changes the linked Discord member's roles.
  if (getNewRank || getNewVillage) scheduleDiscordSync(client, user.userId);
  // Update rewards for readability
  return {
    items: itemsToInsert,
    titles,
    jutsus,
    bloodlines,
    badges,
    sageModes: rolledSageMode ? [rolledSageMode] : [],
  };
};

/** Replace a reward's ids with the names of what `updateRewards` actually granted. */
export const nameGrantedRewards = (
  rewards: GetRewardResult,
  granted: Pick<
    Awaited<ReturnType<typeof updateRewards>>,
    "items" | "jutsus" | "bloodlines" | "sageModes" | "badges" | "titles"
  >,
) => {
  rewards.reward_items = granted.items.map((i) => i.name);
  rewards.reward_jutsus = granted.jutsus.map((i) => i.name);
  rewards.reward_bloodlines = granted.bloodlines.map((i) => i.name);
  rewards.reward_sage_modes = granted.sageModes.map((i) => i.name);
  rewards.reward_badges = granted.badges.map((i) => i.name);
  rewards.reward_titles = granted.titles.map((i) => i.name);
};

/** Drop one quest's tracker so a restarted/reassigned quest always starts fresh. */
export const removeQuestTrackerByQuestId = (
  trackers: QuestTrackerType[] | null | undefined,
  questId: string,
) => (trackers ?? []).filter((tracker) => tracker.id !== questId);
