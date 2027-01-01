import type { TimedBuff } from "@/libs/timedBuffs";

type TrainingWindow = { start: number; end: number; percent: number };
// Store earned training time and unsettled stat-training windows on the persisted
// training-meal effect so replacing a training meal keeps prior progress without adding rows.
type TrainingCredit = {
  trainingCredit?: Record<string, number>;
  trainingWindows?: TrainingWindow[];
};

/** Deterministic UserRaidBuff id per account and meal effect type (one active meal per type). */
export const mealBuffId = (userId: string, effectType: string) =>
  `meal-${userId}-${effectType}`;

/** True for an expired, effect-free placeholder row left by a rejected meal claim. */
export const isMealPlaceholder = (buff: TimedBuff, at = new Date()) =>
  !buff.itemId && buff.effects.length === 0 && +new Date(buff.expiresAt) <= +at;

/**
 * Find the stored meal buff for an effect type, skipping expired effect-free
 * placeholders so a retry still sees an active or credit-bearing legacy row.
 */
export const findStoredMealBuff = <T extends TimedBuff & { id: string }>(
  buffs: readonly T[] | undefined,
  userId: string,
  effectType: string,
  now = new Date(),
): { stored: T | undefined; legacy: T | undefined } => {
  const id = mealBuffId(userId, effectType);
  const legacyId = `meal-${userId}`;
  const current = buffs?.find(
    (buff) => buff.id === id && !isMealPlaceholder(buff, now),
  );
  const legacy = buffs?.find(
    (buff) =>
      buff.id === legacyId &&
      !isMealPlaceholder(buff, now) &&
      buff.effects[0]?.type === effectType,
  );
  return { stored: current ?? legacy, legacy };
};

const mealEffectPower = (meal: TimedBuff | undefined) => {
  const effect = meal?.effects.length === 1 ? meal.effects[0] : undefined;
  return effect &&
    effect.target === "SELF" &&
    effect.calculation === "percentage" &&
    effect.powerPerLevel === 0 &&
    effect.rounds === undefined &&
    effect.timeTracker === undefined &&
    Number.isFinite(effect.power)
    ? Math.max(0, Math.min(100, effect.power))
    : 0;
};

const ownTrainingGainPercent = (meal: TimedBuff | undefined) => {
  const effect = meal?.effects.length === 1 ? meal.effects[0] : undefined;
  return effect?.type === "increasetraininggain" ? mealEffectPower(meal) : 0;
};

/** Read active meal slots without evaluating gear or skills on each training tick. */
export const getMealBonuses = (
  buffs: readonly TimedBuff[] | undefined,
  at = new Date(),
) => {
  const atMs = +at;
  const activeByType = new Map<string, { createdAt: number; power: number }>();
  for (const buff of buffs ?? []) {
    if (!buff.itemId || buff.effects.length !== 1) continue;
    const createdAt = +new Date(buff.createdAt);
    if (createdAt > atMs || atMs >= +new Date(buff.expiresAt)) continue;
    const effect = buff.effects[0];
    if (!effect) continue;
    const prev = activeByType.get(effect.type);
    if (!prev || createdAt >= prev.createdAt) {
      activeByType.set(effect.type, { createdAt, power: mealEffectPower(buff) });
    }
  }
  const activeTraining = activeByType.get("increasetraininggain");
  const replacedTrainingPercent = activeTraining
    ? 0
    : (buffs
        ?.flatMap(
          (b) =>
            (b.itemId
              ? (b.effects[0] as TrainingCredit | undefined)?.trainingWindows
              : undefined) ?? [],
        )
        .find((w) => w.start <= atMs && atMs < w.end)?.percent ?? 0);
  return {
    missionRewardPercent: activeByType.get("increasemissionreward")?.power ?? 0,
    trainingGainPercent: activeTraining?.power ?? replacedTrainingPercent,
    jutsuExpPercent: activeByType.get("increasejutsuexp")?.power ?? 0,
    itemExpPercent: activeByType.get("increaseitemexp")?.power ?? 0,
  };
};

/** Timestamps where meal training bonuses start or end, including replaced meals. */
export const mealTrainingBoundaries = (
  buffs: readonly TimedBuff[] | undefined,
): (Date | number)[] =>
  (buffs ?? []).flatMap((b) => {
    if (!b.itemId) return [];
    const windows = (b.effects[0] as TrainingCredit | undefined)?.trainingWindows ?? [];
    if (b.effects[0]?.type !== "increasetraininggain" && windows.length === 0)
      return [];
    return [b.createdAt, b.expiresAt, ...windows.flatMap((w) => [w.start, w.end])];
  });

/** Equivalent milliseconds of extra mastery training, including replaced meals. */
export const mealTrainingCredit = (
  meal: TimedBuff | undefined,
  start: number,
  end: number,
) => {
  if (!meal?.itemId || end <= start) return 0;
  const effect = meal.effects[0] as TrainingCredit | undefined;
  const earned = effect?.trainingCredit?.[start] ?? 0;
  const overlap = Math.max(
    0,
    Math.min(end, +new Date(meal.expiresAt)) -
      Math.max(start, +new Date(meal.createdAt)),
  );
  return Math.min(end - start, earned + (overlap * ownTrainingGainPercent(meal)) / 100);
};

/** Carry earned mastery time and unsettled stat-training windows across meal replacement. */
export const nextMealEffects = (
  effects: TimedBuff["effects"],
  previous: TimedBuff | undefined,
  sessions: { startedAt: Date | null; endsAt: Date | null }[],
  now: Date,
  extending: boolean,
  unsettledSince?: Date | null,
) => {
  const effect = effects[0];
  if (!effect || !previous) return effects;
  const trainingCredit: Record<string, number> = {};
  for (const { startedAt: start, endsAt } of sessions) {
    if (!start || !endsAt) continue;
    const credit = mealTrainingCredit(
      previous,
      +start,
      Math.min(+endsAt, extending ? +new Date(previous.createdAt) : +now),
    );
    if (credit > 0) trainingCredit[+start] = credit;
  }
  const trainingWindows: TrainingWindow[] = [];
  if (unsettledSince) {
    const since = +unsettledSince;
    const carried =
      (previous.effects[0] as TrainingCredit | undefined)?.trainingWindows ?? [];
    for (const window of carried) {
      if (window.end > since && window.end > window.start && window.percent > 0) {
        trainingWindows.push(window);
      }
    }
    if (!extending) {
      const percent = ownTrainingGainPercent(previous);
      const start = +new Date(previous.createdAt);
      const end = Math.min(+new Date(previous.expiresAt), +now);
      if (percent > 0 && end > start && end > since) {
        trainingWindows.push({ start, end, percent });
      }
    }
  }
  const hasCredit = Object.keys(trainingCredit).length > 0;
  const hasWindows = trainingWindows.length > 0;
  if (!hasCredit && !hasWindows) return effects;
  return [
    {
      ...effect,
      ...(hasCredit ? { trainingCredit } : {}),
      ...(hasWindows ? { trainingWindows } : {}),
    },
  ];
};
