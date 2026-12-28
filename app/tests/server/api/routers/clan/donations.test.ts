import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { actionLog, clan, userData } from "@/drizzle/schema";
import { clanRouter } from "@/server/api/routers/clan";
import { insertClans, insertUsers } from "../../../../setup/factories";
import { beforeStatements } from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const MEMBER = "donation-member";
const CLAN = "donation-clan";
const OTHER_CLAN = "donation-other-clan";
const MONEY = 1000;
const REPS = 100;
const BANK = 500;
const TREASURY = 250;
const DEPOSIT_FAILED =
  "Ryo was not deposited; refresh the clan and check your pocket and membership";

const balances = async () => {
  const database = await getTestDatabase();
  const [member, savedClan, logs] = await Promise.all([
    database.query.userData.findFirst({ where: eq(userData.userId, MEMBER) }),
    database.query.clan.findFirst({ where: eq(clan.id, CLAN) }),
    database.select().from(actionLog),
  ]);
  return {
    money: member?.money,
    reputationPoints: member?.reputationPoints,
    clanId: member?.clanId,
    bank: savedClan?.bank,
    repTreasury: savedClan?.repTreasury,
    logs: logs.length,
  };
};

/** A caller whose client runs `race` just before the transfer statement. */
const callerAfter = async (race?: () => Promise<unknown>) => {
  const database = await getTestDatabase();
  const client = race ? beforeStatements(database, userData, [race]) : database;
  return callerForDatabase(clanRouter, MEMBER, client);
};

const setMember = async (values: Partial<typeof userData.$inferInsert>) =>
  (await getTestDatabase())
    .update(userData)
    .set(values)
    .where(eq(userData.userId, MEMBER));

const deleteClan = async () =>
  (await getTestDatabase()).delete(clan).where(eq(clan.id, CLAN));

describeWithDatabase("clan bank deposits", () => {
  beforeEach(async () => {
    await resetTables(actionLog, clan, userData);
    await insertUsers([
      {
        userId: MEMBER,
        clanId: CLAN,
        villageId: "donation-village",
        money: MONEY,
        reputationPoints: REPS,
        isOutlaw: true,
      },
    ]);
    await insertClans([
      {
        id: CLAN,
        name: "Donation Clan",
        leaderId: MEMBER,
        villageId: "donation-village",
        bank: BANK,
        repTreasury: TREASURY,
      },
      {
        id: OTHER_CLAN,
        name: "Other Clan",
        leaderId: MEMBER,
        villageId: "donation-village",
        bank: 0,
        repTreasury: 0,
      },
    ]);
  });

  it("moves ryo into the clan bank without changing reputation balances", async () => {
    const result = await (await callerAfter()).toBank({ clanId: CLAN, amount: 250 });
    expect(result.success).toBe(true);
    expect(await balances()).toEqual({
      money: MONEY - 250,
      reputationPoints: REPS,
      clanId: CLAN,
      bank: BANK + 250,
      repTreasury: TREASURY,
      logs: 0,
    });
  });

  const depositRaces: Array<
    [string, () => Promise<unknown>, Partial<Awaited<ReturnType<typeof balances>>>]
  > = [
    ["the member's pocket drains", () => setMember({ money: 100 }), { money: 100 }],
    ["the member leaves the clan", () => setMember({ clanId: null }), { clanId: null }],
    [
      "the member switches to another clan",
      () => setMember({ clanId: OTHER_CLAN }),
      { clanId: OTHER_CLAN },
    ],
    ["the clan is deleted", deleteClan, { bank: undefined, repTreasury: undefined }],
  ];
  for (const [label, race, changed] of depositRaces) {
    it(`deposits nothing when ${label} before the transfer`, async () => {
      const before = await balances();
      const result = await (await callerAfter(race)).toBank({
        clanId: CLAN,
        amount: 250,
      });
      expect(result).toEqual({ success: false, message: DEPOSIT_FAILED });
      expect(await balances()).toEqual({ ...before, ...changed });
    });
  }
});
