import {
  JUTSU_TRANSFER_COST,
  JUTSU_TRANSFER_MAX_LEVEL,
  JUTSU_TRANSFER_MINIMUM_LEVEL,
} from "@/drizzle/constants";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import type { getJutsuTransferAllowance } from "@/libs/jutsu";
import { isJutsuInTraining } from "@/libs/train";

/** Whether levels of a jutsu can be moved to another one at all. */
export const canGiveJutsuLevels = ({ level, jutsu }: TransferJutsu) =>
  level >= JUTSU_TRANSFER_MINIMUM_LEVEL && !jutsu.parentJutsuId;

/**
 * Why a jutsu can neither give nor receive levels for now, in a few words: the server
 * refuses one that trains or waits to.
 */
export const getJutsuTransferBlock = (
  userJutsu: TransferJutsu,
  { serverNow, queuedJutsuIds }: TransferTraining,
) =>
  isJutsuInTraining(userJutsu, serverNow)
    ? "In training"
    : queuedJutsuIds.has(userJutsu.jutsuId)
      ? "In the queue"
      : undefined;

/**
 * The jutsu that can receive levels of `giver`, of its type and rank: those of the loadout
 * first, then the highest. `block` says why one has to wait.
 */
export const getJutsuTransferTargets = <T extends TransferJutsu>(
  giver: T,
  userJutsus: readonly T[],
  training: TransferTraining,
): { userJutsu: T; block: string | undefined }[] =>
  userJutsus
    .filter(
      (row) =>
        row.jutsuId !== giver.jutsuId &&
        row.jutsu.jutsuType === giver.jutsu.jutsuType &&
        row.jutsu.jutsuRank === giver.jutsu.jutsuRank &&
        !row.jutsu.parentJutsuId &&
        row.level < JUTSU_TRANSFER_MAX_LEVEL,
    )
    .sort(
      (a, b) =>
        Number(b.equipped) - Number(a.equipped) ||
        b.level - a.level ||
        a.jutsu.name.localeCompare(b.jutsu.name),
    )
    .map((userJutsu) => ({
      userJutsu,
      block: getJutsuTransferBlock(userJutsu, training),
    }));

/** How many levels can move: the giver keeps one, the receiver stops at the highest. */
export const getMaxTransferLevels = (giver: TransferJutsu, receiver: TransferJutsu) =>
  Math.max(0, Math.min(giver.level - 1, JUTSU_TRANSFER_MAX_LEVEL - receiver.level));

/** What the next transfer costs in reputation, whatever number of levels it moves. */
export const getJutsuTransferCost = (
  { free, used }: Pick<ReturnType<typeof getJutsuTransferAllowance>, "free" | "used">,
  isAlwaysFree: boolean,
) => (isAlwaysFree || used < free ? 0 : JUTSU_TRANSFER_COST);

type TransferJutsu = Pick<
  UserJutsuWithRelations,
  "jutsuId" | "level" | "equipped" | "finishTraining"
> & {
  jutsu: Pick<
    UserJutsuWithRelations["jutsu"],
    "name" | "jutsuType" | "jutsuRank" | "parentJutsuId"
  >;
};

type TransferTraining = {
  /** The server's clock in epoch ms. */
  serverNow: number;
  /** Jutsu with levels waiting to be trained. */
  queuedJutsuIds: ReadonlySet<string>;
};
