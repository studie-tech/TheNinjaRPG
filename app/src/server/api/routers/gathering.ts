import { and, eq, isNull, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { getFieldAttemptUpdate } from "@/deltas/gathering";
import { canProjectQuestProgression, getQuestSettlementChanges } from "@/deltas/quests";
import { type Quest, questHistory, userData } from "@/drizzle/schema";
import { getActivityBonuses } from "@/libs/activityBonuses";
import {
  fieldObjective,
  type ResourceSite,
  resourcePockets,
  resourceProfile,
} from "@/libs/fieldResources";
import { getGatheringItemDrops, getGatheringRank } from "@/libs/gathering";
import { filterQuestTrackersForDbPersist, getNewTrackers } from "@/libs/quest";
import { isAvailableUserQuests } from "@/libs/quest/availability";
import {
  isQuestRankAllowed,
  questTypeConcurrentBlockMessage,
  questUiAccessBlockMessage,
} from "@/libs/quest/missionHall";
import { getReward } from "@/libs/quest/rewards";
import { ISOLATED_PYRAMID_MESSAGE } from "@/libs/questRun";
import type { RewardItemRoll } from "@/libs/rewards";
import {
  fieldWorkConditions,
  findResourceViewer,
  insertFieldAttempt,
  listResourceDefinitions,
  reopenFieldAttempt,
} from "@/queries/fieldResources";
import { fetchUser } from "@/queries/profile";
import {
  executeResultForCommitQuestObjectiveRewards,
  fetchQuestDiscoveryCandidates,
  fetchUserQuestByQuestId,
  selectMaterialsForUpdateRewards,
} from "@/queries/quests";
import { findVillageBySector } from "@/queries/village";
import { fetchUpdatedUser } from "@/routers/profile";
import {
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  serverError,
} from "@/server/api/trpc";
import {
  actionReadinessResponse,
  prepareActionReadiness,
} from "@/server/utils/actionReadiness";
import { claimUserSnapshot } from "@/server/utils/concurrency";
import {
  canPinResourceInSector,
  nextFieldAttempt,
  resourceSectors,
  visibleResourceDefinitions,
} from "@/server/utils/fieldResources";
import { isMysqlDuplicateKeyError, retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { updateRewards } from "@/server/utils/questRewards";
import { fetchPublishedMapRevision } from "@/server/utils/sectorMap";
import { canChangeContent } from "@/utils/permissions";
import { getNextUserSnapshotAt, reduceActivitySeconds } from "@/utils/time";
import type { BaseServerResponse } from "@/validators/base";
import { QuestTracker, type QuestTrackerType } from "@/validators/objectives";
import { sectorIdSchema, sectorMapCoordinateSchema } from "@/validators/travel";

type FieldWorkResult =
  | (ReturnType<typeof errorResponse> & ReturnType<typeof getQuestSettlementChanges>)
  | (BaseServerResponse &
      Partial<ReturnType<typeof getFieldAttemptUpdate>> & {
        success: true;
        itemsChanged?: boolean;
        timer?: NonNullable<QuestTrackerType["fieldWork"]>["timer"];
        bonusUnits?: number;
        experience?: number;
        money?: number;
        prestige?: number;
        promotedTo?: ReturnType<typeof getGatheringRank>;
        reopenedPrerequisite?: boolean;
        resumedTimerOnly?: boolean;
      });

const changed = "This resource has changed. Check the map and try again.";

export const gatheringRouter = createTRPCRouter({
  pinOptions: protectedProcedure
    .input(z.object({ sector: sectorIdSchema }))
    .query(async ({ ctx, input }) => {
      const editor = await fetchUser(ctx.drizzle, ctx.userId);
      if (editor.isBanned || !canChangeContent(editor.role))
        throw serverError("FORBIDDEN", "Not allowed");
      const [quests, village] = await Promise.all([
        listResourceDefinitions(ctx.drizzle),
        findVillageBySector(ctx.drizzle, input.sector),
      ]);
      return quests
        .filter((quest) => canPinResourceInSector(quest, input.sector, village?.id))
        .map(({ id, name }) => ({ id, name }));
    }),
  sources: protectedProcedure
    .input(z.object({ sector: sectorIdSchema }))
    .query(async ({ ctx, input }) => {
      const [user, catalog, world] = await Promise.all([
        findResourceViewer(ctx.drizzle, ctx.userId),
        fetchQuestDiscoveryCandidates(ctx.drizzle, ctx.userId, {
          questTypes: ["gathering"],
        }),
        fetchPublishedMapRevision(ctx.drizzle, input.sector),
      ]);
      if (!world || user?.occupation !== "GATHERING" || user.sector !== input.sector)
        return [];
      const quests = visibleResourceDefinitions(catalog, user);
      // Reserve ground for the full catalog only once a personal site needs it.
      let pockets: ReturnType<typeof resourcePockets> | undefined;
      const getPockets = () => {
        pockets ??= resourcePockets(world.map, quests);
        return pockets;
      };
      return quests.flatMap((quest) => {
        const current = user.questData?.find((t) => t.id === quest.id);
        const work = current?.fieldWork;
        const active = user.userQuests.find((row) => row.questId === quest.id);
        if (
          user.petTask?.questId === quest.id ||
          (active &&
            (!work ||
              work.historyId !== active.id ||
              work.startedAt !== active.startedAt.getTime())) ||
          !isQuestRankAllowed(quest, user) ||
          !isAvailableUserQuests(quest, user).check
        )
          return [];
        const site = resolveSite(
          quest,
          user,
          quest.previousCompletes ?? 0,
          world,
          getPockets,
        );
        if (!site) return [];
        return [
          {
            ...site,
            timer:
              active &&
              current &&
              matchesFieldSite(current, quest.content.objectives[0]?.id, site)
                ? work?.timer
                : undefined,
          },
        ];
      });
    }),

  /** Both phases are deliberate actions on the same personal source. A timeout alone pays nothing. */
  work: protectedProcedure
    .input(
      z.object({
        questId: z.string().min(1).max(191),
        sector: sectorIdSchema,
        // Authored maps vary in size. The published site and player's tile must both match.
        x: sectorMapCoordinateSchema,
        y: sectorMapCoordinateSchema,
        generation: z.int().nonnegative(),
        revision: z.int(),
        mapId: z.string().min(1).max(191),
        action: z.enum(["start", "finish", "cancel"]),
        timerId: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<FieldWorkResult> => {
      const { userId, drizzle: client } = ctx;
      const [snapshot, catalog, history, world, candidates] = await Promise.all([
        fetchUpdatedUser({
          client,
          userId,
          hideInformation: false,
          rejectIsolatedPyramid: true,
        }),
        fetchQuestDiscoveryCandidates(client, userId, { questTypes: ["gathering"] }),
        fetchUserQuestByQuestId(client, userId, input.questId),
        fetchPublishedMapRevision(client, input.sector),
        input.action === "finish"
          ? selectMaterialsForUpdateRewards(client, "canBeGathered")
          : [],
      ]);
      const { user: initial, settings, isPyramidIsolated } = snapshot;
      if (isPyramidIsolated) return errorResponse(ISOLATED_PYRAMID_MESSAGE);
      const settlement = getQuestSettlementChanges(snapshot);
      const reject = (message: string) => ({
        ...errorResponse(message),
        ...settlement,
      });
      if (!initial || initial.isAi || initial.isBanned || initial.battleId)
        return reject("Wake up and finish combat before gathering.");
      const readiness = prepareActionReadiness(initial, settings);
      if (readiness.error) return reject(readiness.error);
      const user = readiness.user;
      const quests = visibleResourceDefinitions(catalog, user);
      const quest = quests.find((q) => q.id === input.questId);
      if (
        !quest ||
        !world ||
        world.id !== input.mapId ||
        quest.updatedAt.getTime() !== input.revision ||
        (history?.previousCompletes ?? 0) !== input.generation ||
        history?.pendingRewardChoice ||
        user.petTask?.questId === quest.id ||
        user.questParty?.questId === quest.id
      )
        return reject(changed);
      const objective = fieldObjective(quest);
      const site = resolveSite(quest, user, input.generation, world, () =>
        resourcePockets(world.map, quests),
      );
      if (!site || !objective || site.x !== input.x || site.y !== input.y)
        return reject(changed);
      if (
        user.sector !== site.sector ||
        user.longitude !== site.x ||
        user.latitude !== site.y
      )
        return reject("Move to the resource before gathering.");
      const access = questUiAccessBlockMessage(quest, user, null);
      if (access) return reject(access);
      if (!isQuestRankAllowed(quest, user))
        return reject("Your rank cannot gather this resource.");
      const allowed = isAvailableUserQuests({ ...history, ...quest }, user);
      if (!allowed.check) return reject(allowed.message);
      const active =
        history && !history.endAt && !history.completed ? history : undefined;
      const current = user.questData?.find((t) => t.id === quest.id);
      const field = current?.fieldWork;
      const goal = current?.goals[0];
      if (
        active &&
        (!field ||
          field.historyId !== active.id ||
          field.startedAt !== active.startedAt.getTime() ||
          !user.userQuests.some(
            (q) => q.id === active.id && q.startedAt?.getTime() === field.startedAt,
          ) ||
          goal?.done ||
          goal?.collected)
      )
        return reject("Finish your existing contract in the Logbook.");
      const sameSite =
        active && current && matchesFieldSite(current, objective.id, site);
      const now = getNextUserSnapshotAt(user.updatedAt);
      const guards = fieldWorkConditions(user, site);
      const receipt =
        active &&
        and(
          eq(questHistory.userId, userId),
          eq(questHistory.id, active.id),
          eq(questHistory.questId, quest.id),
          eq(questHistory.startedAt, active.startedAt),
          isNull(questHistory.endAt),
          eq(questHistory.completed, 0),
          isNull(questHistory.pendingRewardChoice),
          eq(questHistory.previousCompletes, site.generation),
        );
      const trackerGuard =
        active &&
        field &&
        sql`JSON_CONTAINS(${userData.questData},CAST(${JSON.stringify({ id: quest.id, fieldWork: field })} AS JSON))`;
      const hold = async (tracker: NonNullable<typeof current>) => {
        const historyId = tracker.fieldWork?.historyId;
        if (!historyId) return;
        const attempt =
          active ?? nextFieldAttempt(userId, site, historyId, now, history);
        const confirm = (updatedAt: Date) =>
          canProjectQuestProgression(snapshot, user)
            ? getFieldAttemptUpdate(
                user,
                snapshot.publishedAchievementIds,
                { ...attempt, quest },
                tracker,
                updatedAt,
              )
            : {};
        const trackers = filterQuestTrackersForDbPersist(
          [...(user.questData ?? []).filter((t) => t.id !== quest.id), tracker],
          user,
        );
        if (receipt) {
          const claim = await claimUserSnapshot({
            client,
            userId,
            updatedAt: user.updatedAt,
            readiness,
            where: [
              ...guards,
              trackerGuard,
              sql`EXISTS(SELECT 1 FROM ${questHistory} WHERE ${receipt})`,
            ],
            set: { questData: trackers },
          });
          return claim.success ? confirm(claim.claimedAt) : undefined;
        }
        if (history) {
          const result = await retryOnDeadlock(() =>
            reopenFieldAttempt(client, user, site, history, trackers, now, readiness),
          );
          return result.rowsAffected ? confirm(now) : undefined;
        }
        // A first collection needs an INSERT alongside the guarded account update.
        // Publishing either alone would leave an unmarked passive quest or an unusable timer.
        const claimedAt = await retryOnDeadlock(() =>
          client.transaction(async (tx) => {
            const claim = await claimUserSnapshot({
              client: tx,
              userId,
              updatedAt: user.updatedAt,
              readiness,
              where: guards,
              set: { questData: trackers },
            });
            if (!claim.success) return;
            await insertFieldAttempt(tx, attempt);
            return claim.claimedAt;
          }),
        ).catch((error: unknown) => {
          if (isMysqlDuplicateKeyError(error)) return;
          throw error;
        });
        return claimedAt ? confirm(claimedAt) : undefined;
      };
      if (input.action === "start") {
        if (!active) {
          const block = questTypeConcurrentBlockMessage(quest, user);
          if (block) return reject(block);
        }
        if (
          user.questData?.some(
            (t) => t.fieldWork?.timer && (t.id !== quest.id || sameSite),
          )
        )
          return reject("You are already gathering.");
        const bonuses = getActivityBonuses(user);
        const duration = reduceActivitySeconds(
          site.seconds,
          bonuses.gatheringReductionPercent,
        );
        const timer = {
          id: nanoid(),
          start: now.getTime(),
          deadline: now.getTime() + duration * 1000,
          bonus: bonuses.gatheringBonusQuantity,
        };
        const startedAt = active?.startedAt ?? now;
        const tracker = QuestTracker.parse({
          id: quest.id,
          startAt: startedAt.toISOString(),
          fieldWork: {
            historyId: history?.id ?? nanoid(),
            startedAt: startedAt.getTime(),
            mapId: site.mapId,
            revision: site.revision,
            timer,
          },
          goals: [
            {
              id: objective.id,
              sector: site.sector,
              longitude: site.x,
              latitude: site.y,
              locationChecked: true,
            },
          ],
        });
        const projection = await hold(tracker);
        if (!projection) return reject(changed);
        return actionReadinessResponse(
          {
            success: true as const,
            message: "Work started",
            // An open receipt needs no history write. Hydration or waking can still settle training.
            resumedTimerOnly:
              !!active && !snapshot.requiresUserRefresh && !readiness.userRecovery,
            // Reopening clears completion for dependent deposits, including in other sectors.
            reopenedPrerequisite:
              history?.completed === 1 &&
              catalog.some(
                (q) => q.prerequisiteQuestId === quest.id && fieldObjective(q),
              ),
            timer,
            itemsChanged: settlement.itemsChanged,
            ...projection,
          },
          readiness,
          client,
        );
      }
      const timer = field?.timer;
      if (
        !sameSite ||
        !timer ||
        timer.id !== input.timerId ||
        !current ||
        !active ||
        !receipt ||
        !goal
      )
        return reject(changed);
      if (input.action === "cancel") {
        const stopped = { ...current, fieldWork: { ...field, timer: undefined } };
        const projection = await hold(stopped);
        if (!projection) return reject(changed);
        return actionReadinessResponse(
          {
            success: true as const,
            message: "Work stopped",
            itemsChanged: settlement.itemsChanged,
            ...projection,
          },
          readiness,
          client,
        );
      }
      if (Date.now() < timer.deadline) return reject("Keep working a little longer.");
      // The pickup and configured rewards share one receipt. No generic arrival evaluation
      // or other claim can see a done, unpaid physical goal.
      goal.done = true;
      const { rewards, resolved, trackers, rewardChoice, itemRolls } = getReward(
        user,
        quest.id,
        undefined,
        snapshot.settings,
      );
      if (
        !resolved ||
        rewardChoice ||
        rewards.reward_rank !== "NONE" ||
        rewards.reward_village_membership !== "NONE"
      )
        return reject(changed);
      rewards.reward_items.push(...objective.collectItemIds);
      if (objective.collectItemIds.length) {
        itemRolls.push({
          entry: { ids: objective.collectItemIds, number: 100, quantity: 1 },
          kind: "REWARD",
          roll: null,
        });
      }
      const preparedGatheringRolls: RewardItemRoll[] = [];
      const drops = rewards.reward_gathering_items
        ? getGatheringItemDrops(
            user.gatheringExperience,
            candidates,
            rewards.reward_gathering_items_ids,
            timer.bonus,
            preparedGatheringRolls,
          )
        : [];
      const progress = drops.length
        ? getNewTrackers({ ...user, questData: trackers }, [
            { task: "herbs_gathered", increment: drops.length },
          ]).trackers
        : trackers;
      const remaining = filterQuestTrackersForDbPersist(
        progress.filter((t) => t.id !== quest.id),
        user,
      );
      // New stacks and recruiter receipts require INSERTs alongside the guarded closure.
      // Keep the random outcomes outside the transaction so a deadlock never rerolls them.
      const paid = await retryOnDeadlock(() =>
        client.transaction(async (tx) => {
          const claimed = await executeResultForCommitQuestObjectiveRewards(
            tx,
            now,
            { questData: remaining },
            undefined,
            null,
            undefined,
            undefined,
            userId,
            user,
            active,
            receipt,
            [...guards, trackerGuard],
            readiness,
          );
          if (!claimed.rowsAffected) return;
          const granted = await updateRewards({
            client: tx,
            user,
            rewards,
            reason: "QUEST",
            inTransaction: true,
            pvpBoostApplied: true,
            questId: quest.id,
            itemRolls,
            preparedGatheringRolls,
            preparedGatheringDrops: drops,
          });
          if (
            granted.items.reduce((total, row) => total + row.quantity, 0) !==
            rewards.reward_items.length + drops.length
          )
            throw new Error("Missing gathering material");
          return granted.items;
        }),
      );
      if (!paid) return reject(changed);
      const quantities = new Map<string, number>();
      for (const row of paid)
        quantities.set(row.name, (quantities.get(row.name) ?? 0) + row.quantity);
      // The collection guard binds the starting XP to this exact paid harvest.
      const rank = getGatheringRank(
        user.gatheringExperience + rewards.reward_gathering_experience,
      );
      // The collection toast groups the item list with its bonus before adding notices.
      return {
        ...actionReadinessResponse({}, readiness, client),
        success: true as const,
        message: [...quantities].map(([name, n]) => `${n} × ${name}`).join(", "),
        bonusUnits: drops.length,
        experience: rewards.reward_gathering_experience,
        promotedTo:
          rank !== getGatheringRank(user.gatheringExperience) ? rank : undefined,
        money: rewards.reward_money,
        prestige: rewards.reward_prestige,
      };
    }),
});

type Published = NonNullable<Awaited<ReturnType<typeof fetchPublishedMapRevision>>>;

const resolveSite = (
  quest: Quest,
  user: { userId: string; sector: number; village?: { sector: number } | null },
  generation: number,
  world: Published,
  getPockets: () => ReturnType<typeof resourcePockets>,
): ResourceSite | undefined => {
  const objective = fieldObjective(quest);
  const appearance = resourceProfile(quest);
  if (!objective || !appearance) return;
  const sector = world.map.sector;
  if (!resourceSectors(quest, user, generation).includes(sector)) return;
  const cells = getPockets().get(quest.id);
  if (!cells?.length) return;
  const cell = cells[generation % cells.length];
  if (!cell) return;
  return {
    ...cell,
    sector,
    questId: quest.id,
    mapId: world.id,
    generation,
    revision: quest.updatedAt.getTime(),
    seconds: objective.collect_time_minutes * 60,
    appearance,
  };
};

/** A different species can take a tile when staff repopulate a sector without changing this quest. */
const matchesFieldSite = (
  tracker: QuestTrackerType,
  objectiveId: string | undefined,
  site: ResourceSite,
) => {
  const goal = tracker.goals[0];
  return (
    tracker.fieldWork?.mapId === site.mapId &&
    tracker.fieldWork.revision === site.revision &&
    !!goal &&
    goal.id === objectiveId &&
    goal.sector === site.sector &&
    goal.longitude === site.x &&
    goal.latitude === site.y
  );
};
