import { JUTSU_LEVEL_CAP } from "@/drizzle/constants";
import type { Jutsu, UserData } from "@/drizzle/schema";
import { isEvolution } from "@/libs/evolution";
import {
  canTrainJutsu,
  canUseJutsu,
  checkJutsuBloodline,
  checkJutsuRank,
  checkJutsuVillage,
  findJutsuRequirementFailure,
  isJutsuTrainToLearnRestricted,
} from "@/libs/jutsuRequirements";
import type { MasteryStatSource } from "@/libs/mastery";
import { getNextQueueSchedule, getQueuedJobStart, rescheduleQueue } from "@/libs/queue";
import {
  calcJutsuTrainCost,
  calcJutsuTrainTime,
  isJutsuInTraining,
} from "@/libs/train";
import type { UserWithRelations } from "@/routers/profile";
import { canChangeContent, getContentRole } from "@/utils/permissions";
import { formatAmount } from "@/utils/string";

/**
 * The level an owned jutsu has reached at `serverNow` (epoch ms). Its row already holds the
 * target level while the training still runs.
 */
export const getTrainedJutsuLevel = (
  userJutsu: { level: number; finishTraining: Date | null },
  serverNow: number,
) => (isJutsuInTraining(userJutsu, serverNow) ? userJutsu.level - 1 : userJutsu.level);

/**
 * The level the next one bought builds on: the stored level, which counts the one in
 * training, or the last waiting level of the jutsu. The queue and the owned jutsu are read
 * apart, so a waiting row can be behind a stored level it has already become.
 */
export const getPlannedJutsuLevel = (
  jutsuId: string,
  storedLevel: number | undefined,
  waiting: readonly WaitingJutsuLevel[],
) =>
  waiting.reduce(
    (level, job) => (job.jutsuId === jutsuId ? Math.max(level, job.level) : level),
    storedLevel ?? 0,
  );

/** Jutsu in training at `serverNow` or waiting in the queue, by jutsu id. */
export const getTrainingJutsuIds = (
  userJutsus: readonly { jutsuId: string; finishTraining: Date | null }[],
  waiting: readonly Pick<WaitingJutsuLevel, "jutsuId">[],
  serverNow: number,
): Set<string> =>
  new Set([
    ...userJutsus
      .filter((userJutsu) => isJutsuInTraining(userJutsu, serverNow))
      .map(({ jutsuId }) => jutsuId),
    ...waiting.map(({ jutsuId }) => jutsuId),
  ]);

/** Every jutsu an owned one evolved from. They can no longer be trained. */
export const getEvolvedAncestorIds = (
  userJutsus: readonly { ancestorIds: string[] }[],
): Set<string> => new Set(userJutsus.flatMap(({ ancestorIds }) => ancestorIds));

/**
 * Whether the training list offers a jutsu, its level aside. Evolutions are only levelled
 * once owned, and so are types that cannot be learned by training.
 */
export const isTrainableJutsu = (
  jutsu: Jutsu,
  { userData, masteries, ownedJutsuIds, evolvedAncestorIds }: JutsuTrainingAccess,
) => {
  if (evolvedAncestorIds.has(jutsu.id)) return false;
  const isOwned = ownedJutsuIds.has(jutsu.id);
  // Bloodline items and activated skills gate the use of a jutsu, not its training.
  if (jutsu.parentJutsuId)
    return isOwned && canUseJutsu(jutsu, userData, true, masteries, true);
  return (
    canTrainJutsu(jutsu, userData, masteries) &&
    (isOwned || !isJutsuTrainToLearnRestricted(jutsu.jutsuType))
  );
};

/**
 * Why no level of a jutsu can be bought now, in a few words for its button; undefined when
 * the server would take the order. Where the player stands is not looked at.
 */
export const findJutsuTrainingRefusal = ({
  jutsu,
  access,
  plan,
  lesson,
}: {
  jutsu: Jutsu;
  access: JutsuTrainingAccess;
  plan: Pick<JutsuTrainingPlan, "fromLevel" | "isQueueFull" | "ryo">;
  /** The jutsu the first-jutsu lesson teaches, while it runs. */
  lesson?: { jutsuId: string; name: string };
}): JutsuTrainingRefusal | undefined => {
  if (lesson && lesson.jutsuId !== jutsu.id)
    return { kind: "lesson", text: `Learn ${lesson.name} first` };
  const requirement = findTrainingRequirement(jutsu, access);
  if (requirement) return { kind: "requirement", text: requirement };
  if (plan.fromLevel >= JUTSU_LEVEL_CAP)
    return { kind: "cap", text: `Queued to level ${JUTSU_LEVEL_CAP}` };
  if (plan.isQueueFull) return { kind: "queue", text: "Queue is full" };
  const missingRyo = plan.ryo - access.userData.money;
  return missingRyo > 0
    ? { kind: "ryo", text: `Need ${formatAmount(missingRyo)} more ryo` }
    : undefined;
};

/** What the player or the jutsu lacks for training it, whatever the queue and the ryo. */
const findTrainingRequirement = (
  jutsu: Jutsu,
  { userData, masteries, ownedJutsuIds, evolvedAncestorIds }: JutsuTrainingAccess,
) => {
  if (evolvedAncestorIds.has(jutsu.id)) return "Evolved already";
  if (!checkJutsuRank(jutsu.jutsuRank, userData.rank))
    return `Cannot train ${jutsu.jutsuRank} rank`;
  if (!checkJutsuVillage(jutsu, userData)) return "Wrong village";
  if (!checkJutsuBloodline(jutsu, userData)) return "Wrong bloodline";
  if (!ownedJutsuIds.has(jutsu.id)) {
    if (isEvolution(jutsu.parentJutsuId)) return "Only by evolving";
    if (isJutsuTrainToLearnRestricted(jutsu.jutsuType)) return "Cannot be trained";
  }
  if (jutsu.hidden && !canChangeContent(getContentRole(userData)))
    return "Not released";
  // Bloodline items and activated skills gate the use of a jutsu, not its training.
  return findJutsuRequirementFailure(jutsu, userData, {
    masteries,
    ignoreBloodlineItem: true,
    ignoreSkill: true,
  })?.short;
};

