import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { MAX_SKILL_POINTS } from "@/drizzle/constants";
import {
  anbuSquad,
  bloodline,
  bloodlineRolls,
  clan,
  item,
  jutsu,
  sageMode,
  sageModeRolls,
  staffAudit,
  storeUserIdAlias,
  userData,
  userItem,
  userJutsu,
  village,
  villageStructure,
  war,
} from "@/drizzle/schema";
import { updateContentWithAudit } from "@/queries/contentAudit";
import { listPublicStaffAudit } from "@/queries/staffAudit";
import {
  prepareContentAudit,
  runContentAuditDeletion,
} from "@/server/utils/contentAudit";
import * as discordSync from "@/server/utils/discord/sync";
import { updateRewards } from "@/server/utils/questRewards";
import { PostProcessedRewardSchema } from "@/validators/rewards";
import { deferred } from "../../setup/deferred";
import {
  insertClans,
  insertItems,
  insertJutsus,
  insertUserItems,
  insertUsers,
} from "../../setup/factories";
import {
  beforeStatements,
  inTransactions,
  interceptExecute,
  pollUntil,
  sqlText,
} from "../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

describeWithDatabase("staff gameplay benefits and definition revisions", () => {
  beforeEach(async () => {
    await resetTables(
      staffAudit,
      storeUserIdAlias,
      userItem,
      item,
      userJutsu,
      jutsu,
      bloodlineRolls,
      bloodline,
      sageModeRolls,
      sageMode,
      clan,
      anbuSquad,
      war,
      villageStructure,
      village,
      userData,
    );
    await insertUsers([
      { userId: "editor", role: "OWNER" },
      { userId: "staff", role: "CONTENT", skillPoints: MAX_SKILL_POINTS - 1 },
      { userId: "former", role: "USER", staffAuditTracked: true },
      { userId: "player", role: "USER" },
    ]);
    await insertItems([{ id: "ore", name: "Ore", canStack: true, stackSize: 100 }]);
    await insertUserItems([
      { id: "staff-stack", userId: "staff", itemId: "ore", quantity: 10 },
      { id: "former-stack", userId: "former", itemId: "ore", quantity: 10 },
      { id: "player-stack", userId: "player", itemId: "ore", quantity: 10 },
    ]);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await (await getTestDatabase()).execute(
      sql`DROP TRIGGER IF EXISTS fail_staff_benefit_receipt`,
    );
  });

  it("publishes a definition edit for its editor and current/former staff owners without ordinary ownership", async () => {
    const db = await getTestDatabase();
    const entry = await db.query.item.findFirst({ where: eq(item.id, "ore") });
    const receipt = await prepareContentAudit(db, "editor", "item", entry!, {});
    expect(
      (
        await updateContentWithAudit(
          db,
          item,
          { name: "Refined ore" },
          eq(item.id, "ore"),
          receipt!,
        )
      ).rowsAffected,
    ).toBeGreaterThan(0);
    const rows = await listPublicStaffAudit(db, { limit: 50 });
    expect(rows.map((row) => row.targetId).sort()).toEqual(
      [null, "former", "staff"].sort(),
    );
    expect(rows.every((row) => row.kind === "CONTENT_CHANGE")).toBe(true);
    expect(
      await listPublicStaffAudit(db, { participantId: "staff", limit: 50 }),
    ).toHaveLength(1);
    expect(
      await listPublicStaffAudit(db, { participantId: "player", limit: 50 }),
    ).toHaveLength(0);
  });

  it("keeps stale content saves pending and preserves the newer definition", async () => {
    const db = await getTestDatabase();
    const entry = await db.query.item.findFirst({ where: eq(item.id, "ore") });
    const receipt = await prepareContentAudit(db, "editor", "item", entry!, {});
    await db
      .update(item)
      .set({
        name: "Concurrent edit",
        updatedAt: new Date(entry!.updatedAt.getTime() + 1),
      })
      .where(eq(item.id, "ore"));
    expect(
      (
        await updateContentWithAudit(
          db,
          item,
          { name: "Stale edit" },
          eq(item.id, "ore"),
          receipt!,
        )
      ).rowsAffected,
    ).toBe(0);
    expect(await listPublicStaffAudit(db, { limit: 50 })).toHaveLength(0);
    expect((await db.query.item.findFirst({ where: eq(item.id, "ore") }))!.name).toBe(
      "Concurrent edit",
    );
  });

  it("withholds hidden definition IDs, names and editor content", async () => {
    const db = await getTestDatabase();
    const entry = await db.query.item.findFirst({ where: eq(item.id, "ore") });
    const receipt = await prepareContentAudit(
      db,
      "editor",
      "item",
      { ...entry!, hidden: true },
      { hidden: true },
    );
    await updateContentWithAudit(
      db,
      item,
      { description: "Unreleased reward details", hidden: true },
      eq(item.id, "ore"),
      receipt!,
    );
    const rows = await listPublicStaffAudit(db, { limit: 50 });
    expect(rows[0]!.sourceId).toBeNull();
    expect(rows[0]!.assets[0]!.definitionId).toHaveLength(64);
    expect(JSON.stringify(rows)).not.toContain('"ore"');
    expect(JSON.stringify(rows)).not.toContain("Unreleased reward details");
    expect(rows[0]!.assets[0]!.name).toBeUndefined();
  });

  it("rolls back a definition write if its receipt cannot commit", async () => {
    const db = await getTestDatabase();
    const entry = await db.query.item.findFirst({ where: eq(item.id, "ore") });
    const receipt = await prepareContentAudit(db, "editor", "item", entry!, {});
    await db.execute(
      sql`CREATE TRIGGER fail_staff_benefit_receipt BEFORE UPDATE ON StaffAudit FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Receipt rejected'`,
    );
    await expect(
      updateContentWithAudit(
        db,
        item,
        { name: "Uncommitted ore" },
        eq(item.id, "ore"),
        receipt!,
      ),
    ).rejects.toThrow();
    expect((await db.query.item.findFirst({ where: eq(item.id, "ore") }))!.name).toBe(
      "Ore",
    );
    expect(await listPublicStaffAudit(db, { limit: 50 })).toHaveLength(0);
  });

  it("publishes content deletion only when the reviewed revision is deleted", async () => {
    const db = await getTestDatabase();
    const entry = await db.query.item.findFirst({ where: eq(item.id, "ore") });
    expect(
      await runContentAuditDeletion(db, "editor", "item", entry!, (tx) =>
        tx
          .delete(item)
          .where(and(eq(item.id, "ore"), eq(item.updatedAt, entry!.updatedAt))),
      ),
    ).toBe(true);
    const rows = await listPublicStaffAudit(db, { participantId: "staff", limit: 50 });
    expect(rows[0]!.assets[0]).toMatchObject({
      operation: "remove",
      definitionId: "ore",
    });
    expect(rows[0]!.changes[0]!.after).toBeNull();
  });

  it.each([false, true])(
    "records actual capped rewards and item top-ups, reusing an existing transaction (%p)",
    async (inTransaction) => {
      const db = await getTestDatabase();
      const user = await db.query.userData.findFirst({
        where: eq(userData.userId, "staff"),
      });
      const pay = (client: typeof db) =>
        updateRewards({
          client,
          user: user!,
          inTransaction,
          reason: "Private support evidence",
          auditSourceId: "quest-123",
          rewards: PostProcessedRewardSchema.parse({
            reward_money: 7,
            reward_skillpoints: 10,
            reward_items: ["ore", "ore", "ore"],
          }),
        });
      const result = inTransaction ? await db.transaction(pay) : await pay(db);
      expect(result.items).toMatchObject([{ id: "ore", quantity: 3 }]);
      const rows = await listPublicStaffAudit(db, {
        participantId: "staff",
        limit: 50,
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]!.kind).toBe("REWARD_GRANT");
      expect(rows[0]!.sourceId).toBe("quest-123");
      expect(rows[0]!.changes).toContainEqual({
        field: "skillPoints",
        effect: "delta",
        before: null,
        after: 1,
      });
      expect(rows[0]!.changes).toContainEqual({
        field: "money",
        effect: "delta",
        before: null,
        after: 7,
      });
      expect(rows[0]!.assets).toContainEqual(
        expect.objectContaining({
          type: "item",
          instanceId: "staff-stack",
          quantity: 3,
        }),
      );
      expect(JSON.stringify(rows)).not.toContain("Private support evidence");
    },
  );

  it("continues tracking gameplay rewards after demotion", async () => {
    const db = await getTestDatabase();
    const user = await db.query.userData.findFirst({
      where: eq(userData.userId, "former"),
    });
    await updateRewards({
      client: db,
      user: user!,
      reason: "QUEST",
      rewards: PostProcessedRewardSchema.parse({ reward_money: 3 }),
    });
    expect(
      await listPublicStaffAudit(db, { participantId: "former", limit: 50 }),
    ).toHaveLength(1);
  });

  it.each(["success", "retry", "rollback"] as const)(
    "schedules staff reward Discord sync only after commit (%s)",
    async (outcome) => {
      const db = await getTestDatabase();
      const user = await db.query.userData.findFirst({
        where: eq(userData.userId, "staff"),
      });
      let attempts = 0;
      const client = inTransactions(db, (tx) =>
        beforeStatements(
          tx,
          staffAudit,
          [
            () => {
              attempts++;
              if (outcome === "rollback") throw new Error("Receipt rejected");
              if (outcome === "retry" && attempts === 1)
                throw new Error("Deadlock found when publishing reward");
            },
          ],
          { when: (values) => "changes" in values },
        ),
      );
      const committed: Promise<{ rank: string | undefined; receipts: number }>[] = [];
      const sync = vi
        .spyOn(discordSync, "scheduleDiscordSync")
        .mockImplementation(() => {
          committed.push(
            Promise.all([
              db.query.userData.findFirst({ where: eq(userData.userId, "staff") }),
              listPublicStaffAudit(db, { participantId: "staff", limit: 10 }),
            ]).then(([row, receipts]) => ({
              rank: row?.rank,
              receipts: receipts.length,
            })),
          );
        });
      const payout = updateRewards({
        client,
        user: user!,
        reason: "QUEST",
        rewards: PostProcessedRewardSchema.parse({ reward_rank: "CHUNIN" }),
      });
      if (outcome === "rollback") {
        await expect(payout).rejects.toThrow("Receipt rejected");
        expect(sync).not.toHaveBeenCalled();
        expect(
          (await db.query.userData.findFirst({ where: eq(userData.userId, "staff") }))
            ?.rank,
        ).toBe(user!.rank);
      } else {
        await payout;
        expect(sync).toHaveBeenCalledTimes(1);
        expect(sync).toHaveBeenCalledWith(client, "staff");
        expect(await Promise.all(committed)).toEqual([{ rank: "CHUNIN", receipts: 1 }]);
      }
      expect(attempts).toBe(outcome === "retry" ? 2 : 1);
    },
  );

  it("rolls back staff value delivery when receipt publication fails", async () => {
    const db = await getTestDatabase();
    const user = await db.query.userData.findFirst({
      where: eq(userData.userId, "staff"),
    });
    await db.execute(
      sql`CREATE TRIGGER fail_staff_benefit_receipt BEFORE UPDATE ON StaffAudit FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Receipt rejected'`,
    );
    await expect(
      updateRewards({
        client: db,
        user: user!,
        reason: "QUEST",
        rewards: PostProcessedRewardSchema.parse({
          reward_money: 7,
          reward_items: ["ore"],
        }),
      }),
    ).rejects.toThrow();
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "staff") }))!
        .money,
    ).toBe(user!.money);
    expect(
      (await db.query.userItem.findFirst({ where: eq(userItem.id, "staff-stack") }))!
        .quantity,
    ).toBe(10);
    expect(await db.select().from(staffAudit)).toHaveLength(0);
  });

  it("keeps ordinary rewards outside the ledger and adds no audit transaction", async () => {
    const db = await getTestDatabase();
    const user = await db.query.userData.findFirst({
      where: eq(userData.userId, "player"),
    });
    const noTransaction = new Proxy(db, {
      get(target, property, receiver) {
        if (property === "transaction")
          throw new Error("Ordinary reward opened an audit transaction");
        return Reflect.get(target, property, receiver);
      },
    });
    await updateRewards({
      client: noTransaction,
      user: user!,
      reason: "QUEST",
      rewards: PostProcessedRewardSchema.parse({ reward_money: 7 }),
    });
    expect(await db.select().from(staffAudit)).toHaveLength(0);
  });
  it.each([false, true])(
    "publishes account-only uncapped/capped rewards without an explicit transaction (capped %p)",
    async (capped) => {
      const db = await getTestDatabase();
      const user = await db.query.userData.findFirst({
        where: eq(userData.userId, "staff"),
      });
      const client = new Proxy(db, {
        get(target, property, receiver) {
          if (property === "transaction")
            throw new Error("Scalar payout opened a transaction");
          return Reflect.get(target, property, receiver);
        },
      });
      await updateRewards({
        client,
        user: user!,
        reason: "QUEST",
        rewards: PostProcessedRewardSchema.parse(
          capped ? { reward_skillpoints: 10 } : { reward_money: 7.4, reward_exp: 8.5 },
        ),
      });
      const [receipt] = await listPublicStaffAudit(db, {
        participantId: "staff",
        limit: 50,
      });
      expect(receipt!.changes).toContainEqual({
        field: capped ? "skillPoints" : "money",
        effect: "delta",
        before: null,
        after: capped ? 1 : 7,
      });
      if (!capped)
        expect(receipt!.changes).toContainEqual({
          field: "experience",
          effect: "delta",
          before: null,
          after: 8,
        });
    },
  );

  it("takes its scalar cap snapshot after a blocking writer commits", async () => {
    const db = await getTestDatabase();
    const user = await db.query.userData.findFirst({
      where: eq(userData.userId, "staff"),
    });
    const held = deferred();
    const release = deferred();
    const submitted = deferred();
    let blocker: Promise<void> | undefined;
    const client = interceptExecute(db, async (query, run) => {
      if (!sqlText(query).includes("rewardSnapshot")) return run();
      blocker = db.transaction(async (tx) => {
        await tx
          .update(userData)
          .set({ skillPoints: MAX_SKILL_POINTS - 2 })
          .where(eq(userData.userId, "staff"));
        held.resolve();
        await release.promise;
      });
      await held.promise;
      const running = run();
      submitted.resolve();
      return running;
    });
    const payout = updateRewards({
      client,
      user: user!,
      reason: "QUEST",
      rewards: PostProcessedRewardSchema.parse({ reward_skillpoints: 10 }),
    });
    try {
      await submitted.promise;
      expect(
        await pollUntil(
          async () => {
            const [rows] = (await db.execute(
              sql`SELECT COUNT(*) AS waiting FROM information_schema.processlist WHERE DB = DATABASE() AND INFO LIKE 'UPDATE %UserData%' `,
            )) as unknown as [{ waiting: number }[]];
            return Number(rows[0]?.waiting) > 0;
          },
          { attempts: 1000, intervalMs: 1 },
        ),
      ).toBe(true);
    } finally {
      release.resolve();
      await blocker;
      await payout;
    }
    const [receipt] = await listPublicStaffAudit(db, {
      participantId: "staff",
      limit: 50,
    });
    expect(receipt!.changes).toContainEqual({
      field: "skillPoints",
      effect: "delta",
      before: null,
      after: 2,
    });
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "staff") }))!
        .skillPoints,
    ).toBe(MAX_SKILL_POINTS);
  });

  it("commits neither scalar value nor receipt when its joined statement fails", async () => {
    const db = await getTestDatabase();
    const user = await db.query.userData.findFirst({
      where: eq(userData.userId, "staff"),
    });
    await db.execute(
      sql`CREATE TRIGGER fail_staff_benefit_receipt BEFORE UPDATE ON StaffAudit FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Receipt rejected'`,
    );
    await expect(
      updateRewards({
        client: db,
        user: user!,
        reason: "QUEST",
        rewards: PostProcessedRewardSchema.parse({ reward_money: 7 }),
      }),
    ).rejects.toThrow();
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "staff") }))!
        .money,
    ).toBe(user!.money);
    expect(
      await listPublicStaffAudit(db, { participantId: "staff", limit: 50 }),
    ).toHaveLength(0);
  });

  it("redacts every hidden reward definition while retaining actual item copy IDs", async () => {
    const db = await getTestDatabase();
    await db.update(item).set({ hidden: true }).where(eq(item.id, "ore"));
    await insertJutsus([
      { id: "hidden-jutsu", name: "Hidden technique", hidden: true },
    ]);
    await db.insert(bloodline).values({
      id: "hidden-bloodline",
      name: "Hidden lineage",
      image: "blood.png",
      description: "Unreleased",
      effects: [],
      rank: "D",
      hidden: true,
    });
    await db.insert(sageMode).values({
      id: "hidden-mode",
      name: "Hidden mode",
      image: "mode.png",
      description: "Unreleased",
      hidden: true,
    });
    const user = await db.query.userData.findFirst({
      where: eq(userData.userId, "staff"),
    });
    await updateRewards({
      client: db,
      user: user!,
      reason: "QUEST",
      rewards: PostProcessedRewardSchema.parse({
        reward_items: ["ore"],
        reward_jutsus: ["hidden-jutsu"],
        reward_bloodlines: ["hidden-bloodline"],
        reward_sage_modes: ["hidden-mode"],
      }),
    });
    const [receipt] = await listPublicStaffAudit(db, {
      participantId: "staff",
      limit: 50,
    });
    expect(receipt!.assets).toHaveLength(4);
    expect(
      receipt!.assets.every(
        (entry) => entry.definitionId.length === 64 && entry.name === undefined,
      ),
    ).toBe(true);
    expect(receipt!.assets.find((entry) => entry.type === "item")!.instanceId).toBe(
      "staff-stack",
    );
    expect(JSON.stringify(receipt)).not.toContain("hidden-jutsu");
    expect(JSON.stringify(receipt)).not.toContain("Hidden lineage");
  });

  it("records confirmed shared group grants and suppresses rewards whose groups are missing", async () => {
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "village", name: "Village", sector: 201, kageId: "editor" });
    await insertClans([{ id: "clan" }]);
    await db.insert(anbuSquad).values({
      id: "anbu",
      name: "ANBU",
      image: "",
      villageId: "village",
      kageOrderId: "order",
      leaderOrderId: "leader-order",
    });
    await db
      .update(userData)
      .set({ villageId: "village", clanId: "clan", anbuId: "anbu" })
      .where(eq(userData.userId, "staff"));
    const user = await db.query.userData.findFirst({
      where: eq(userData.userId, "staff"),
    });
    const rewards = PostProcessedRewardSchema.parse({
      reward_tokens: 3,
      reward_clanpoints: 4,
      reward_anbupoints: 5,
    });
    await updateRewards({ client: db, user: user!, reason: "QUEST", rewards });
    const [receipt] = await listPublicStaffAudit(db, {
      participantId: "staff",
      limit: 50,
    });
    expect(receipt!.changes).toEqual(
      expect.arrayContaining([
        { field: "villageTokens", effect: "delta", before: null, after: 3 },
        { field: "clanPoints", effect: "delta", before: null, after: 4 },
        { field: "anbuPoints", effect: "delta", before: null, after: 5 },
      ]),
    );
    await db.delete(village);
    await db.delete(clan);
    await db.delete(anbuSquad);
    await updateRewards({ client: db, user: user!, reason: "QUEST", rewards });
    expect(
      await listPublicStaffAudit(db, { participantId: "staff", limit: 50 }),
    ).toHaveLength(1);
  });

  it("splits a valid large bundle into correlated receipts without dropping copy facts", async () => {
    const db = await getTestDatabase();
    await insertItems([{ id: "single", name: "Single", canStack: false }]);
    await insertJutsus([{ id: "technique", name: "Technique" }]);
    const user = await db.query.userData.findFirst({
      where: eq(userData.userId, "staff"),
    });
    await updateRewards({
      client: db,
      user: user!,
      reason: "QUEST",
      rewards: PostProcessedRewardSchema.parse({
        reward_items: Array(2000).fill("single"),
        reward_jutsus: ["technique"],
      }),
    });
    const rows = await listPublicStaffAudit(db, { participantId: "staff", limit: 50 });
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((entry) => entry.correlationId)).size).toBe(1);
    expect(rows.reduce((total, entry) => total + entry.assets.length, 0)).toBe(2001);
  });

  it("keeps account-only caller overrides in the atomic scalar path", async () => {
    const db = await getTestDatabase();
    const user = await db.query.userData.findFirst({
      where: eq(userData.userId, "staff"),
    });
    const client = new Proxy(db, {
      get(target, property, receiver) {
        if (property === "transaction")
          throw new Error("Account override opened a transaction");
        return Reflect.get(target, property, receiver);
      },
    });
    await updateRewards({
      client,
      user: user!,
      reason: "QUEST",
      postClaimUserDataPatch: { money: sql`${userData.money} + 2` },
      rewards: PostProcessedRewardSchema.parse({ reward_money: 7 }),
    });
    const [receipt] = await listPublicStaffAudit(db, {
      participantId: "staff",
      limit: 50,
    });
    expect(receipt!.changes).toContainEqual({
      field: "money",
      effect: "delta",
      before: null,
      after: 2,
    });
  });

  it("records actual capped war rewards rather than the requested amounts", async () => {
    const db = await getTestDatabase();
    await db.insert(village).values(
      ["attacker", "defender"].map((id, i) => ({
        id,
        name: id,
        sector: 201 + i,
        kageId: `${id}-kage`,
        tokens: 1000,
      })),
    );
    await db.insert(villageStructure).values(
      ["attacker", "defender"].map((id) => ({
        id: `${id}/townhall`,
        name: "Town Hall",
        route: "/townhall",
        image: "",
        villageId: id,
        curSp: 1000,
      })),
    );
    await db.insert(war).values({
      id: "war",
      type: "VILLAGE_WAR",
      status: "ACTIVE",
      sector: 201,
      attackerVillageId: "attacker",
      defenderVillageId: "defender",
      attackerWarHealth: 119,
      defenderWarHealth: 9,
      attackerWarHealthMax: 120,
      defenderWarHealthMax: 120,
      defenderShrineHp: 0,
    });
    await db
      .update(userData)
      .set({ villageId: "attacker" })
      .where(eq(userData.userId, "staff"));
    const user = await db.query.userData.findFirst({
      where: eq(userData.userId, "staff"),
    });
    await updateRewards({
      client: db,
      user: user!,
      reason: "QUEST",
      rewards: PostProcessedRewardSchema.parse({
        reward_war_damage: 50,
        reward_war_healing: 50,
      }),
    });
    const [receipt] = await listPublicStaffAudit(db, {
      participantId: "staff",
      limit: 50,
    });
    expect(receipt!.changes).toContainEqual({
      field: "warDamage",
      effect: "delta",
      before: null,
      after: 9,
    });
    expect(receipt!.changes).toContainEqual({
      field: "warHealing",
      effect: "delta",
      before: null,
      after: 1,
    });
  });
});
