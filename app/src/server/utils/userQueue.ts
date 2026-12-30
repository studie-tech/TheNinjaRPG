import * as Sentry from "@sentry/nextjs";
import { sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  JUTSU_LEVEL_CAP,
  QUEUE_WAITING_SLOTS,
  type QueueKind,
  type TimedQueueKind,
  TimedQueueKinds,
} from "@/drizzle/constants";
import {
  type GameSetting,
  type Item,
  item,
  type Jutsu,
  type Quest,
  type UserData,
  type UserQueue,
  userData,
  type userItem,
  userQueue,
} from "@/drizzle/schema";
import { canUseRecipe, getCraftingExperienceGain } from "@/libs/crafting";
import {
  countInventoryBucketSlots,
  getEffectiveStackSize,
  getInventoryBucket,
  getInventoryBucketCapacity,
  type InventorySlotRow,
  splitIntoStacks,
} from "@/libs/item";
import { checkJutsuBloodline, checkJutsuVillage } from "@/libs/jutsuRequirements";
import { getPvpBoost } from "@/libs/pvpExperience";
import {
  filterQuestTrackersForDbPersist,
  getCraftTrackerTasks,
  getJutsuLearnedTrackerTasks,
  getNewTrackers,
  hasOpenTask,
} from "@/libs/quest";
import { mockAchievementHistoryEntries } from "@/libs/quest/projection";
import type { AwayTraining } from "@/libs/queue";
import {
  getNextQueueSchedule,
  getQueuedJobStart,
  isOrderedSubsequence,
  latestDate,
  rescheduleQueue,
} from "@/libs/queue";
import { getTerritoryWarBoost } from "@/libs/territoryWar";
import {
  calcJutsuTrainCost,
  calcJutsuTrainTime,
  masteryTrainingFields,
} from "@/libs/train";
import { nextSnapshotSql } from "@/queries/concurrency";
import { insertUserItems } from "@/queries/item";
import { learnedRecipes } from "@/queries/occupation";
import { debitUserMoney, incrementUserMoney } from "@/queries/profile";
import { fetchStudents } from "@/queries/sensei";
import {
  deleteDeadQueueRows,
  deleteUserQueueForClaimQueueRow,
  findUserDataForFetchQuestUser,
  insertUserCookingJobForStartQueuedCraft,
  insertUserItemForReturnMaterials,
  insertUserJutsuForStartQueuedJutsu,
  insertUserQueueRows,
  listUserQueueForFetchCraftingQueue,
  listUserQueueForFetchJutsuTrainingQueue,
  selectUserItemForSettleCrafts,
  selectUserItemForSettleWaitingJobs,
  selectUserJutsuForSettleJutsus,
  selectUserJutsuForSettleWaitingJobs,
  selectUserQueueForAppendQueueEntries,
  selectUserQueueForFetchQueuedJutsuIds,
  updateUserDataForSettleWaitingJobs,
  updateUserDataForUpdateQueueOwner,
  updateUserDataForUpdateQueueOwner2,
  updateUserItemForMerge,
  updateUserJutsuForStartQueuedJutsu,
  updateUserQueueForRescheduleWaiting,
} from "@/queries/train";
import type { UserWithRelations } from "@/routers/profile";
import type { DrizzleClient, DrizzleTransaction } from "@/server/db";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";
import { fetchAchievementCatalogue } from "@/server/utils/caches/achievementCatalogue";
import { fetchPvpExperienceAverage } from "@/server/utils/caches/pvpExperienceAverage";
import { claimUserSnapshot } from "@/server/utils/concurrency";
import { isMysqlDuplicateKeyError, retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { getQueueTotalCapacity } from "@/utils/paypal";
import type {
  CraftingQueueMaterial,
  EnergyTrainingQueueEntry,
  MasteryTrainingQueueEntry,
} from "@/validators/train";

/**
 * Every queue lives in `UserQueue`. Queues are settled lazily, when their owner's data is
 * read. Single-row changes use guarded statements; publishing a replacement or starting
 * a timed job uses a short transaction to commit its rows and owner state together.
 *
 * - JUTSU and CRAFT jobs are timed. A waiting job has already paid (ryo, materials).
 *   When its turn comes, deleting its row claims it, and it is started as a direct start
 *   would be, backdated to the moment its predecessor finished, so the outcome does not
 *   depend on when settlement runs.
 * - MASTERY, ELEMENT and ENERGY entries are settled in memory (`settleQueuedTraining`) and
 *   consumed by advancing the user's queue head in the same write as the gains.
 *
 * `fetchUpdatedUser` and combat setup load the rows with the user in the same query, so
 * users without rows pay no extra query, and timed jobs only cost writes when one is due.
 */

type JobOutcome = { finishesAt: Date } | "dropped" | "conflict";

/** A waiting jutsu level with its JUTSU columns narrowed. */
export type QueuedJutsu = Omit<
  UserQueue,
  "jutsuId" | "reservedRyo" | "durationSeconds" | "startsAt" | "finishesAt"
> & {
  jutsuId: string;
  reservedRyo: number;
  durationSeconds: number;
  startsAt: Date;
  finishesAt: Date;
  jutsu: Jutsu | null;
};

/** A waiting craft with its CRAFT columns narrowed. */
export type QueuedCraft = Omit<
  UserQueue,
  "itemId" | "quantity" | "materials" | "durationSeconds" | "startsAt" | "finishesAt"
> & {
  itemId: string;
  quantity: number;
  materials: CraftingQueueMaterial[];
  durationSeconds: number;
  startsAt: Date;
  finishesAt: Date;
  item: Item | null;
};

/** Columns of a new entry; id, owner and position are filled in on insert. */
export type QueueEntryInsert = Omit<
  typeof userQueue.$inferInsert,
  "id" | "userId" | "kind" | "position"
>;

/** Timed rows keep their timestamps; a row missing them is treated as due now. */
const timed = (row: UserQueue) => {
  const startsAt = row.startsAt ?? row.createdAt;
  const durationSeconds = row.durationSeconds ?? 0;
  return {
    durationSeconds,
    startsAt,
    finishesAt: row.finishesAt ?? new Date(startsAt.getTime() + durationSeconds * 1000),
  };
};

/** Narrow a JUTSU row; one missing its columns finds no jutsu and is refunded. */
export const toQueuedJutsu = (
  row: UserQueue & { jutsu: Jutsu | null },
): QueuedJutsu => ({
  ...row,
  ...timed(row),
  jutsuId: row.jutsuId ?? "",
  reservedRyo: row.reservedRyo ?? 0,
});

/** Narrow a CRAFT row; one missing its columns finds no item and returns its materials. */
export const toQueuedCraft = (row: UserQueue & { item: Item | null }): QueuedCraft => ({
  ...row,
  ...timed(row),
  itemId: row.itemId ?? "",
  quantity: row.quantity ?? 0,
  materials: row.materials ?? [],
});

/** Waiting jutsu levels in queue order. */
export const fetchJutsuTrainingQueue = async (client: DrizzleClient, userId: string) =>
  (await listUserQueueForFetchJutsuTrainingQueue(client, userId)).map(toQueuedJutsu);

/** Waiting crafts in queue order. */
export const fetchCraftingQueue = async (client: DrizzleClient, userId: string) =>
  (await listUserQueueForFetchCraftingQueue(client, userId)).map(toQueuedCraft);

/** Jutsu ids with levels waiting in the user's queue. */
export const fetchQueuedJutsuIds = async (client: DrizzleClient, userId: string) => {
  const rows = await selectUserQueueForFetchQueuedJutsuIds(client, userId);
  return new Set(rows.flatMap((row) => (row.jutsuId ? [row.jutsuId] : [])));
};

/** Whether another job may be added behind the active one. */
export const hasQueueRoom = (
  user: Parameters<typeof getQueueTotalCapacity>[0],
  waiting: number,
) => 1 + waiting < getQueueTotalCapacity(user);

/** Most levels of one jutsu a single request can buy: the active slot plus every waiting one. */
export const MAX_JUTSU_LEVELS_PER_REQUEST =
  1 + Math.max(...Object.values(QUEUE_WAITING_SLOTS));

/** Whether a JUTSU or CRAFT row among `rows` is due to start. */
export const hasDueTimedJob = (
  rows: readonly Pick<UserQueue, "kind" | "startsAt">[],
  now = new Date(),
) =>
  rows.some(
    (row) =>
      (TimedQueueKinds as readonly QueueKind[]).includes(row.kind) &&
      (!row.startsAt || row.startsAt <= now),
  );

/**
 * Append entries to one queue, after its last position, in one statement. The unique
 * (user, kind, position) index makes concurrent appends from the same read collide, so
 * at most one wins. Pass `lastPosition` when the rows were just read to skip reading it.
 */
export const appendQueueEntries = async (
  client: DrizzleClient,
  userId: string,
  kind: TimedQueueKind,
  entries: QueueEntryInsert[],
  lastPosition?: number,
) => {
  if (entries.length === 0) return [];
  let last = lastPosition;
  if (last === undefined) {
    const [row] = await selectUserQueueForAppendQueueEntries(client, userId, kind);
    last = Number(row?.position ?? 0);
  }
  const rows = queueRows(userId, kind, last, entries);
  await insertUserQueueRows(client, rows);
  return rows;
};

/** The last position used by a queue among `rows`, or 0. */
export const lastQueuePosition = (
  rows: readonly Pick<UserQueue, "kind" | "position">[],
  kind: QueueKind,
) =>
  rows.reduce(
    (last, row) => (row.kind === kind ? Math.max(last, row.position) : last),
    0,
  );

/** New queue rows for `entries`, at positions after `after`. */
const queueRows = (
  userId: string,
  kind: QueueKind,
  after: number,
  entries: readonly QueueEntryInsert[],
): UserQueue[] => {
  const createdAt = new Date();
  return entries.map((entry, index) => ({
    jutsuId: null,
    itemId: null,
    stat: null,
    speed: null,
    energy: null,
    reservedRyo: null,
    quantity: null,
    craftBatches: null,
    materials: null,
    durationSeconds: null,
    startsAt: null,
    finishesAt: null,
    createdAt,
    ...entry,
    id: nanoid(),
    userId,
    kind,
    position: after + index + 1,
  }));
};

/**
 * Publish replacement rows and the head together. The snapshot guards the edit, while
 * the transaction prevents readers seeing a new head with missing replacement rows
 * and rolls the head back if insertion fails. Retired rows are removed in the same write.
 */
export const claimAndReplaceTrainingQueue = async ({
  away,
  client,
  user,
  kind,
  entries,
  where = [],
  readiness,
  passiveSettlement,
}: {
  client: DrizzleClient;
  user: Pick<
    UserData,
    | "userId"
    | "updatedAt"
    | "energyQueueHead"
    | "energyQueueTail"
    | "masteryQueueHead"
    | "elementalQueueHead"
  > & { queue: readonly UserQueue[] };
  kind: "MASTERY" | "ELEMENT" | "ENERGY";
  away?: AwayTraining;
  entries: readonly (EnergyTrainingQueueEntry | MasteryTrainingQueueEntry)[];
  where?: Parameters<typeof claimUserSnapshot>[0]["where"];
  readiness?: ActionReadinessWrite;
  passiveSettlement?: ActionReadinessWrite;
}) => {
  const existing = user.queue.filter((row) => row.kind === kind);
  const head = Math.max(
    kind === "ENERGY" ? user.energyQueueHead : user[masteryTrainingFields[kind].head],
    kind === "ENERGY" ? user.energyQueueTail : 0,
    lastQueuePosition(existing, kind),
  );
  const persisted = kind === "ENERGY" && away ? [...entries, away] : entries;
  const heads =
    kind === "ENERGY"
      ? { energyQueueHead: head, energyQueueTail: head + persisted.length }
      : { [masteryTrainingFields[kind].head]: head };
  const rows = queueRows(user.userId, kind, head, persisted);
  return retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const claim = await claimUserSnapshot({
        client: tx,
        userId: user.userId,
        updatedAt: user.updatedAt,
        where,
        readiness,
        passiveSettlement,
        set: heads,
      });
      if (!claim.success) return null;
      if (rows.length) await insertUserQueueRows(tx, rows);
      if (existing.length) await deleteDeadQueueRows(tx, user.userId, kind, head);
      return {
        updatedAt: claim.claimedAt,
        ...heads,
        queue: [...user.queue.filter((row) => row.kind !== kind), ...rows],
      };
    }),
  );
};