/** Sort for training lists: favorites, then jutsu in training or waiting, then by level. */
export const compareTrainableJutsu =
  (favoriteJutsuIds: ReadonlySet<string>, trainingJutsuIds: ReadonlySet<string>) =>
  (a: { id: string; level: number }, b: { id: string; level: number }) =>
    Number(favoriteJutsuIds.has(b.id)) - Number(favoriteJutsuIds.has(a.id)) ||
    Number(trainingJutsuIds.has(b.id)) - Number(trainingJutsuIds.has(a.id)) ||
    b.level - a.level;

/**
 * What training several levels of a jutsu at once takes, charged level by level as the
 * server does, and how many can be chosen. The number asked for is held within what fits;
 * with no free place or at the Training Grounds cap (`maxLevels` 0) the figures are those
 * of the next level.
 */
export const planJutsuTraining = ({
  jutsu,
  user,
  students,
  storedLevel,
  levels: wanted,
  capacity,
  activeFinish,
  waiting,
  now = new Date(),
}: {
  jutsu: Jutsu;
  user: UserData;
  students: readonly unknown[] | undefined;
  /** The level of the owned row; undefined while the jutsu is not learned. */
  storedLevel: number | undefined;
  levels: number;
  /** Places for the active training and the waiting levels together. */
  capacity: number;
  /** When the training still running ends, whichever jutsu it is; see findJutsuInTraining. */
  activeFinish: Date | null | undefined;
  waiting: readonly (WaitingJutsuLevel & { finishesAt: Date })[];
  /** The server's clock. */
  now?: Date;
}): JutsuTrainingPlan => {
  const freePlaces = capacity - (activeFinish ? 1 : 0) - waiting.length;
  const fromLevel = getPlannedJutsuLevel(jutsu.id, storedLevel, waiting);
  const maxLevels = Math.max(0, Math.min(freePlaces, JUTSU_LEVEL_CAP - fromLevel));
  const levels = Math.min(Math.max(1, Math.floor(wanted) || 1), Math.max(1, maxLevels));
  const entries = planJutsuLevels({
    info: jutsu,
    user,
    students,
    fromLevel,
    count: levels,
    previousFinish: waiting.at(-1)?.finishesAt ?? activeFinish,
    now,
  });
  const durationMs = entries.reduce(
    (sum, { level }) => sum + calcJutsuTrainTime(jutsu, level, user, now),
    0,
  );
  return {
    maxLevels,
    isQueueing: !!activeFinish || waiting.length > 0,
    isQueueFull: freePlaces <= 0,
    levels,
    fromLevel,
    toLevel: fromLevel + levels,
    durationMs,
    minutes: Math.ceil(durationMs / 60_000),
    ryo: entries.reduce((sum, { reservedRyo }) => sum + reservedRyo, 0),
    finishesAt: entries.at(-1)?.finishesAt ?? now,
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
  students: readonly unknown[] | undefined;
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
    const durationSeconds = Math.ceil(
      calcJutsuTrainTime(info, level, user, now) / 1000,
    );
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
 * Waiting levels with their start and finish, chained behind the active training as the
 * server schedules them. Rows read before a level ahead of them was removed or stopped
 * still hold their old times. Without an active training the first one starts now, or
 * started when its turn came.
 */
export const scheduleWaitingJutsu = <
  T extends { durationSeconds: number; startsAt: Date; finishesAt: Date },
>(
  waiting: readonly T[],
  activeFinish: Date | null | undefined,
  now = new Date(),
): T[] => {
  const [first] = waiting;
  if (!first) return [];
  const lastFinish = activeFinish ?? null;
  const start =
    getQueuedJobStart({
      scheduledStart: first.startsAt,
      lastFinish,
      chainedFinish: null,
      now,
    }) ??
    lastFinish ??
    now;
  return rescheduleQueue(waiting, start).map(({ entry, startsAt, finishesAt }) => ({
    ...entry,
    startsAt,
    finishesAt,
  }));
};

/** A level waiting in the training queue. */
export type WaitingJutsuLevel = { jutsuId: string; level: number };

/** What decides which jutsu a player can train. */
export type JutsuTrainingAccess = {
  userData: NonNullable<UserWithRelations>;
  /** effectiveMasteries of the player over worn gear and activated skills. */
  masteries: MasteryStatSource;
  ownedJutsuIds: { has: (jutsuId: string) => boolean };
  /** getEvolvedAncestorIds over every owned jutsu, also those a filter leaves out. */
  evolvedAncestorIds: ReadonlySet<string>;
};

/** Why a level cannot be bought: `requirement` stays until the player or the jutsu changes. */
export type JutsuTrainingRefusal = {
  kind: "lesson" | "requirement" | "cap" | "queue" | "ryo";
  text: string;
};

export type JutsuTrainingPlan = {
  /** Levels that can be bought now: free places, up to the Training Grounds cap. */
  maxLevels: number;
  /** Something is in training or waiting, so the levels wait behind it. */
  isQueueing: boolean;
  isQueueFull: boolean;
  /** Levels the figures are for. */
  levels: number;
  fromLevel: number;
  toLevel: number;
  durationMs: number;
  /** Started minutes count in full. */
  minutes: number;
  ryo: number;
  /** When the last of the levels is done. */
  finishesAt: Date;
};
