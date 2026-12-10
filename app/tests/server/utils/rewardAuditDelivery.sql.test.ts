import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  item,
  recruitmentRewards,
  recruitRankMilestone,
  recruitReferral,
  sageMode,
  sageModeRolls,
  staffAudit,
  storeUserIdAlias,
  title,
  userData,
  userItem,
  userTitle,
  village,
  villageStructure,
  war,
} from "@/drizzle/schema";
import type { GetRewardResult } from "@/libs/quest/rewards";
import type { DrizzleClient } from "@/server/db";
import { updateRewards } from "@/server/utils/questRewards";
import { awardRecruitRankMilestones } from "@/server/utils/recruitment";
import { PostProcessedRewardSchema } from "@/validators/rewards";
import { insertItems, insertUsers } from "../../setup/factories";
import {
  aroundStatements,
  beforeStatements,
  inTransactions,
  overrideQuery,
} from "../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  lockWaitObserved,
  resetTables,
} from "../../setup/testDatabase";

describeWithDatabase("reward audit delivery boundaries", () => {
  beforeEach(async () => {
    await resetTables(
      staffAudit,
      storeUserIdAlias,
      userTitle,
      title,
      sageModeRolls,
      sageMode,
      recruitReferral,
      recruitRankMilestone,
      recruitmentRewards,
      userItem,
      item,
      war,
      villageStructure,
      village,
      userData,
    );
    await insertUsers([
      { userId: "staff", role: "CONTENT", money: 0, villagePrestige: 128 },
      { userId: "player", role: "USER", money: 0 },
      { userId: "recruiter", role: "USER", villagePrestige: 0, reputationPoints: 0 },
      { userId: "recruit", role: "USER", recruiterId: "recruiter", villagePrestige: 0 },
    ]);
  });
  const account = async (id: string) =>
    (await getTestDatabase()).query.userData.findFirst({
      where: eq(userData.userId, id),
    });
  const pay = async (
    client: DrizzleClient,
    id: string,
    data: Partial<GetRewardResult>,
  ) =>
    updateRewards({
      client,
      user: (await account(id))!,
      reason: "QUEST",
      rewards: PostProcessedRewardSchema.parse(data),
    });

  it.each([-0.000001, -0.25])(
    "records FLOAT deltas only when stored prestige changes (%p)",
    async (amount) => {
      const db = await getTestDatabase();
      await pay(db, "staff", { reward_prestige: amount });
      const receipt = await db.query.staffAudit.findFirst();
      const expected = amount === -0.25 ? -0.25 : undefined;
      expect((await account("staff"))!.villagePrestige).toBe(128 + (expected ?? 0));
      expect(
        receipt!.changes.find((entry) => entry.field === "villagePrestige")?.after,
      ).toBe(expected);
      expect(receipt!.isPublic).toBe(expected !== undefined);
    },
  );

  it.each([false, true])(
    "delivers an owed payout after a concurrent ban (assets %p)",
    async (assets) => {
      const db = await getTestDatabase();
      await insertItems([{ id: "ore", name: "Ore" }]);
      const user = (await account("staff"))!;
      await db
        .update(userData)
        .set({ isBanned: true })
        .where(eq(userData.userId, "staff"));
      await updateRewards({
        client: db,
        user,
        reason: "QUEST",
        rewards: PostProcessedRewardSchema.parse({
          reward_money: 5,
          reward_items: assets ? ["ore"] : [],
        }),
      });
      expect((await account("staff"))!.money).toBe(5);
      const receipts = await db.query.staffAudit.findMany();
      expect(receipts).toHaveLength(1);
      expect(receipts[0]!.appliedAt).not.toBeNull();
      expect(await db.query.userItem.findMany()).toHaveLength(assets ? 1 : 0);
    },
  );

  it.each([
    [false, false],
    [true, false],
    [true, true],
  ])(
    "reclassifies promotion before ordinary side effects (assets %p, transaction %p)",
    async (assets, inTransaction) => {
      const db = await getTestDatabase();
      await insertItems([{ id: "ore", name: "Ore" }]);
      const user = (await account("player"))!;
      const deliver = (database: DrizzleClient) =>
        updateRewards({
          client: beforeStatements(
            database,
            userData,
            [
              async () => {
                await db
                  .update(userData)
                  .set({ staffAccount: true, staffAuditTracked: true })
                  .where(eq(userData.userId, "player"));
              },
            ],
            { when: (values) => "money" in values },
          ),
          user,
          reason: "QUEST",
          inTransaction,
          rewards: PostProcessedRewardSchema.parse({
            reward_money: 5,
            reward_items: assets ? ["ore"] : [],
          }),
        });
      if (inTransaction) await db.transaction(deliver);
      else await deliver(db);
      expect((await account("player"))!.money).toBe(5);
      const receipts = await db.query.staffAudit.findMany();
      expect(receipts).toHaveLength(1);
      expect(receipts[0]!.isPublic).toBe(true);
      expect(receipts[0]!.changes).toContainEqual({
        field: "money",
        effect: "delta",
        before: null,
        after: 5,
      });
      expect(await db.query.userItem.findMany()).toHaveLength(assets ? 1 : 0);
      expect(receipts[0]!.assets).toHaveLength(assets ? 1 : 0);
    },
  );

  it("reclassifies a recruiter promoted after their reward lookup", async () => {
    const db = await getTestDatabase();
    let changed = false;
    const client = overrideQuery(db, "userData", {
      findFirst: async (read, ...args) => {
        const result = await read(...args);
        if (!changed) {
          changed = true;
          await db
            .update(userData)
            .set({ staffAccount: true, staffAuditTracked: true })
            .where(eq(userData.userId, "recruiter"));
        }
        return result;
      },
    });
    await pay(client, "recruit", { reward_prestige: 100 });
    expect(changed).toBe(true);
    const receipts = await db.query.staffAudit.findMany();
    expect(receipts).toHaveLength(1);
    expect(receipts[0]!.kind).toBe("RECRUITMENT_REWARD");
    expect(receipts[0]!.targetId).toBe("recruiter");
    expect(receipts[0]!.appliedAt).not.toBeNull();
    expect((await account("recruiter"))!.villagePrestige).toBe(10);
    expect(await db.query.recruitmentRewards.findMany()).toHaveLength(1);
  });

  it("classifies a milestone recruiter from the protected payment state", async () => {
    const db = await getTestDatabase();
    await db.insert(recruitReferral).values({
      recruitUserId: "recruit",
      recruiterId: "recruiter",
      isEligible: true,
      eligibilityReason: "IP_NOT_SHARED",
    });
    const client = inTransactions(db, (tx) =>
      beforeStatements(
        tx,
        userData,
        [
          async () => {
            await db
              .update(userData)
              .set({ staffAccount: true, staffAuditTracked: true })
              .where(eq(userData.userId, "recruiter"));
          },
        ],
        { operations: ["select"] },
      ),
    );
    const result = await awardRecruitRankMilestones({
      client,
      recruitUserId: "recruit",
      recruiterId: "recruiter",
      rank: "GENIN",
    });
    expect(result[0]!.status).toBe("PAID");
    expect(await db.query.staffAudit.findMany()).toHaveLength(1);
    expect((await account("recruiter"))!.reputationPoints).toBe(result[0]!.reputation);
  });

  it("uses current Sage Mode visibility at protected selection", async () => {
    const db = await getTestDatabase();
    await db.insert(sageMode).values({
      id: "sage",
      name: "Hidden mode",
      image: "x",
      description: "x",
      hidden: false,
    });
    const client = inTransactions(db, (tx) =>
      beforeStatements(
        tx,
        sageMode,
        [
          async () => {
            await db
              .update(sageMode)
              .set({ hidden: true })
              .where(eq(sageMode.id, "sage"));
          },
        ],
        { operations: ["select"] },
      ),
    );
    await pay(client, "staff", { reward_sage_modes: ["sage"] });
    const receipt = await db.query.staffAudit.findFirst();
    expect(receipt!.assets[0]!.definitionId).not.toBe("sage");
    expect(receipt!.assets[0]!.name).toBeUndefined();
    expect((await account("staff"))!.sageModeId).toBe("sage");
  });

  it.each([true, false])(
    "holds grant definition visibility through publication (Sage Mode %p)",
    async (isSage) => {
      const db = await getTestDatabase();
      if (isSage)
        await db.insert(sageMode).values({
          id: "definition",
          name: "Granted definition",
          image: "x",
          description: "x",
          hidden: false,
        });
      else
        await db.insert(title).values({ id: "definition", name: "Granted definition" });
      let change: Promise<unknown> | undefined;
      const client = inTransactions(db, (tx) =>
        aroundStatements(
          tx,
          isSage ? sageMode : title,
          async (run) => {
            const selected = await run();
            if (!change) {
              change = isSage
                ? Promise.resolve(
                    db
                      .update(sageMode)
                      .set({ hidden: true })
                      .where(eq(sageMode.id, "definition")),
                  )
                : Promise.resolve(
                    db
                      .update(title)
                      .set({ archived: true })
                      .where(eq(title.id, "definition")),
                  );
              expect(
                await lockWaitObserved({
                  table: isSage ? "SageMode" : "Title",
                  heldLockData: "definition",
                }),
              ).toBe(true);
            }
            return selected;
          },
          { operations: ["select"] },
        ),
      );
      try {
        const result = await pay(
          client,
          "staff",
          isSage
            ? { reward_sage_modes: ["definition"] }
            : { reward_titles: ["definition"] },
        );
        expect(isSage ? result.sageModes : result.titles).toHaveLength(1);
      } finally {
        await change;
      }
      const receipt = await db.query.staffAudit.findFirst();
      expect(receipt!.assets[0]!.definitionId).toBe("definition");
      expect(
        isSage
          ? (await db.query.sageMode.findFirst())!.hidden
          : (await db.query.title.findFirst())!.archived,
      ).toBe(true);
    },
  );

  it("does not report a title archived before protected grant selection", async () => {
    const db = await getTestDatabase();
    await db.insert(title).values({ id: "title", name: "Title" });
    const client = inTransactions(db, (tx) =>
      beforeStatements(
        tx,
        title,
        [
          async () => {
            await db.update(title).set({ archived: true }).where(eq(title.id, "title"));
          },
        ],
        { operations: ["select"] },
      ),
    );
    const result = await pay(client, "staff", { reward_titles: ["title"] });
    expect(result.titles).toHaveLength(0);
    expect(await db.query.userTitle.findMany()).toHaveLength(0);
    expect((await db.query.staffAudit.findFirst())!.assets).toHaveLength(0);
  });

  it("does not record damage when a war ended before its protected baseline", async () => {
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
      attackerWarHealth: 100,
      defenderWarHealth: 100,
      attackerWarHealthMax: 120,
      defenderWarHealthMax: 120,
      defenderShrineHp: 0,
    });
    await db
      .update(userData)
      .set({ villageId: "attacker" })
      .where(eq(userData.userId, "staff"));
    const client = inTransactions(db, (tx) =>
      beforeStatements(
        tx,
        war,
        [
          async () => {
            await db
              .update(war)
              .set({ defenderWarHealth: 120, endedAt: new Date() })
              .where(eq(war.id, "war"));
          },
        ],
        { operations: ["select"] },
      ),
    );
    await pay(client, "staff", { reward_war_damage: 10 });
    expect((await db.query.war.findFirst())!.defenderWarHealth).toBe(120);
    expect(
      (await db.query.staffAudit.findFirst())!.changes.some(
        (entry) => entry.field === "warDamage",
      ),
    ).toBe(false);
  });
});