/**
 * The one edit path for MASTERY, ELEMENT and ENERGY queues: the client sends the queue it saw
 * (`expected`) and the queue it wants (`entries`). A stale view is rejected. Pure removals
 * (entries kept in order) are always allowed; anything that adds or changes an entry
 * runs the kind's `validate` first.
 */
export const editTrainingQueue = async <
  T extends EnergyTrainingQueueEntry | MasteryTrainingQueueEntry,
>({
  client,
  user,
  kind,
  current,
  away,
  expected,
  entries,
  validate,
  where,
  messages,
  readiness,
  passiveSettlement,
}: {
  client: DrizzleClient;
  user: Parameters<typeof claimAndReplaceTrainingQueue>[0]["user"];
  kind: "MASTERY" | "ELEMENT" | "ENERGY";
  away?: AwayTraining;
  current: readonly T[];
  expected: readonly T[];
  entries: readonly T[];
  /** Checks for adding or changing entries; returns an error message or null */
  validate: () => string | null | Promise<string | null>;
  where?: Parameters<typeof claimUserSnapshot>[0]["where"];
  readiness?: ActionReadinessWrite;
  passiveSettlement?: ActionReadinessWrite;
  messages: { stale: string; conflict: string; saved: string; cleared: string };
}) => {
  if (JSON.stringify(current) !== JSON.stringify(expected)) {
    return { success: false as const, message: messages.stale };
  }
  if (!isOrderedSubsequence(entries, current)) {
    const error = await validate();
    if (error) return { success: false as const, message: error };
  }
  const saved = await claimAndReplaceTrainingQueue({
    away,
    client,
    user,
    kind,
    entries,
    where,
    readiness,
    passiveSettlement,
  });
  if (!saved) return { success: false as const, message: messages.conflict };
  return {
    success: true as const,
    message: entries.length ? messages.saved : messages.cleared,
    saved,
  };
};

