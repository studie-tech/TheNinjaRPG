/** Helpers shared by every queue in `UserQueue`. */

import type {
  CombatStatName,
  MasteryQueueKind,
  QueueKind,
  TimedMasteryName,
} from "@/drizzle/constants";
import { AWAY_TRAINING_SPEEDS, CombatStatNames } from "@/drizzle/constants";
import type { UserQueue } from "@/drizzle/schema";
import { isInArray } from "@/utils/array";
import type {
  EnergyTrainingQueueEntry,
  MasteryTrainingQueueEntry,
} from "@/validators/train";

export type QueueSchedule = { startsAt: Date; finishesAt: Date };

/** Where a newly enqueued job sits: after the last queued job, or the active one. */
export const getNextQueueSchedule = (
  durationSeconds: number,
  previousFinish: Date | null | undefined,
  now = new Date(),
): QueueSchedule => {
  const startsAt = previousFinish && previousFinish > now ? previousFinish : now;
  return {
    startsAt,
    finishesAt: new Date(startsAt.getTime() + durationSeconds * 1000),
  };
};

/**
 * Chain waiting jobs back to back from `startsAt`. Durations are the snapshots taken on
 * enqueue; only the timestamps move, e.g. after a cancellation or an early stop.
 */
export const rescheduleQueue = <T extends { durationSeconds: number }>(
  entries: readonly T[],
  startsAt: Date,
) => {
  let cursor = startsAt;
  return entries.map((entry) => {
    const schedule = {
      startsAt: cursor,
      finishesAt: new Date(cursor.getTime() + entry.durationSeconds * 1000),
    };
    cursor = schedule.finishesAt;
    return { entry, ...schedule };
  });
};

/**
 * When the next waiting job starts, or null while an earlier job is still running.
 *
 * - `chainedFinish`: end of a job started earlier in the same settlement pass. The next
 *   job follows it directly, even when that moment is in the past, so the outcome does
 *   not depend on when settlement runs.
 * - `lastFinish`: the latest finish recorded before this pass (an active or completed
 *   job). A job never starts before it.
 * - Without a running job, a job scheduled for later (its predecessor was stopped or
 *   cancelled) starts now instead of idling until its old slot.
 */
export const getQueuedJobStart = ({
  scheduledStart,
  lastFinish,
  chainedFinish,
  now,
}: {
  scheduledStart: Date;
  lastFinish: Date | null;
  chainedFinish: Date | null;
  now: Date;
}): Date | null => {
  if (chainedFinish) return chainedFinish > now ? null : chainedFinish;
  if (lastFinish && lastFinish > now) return null;
  const start = scheduledStart < now ? scheduledStart : now;
  return lastFinish && lastFinish > start ? lastFinish : start;
};

/** Latest of the given timestamps, ignoring missing ones. */
export const latestDate = (dates: readonly (Date | null | undefined)[]) =>
  dates.reduce<Date | null>(
    (latest, date) => (date && (!latest || date > latest) ? date : latest),
    null,
  );

/**
 * The live rows of one kind in queue order. MASTERY, ELEMENT and ENERGY rows at or below the
 * user's head were consumed by a settlement and only wait for cleanup.
 */
export const liveQueueRows = <T extends Pick<UserQueue, "kind" | "position">>(
  rows: readonly T[],
  kind: QueueKind,
  head = 0,
) =>
  rows
    .filter((row) => row.kind === kind && row.position > head)
    .sort((a, b) => a.position - b.position);

/** The head after consuming the first `consumed` of the live `rows`. */
export const queueHeadAfter = (
  rows: readonly Pick<UserQueue, "position">[],
  consumed: number,
  head: number,
) => (consumed > 0 ? (rows[consumed - 1]?.position ?? head) : head);

/**
 * The Energy entries of `rows`, one per row with an Energy amount, in row order. The away
 * training row has none; a cached row may lack the column entirely, so `undefined` counts
 * as none too. Settlement relies on one entry per Energy row to move the head.
 */
