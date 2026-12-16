import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { KAGE_PRESTIGE_REQUIREMENT, VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import {
  actionLog,
  clan,
  mpvpBattleUser,
  userData,
  userRequest,
  village,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { fetchUpdatedUser } from "@/server/api/routers/profile";
import { insertClans, insertUsers } from "../../../../setup/factories";
import { beforeStatements } from "../../../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

describeWithDatabase("village expulsion clan cleanup", () => {
  beforeEach(async () => {
    await resetTables(actionLog, mpvpBattleUser, userRequest, clan, userData, village);
    const db = await getTestDatabase();
    await db.insert(village).values([
      {
        id: "old-village",
        name: "Old village",
        sector: 1,
        kageId: "",
        type: "VILLAGE",
      },
      {
        id: VILLAGE_SYNDICATE_ID,
        name: "Syndicate",
        sector: 2,
        kageId: "",
        type: "OUTLAW",
      },
    ]);
    await insertUsers([
      {
        userId: "expelled",
        villageId: "old-village",
        villagePrestige: -100,
        clanId: "old-clan",
        rank: "JONIN",
        status: "BATTLE",
        battleId: "expulsion-battle",
        joinedVillageAt: new Date(0),
      },
      {
        userId: "remaining",
        villageId: "old-village",
        clanId: "old-clan",
        rank: "JONIN",
      },
    ]);
    await insertClans([
      {
        id: "old-clan",
        name: "Old clan",
        villageId: "old-village",
        leaderId: "expelled",
      },
    ]);
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("retries clan cleanup after expulsion persisted and the first membership clear failed", async () => {
    const db = await getTestDatabase();
    const client = beforeStatements(db, userData, [
      async () => {},
      async () => {
        throw new Error("temporary clan cleanup failure");
      },
    ]);
    await expect(fetchUpdatedUser({ client, userId: "expelled" })).rejects.toThrow(
      "temporary clan cleanup failure",
    );
    const kicked = await db.query.userData.findFirst({
      where: eq(userData.userId, "expelled"),
    });
    expect(kicked).toMatchObject({
      isOutlaw: true,
      villageId: VILLAGE_SYNDICATE_ID,
      clanId: "old-clan",
    });
    const result = await fetchUpdatedUser({ client: db, userId: "expelled" });
    expect(result.user).toMatchObject({ isOutlaw: true, clanId: null, clan: null });
    expect(result.requiresUserRefresh).toBe(true);
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "expelled") }),
    ).toEqual(
      expect.objectContaining({
        clanId: null,
        joinedVillageAt: kicked?.joinedVillageAt,
      }),
    );
    expect(
      await db.query.clan.findFirst({ where: eq(clan.id, "old-clan") }),
    ).toMatchObject({ leaderId: "remaining" });
  });

  it("expels a player whose fractional prestige is not exact in the FLOAT column", async () => {
    const db = await getTestDatabase();
    // -6443.92 rounds in single-precision FLOAT storage and differs from its JS decimal value.
    await db
      .update(userData)
      .set({ status: "AWAKE", battleId: null, villagePrestige: -6443.92 })
      .where(eq(userData.userId, "expelled"));
    const result = await fetchUpdatedUser({ client: db, userId: "expelled" });
    expect(result.user).toMatchObject({
      isOutlaw: true,
      villageId: VILLAGE_SYNDICATE_ID,
    });
    const stored = await db.query.userData.findFirst({
      where: eq(userData.userId, "expelled"),
    });
    expect(stored).toMatchObject({ isOutlaw: true, villageId: VILLAGE_SYNDICATE_ID });
    expect(stored?.villagePrestige).toBeCloseTo(6443.92, 2);
    expect(result.user?.villagePrestige).toBe(stored?.villagePrestige);
  });

  it("returns the SQL-flipped prestige when negative prestige changes concurrently", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ status: "AWAKE", battleId: null, villagePrestige: -100 })
      .where(eq(userData.userId, "expelled"));
    const client = beforeStatements(
      db,
      userData,
      [
        async () => {
          await db
            .update(userData)
            .set({ villagePrestige: -250.5 })
            .where(eq(userData.userId, "expelled"));
        },
      ],
      { when: (values) => values.isOutlaw === true },
    );
    const result = await fetchUpdatedUser({ client, userId: "expelled" });
    const stored = await db.query.userData.findFirst({
      where: eq(userData.userId, "expelled"),
    });
    expect(stored).toMatchObject({
      isOutlaw: true,
      villageId: VILLAGE_SYNDICATE_ID,
      villagePrestige: 250.5,
    });
    expect(result.user).toMatchObject({
      isOutlaw: true,
      villageId: VILLAGE_SYNDICATE_ID,
      villagePrestige: 250.5,
    });
  });

  it("skips expulsion when prestige recovers to non-negative concurrently", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ status: "AWAKE", battleId: null, villagePrestige: -100 })
      .where(eq(userData.userId, "expelled"));
    const client = beforeStatements(
      db,
      userData,
      [
        async () => {
          await db
            .update(userData)
            .set({ villagePrestige: 0 })
            .where(eq(userData.userId, "expelled"));
        },
      ],
      { when: (values) => values.isOutlaw === true },
    );
    const result = await fetchUpdatedUser({ client, userId: "expelled" });
    const stored = await db.query.userData.findFirst({
      where: eq(userData.userId, "expelled"),
    });
    expect(stored).toMatchObject({
      isOutlaw: false,
      villageId: "old-village",
      villagePrestige: 0,
      clanId: "old-clan",
    });
    expect(result.user).toMatchObject({
      isOutlaw: false,
      villageId: "old-village",
      villagePrestige: 0,
      clanId: "old-clan",
    });
  });

  it.each([false, true])(
    "replaces an expelled Kage and preserves only an AI fallback office (AI %s)",
    async (isAi) => {
      const db = await getTestDatabase();
      await db
        .update(village)
        .set({ kageId: "expelled" })
        .where(eq(village.id, "old-village"));
      await db
        .update(userData)
        .set({ status: "AWAKE", battleId: null })
        .where(eq(userData.userId, "expelled"));
      await db
        .update(userData)
        .set({ isElder: true, isAi, villagePrestige: KAGE_PRESTIGE_REQUIREMENT })
        .where(eq(userData.userId, "remaining"));
      const result = await fetchUpdatedUser({ client: db, userId: "expelled" });
      expect(result.user?.villagePrestige).toBe(KAGE_PRESTIGE_REQUIREMENT);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, "expelled") }),
      ).toMatchObject({ villagePrestige: KAGE_PRESTIGE_REQUIREMENT });
      expect(
        await db.query.village.findFirst({ where: eq(village.id, "old-village") }),
      ).toMatchObject({ kageId: "remaining" });
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, "remaining") }),
      ).toMatchObject({ isElder: isAi });
    },
  );

  it("preserves a successor's office after they move to another village during expulsion", async () => {
    const db = await getTestDatabase();
    await db
      .update(village)
      .set({ kageId: "expelled" })
      .where(eq(village.id, "old-village"));
    await db
      .update(userData)
      .set({ status: "AWAKE", battleId: null })
      .where(eq(userData.userId, "expelled"));
    await db
      .update(userData)
      .set({ isElder: true, villagePrestige: KAGE_PRESTIGE_REQUIREMENT })
      .where(eq(userData.userId, "remaining"));
    const before = await db.query.village.findFirst({
      where: eq(village.id, "old-village"),
    });
    const client = beforeStatements(
      db,
      village,
      [
        async () => {
          // Selection has finished: the successor moves and receives an office before assignment.
          await db
            .update(userData)
            .set({ villageId: "new-village", isElder: true })
            .where(eq(userData.userId, "remaining"));
        },
      ],
      { operations: ["execute"] },
    );
    await fetchUpdatedUser({ client, userId: "expelled" });
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "remaining") }),
    ).toMatchObject({ villageId: "new-village", isElder: true });
    expect(
      await db.query.village.findFirst({ where: eq(village.id, "old-village") }),
    ).toMatchObject({ kageId: "expelled", leaderUpdatedAt: before?.leaderUpdatedAt });
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "expelled") }),
    ).toMatchObject({ isOutlaw: true, villageId: VILLAGE_SYNDICATE_ID });
  });

  it.each(["OUTLAW", "HIDEOUT", "STRONGHOLD"] as const)(
    "preserves an outlaw's %s faction",
    async (type) => {
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ isOutlaw: true, villageId: VILLAGE_SYNDICATE_ID, villagePrestige: 0 })
        .where(eq(userData.userId, "expelled"));
      await db.update(village).set({ type }).where(eq(village.id, "old-village"));
      const result = await fetchUpdatedUser({ client: db, userId: "expelled" });
      expect(result.user?.clanId).toBe("old-clan");
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, "expelled") }),
      ).toMatchObject({ clanId: "old-clan" });
    },
  );
});