/**
 * Price and schedule `count` successive levels of one jutsu, starting at `fromLevel` (the
 * level the first queued entry trains from) and running back to back after
 * `previousFinish`. Each level is priced and timed for the level it will be at.
 */
export const planJutsuLevels = ({
  info,
  user,
  students,
  fromLevel,
  count,
  previousFinish,
  now = new Date(),
}: {
  info: Jutsu;
  user: UserData;
  students: readonly unknown[];
  fromLevel: number;
  count: number;
  previousFinish: Date | null | undefined;
  now?: Date;
}) => {
  const entries: {
    level: number;
    reservedRyo: number;
    durationSeconds: number;
    startsAt: Date;
    finishesAt: Date;
  }[] = [];
  let cursor = previousFinish;
  for (let i = 0; i < count; i++) {
    const level = fromLevel + i;
    const durationSeconds = Math.ceil(calcJutsuTrainTime(info, level, user) / 1000);
    const schedule = getNextQueueSchedule(durationSeconds, cursor, now);
    entries.push({
      level,
      reservedRyo: calcJutsuTrainCost(info, level, user, students),
      durationSeconds,
      ...schedule,
    });
    cursor = schedule.finishesAt;
  }
  return entries;
};

/**
 * Reserve the ryo for planned levels and insert them as waiting rows. The guarded debit
 * fails without enough ryo; the insert fails when a concurrent enqueue took the same
 * positions, and the ryo is then refunded. `user.queue` holds the rows just read.
 * Return generated row identities with the confirmed charge for profile cache projection.
 * A refunded append still reports recovery committed with the debit so the caller can show it.
 */