export const toEnergyEntries = (
  rows: readonly Pick<UserQueue, "stat" | "energy">[],
): EnergyTrainingQueueEntry[] =>
  rows.flatMap((row) =>
    typeof row.energy === "number"
      ? [{ stat: row.stat as CombatStatName, energy: row.energy }]
      : [],
  );

/** Whether a queue entry can train: the edit schema only accepts a positive Energy amount. */
export const isTrainableEnergyEntry = (entry: EnergyTrainingQueueEntry) =>
  Number.isFinite(entry.energy) && entry.energy > 0;

export const toMasteryEntries = (
  rows: readonly Pick<UserQueue, "stat" | "speed">[],
): MasteryTrainingQueueEntry[] =>
  rows.map((row) => ({
    stat: row.stat as TimedMasteryName,
    speed: row.speed ?? "15min",
  }));

/**
 * Whether `entries` only removes entries from `expected`: every entry appears in
 * `expected`, in the same order. Such an edit never needs the checks for adding one.
 */
export const isOrderedSubsequence = <T>(
  entries: readonly T[],
  expected: readonly T[],
) => {
  const keys = expected.map((entry) => JSON.stringify(entry));
  let cursor = 0;
  return entries.every((entry) => {
    const key = JSON.stringify(entry);
    while (cursor < keys.length && keys[cursor] !== key) cursor++;
    return cursor++ < keys.length;
  });
};

type QueueOwner = {
  queue?: readonly UserQueue[] | null;
  energyQueueHead: number;
  masteryQueueHead: number;
  elementalQueueHead?: number;
};

/** The last ENERGY row can hold a timed overflow session, separate from spendable slots. */
export type AwayTraining = {
  stat: CombatStatName;
  speed: (typeof AWAY_TRAINING_SPEEDS)[number];
  startsAt: Date;
  finishesAt: Date;
};
/** Return the active timed away-training session stored past `energyQueueHead`, if any. */
export const getAwayTraining = (
  user: Pick<QueueOwner, "queue" | "energyQueueHead">,
): AwayTraining | undefined => {
  const row = user.queue?.find(
    (r) => r.kind === "ENERGY" && r.position > user.energyQueueHead && r.energy == null,
  );
  if (
    !row ||
    !isInArray(row.stat, CombatStatNames) ||
    !row.startsAt ||
    !row.finishesAt ||
    !isInArray(row.speed, AWAY_TRAINING_SPEEDS)
  )
    return;
  return {
    stat: row.stat,
    speed: row.speed,
    startsAt: row.startsAt,
    finishesAt: row.finishesAt,
  };
};

/**
 * The user's queued Energy training, oldest first: the entries the client shows and edits,
 * and the server compares edits against. An entry without a positive Energy amount never
 * trains (settlement drops it) and the edit schema rejects it, so it is left out here;
 * otherwise echoing it back as `expectedEntries` would fail every edit, Clear included.
 */
export const getEnergyQueue = (user: QueueOwner) =>
  toEnergyEntries(
    liveQueueRows(user.queue ?? [], "ENERGY", user.energyQueueHead),
  ).filter(isTrainableEnergyEntry);

/** The masteries queued behind the active mastery session, oldest first. */
export const getMasteryQueue = (user: QueueOwner, kind: MasteryQueueKind = "MASTERY") =>
  toMasteryEntries(
    liveQueueRows(
      user.queue ?? [],
      kind,
      kind === "ELEMENT" ? (user.elementalQueueHead ?? 0) : user.masteryQueueHead,
    ),
  );

/**
 * Whether the user has queued Energy training. Reads only `UserData` columns, so callers
 * that did not load the rows can decide whether a refresh is needed.
 */
export const hasEnergyQueue = (user: {
  energyQueueHead: number;
  energyQueueTail: number;
}) => user.energyQueueTail > user.energyQueueHead;

/** Whether the user has queued or elemental training that may settle outside a profile read. */
export const hasTrainingInProgress = (
  user: QueueOwner & {
    energyQueueTail: number;
    currentlyTrainingElement?: unknown;
  },
) =>
  hasEnergyQueue(user) ||
  getMasteryQueue(user).length > 0 ||
  getMasteryQueue(user, "ELEMENT").length > 0 ||
  !!user.currentlyTrainingElement;
