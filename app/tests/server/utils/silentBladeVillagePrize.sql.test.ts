import { beforeEach, expect, it } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import {
  silentBladeClaimReceipt,
  silentBladeProgress,
  silentBladeVillageWeek,
  userData,
  village,
} from "@/drizzle/schema";
import { SB_VILLAGE_PRIZE } from "@/libs/silentBlade/content";
import { settleSilentBladeVillageWeek } from "@/server/utils/silentBladeVillagePrize";
import { insertUsers } from "../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

const week = "2026-11-23";

/** A verified clear claimed for `villageId`. */
const receipt = (
  userId: string,
  villageId: string,
  contract: string,
  stars: number,
  won = true,
) => ({
  id: `${userId}-${contract}`,
  claimKey: `run:${userId}-${contract}`,
  userId,
  villageId,
  contract,
  won,
  stars,
  ticks: 600,
  takedowns: 3,
  alarms: 0,
  marksEarned: 0,
});

describeWithDatabase("silent blade village prize", () => {
  beforeEach(async () => {
    await resetTables(
      silentBladeVillageWeek,
      silentBladeClaimReceipt,
      silentBladeProgress,
      userData,
      village,
    );
    const database = await getTestDatabase();
    await database.insert(village).values([
      { id: "leaf", name: "Leaf", sector: 1, kageId: "k", joinable: true, tokens: 0 },
      { id: "mist", name: "Mist", sector: 2, kageId: "k", joinable: true, tokens: 0 },
      { id: "sand", name: "Sand", sector: 3, kageId: "k", joinable: true, tokens: 0 },
      {
        id: VILLAGE_SYNDICATE_ID,
        name: "Syndicate",
        sector: 4,
        kageId: "k",
        joinable: false,
        tokens: 0,
      },
    ]);
    const members = ["leaf-a", "leaf-b", "mist-a", "sand-a"];
    await insertUsers(
      members.map((userId) => ({
        userId,
        username: userId,
        villageId: userId.split("-")[0],
        villagePrestige: 0,
      })),
    );
    await database
      .insert(silentBladeProgress)
      .values(
        members.map((userId) => ({ userId, training: {}, contracts: {}, marks: 0 })),
      );
  });

  it("pays every village level on the most points once, and each of their scorers", async () => {
    const database = await getTestDatabase();
    await database.insert(silentBladeClaimReceipt).values([
      // Leaf: a member's best daily clear counts once a day; 3 + 1 = 4 points.
      receipt("leaf-a", "leaf", "daily-2026-11-23", 3),
      {
        ...receipt("leaf-a", "leaf", "daily-2026-11-23", 1),
        id: "again",
        claimKey: "again",
      },
      receipt("leaf-b", "leaf", "daily-2026-11-24", 1),
      // Mist ties on the elusive contract, whose stars score double: 2 x 2 = 4 points.
      receipt("mist-a", "mist", "elusive-2026-11-23", 2),
      // Sand's failed run and its clear from the week before score nothing.
      receipt("sand-a", "sand", "daily-2026-11-25", 3, false),
      receipt("sand-a", "sand", "daily-2026-11-22", 3),
    ]);
    const settled = await settleSilentBladeVillageWeek(database, week);
    expect(settled.winners.map((winner) => winner.villageId).sort()).toEqual([
      "leaf",
      "mist",
    ]);
    expect(settled.members).toBe(3);

    const villages = await database
      .select({ id: village.id, tokens: village.tokens })
      .from(village)
      .where(inArray(village.id, ["leaf", "mist", "sand"]));
    expect(Object.fromEntries(villages.map((row) => [row.id, row.tokens]))).toEqual({
      leaf: SB_VILLAGE_PRIZE.villageTokens,
      mist: SB_VILLAGE_PRIZE.villageTokens,
      sand: 0,
    });
    const users = await database
      .select({ userId: userData.userId, prestige: userData.villagePrestige })
      .from(userData);
    expect(Object.fromEntries(users.map((row) => [row.userId, row.prestige]))).toEqual({
      "leaf-a": SB_VILLAGE_PRIZE.prestige,
      "leaf-b": SB_VILLAGE_PRIZE.prestige,
      "mist-a": SB_VILLAGE_PRIZE.prestige,
      "sand-a": 0,
    });
    const [marks] = await database
      .select({ marks: silentBladeProgress.marks })
      .from(silentBladeProgress)
      .where(eq(silentBladeProgress.userId, "leaf-b"));
    expect(marks?.marks).toBe(SB_VILLAGE_PRIZE.marks);

    // The week is settled: settling it again pays nothing more.
    expect(await settleSilentBladeVillageWeek(database, week)).toMatchObject({
      winners: [],
      members: 0,
    });
    const [leaf] = await database
      .select({ tokens: village.tokens })
      .from(village)
      .where(eq(village.id, "leaf"));
    expect(leaf?.tokens).toBe(SB_VILLAGE_PRIZE.villageTokens);
    const rows = await database.select().from(silentBladeVillageWeek);
    expect(rows).toEqual([
      expect.objectContaining({ week, members: 3, winners: expect.any(Array) }),
    ]);
  });

  it("records nothing for a week nobody scored in", async () => {
    const database = await getTestDatabase();
    expect(await settleSilentBladeVillageWeek(database, week)).toEqual({
      week,
      winners: [],
      members: 0,
    });
    expect(await database.select().from(silentBladeVillageWeek)).toEqual([]);
  });
});