export const enqueueJutsuLevels = async (
  client: DrizzleClient,
  user: Parameters<typeof getQueueTotalCapacity>[0] & {
    userId: string;
    queue: readonly UserQueue[];
  },
  jutsuId: string,
  entries: ReturnType<typeof planJutsuLevels>,
  readiness?: ActionReadinessWrite & { notice?: string },
): Promise<
  | { success: true; cost: number; queue: UserQueue[] }
  | { success: false; message: string; actionNotice?: string }
> => {
  if (entries.length === 0) return { success: true, cost: 0, queue: [] };
  const waiting = user.queue.filter((row) => row.kind === "JUTSU");
  if (!hasQueueRoom(user, waiting.length + entries.length - 1)) {
    return { success: false, message: "Your jutsu training queue is full" };
  }
  const cost = entries.reduce((sum, entry) => sum + entry.reservedRyo, 0);
  const reserved = await debitUserMoney(client, cost, user, readiness);
  if (reserved.rowsAffected !== 1) {
    return { success: false, message: "You don't have enough money" };
  }
  try {
    const queue = await appendQueueEntries(
      client,
      user.userId,
      "JUTSU",
      entries.map((entry) => ({
        jutsuId,
        reservedRyo: entry.reservedRyo,
        durationSeconds: entry.durationSeconds,
        startsAt: entry.startsAt,
        finishesAt: entry.finishesAt,
      })),
      lastQueuePosition(waiting, "JUTSU"),
    );
    return { success: true, cost, queue };
  } catch (error) {
    await refundRyo(client, user.userId, cost);
    if (isMysqlDuplicateKeyError(error)) {
      return {
        success: false,
        message: "Your jutsu training queue changed. Please try again",
        actionNotice: readiness?.notice,
      };
    }
    throw error;
  }
};

/**
 * Start every waiting jutsu level whose turn has come. The queue, the running training
 * and (when a level may start) the sensei data are read in one parallel round trip;
 * pass `waiting` when the rows were just read to skip reading them again.
 */
export const settleJutsuTrainingQueue = async (
  client: DrizzleClient,
  userId: string,
  now = new Date(),
  preloaded?: QueuedJutsu[],
  achievements?: Quest[],
) => {
  const mayStart = !preloaded || hasDueTimedJob(preloaded, now);
  // The sidebar and queue poll only settle due rows. Fetch their milestones alongside
  // the queue data, reusing the catalogue already loaded by profile and combat.
  const [waiting, owned, students, definitions] = await Promise.all([
    preloaded ?? fetchJutsuTrainingQueue(client, userId),
    selectUserJutsuForSettleJutsus(client, userId),
    mayStart ? fetchStudents(client, userId) : undefined,
    achievements ?? (mayStart ? fetchAchievementCatalogue(client) : undefined),
  ]);
  if (waiting.length === 0) return 0;
  const lastFinish = latestDate(owned.map((row) => row.finishTraining));
  // Stopping training can bring a future row forward despite its scheduled time.
  const catalogue =
    (!lastFinish || lastFinish <= now) && waiting.some(({ jutsu }) => jutsu)
      ? (definitions ?? (await fetchAchievementCatalogue(client)))
      : [];
  const milestones = catalogue.filter((quest) =>
    quest.content.objectives.some((objective) => objective.task === "jutsus_mastered"),
  );
  let sensei = students;
  return settleWaitingJobs({
    client,
    userId,
    kind: "JUTSU",
    waiting,
    now,
    lastFinish,
    createStart: (tx) => async (entry, startsAt) => {
      sensei ??= await fetchStudents(client, userId);
      return startQueuedJutsu(tx, entry, startsAt, sensei, milestones);
    },
  });
};

