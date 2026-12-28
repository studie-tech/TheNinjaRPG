import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { COST_SKILL_RESET } from "@/drizzle/constants";
import { actionLog, skillTree, userData, userSkill } from "@/drizzle/schema";
import { skillTreeRouter } from "@/server/api/routers/skillTree";
import { insertUsers } from "../../../setup/factories";
import {
  beforeStatements,
  beforeTransaction,
  failStatements,
  inTransactions,
} from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const userId = "skill-resetter";

/** Reset with one activated skill, unless the test says the tree is empty. */
const reset = async (input?: { expectFree: boolean }, hasSkill = true) => {
  const db = await getTestDatabase();
  await db.delete(userSkill);
  if (hasSkill)
    await db.insert(userSkill).values({ id: "learned", userId, skillId: "skill" });
  return callerForDatabase(skillTreeRouter, userId, db).resetSkillPoints(input);
};

describeWithDatabase("skill point resets", () => {
  beforeEach(async () => {
    await resetTables(actionLog, userSkill, skillTree, userData);
    await (await getTestDatabase())
      .insert(skillTree)
      .values({ id: "skill", name: "Skill", image: "", description: "", effects: [] });
  });

  it("names no supporter tier for the reset every account gets", async () => {
    await insertUsers([{ userId, username: "Resetter", federalStatus: "NONE" }]);
    const result = await reset();
    expect(result.message).toBe("Skill points reset! (Free monthly allowance)");
    expect(result.resetInfo).toEqual({
      isFree: false,
      freeResetsUsed: 1,
      freeResetsRemaining: 0,
    });
    const caller = callerForDatabase(skillTreeRouter, userId, await getTestDatabase());
    expect(await caller.getResetInfo()).toEqual(result.resetInfo);
    const [log] = await (await getTestDatabase())
      .select()
      .from(actionLog)
      .where(eq(actionLog.userId, userId));
    expect(log?.relatedMsg).toBe("Free monthly allowance");
  });

  it("names the supporter tier when it made the reset free", async () => {
    await insertUsers([{ userId, username: "Resetter", federalStatus: "GOLD" }]);
    expect((await reset()).message).toBe(
      "Skill points reset! (Free monthly allowance)",
    );
    expect((await reset()).message).toBe(
      "Skill points reset! (Free for GOLD supporter)",
    );
  });

  it("charges once and revokes active and unclaimed special skills during a purchase", async () => {
    await insertUsers([
      { userId, username: "Resetter", reputationPoints: 100, skillPoints: 3 },
    ]);
    await reset({ expectFree: true });
    const db = await getTestDatabase();
    const special = {
      image: "",
      description: "",
      effects: [],
      skillType: "SPECIAL" as const,
    };
    await db.insert(skillTree).values([
      { ...special, id: "active", name: "Active" },
      { ...special, id: "unlock", name: "Unlock" },
    ]);
    await db.insert(userSkill).values([
      { id: "first", userId, skillId: "skill" },
      { id: "active", userId, skillId: "active" },
      { id: "unlock", userId, skillId: "unlock", activated: false },
    ]);
    const caller = callerForDatabase(skillTreeRouter, userId, db);
    const client = beforeStatements(
      db,
      userSkill,
      [
        async () => {
          expect((await caller.resetSkillPoints({ expectFree: false })).success).toBe(
            true,
          );
        },
      ],
      { operations: ["update"] },
    );
    const buyer = callerForDatabase(skillTreeRouter, userId, client);
    expect((await buyer.purchaseSkill({ skillId: "unlock" })).success).toBe(false);
    expect((await caller.purchaseSkill({ skillId: "active" })).message).toContain(
      "unlocking it first",
    );
    expect(await db.select().from(userSkill)).toEqual([]);
    const [user] = await db.select().from(userData).where(eq(userData.userId, userId));
    expect(user?.reputationPoints).toBe(100 - COST_SKILL_RESET);
    expect(user?.monthlySkillResets.count).toBe(2);
  });

  it.each(["staffAccount", "federalStatus"])(
    "preserves skills and reputation when a change to %s makes the reset free",
    async (field) => {
      await insertUsers([{ userId, username: "Resetter", reputationPoints: 100 }]);
      expect((await reset({ expectFree: true })).success).toBe(true);
      const db = await getTestDatabase();
      await db.insert(userSkill).values({ id: "learned", userId, skillId: "skill" });
      const client = beforeTransaction(db, () =>
        db
          .update(userData)
          .set(
            field === "staffAccount"
              ? { staffAccount: true }
              : { federalStatus: "GOLD" },
          )
          .where(eq(userData.userId, userId)),
      );
      const caller = callerForDatabase(skillTreeRouter, userId, client);
      expect((await caller.resetSkillPoints({ expectFree: false })).success).toBe(
        false,
      );
      const [user] = await db
        .select()
        .from(userData)
        .where(eq(userData.userId, userId));
      expect(user?.reputationPoints).toBe(100);
      expect(user?.monthlySkillResets.count).toBe(1);
      expect(await db.select().from(userSkill)).toMatchObject([{ activated: true }]);
      expect(await db.select().from(actionLog)).toHaveLength(1);
    },
  );

  it("rolls back a paid reset when deleting the skills fails", async () => {
    await insertUsers([{ userId, username: "Resetter", reputationPoints: 100 }]);
    await reset({ expectFree: true });
    const db = await getTestDatabase();
    await db.insert(userSkill).values({ id: "learned", userId, skillId: "skill" });
    const client = inTransactions(db, (tx) => failStatements(tx, userSkill));
    const caller = callerForDatabase(skillTreeRouter, userId, client);
    await expect(caller.resetSkillPoints({ expectFree: false })).rejects.toThrow(
      "Statement failed on purpose",
    );
    const [user] = await db.select().from(userData).where(eq(userData.userId, userId));
    expect(user?.reputationPoints).toBe(100);
    expect(user?.monthlySkillResets.count).toBe(1);
    expect(await db.select().from(userSkill)).toMatchObject([{ activated: true }]);
    expect(await db.select().from(actionLog)).toHaveLength(1);
  });

  it("keeps the allowance and inactive unlocks if the last active skill disappears before the write", async () => {
    await insertUsers([{ userId, username: "Resetter" }]);
    const db = await getTestDatabase();
    await db.insert(userSkill).values({ id: "learned", userId, skillId: "skill" });
    const deactivate = () =>
      db
        .update(userSkill)
        .set({ activated: false })
        .where(eq(userSkill.userId, userId));
    const client = beforeTransaction(db, deactivate);
    const caller = callerForDatabase(skillTreeRouter, userId, client);
    expect((await caller.resetSkillPoints({ expectFree: true })).success).toBe(false);
    expect(await db.select().from(userSkill)).toHaveLength(1);
    expect(await db.select().from(actionLog)).toEqual([]);
    const [user] = await db.select().from(userData).where(eq(userData.userId, userId));
    expect(user?.monthlySkillResets.count).toBe(0);
  });

  it("charges nothing when the free reset the player confirmed is spent", async () => {
    await insertUsers([
      { userId, username: "Resetter", federalStatus: "NONE", reputationPoints: 100 },
    ]);
    expect((await reset({ expectFree: true })).success).toBe(true);
    const db = await getTestDatabase();

    const refused = await reset({ expectFree: true });
    expect(refused.success).toBe(false);
    expect(refused.message).toContain("already been used");
    const [user] = await db.select().from(userData).where(eq(userData.userId, userId));
    expect(user?.reputationPoints).toBe(100);
    expect(await db.select().from(userSkill)).toHaveLength(1);

    expect((await reset({ expectFree: false })).message).toBe("Skill points reset!");
  });

  it("spends neither the free reset nor reputation on an empty tree", async () => {
    await insertUsers([
      { userId, username: "Resetter", federalStatus: "NONE", reputationPoints: 100 },
    ]);
    const db = await getTestDatabase();
    const empty = await reset({ expectFree: true }, false);
    expect(empty).toMatchObject({
      success: false,
      message: "You have no activated skills to reset",
    });
    expect((await reset({ expectFree: true })).success).toBe(true);
    expect((await reset({ expectFree: false }, false)).success).toBe(false);
    const [user] = await db.select().from(userData).where(eq(userData.userId, userId));
    expect(user?.reputationPoints).toBe(100);
  });
});
