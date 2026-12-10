import { sql } from "drizzle-orm";
import { buildStaffRewardAuditChanges } from "@/deltas/staffRewards";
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
import { incrementAnbuPoints } from "@/queries/anbu";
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
  selectItemForUpdateRewards2,
  selectItemForUpdateRewards3,
  selectJutsuForUpdateRewards,
  selectSageModeForUpdateRewards,
  selectTitleForUpdateRewards,
  selectVillageForUpdateRewards,
  updateClanForUpdateRewards,
  updateUserDataForUpdateRewards,
  updateWarDamageForUpdateRewards,
  updateWarHealingForUpdateRewards,
  userRewardDataUpdate,
} from "@/queries/quests";
import {
  findLiveRecruitmentRewardParticipants,
  incrementOrdinaryRecruiterPrestige,
  incrementRecruiterPrestigeWithAudit,
} from "@/queries/recruitment";
import {
  findRewardAuditState,
  findWarRewardAuditStates,
  setRewardAuditFacts,
  updateScalarRewardWithAudit,
} from "@/queries/rewardAudit";
import { deleteRequests } from "@/queries/sparring";
import { completeStaffAudit } from "@/queries/staffAudit";
import { incrementVillageTokens } from "@/queries/village";
import type { UserWithRelations } from "@/routers/profile";
import { fetchActiveWars } from "@/routers/war";
import type { DrizzleClient } from "@/server/db";
import { fetchPvpExperienceAverage } from "@/server/utils/caches/pvpExperienceAverage";
import { runRewardTasks } from "@/server/utils/concurrency";
import { scheduleDiscordSync } from "@/server/utils/discord/sync";
import { grantUserItems } from "@/server/utils/itemGrants";
import { awardRecruitRankMilestonesSafely } from "@/server/utils/recruitment";
import type { StaffAuditInput } from "@/server/utils/staffAudit";
import {
  prepareStaffAudit,
  publicStaffAuditDefinition,
  requireStaffAuditWrite,
  runStaffAuditTransaction,
} from "@/server/utils/staffAudit";
import { grantTitles } from "@/server/utils/titleGrants";
import { getRandomElement } from "@/utils/array";
import type { QuestTrackerType } from "@/validators/objectives";
import {
  STAFF_AUDIT_MAX_ASSETS,
  type StaffAuditAssets,
  type StaffAuditChanges,
} from "@/validators/staffAudit";