/** Start every waiting craft whose turn has come. Returns how many started. */
export const settleCraftingQueue = async (
  client: DrizzleClient,
  userId: string,
  now = new Date(),
  preloaded?: QueuedCraft[],
  achievements?: Quest[],
) => {
  const [waiting, crafting, average] = await Promise.all([
    preloaded ?? fetchCraftingQueue(client, userId),
    selectUserItemForSettleCrafts(client, userId),
    // PlanetScale transaction sessions cannot execute concurrent reads.
    fetchPvpExperienceAverage(client),
  ]);
  if (waiting.length === 0) return 0;
  const lastFinish = latestDate(crafting.map((row) => row.craftingFinishedAt));
  // Profile and battle reads already have this catalogue. A manual start needs it
  // only for a due craft, before taking the queue lock.
  const catalogue =
    (!lastFinish || lastFinish <= now) && waiting.some(({ item }) => item)
      ? (achievements ?? (await fetchAchievementCatalogue(client)))
      : [];
  const forTask = (task: "cook_meal" | "items_crafted") =>
    catalogue.filter((quest) =>
      quest.content.objectives.some((objective) => objective.task === task),
    );
  const meals = forTask("cook_meal");
  const crafts = forTask("items_crafted");
  return settleWaitingJobs({
    client,
    userId,
    kind: "CRAFT",
    waiting,
    now,
    lastFinish,
    createStart: (tx) => {
      // Read ownership only when a gated craft starts, once per locked settlement attempt.
      let learned: { itemId: string }[] | undefined;
      return async (entry, startsAt) => {
        if (entry.item && !canUseRecipe(entry.item, [])) {
          learned ??= await learnedRecipes(
            tx,
            userId,
            waiting.flatMap(({ item }) =>
              item && !canUseRecipe(item, []) ? [item.id] : [],
            ),
          );
        }
        return startQueuedCraft(
          tx,
          entry,
          startsAt,
          average,
          learned ?? [],
          entry.item?.itemType === "MEAL" ? meals : crafts,
        );
      };
    },
  });
};

/**
 * Start every waiting job of one timed kind whose turn has come and move the rest behind
 * the job now running. Returns how many started. Also run right after an event that ends
 * the active job early (stop, instant finish, cancellation), so the next job starts now
 * rather than in the old slot. Pass the rows when they were just read.
 */
export const settleTimedQueue = (
  client: DrizzleClient,
  userId: string,
  kind: TimedQueueKind,
  now = new Date(),
  preloaded?: QueuedJutsu[] | QueuedCraft[],
  achievements?: Quest[],
) =>
  kind === "JUTSU"
    ? settleJutsuTrainingQueue(
        client,
        userId,
        now,
        preloaded as QueuedJutsu[] | undefined,
        achievements,
      )
    : settleCraftingQueue(
        client,
        userId,
        now,
        preloaded as QueuedCraft[] | undefined,
        achievements,
      );

/**
 * Settle the timed queues of every user whose loaded rows hold a due job. Users run in
 * parallel; the kinds of one user run in sequence (both may write its questData).
 * Returns how many jobs started.
 */
export const settleDueTimedQueues = async (
  client: DrizzleClient,
  users: readonly { userId: string; queue?: readonly UserQueue[] | null }[],
  now = new Date(),
  achievements?: Quest[],
) => {
  const started = await Promise.all(
    users.map(async (user) => {
      let count = 0;
      for (const kind of TimedQueueKinds) {
        const rows = (user.queue ?? []).filter((row) => row.kind === kind);
        if (hasDueTimedJob(rows, now)) {
          count += await settleTimedQueue(
            client,
            user.userId,
            kind,
            now,
            undefined,
            achievements,
          );
        }
      }
      return count;
    }),
  );
  return started.reduce((sum, count) => sum + count, 0);
};

/**
 * Cancel a waiting timed job: deleting its row claims it, so a concurrent cancellation
 * or start cannot also win it; then its ryo (JUTSU) or materials (CRAFT) are returned,
 * and the rest move up. Returns the cancelled row and how many jobs started, or null
 * when it already started.
 */
export const cancelQueuedJob = async (
  client: DrizzleClient,
  userId: string,
  kind: TimedQueueKind,
  queueId: string,
  preloaded?: (QueuedJutsu | QueuedCraft)[],
) => {
  const waiting: (QueuedJutsu | QueuedCraft)[] =
    preloaded ??
    (kind === "JUTSU"
      ? await fetchJutsuTrainingQueue(client, userId)
      : await fetchCraftingQueue(client, userId));
  const entry = waiting.find((row) => row.id === queueId);
  if (!entry) return null;
  if (!(await claimQueueRow(client, entry.id))) return null;
  if (entry.kind === "JUTSU") {
    await refundRyo(client, userId, entry.reservedRyo ?? 0);
  } else {
    await returnCraftMaterials(client, userId, entry.materials ?? []);
  }
  const rest = waiting.filter((row) => row.id !== entry.id);
  const started = rest.length
    ? await settleTimedQueue(
        client,
        userId,
        kind,
        new Date(),
        rest as QueuedJutsu[] | QueuedCraft[],
      )
    : 0;
  return { entry, started, remaining: rest.length };
};

/**
 * Cancel a waiting jutsu level. Returns the refunded ryo and how many queued levels
 * started right after, or null.
 */
