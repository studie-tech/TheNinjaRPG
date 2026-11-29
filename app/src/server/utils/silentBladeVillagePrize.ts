/**
 * Settling a week of Silent Blade village standings: the villages that tied for the most
 * points win tokens, and each member who scored for one of them wins prestige and marks.
 */
import { SB_VILLAGE_POINTS, SB_VILLAGE_PRIZE } from "@/libs/silentBlade/content";
import { sbLevelKey } from "@/libs/silentBlade/level";
import {
  insertSilentBladeVillageWeek,
  listSilentBladeVillageScorers,
  listSilentBladeVillageStandings,
  updateSilentBladeProgressForVillagePrize,
  updateUserDataForSilentBladeVillagePrize,
} from "@/queries/silentBlade";
import { incrementVillageTokens } from "@/queries/village";
import type { DrizzleClient } from "@/server/db";
import { getUtcWeekDays } from "@/utils/time";

/** The contract keys a week's standings count: its seven daily contracts and its elusive one. */
export const silentBladeWeekContracts = (week: string) => ({
  dailies: getUtcWeekDays(week).map((day) => sbLevelKey({ kind: "daily", day })),
  elusive: sbLevelKey({ kind: "elusive", week }),
});

/**
 * Pay a week's village prize once. The standings and the winners' scorers are read first;
 * inserting the week's settlement then claims the payout, so a retried or repeated run
 * pays nothing. A payout statement failing after the claim is not retried, so a week can
 * be under-paid but never paid twice; the settlement row shows support whom to repay.
 */
export const settleSilentBladeVillageWeek = async (
  client: DrizzleClient,
  week: string,
) => {
  const contracts = silentBladeWeekContracts(week);
  const standings = await listSilentBladeVillageStandings(client, {
    ...contracts,
    points: SB_VILLAGE_POINTS,
  });
  const top = standings[0]?.points ?? 0;
  if (top === 0) return { week, winners: [], members: 0 };
  const winners = standings
    .filter((entry) => entry.points === top)
    .map((entry) => ({ villageId: entry.id, name: entry.name, points: entry.points }));
  const scorers = await listSilentBladeVillageScorers(client, {
    contracts: [...contracts.dailies, contracts.elusive],
    villageIds: winners.map((winner) => winner.villageId),
  });
  const userIds = scorers.map((scorer) => scorer.userId);
  const claimed = await insertSilentBladeVillageWeek(client, {
    week,
    winners,
    members: userIds.length,
  });
  if (claimed.rowsAffected === 0) return { week, winners: [], members: 0 };
  await Promise.all([
    ...winners.map((winner) =>
      incrementVillageTokens(client, SB_VILLAGE_PRIZE.villageTokens, winner.villageId),
    ),
    updateUserDataForSilentBladeVillagePrize(client, {
      userIds,
      prestige: SB_VILLAGE_PRIZE.prestige,
    }),
    updateSilentBladeProgressForVillagePrize(client, {
      userIds,
      marks: SB_VILLAGE_PRIZE.marks,
    }),
  ]);
  return { week, winners, members: userIds.length };
};