const rewardAuditRequired = new Error("Reward recipient now requires an audit receipt");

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
const applyRewards = async (info: {
  /** Transaction sessions execute one statement at a time; ordinary callers keep parallel phases. */
  inTransaction?: boolean;
  /** Existing pending receipt for an uncapped account-only atomic payout. */
  scalarAuditId?: string;
  /** Admit ordinary payouts atomically before their remaining asset and shared writes. */
  ordinaryOnly?: boolean;
  client: DrizzleClient;
  user: UserData;
  reason: string;
  /** Stable gameplay source ID; free-text payout reasons remain private. */
  auditSourceId?: string;
  rewards: GetRewardResult;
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
  /** Wars settled on the autocommit client before this reward transaction opens. */
  preparedWars?: Awaited<ReturnType<typeof fetchActiveWars>>;
  /** The owner of a reward transaction schedules external work after its commit. */
  suppressDiscordSync?: boolean;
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
    pvpBoostApplied = false,
    preparedWars,
  } = info;
  // Check if we need to fetch war data
  const hasWarRewards =
    (rewards.reward_war_damage > 0 || rewards.reward_war_healing > 0) && user.villageId;

  // Count item occurrences before the query (rewards.reward_items may contain duplicates for quantity)
  const itemIdCounts = new Map<string, number>();
  for (const id of rewards.reward_items ?? []) {
    itemIdCounts.set(id, (itemIdCounts.get(id) ?? 0) + 1);
  }
  const uniqueItemIds = [...itemIdCounts.keys()];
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
        ? selectItemForUpdateRewards(client)
        : undefined,
    () =>
      rewards.reward_gathering_items && user.occupation === "GATHERING"
        ? selectItemForUpdateRewards2(client)
        : undefined,
    () =>
      uniqueItemIds.length > 0
        ? selectItemForUpdateRewards3(client, uniqueItemIds)
        : [],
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
        ? selectTitleForUpdateRewards(client, user, rewards, inTransaction)
        : [],
    () =>
      hasWarRewards && user.villageId
        ? (preparedWars ?? fetchActiveWars(client, user.villageId, user.userId))
        : undefined,
    () =>
      (rewards.reward_sage_modes?.length ?? 0) > 0
        ? selectSageModeForUpdateRewards(client, user, rewards, inTransaction)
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

  // If we are rewarding hunter items, only select based on hunter rank
  const droppedHunterItems = getHuntingItemDrops(
    user.huntingExperience,
    hunterItems || [],
    rewards.reward_hunter_items_ids,
  );
  const droppedGatheringItems = getGatheringItemDrops(
    user.gatheringExperience,
    gatheringItems || [],
    rewards.reward_gathering_items_ids,
    info.gatheringBonusQuantity ?? 0,
  );

  // Expand reward items based on quantities, respecting stack sizes
  const expandedRewardItems: { id: string; name: string; quantity: number }[] = [];
  for (const itemData of items) {
    const count = itemIdCounts.get(itemData.id) ?? 1;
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

  const recruiterAuditInput: StaffAuditInput = {
    actorId: user.userId,
    targetId: user.recruiterId,
    allowBannedActor: true,
    kind: "RECRUITMENT_REWARD",
    sourceId: info.auditSourceId,
    reason,
    changes: [
      {
        field: "villagePrestige",
        effect: "delta",
        party: "target",
        before: null,
        after: prestigeReward,
      },
    ],
  };
  let recruiterAuditId =
    user.recruiterId &&
    prestigeReward > 0 &&
    recruiter &&
    (recruiter.role !== "USER" || recruiter.staffAccount || recruiter.staffAuditTracked)
      ? await prepareStaffAudit(client, recruiterAuditInput)
      : undefined;
  const isRecruiterUnavailable = async () => {
    if (!user.recruiterId) return false;
    const [participants] = await findLiveRecruitmentRewardParticipants(
      client,
      user.userId,
      user.recruiterId,
    );
    return !!participants && participants.recruiterId === null;
  };
  // An unavailable bonus recipient must not interrupt the player's already-claimed reward.
  // Live participant conflicts and database failures still reject delivery.
  if (recruiterAuditId === null && !(await isRecruiterUnavailable()))
    throw new Error("Recruitment reward participants changed");

  const isAuditedStaff =
    user.role !== "USER" || user.staffAccount || user.staffAuditTracked;
  const sharedAuditChanges: StaffAuditChanges = [];
  const warAuditBefore =
    isAuditedStaff && inTransaction && activeWars?.length
      ? await findWarRewardAuditStates(
          client,
          activeWars.map((entry) => entry.id),
          true,
        )
      : [];
  let grantedItemStacks: Awaited<ReturnType<typeof grantUserItems>>["stacks"] = [];
  const payAccount = async () => {
    if (info.scalarAuditId) {
      requireStaffAuditWrite(
        (
          await updateScalarRewardWithAudit(
            client,
            info.scalarAuditId,
            user.userId,
            updatedUserData,
          )
        ).rowsAffected,
      );
    } else {
      const applied = await updateUserDataForUpdateRewards(
        client,
        updatedUserData,
        user,
        info.ordinaryOnly,
      );
      if (info.ordinaryOnly && !applied.rowsAffected) throw rewardAuditRequired;
    }
  };
  // This guarded account write orders the complete ordinary payout before promotion.
  // Reclassification must happen before any asset, history or shared benefit is delivered.
  if (info.ordinaryOnly) await payAccount();
  await runRewardTasks(inTransaction)([
    () => (info.ordinaryOnly ? undefined : payAccount()),
    async () => {
      if (!user.recruiterId || prestigeReward <= 0 || recruiterAuditId === null) return;
      const recruiterId = user.recruiterId;
      const recordRecruiterReward = () =>
        insertRecruitmentRewardsForUpdateRewards(
          client,
          { recruiterId, userId: user.userId },
          prestigeReward,
        );
      if (!recruiterAuditId) {
        const paid = await incrementOrdinaryRecruiterPrestige(
          client,
          recruiterId,
          prestigeReward,
        );
        if (paid.rowsAffected) {
          await recordRecruiterReward();
          return;
        }
        if (await isRecruiterUnavailable()) return;
        recruiterAuditId = await prepareStaffAudit(client, recruiterAuditInput);
        if (!recruiterAuditId)
          throw new Error("Recruitment reward participants changed");
      }
      const paid = await incrementRecruiterPrestigeWithAudit(
        client,
        recruiterAuditId,
        recruiterId,
        prestigeReward,
      );
      if (!paid.rowsAffected) {
        if (!(await isRecruiterUnavailable()))
          requireStaffAuditWrite(paid.rowsAffected);
        return;
      }
      await recordRecruiterReward();
    },
    () => (getNewRank ? deleteRequests(client, user.userId) : undefined),
    () =>
      rewards.reward_reputation > 0 &&
      insertUserRewardsForUpdateRewards(client, user, rewards, reason),
    () =>
      rewards.reward_tokens > 0 && user.villageId
        ? incrementVillageTokens(client, rewards.reward_tokens, user.villageId).then(
            (result) => {
              if (result.rowsAffected)
                sharedAuditChanges.push({
                  field: "villageTokens",
                  effect: "delta",
                  before: null,
                  after: Math.round(rewards.reward_tokens),
                });
            },
          )
        : undefined,
    () =>
      rewards.reward_clanpoints > 0 && user.clanId
        ? updateClanForUpdateRewards(client, rewards, { clanId: user.clanId }).then(
            (result) => {
              if (result.rowsAffected)
                sharedAuditChanges.push({
                  field: "clanPoints",
                  effect: "delta",
                  before: null,
                  after: Math.round(rewards.reward_clanpoints),
                });
            },
          )
        : undefined,
    () =>
      rewards.reward_anbupoints > 0 && user.anbuId
        ? incrementAnbuPoints(client, rewards.reward_anbupoints, user.anbuId).then(
            (result) => {
              if (result.rowsAffected)
                sharedAuditChanges.push({
                  field: "anbuPoints",
                  effect: "delta",
                  before: null,
                  after: Math.round(rewards.reward_anbupoints),
                });
            },
          )
        : undefined,
    () => jutsus.length > 0 && insertUserJutsuForUpdateRewards(client, jutsus, user),
    () =>
      bloodlines.length > 0 &&
      insertBloodlineRollsForUpdateRewards(client, bloodlines, user),
    () =>
      rolledSageMode
        ? insertSageModeRollsForUpdateRewards(client, user, rolledSageMode)
        : undefined,
    () =>
      itemsToInsert.length > 0 &&
      grantUserItems(
        client,
        user.userId,
        itemsToInsert.map(({ id, quantity }) => ({ itemId: id, quantity })),
        { inTransaction },
      ).then((granted) => {
        grantedItemStacks = granted.stacks;
        return granted;
      }),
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
      const warUpdates: (() => Promise<unknown>)[] = [];

      // Process each war the user is involved in (VILLAGE_WAR or WAR_RAID)
      for (const activeWar of activeWars) {
        const warSide = getWarSide(activeWar, user.villageId, user.userId);
        if (!warSide || !VILLAGE_WAR_TYPES.includes(activeWar.type)) continue;
        const onAttackerSide = warSide === activeWar.attackerVillageId;

        // War damage hits the opponent's war health
        if (rewards.reward_war_damage > 0) {
          warUpdates.push(() =>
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
          warUpdates.push(() =>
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
    })(),
  ]);
  if (warAuditBefore.length) {
    const after = new Map(
      (
        await findWarRewardAuditStates(
          client,
          warAuditBefore.map((entry) => entry.id),
          true,
        )
      ).map((entry) => [entry.id, entry]),
    );
    let damage = 0;
    let healing = 0;
    for (const before of warAuditBefore) {
      const definition = activeWars?.find((entry) => entry.id === before.id);
      const committed = after.get(before.id);
      if (!definition || !committed) continue;
      const side = getWarSide(definition, user.villageId, user.userId);
      if (!side || !VILLAGE_WAR_TYPES.includes(definition.type)) continue;
      const isAttacker = side === definition.attackerVillageId;
      damage += Math.max(
        0,
        isAttacker
          ? before.defenderWarHealth - committed.defenderWarHealth
          : before.attackerWarHealth - committed.attackerWarHealth,
      );
      healing += Math.max(
        0,
        isAttacker
          ? committed.attackerWarHealth - before.attackerWarHealth
          : committed.defenderWarHealth - before.defenderWarHealth,
      );
    }
    if (damage)
      sharedAuditChanges.push({
        field: "warDamage",
        effect: "delta",
        before: null,
        after: damage,
      });
    if (healing)
      sharedAuditChanges.push({
        field: "warHealing",
        effect: "delta",
        before: null,
        after: healing,
      });
  }
  // A rank reward is a promotion: record the recruiter's rank milestones once it has landed.
  if (getNewRank && user.recruiterId) {
    await awardRecruitRankMilestonesSafely({
      client,
      recruitUserId: user.userId,
      recruiterId: user.recruiterId,
      rank: rewards.reward_rank,
      inTransaction,
    });
  }
  // A new rank or village changes the linked Discord member's roles.
  if (!info.suppressDiscordSync && (getNewRank || getNewVillage))
    scheduleDiscordSync(client, user.userId);
  const itemDefinitions = new Map(
    [...items, ...(hunterItems ?? []), ...(gatheringItems ?? [])].map((entry) => [
      entry.id,
      entry,
    ]),
  );
  const auditAssets: StaffAuditAssets =
    user.role !== "USER" || user.staffAccount || user.staffAuditTracked
      ? [
          ...grantedItemStacks.map((stack) => ({
            type: "item" as const,
            operation: "grant" as const,
            ...publicStaffAuditDefinition(
              "item",
              itemDefinitions.get(stack.itemId) ?? { id: stack.itemId, hidden: true },
            ),
            instanceId: stack.id,
            quantity: stack.grantedQuantity,
          })),
          ...jutsus.map((entry) => ({
            type: "jutsu" as const,
            operation: "grant" as const,
            ...publicStaffAuditDefinition("jutsu", entry),
            instanceId: null,
            quantity: 1,
          })),
          ...bloodlines.map((entry) => ({
            type: "bloodline" as const,
            operation: "grant" as const,
            ...publicStaffAuditDefinition("bloodline", entry),
            instanceId: null,
            quantity: 1,
          })),
          ...badges.map((entry) => ({
            type: "badge" as const,
            operation: "grant" as const,
            definitionId: entry.id,
            name: entry.name,
            instanceId: null,
            quantity: 1,
          })),
          ...titles.map((entry) => ({
            type: "title" as const,
            operation: "grant" as const,
            definitionId: entry.id,
            name: entry.name,
            instanceId: null,
            quantity: 1,
          })),
          ...(rolledSageMode
            ? [
                {
                  type: "sageMode" as const,
                  operation: "grant" as const,
                  ...publicStaffAuditDefinition("sageMode", rolledSageMode),
                  instanceId: null,
                  quantity: 1,
                },
              ]
            : []),
        ]
      : [];
  // Update rewards for readability
  return {
    auditAssets,
    sharedAuditChanges,
    items: itemsToInsert,
    titles,
    jutsus,
    bloodlines,
    badges,
    sageModes: rolledSageMode ? [rolledSageMode] : [],
  };
};

/**
 * Publish actual staff reward benefits with their delivery. Variable owned-item, title,
 * badge and roll INSERTs cannot share one joined UPDATE with the scalar payout, so
 * staff payouts reuse the receipt transaction; ordinary player rewards keep parallel writes.
 */
export const updateRewards = async (
  info: Omit<
    Parameters<typeof applyRewards>[0],
    "preparedWars" | "suppressDiscordSync"
  >,
): Promise<
  Omit<Awaited<ReturnType<typeof applyRewards>>, "auditAssets" | "sharedAuditChanges">
> => {
  const stripAudit = ({
    auditAssets: _assets,
    sharedAuditChanges: _shared,
    ...granted
  }: Awaited<ReturnType<typeof applyRewards>>) => granted;
  const hasReward = Object.values(info.rewards).some((value) =>
    typeof value === "number"
      ? value !== 0
      : Array.isArray(value)
        ? value.length > 0
        : value === true ||
          (typeof value === "string" && value !== "NONE" && value !== "None"),
  );
  // Progress-only checks have no benefit to publish and keep the ordinary parallel path.
  if (!hasReward) return stripAudit(await applyRewards(info));
  if (
    info.user.role === "USER" &&
    !info.user.staffAccount &&
    !info.user.staffAuditTracked
  ) {
    const user = {
      ...info.user,
      ...(info.questUser && info.rewards.reward_gathering_items
        ? { questData: structuredClone(info.user.questData) }
        : {}),
    };
    const rewards = { ...info.rewards };
    try {
      const granted = await applyRewards({
        ...info,
        user,
        rewards,
        ordinaryOnly: true,
      });
      Object.assign(info.rewards, rewards);
      info.user.questData = user.questData;
      return stripAudit(granted);
    } catch (error) {
      if (error !== rewardAuditRequired) throw error;
      const [current] = await findRewardAuditState(
        info.client,
        info.user.userId,
        info.inTransaction,
      );
      if (
        !current ||
        (current.role === "USER" && !current.staffAccount && !current.staffAuditTracked)
      )
        throw new Error("Reward account changed before delivery");
      const auditedUser = {
        ...info.user,
        role: current.role,
        staffAccount: current.staffAccount,
        staffAuditTracked: current.staffAuditTracked,
      };
      const granted = await updateRewards({ ...info, user: auditedUser });
      info.user.questData = auditedUser.questData;
      return granted;
    }
  }
  const input = {
    actorId: info.user.userId,
    targetId: info.user.userId,
    // Callers have already consumed the claim; a later ban does not cancel an owed payout.
    allowBannedActor: true,
    kind: "REWARD_GRANT" as const,
    sourceId: info.auditSourceId,
    reason: info.reason,
    changes: [],
  };
  const rewards = info.rewards;
  const hasOwnedGrants =
    rewards.reward_items.length > 0 ||
    rewards.reward_jutsus.length > 0 ||
    rewards.reward_bloodlines.length > 0 ||
    rewards.reward_sage_modes.length > 0 ||
    rewards.reward_badges.length > 0 ||
    rewards.reward_titles.length > 0 ||
    rewards.reward_hunter_items ||
    rewards.reward_gathering_items;
  // These branches have variable INSERT/DELETEs or independent group/account writes.
  const hasSeparateWrites =
    rewards.reward_reputation > 0 ||
    rewards.reward_rank !== "NONE" ||
    !!(info.user.recruiterId && rewards.reward_prestige > 0) ||
    !!(
      info.user.villageId &&
      (rewards.reward_tokens > 0 ||
        rewards.reward_war_damage > 0 ||
        rewards.reward_war_healing > 0)
    ) ||
    !!(info.user.clanId && rewards.reward_clanpoints > 0) ||
    !!(info.user.anbuId && rewards.reward_anbupoints > 0);
  const onlyAccountScalars = !hasOwnedGrants && !hasSeparateWrites;
  if (onlyAccountScalars && !info.inTransaction) {
    const id = await prepareStaffAudit(info.client, input);
    if (!id) throw new Error("Staff reward account changed before delivery");
    return stripAudit(await applyRewards({ ...info, scalarAuditId: id }));
  }
  // Loading wars can settle their independent rewards and open strategic transactions.
  // Finish that work on the autocommit client before opening the reward receipt transaction;
  // its retry reuses these definitions while guarded writes still check live war state.
  const preparedWars =
    !info.inTransaction &&
    info.user.villageId &&
    (rewards.reward_war_damage > 0 || rewards.reward_war_healing > 0)
      ? await fetchActiveWars(info.client, info.user.villageId, info.user.userId)
      : undefined;
  const deliver = async (client: DrizzleClient, id: string) => {
    const [before] = await findRewardAuditState(client, info.user.userId, true);
    if (!before) throw new Error("Staff reward account disappeared");
    // A deadlock retry must not boost the caller's payout or advance its trackers twice.
    const user = { ...structuredClone(info.user), sageModeId: before.sageModeId };
    const rewards = structuredClone(info.rewards);
    const result = await applyRewards({
      ...info,
      user,
      rewards,
      client,
      inTransaction: true,
      preparedWars,
      suppressDiscordSync: !info.inTransaction,
    });
    const [after] = await findRewardAuditState(client, info.user.userId);
    if (!after) throw new Error("Staff reward account disappeared");
    requireStaffAuditWrite(
      (
        await setRewardAuditFacts(
          client,
          id,
          [
            ...buildStaffRewardAuditChanges(before, after),
            ...result.sharedAuditChanges,
          ],
          result.auditAssets.slice(0, STAFF_AUDIT_MAX_ASSETS),
        )
      ).rowsAffected,
      1,
    );
    // Valid reward bundles can exceed one receipt's asset bound; keep every copy in
    // correlated chunks without changing the existing delivery transaction.
    for (
      let offset = STAFF_AUDIT_MAX_ASSETS;
      offset < result.auditAssets.length;
      offset += STAFF_AUDIT_MAX_ASSETS
    ) {
      const chunk = await prepareStaffAudit(client, {
        ...input,
        correlationId: id,
        changes: [],
        assets: result.auditAssets.slice(offset, offset + STAFF_AUDIT_MAX_ASSETS),
      });
      if (!chunk) throw new Error("Staff reward account changed before delivery");
      requireStaffAuditWrite((await completeStaffAudit(client, chunk)).rowsAffected, 1);
    }
    return { granted: stripAudit(result), rewards, questData: user.questData };
  };
  const confirm = (delivered: Awaited<ReturnType<typeof deliver>>) => {
    Object.assign(info.rewards, delivered.rewards);
    info.user.questData = delivered.questData;
    if (
      !info.inTransaction &&
      (delivered.rewards.reward_rank !== "NONE" ||
        delivered.rewards.reward_village_membership !== "NONE")
    )
      scheduleDiscordSync(info.client, info.user.userId);
    return delivered.granted;
  };
  if (info.inTransaction) {
    const id = await prepareStaffAudit(info.client, input);
    if (!id) throw new Error("Staff reward account changed before delivery");
    const granted = await deliver(info.client, id);
    requireStaffAuditWrite((await completeStaffAudit(info.client, id)).rowsAffected, 1);
    return confirm(granted);
  }
  const committed = await runStaffAuditTransaction(info.client, input, deliver);
  if (!committed.committed)
    throw new Error("Staff reward account changed before delivery");
  return confirm(committed.value);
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