export const cancelQueuedJutsuTraining = async (
  client: DrizzleClient,
  userId: string,
  queueId: string,
) => {
  const cancelled = await cancelQueuedJob(client, userId, "JUTSU", queueId);
  return cancelled
    ? { refunded: cancelled.entry.reservedRyo ?? 0, started: cancelled.started }
    : null;
};

/** Cancel a waiting craft and return its materials. */
export const cancelQueuedCraft = async (
  client: DrizzleClient,
  userId: string,
  queueId: string,
  preloaded?: QueuedCraft[],
) => cancelQueuedJob(client, userId, "CRAFT", queueId, preloaded);

/**
 * Walk the waiting jobs in order: start each whose turn has come, then move the rest
 * so they follow the job that is now running.
 */
const settleWaitingJobs = async <
  T extends { id: string; startsAt: Date; finishesAt: Date; durationSeconds: number },
>(props: {
  client: DrizzleClient;
  userId: string;
  kind: TimedQueueKind;
  waiting: T[];
  now: Date;
  lastFinish: Date | null;
  createStart: (
    client: DrizzleTransaction,
  ) => (entry: T, startsAt: Date) => Promise<JobOutcome>;
}) => {
  const { client, userId, kind, waiting, now } = props;
  if (props.lastFinish && props.lastFinish > now) {
    await rescheduleWaiting(client, waiting, props.lastFinish);
    return 0;
  }
  // Different queue rows must not start in parallel. Lock the existing owner row,
  // then read the active deadline: the upfront reads can come from different snapshots.
  // MySQL cannot DELETE a queue receipt, INSERT outputs and UPDATE its owner/job
  // in one statement. A failed reward write must retain the prepaid receipt for retry.
  return retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      await updateUserDataForSettleWaitingJobs(tx, userId);
      const deadlines =
        kind === "JUTSU"
          ? await selectUserJutsuForSettleWaitingJobs(tx, userId)
          : await selectUserItemForSettleWaitingJobs(tx, userId);
      const lastFinish = latestDate(deadlines.map((row) => row.finish));
      const start = props.createStart(tx);
      let chainedFinish: Date | null = null;
      let started = 0;
      for (const [index, entry] of waiting.entries()) {
        const startsAt = getQueuedJobStart({
          scheduledStart: entry.startsAt,
          lastFinish,
          chainedFinish,
          now,
        });
        if (!startsAt) {
          await rescheduleWaiting(
            tx,
            waiting.slice(index),
            chainedFinish ?? lastFinish ?? now,
          );
          break;
        }
        const outcome = await start(entry, startsAt);
        if (outcome === "conflict") break;
        if (outcome === "dropped") {
          chainedFinish = startsAt;
          continue;
        }
        chainedFinish = outcome.finishesAt;
        started++;
      }
      return started;
    }),
  );
};

/** Persist only shifted queue timings in one statement using the computed schedule. */
const rescheduleWaiting = async (
  client: DrizzleClient,
  entries: { id: string; startsAt: Date; finishesAt: Date; durationSeconds: number }[],
  startsAt: Date,
) => {
  const moved = rescheduleQueue(entries, startsAt).filter(
    ({ entry, startsAt: next }) => entry.startsAt.getTime() !== next.getTime(),
  );
  if (moved.length === 0) return;
  // One statement works on a single-session transaction and keeps the round-trip
  // count independent of queue length. Encode dates as the datetime columns do.
  const scheduleCase = (column: "startsAt" | "finishesAt") =>
    sql`CASE ${userQueue.id} ${sql.join(
      moved.map(
        (schedule) =>
          sql`WHEN ${schedule.entry.id} THEN ${sql.param(schedule[column], userQueue[column])}`,
      ),
      sql` `,
    )} END`;
  await updateUserQueueForRescheduleWaiting(client, scheduleCase, moved);
};

/**
 * Start a queued jutsu level as `jutsu.startTraining` would, except the ryo was paid on
 * enqueue. Price and duration use the level reached by then; ryo above the current price
 * is refunded. A level that can no longer be trained is dropped with a full refund.
 */
const startQueuedJutsu = async (
  client: DrizzleTransaction,
  entry: QueuedJutsu,
  startsAt: Date,
  students: Awaited<ReturnType<typeof fetchStudents>>,
  milestones: Quest[],
): Promise<JobOutcome> => {
  if (!(await claimQueueRow(client, entry.id))) return "conflict";
  // Delayed collection must use the bonus at the queue's historical start.
  const user = await fetchQuestUser(client, entry.userId, entry.jutsuId, startsAt);
  const owned = user.jutsus[0];
  const info = entry.jutsu;
  const level = owned?.level ?? 0;
  const trainable =
    !!info &&
    !info.hidden &&
    level < JUTSU_LEVEL_CAP &&
    (!info.parentJutsuId || !!owned) &&
    checkJutsuBloodline(info, user) &&
    checkJutsuVillage(info, user);
  if (!info || !trainable) {
    await refundRyo(client, entry.userId, entry.reservedRyo);
    return "dropped";
  }
  const cost = Math.min(
    entry.reservedRyo,
    calcJutsuTrainCost(info, level, user, students),
  );
  const finishesAt = new Date(
    startsAt.getTime() + calcJutsuTrainTime(info, level, user, startsAt),
  );
  const started = owned
    ? (await updateUserJutsuForStartQueuedJutsu(client, startsAt, finishesAt, owned))
        .rowsAffected === 1
    : await insertUserJutsuForStartQueuedJutsu(
        client,
        entry,
        startsAt,
        finishesAt,
      ).then(
        () => true,
        (error: unknown) => {
          if (isMysqlDuplicateKeyError(error)) return false;
          throw error;
        },
      );
  if (!started) {
    // The jutsu changed concurrently: put the job back for the next settlement.
    await restoreQueueRow(client, entry);
    return "conflict";
  }
  await updateQueueOwner(client, user, {
    refund: entry.reservedRyo - cost,
    trackers: owned ? undefined : getJutsuLearnedTrackerTasks(info),
    milestones: owned ? undefined : milestones,
  });
  return { finishesAt };
};

