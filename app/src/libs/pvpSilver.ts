import { DAILY_PVP_SILVER_CAP } from "@/drizzle/constants";
import type { UserData } from "@/drizzle/schema";
import { getUtcDayKey } from "@/utils/time";

/** Read shared daily PvP Silver earnings, treating a different UTC day as zero. */
export const pvpSilverToday = (
  user: Pick<UserData, "dailyPvpSilver" | "pvpSilverDay">,
  now: Date,
) => (user.pvpSilverDay === getUtcDayKey(now) ? user.dailyPvpSilver : 0);

/** Limit a PvP Silver award to the current UTC day's remaining shared cap. */
export const cappedPvpSilver = (
  user: Pick<UserData, "dailyPvpSilver" | "pvpSilverDay">,
  amount: number,
  now: Date,
) => Math.min(amount, Math.max(0, DAILY_PVP_SILVER_CAP - pvpSilverToday(user, now)));
