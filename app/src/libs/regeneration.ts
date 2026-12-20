import { combatCacheEnergy } from "@/deltas/combat";
import { REGEN_SECONDS } from "@/drizzle/constants";
import type { UserData, UserStatus, UserTitle } from "@/drizzle/schema";
import {
  getTimedRegenerationGain,
  type RegenerationPeriod,
  type TimedBuff,
} from "@/libs/timedBuffs";
import { regenerationBuffs } from "@/libs/titles";
import { nextRegenerationTickAt, regenTicksSince, secondsPassed } from "@/utils/time";

export type RegenerationUser = Pick<UserData, "regenAt" | "regeneration"> & {
  regenerationWithoutTimedBuffs?: number;
  raidBuffs?: readonly TimedBuff[];
  titles?: readonly Pick<UserTitle, "effects" | "createdAt">[];
};

/** Recover complete pool ticks from the retained clock, including bonuses that have expired. */
export const getUserRegenerationGain = (user: RegenerationUser, at: Date) =>
  getTimedRegenerationGain(
    user.regenerationWithoutTimedBuffs ?? user.regeneration,
    regenerationBuffs(user),
    user.regenAt,
    Math.max(
      0,
      Math.floor((at.getTime() - user.regenAt.getTime()) / (REGEN_SECONDS * 1000)),
    ),
    REGEN_SECONDS,
  );

/**
 * Calculate current state of the bar based on regen
 */
export const calcCurrent = (
  start?: number,
  total?: number,
  status?: UserStatus,
  regen?: number,
  regenAt?: Date | null,
  timeDiff?: number,
  combatRegenerationPeriods?: readonly RegenerationPeriod[],
  timedBuffs?: readonly TimedBuff[],
) => {
  const end = total ?? 100;
  let current = Math.max(start ?? 0, 0);
  let nextTickSeconds: number | undefined;
  if (status === "BATTLE" || start === undefined) {
    current = end;
  } else if (
    regen !== undefined &&
    status !== undefined &&
    regenAt &&
    ["AWAKE", "ASLEEP", "TRAVEL"].includes(status)
  ) {
    const minutes = regenTicksSince(regenAt, timeDiff);
    if (regen >= 0) {
      current = combatRegenerationPeriods
        ? combatCacheEnergy(
            { curEnergy: start, regenAt: regenAt.toISOString() },
            end,
            regen,
            new Date(Date.now() - (timeDiff ?? 0)),
            0,
            combatRegenerationPeriods,
          )
        : Math.min(
            end,
            start +
              getTimedRegenerationGain(
                regen,
                timedBuffs ?? [],
                regenAt,
                minutes,
                REGEN_SECONDS,
              ),
          );
    } else {
      current = Math.max(0, start + regen * minutes);
    }
    // Seconds until the next one-minute regeneration tick, shown while the bar still moves
    if (
      !combatRegenerationPeriods &&
      ((regen > 0 && current < end) || (regen < 0 && current > 0))
    ) {
      nextTickSeconds = Math.max(
        1,
        Math.ceil(
          -secondsPassed(nextRegenerationTickAt(regenAt, timeDiff), timeDiff, false),
        ),
      );
    }
  }
  const width = (current / end) * 100;

  return { current, width, nextTickSeconds };
};

/**
 * Energy available for training now, before flooring: travel and hospital stays
 * regenerate as awake, and a battle holds the stored balance.
 */
export const trainingEnergyNow = (
  user: {
    curEnergy: number;
    maxEnergy: number;
    status: UserStatus;
    regeneration: number;
    regenAt: Date | null;
  },
  timeDiff: number,
) =>
  calcCurrent(
    user.curEnergy,
    user.maxEnergy,
    ["BATTLE", "HOSPITALIZED", "TRAVEL"].includes(user.status) ? "AWAKE" : user.status,
    user.status === "BATTLE" ? 0 : user.regeneration,
    user.regenAt,
    timeDiff,
  ).current;