/**
 * Start a queued craft as `occupation.craftItem` would: the output appears locked until
 * the craft finishes, and crafting experience and quest progress are granted now. The
 * materials were taken on enqueue; a craft that is no longer possible returns them.
 */
const startQueuedCraft = async (
  client: DrizzleTransaction,
  entry: QueuedCraft,
  startsAt: Date,
  average: GameSetting,
  learned: readonly { itemId: string }[],
  milestones: Quest[],
): Promise<JobOutcome> => {
  if (!(await claimQueueRow(client, entry.id))) return "conflict";
  if (
    !entry.item ||
    entry.item.hidden ||
    !entry.item.canBeCrafted ||
    !canUseRecipe(entry.item, learned)
  ) {
    await returnCraftMaterials(client, entry.userId, entry.materials, true);
    return "dropped";
  }
  // Waiting durations are unboosted; eligibility is fixed when this job actually starts.
  const user = await fetchQuestUser(client, entry.userId, undefined, startsAt);
  const territoryBoost = getTerritoryWarBoost(user, startsAt);
  const finishesAt = new Date(
    startsAt.getTime() +
      Math.max(1, Math.round(entry.durationSeconds * (1 - territoryBoost))) * 1000,
  );
  const outputs: (typeof userItem.$inferInsert)[] = splitIntoStacks(
    entry.quantity,
    getEffectiveStackSize(entry.item),
  ).map((quantity) => ({
    id: nanoid(),
    userId: entry.userId,
    itemId: entry.itemId,
    quantity,
    craftingFinishedAt: finishesAt,
    // The output reaches the backpack when the craft finishes.
    receivedAt: finishesAt,
  }));
  // Cooking output must still fit the carried cooking bucket when the craft starts.
  if (getInventoryBucket(entry.item) === "cooking") {
    // The profile read loads each item's slot fields; `fetchQuestUser` types items loosely.
    const items = user.items as unknown as InventorySlotRow[];
    const carried = countInventoryBucketSlots(
      items.filter((row) => row.quantity > 0),
      "cooking",
    );
    if (carried + outputs.length > getInventoryBucketCapacity("cooking", user)) {
      await returnCraftMaterials(client, entry.userId, entry.materials, true);
      return "dropped";
    }
  }
  // Rollback retains the queue receipt and its reserved materials on insert failure.
  await insertUserItems(client, outputs);
  if (entry.item.itemType === "MEAL") {
    await updateQueueOwner(client, user, {
      trackers: [{ task: "cook_meal", increment: 1 }],
      milestones,
    });
    await insertUserCookingJobForStartQueuedCraft(
      client,
      {
        userId: entry.userId,
        item: { cookingExperience: entry.item.cookingExperience },
        quantity: entry.quantity,
      },
      territoryBoost,
      finishesAt,
    );
    return { finishesAt };
  }
  const expGain = getCraftingExperienceGain(
    (entry.item.craftingExperience ?? 0) * (entry.craftBatches ?? entry.quantity),
    user,
    territoryBoost,
    getPvpBoost(user, [average]).totalPercent,
  );
  await updateQueueOwner(client, user, {
    craftingExperience: expGain,
    trackers: getCraftTrackerTasks(expGain, entry.quantity, entry.itemId),
    milestones,
  });
  return { finishesAt };
};

/** Deleting the row is the claim: only one settlement or cancellation can win it. */
const claimQueueRow = async (client: DrizzleClient, id: string) => {
  const result = await deleteUserQueueForClaimQueueRow(client, id);
  return result.rowsAffected === 1;
};

/**
 * Put a claimed job back unchanged. When its position was taken meanwhile, the job is
 * cancelled instead and its ryo or materials are returned.
 */
const restoreQueueRow = async (
  client: DrizzleTransaction,
  entry: QueuedJutsu | QueuedCraft,
) => {
  const { jutsu: _jutsu, item: _item, ...row } = entry as QueuedJutsu & QueuedCraft;
  try {
    await insertUserQueueRows(client, [row]);
  } catch (error) {
    if (!isMysqlDuplicateKeyError(error)) throw error;
    if (entry.kind === "JUTSU")
      await refundRyo(client, entry.userId, row.reservedRyo ?? 0);
    else await returnCraftMaterials(client, entry.userId, row.materials ?? [], true);
  }
};

