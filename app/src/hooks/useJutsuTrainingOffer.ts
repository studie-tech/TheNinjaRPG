import { useState } from "react";
import { JUTSU_LEVEL_CAP } from "@/drizzle/constants";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuLesson } from "@/hooks/useJutsuLesson";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import {
  findJutsuTrainingRefusal,
  getTrainedJutsuLevel,
  type JutsuTrainingAccess,
  type JutsuTrainingPlan,
  planJutsuTraining,
} from "@/libs/jutsuTraining";
import { formatAmount } from "@/utils/string";
import { formatMinutes } from "@/utils/time";

/**
 * What training the opened jutsu further takes now, for its button, the number of levels at
 * once and the values that change with it.
 */
export const useJutsuTrainingOffer = ({
  jutsu,
  userJutsu,
  training,
  access,
  lesson,
  trainingAccess,
  isBusy,
}: {
  jutsu: Jutsu;
  /** Undefined while the jutsu is not learned. */
  userJutsu: UserJutsuWithRelations | undefined;
  training: JutsuTraining;
  /** Undefined until everything it depends on is read. */
  access: JutsuTrainingAccess | undefined;
  lesson: JutsuLesson;
  trainingAccess: JutsuTrainingPlace;
  /** The queue, the loadout or a jutsu is being changed. */
  isBusy: boolean;
}) => {
  const [wantedLevels, setWantedLevels] = useState(1);
  const { serverNow, status } = training;
  const level = userJutsu ? getTrainedJutsuLevel(userJutsu, serverNow) : 0;
  const isKnown = status === "ready" && training.isPriceKnown && !!access;
  const plan =
    access &&
    planJutsuTraining({
      jutsu,
      user: access.userData,
      students: training.students,
      storedLevel: userJutsu?.level,
      levels: wantedLevels,
      capacity: training.capacity,
      activeFinish: training.running?.finishesAt,
      waiting: training.waiting,
      now: new Date(serverNow),
    });
  const refusal =
    isKnown && plan
      ? findJutsuTrainingRefusal({
          jutsu,
          access,
          plan,
          lesson: lesson.isOn ? lesson : undefined,
        })
      : undefined;
  const time = plan && formatMinutes(plan.durationMs);
  const from = Math.max(1, level);
  const toLevel = plan && plan.fromLevel < JUTSU_LEVEL_CAP ? plan.toLevel : undefined;
  return {
    /** Jutsu trained to the end have nothing to offer, nor has a place without training. */
    isOffered: level < JUTSU_LEVEL_CAP && isTrainingShown(trainingAccess, lesson),
    /** It begins with the first level. */
    isLearning: plan ? plan.fromLevel === 0 : !userJutsu,
    /** Another level is in training, so what is started now waits behind it. */
    isQueueing: !!training.running,
    label: getTrainLabel(plan, !!userJutsu),
    /** The level it reaches; undefined when the queue already reaches the last one. */
    toLevel,
    /** Time and price, or why there is no level to buy; undefined while it is unknown. */
    detail:
      isKnown && plan
        ? (refusal?.text ?? `${time}, ${formatAmount(plan.ryo)} ryo`)
        : undefined,
    /** The rules refuse it, for the reason in `detail`. */
    isRefused: !!refusal,
    /** Its levels are being sent, so their number stands. */
    isStarting:
      training.pending?.action === "start" && training.pending.jutsuId === jutsu.id,
    canStart: isKnown && !refusal && trainingAccess.isAllowed && !isBusy,
    /** Why nothing can be trained at all, as a sentence. */
    note:
      status === "failed"
        ? QUEUE_FAILED
        : trainingAccess.isAllowed
          ? undefined
          : trainingAccess.deniedMessage,
    levels: plan?.levels ?? 1,
    /** 1 or less leaves no choice. */
    maxLevels:
      isKnown && plan && (!refusal || refusal.kind === "ryo") ? plan.maxLevels : 0,
    setLevels: setWantedLevels,
    /** The level whose values are shown: the one reached, or the first while learning. */
    from,
    /** The level training goes on to, for the values beside them. */
    to: toLevel && toLevel > from ? toLevel : null,
    level,
    /** Resolves to whether it is in training or waits for it. */
    start: async () => {
      const isStarted = !!plan && (await training.start(jutsu, plan.levels));
      if (isStarted) setWantedLevels(1);
      return isStarted;
    },
  };
};

const getTrainLabel = (plan: JutsuTrainingPlan | undefined, isOwned: boolean) => {
  if (!plan || plan.fromLevel >= JUTSU_LEVEL_CAP) return isOwned ? "Train" : "Learn";
  if (plan.toLevel === 1) return "Learn";
  return `${plan.fromLevel === 0 ? "Learn" : "Train"} to level ${plan.toLevel}`;
};

export type JutsuTrainingOffer = ReturnType<typeof useJutsuTrainingOffer>;

export const QUEUE_FAILED = "Your training queue could not be read.";

/**
 * Whether a page offers training at all: where it can be started, also while that is still
 * being checked. The lesson keeps it anywhere and says where to go.
 */
export const isTrainingShown = (
  { isAllowed, deniedMessage }: JutsuTrainingPlace,
  lesson: Pick<JutsuLesson, "isOn">,
) => isAllowed || !deniedMessage || lesson.isOn;

/** Whether levels can be started where the player stands; neither while that is checked. */
export type JutsuTrainingPlace = { isAllowed: boolean; deniedMessage?: string };