const QUEST_WRITE_ATTEMPTS = 3;

/**
 * One write for what a started job changes on its owner: refund, crafting experience
 * and quest progress. Amounts are added in SQL. Quest progress is written under the
 * owner's snapshot (`updatedAt`), recomputed from a fresh read when another request
 * changed the owner first; after a few lost races the amounts are written without it.
 */
const updateQueueOwner = async (
  client: DrizzleClient,
  owner: Awaited<ReturnType<typeof fetchQuestUser>>,
  changes: {
    refund?: number;
    craftingExperience?: number;
    trackers?: Parameters<typeof getNewTrackers>[1];
    milestones?: Quest[];
  },
) => {
  const { refund = 0, craftingExperience = 0, trackers } = changes;
  const amounts = {
    ...(refund > 0 ? { money: sql`${userData.money} + ${refund}` } : {}),
    ...(craftingExperience > 0
      ? {
          craftingExperience: sql`${userData.craftingExperience} + ${craftingExperience}`,
        }
      : {}),
  };
  const nextSnapshot = nextSnapshotSql(userData.updatedAt);
  let user = owner;
  for (let attempt = 0; trackers && attempt < QUEST_WRITE_ATTEMPTS; attempt++) {
    // A queued job reads real history only. Reattach unclaimed milestones on
    // every retry so a concurrent claim takes precedence over a placeholder.
    if (changes.milestones?.length) {
      user.userQuests.push(...mockAchievementHistoryEntries(changes.milestones, user));
    }
    // A meal awards XP on completion. Its only possible start-time write is
    // quest progress, including a first credit for an unstarted achievement.
    if (
      trackers.length === 1 &&
      trackers[0]?.task === "cook_meal" &&
      !hasOpenTask(user, "cook_meal")
    )
      return;
    const questData = filterQuestTrackersForDbPersist(
      getNewTrackers(user, trackers).trackers,
      user,
      true,
    );
    const written = await updateUserDataForUpdateQueueOwner(
      client,
      amounts,
      questData,
      nextSnapshot,
      user,
    );
    if (written.rowsAffected === 1) return;
    user = await fetchQuestUser(client, user.userId);
  }
  if (trackers) {
    Sentry.captureMessage("Queued job quest progress lost to concurrent writes", {
      level: "warning",
      extra: { userId: owner.userId },
    });
  }
  if (Object.keys(amounts).length === 0) return;
  await updateUserDataForUpdateQueueOwner2(client, amounts, nextSnapshot, owner);
};

/** Restore a positive Ryo refund with an atomic balance increment. */
const refundRyo = async (client: DrizzleClient, userId: string, amount: number) => {
  if (amount <= 0) return;
  await incrementUserMoney(client, amount, userId);
};

/**
 * Put taken materials back on the stacks they came from while those exist, are in a
 * normal state and have room, otherwise as new stacks in the same place. The merges run
 * in parallel outside transactions; a transaction must await them because its session
 * cannot execute concurrent statements. Per-stack results determine which materials
 * need new stacks; the rest go in one insert.
 */
export const returnCraftMaterials = async (
  client: DrizzleClient,
  userId: string,
  materials: CraftingQueueMaterial[],
  inTransaction = false,
) => {
  if (materials.length === 0) return;
  const merge = (material: CraftingQueueMaterial) => {
    // The material's stack size, read in the same statement and floored at 1 as in
    // splitIntoStacks. A missing item leaves the merge uncapped.
    const stackSize = sql`(SELECT GREATEST(${item.stackSize}, 1) FROM ${item} WHERE ${item.id} = ${material.itemId})`;
    return updateUserItemForMerge(client, material, userId, stackSize);
  };
  const merged: Awaited<ReturnType<typeof merge>>[] = [];
  if (inTransaction) {
    for (const material of materials) merged.push(await merge(material));
  } else {
    merged.push(...(await Promise.all(materials.map(merge))));
  }
  const unmerged = materials.filter((_, index) => merged[index]?.rowsAffected !== 1);
  if (unmerged.length === 0) return;
  await insertUserItemForReturnMaterials(client, unmerged, userId);
};

/**
 * Quest context of a job's owner. Unlike a session refresh, settling a queue must not
 * regenerate pools, assign quests or mark the user online.
 * Include bonus history back to the queued job's logical start in the same read.
 */
const fetchQuestUser = async (
  client: DrizzleClient,
  userId: string,
  jutsuId?: string,
  startsAt?: Date,
) => {
  const user = await findUserDataForFetchQuestUser(client, userId, startsAt, jutsuId);
  if (!user) throw new Error(`Could not settle queue for missing user ${userId}`);
  // Tracker evaluation reads quests, village and items, all loaded above.
  return user as unknown as NonNullable<UserWithRelations> & {
    jutsus: (typeof user)["jutsus"];
    items: (typeof user)["items"];
  };
};
