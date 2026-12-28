import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { COST_SKILL_RESET } from "@/drizzle/constants";
import { actionLog, skillTree, userData, userSkill } from "@/drizzle/schema";
import { skillTreeRouter } from "@/server/api/routers/skillTree";
import { getUtcMonthKey } from "@/utils/time";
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
import { requireUser } from "../../../setup/userReads";

const userId = "skill-resetter";

const userWithSpentReset = () => ({
  userId,
  username: "Resetter",
  reputationPoints: 100,
  monthlySkillResets: { month: getUtcMonthKey(), count: 1 },
});

/** Reset with one activated skill. */
const resetWithSkill = async (input?: { expectFree?: boolean }) => {
  const db = await getTestDatabase();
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
    const result = await resetWithSkill({});
    expect(result.message).toBe("Skill points reset! (Free monthly allowance)");
    expect(result.resetInfo).toEqual({
      isFree: false,
      freeResetsUsed: 1,
      freeResetsRemaining: 0,
    });
    const caller = callerForDatabase(skillTreeRouter, userId, await getTestDatabase());
    expect(result.resetInfo).toEqual(await caller.getResetInfo());
    const [log] = await (await getTestDatabase())
      .select()
      .from(actionLog)
      .where(eq(actionLog.userId, userId));
    expect(log?.relatedMsg).toBe("Free monthly allowance");
  });

  it("names the supporter tier when it made the reset free", async () => {
    await insertUsers([{ userId, username: "Resetter", federalStatus: "GOLD" }]);
    expect((await resetWithSkill()).message).toBe(
      "Skill points reset! (Free monthly allowance)",
    );
    expect((await resetWithSkill()).message).toBe(
      "Skill points reset! (Free for GOLD supporter)",
    );
  });

  it("charges once and revokes active and unclaimed special skills during a purchase", async () => {
    await insertUsers([{ ...userWithSpentReset(), skillPoints: 3 }]);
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
    const user = await requireUser(userId, db);
    expect(user.reputationPoints).toBe(100 - COST_SKILL_RESET);
    expect(user.monthlySkillResets.count).toBe(2);
  });

  it.each(["staffAccount", "federalStatus"])(
    "preserves skills and reputation when a change to %s makes the reset free",
    async (field) => {
      await insertUsers([userWithSpentReset()]);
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
      const user = await requireUser(userId, db);
      expect(user.reputationPoints).toBe(100);
      expect(user.monthlySkillResets.count).toBe(1);
      expect(await db.select().from(userSkill)).toMatchObject([{ activated: true }]);
      expect(await db.select().from(actionLog)).toEqual([]);
    },
  );

  it("rolls back a paid reset when deleting the skills fails", async () => {
    await insertUsers([userWithSpentReset()]);
    const db = await getTestDatabase();
    await db.insert(userSkill).values({ id: "learned", userId, skillId: "skill" });
    const client = inTransactions(db, (tx) => failStatements(tx, userSkill));
    const caller = callerForDatabase(skillTreeRouter, userId, client);
    await expect(caller.resetSkillPoints({ expectFree: false })).rejects.toThrow(
      "Statement failed on purpose",
    );
    const user = await requireUser(userId, db);
    expect(user.reputationPoints).toBe(100);
    expect(user.monthlySkillResets.count).toBe(1);
    expect(await db.select().from(userSkill)).toMatchObject([{ activated: true }]);
    expect(await db.select().from(actionLog)).toEqual([]);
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
    const user = await requireUser(userId, db);
    expect(user.monthlySkillResets.count).toBe(0);
  });

  it("preserves skills and the shared allowance when a paid reset becomes free", async () => {
    await insertUsers([{ userId, username: "Resetter", reputationPoints: 100 }]);
    const refused = await resetWithSkill({ expectFree: false });
    expect(refused.success).toBe(false);
    expect(refused.message).toContain("A free reset is now available");
    const db = await getTestDatabase();
    const user = await requireUser(userId, db);
    expect(user.monthlySkillResets.count).toBe(0);
    expect(user.reputationPoints).toBe(100);
    expect(await db.select().from(userSkill)).toHaveLength(1);
    expect(await db.select().from(actionLog)).toEqual([]);
  });

  it("charges nothing when the free reset the player confirmed is spent", async () => {
    await insertUsers([
      { userId, username: "Resetter", federalStatus: "NONE", reputationPoints: 100 },
    ]);
    expect((await resetWithSkill({ expectFree: true })).success).toBe(true);
    const db = await getTestDatabase();

    const refused = await resetWithSkill({ expectFree: true });
    expect(refused.success).toBe(false);
    expect(refused.message).toContain("already been used");
    const user = await requireUser(userId, db);
    expect(user.reputationPoints).toBe(100);
    expect(await db.select().from(userSkill)).toHaveLength(1);

    const caller = callerForDatabase(skillTreeRouter, userId, db);
    expect((await caller.resetSkillPoints({ expectFree: false })).message).toBe(
      "Skill points reset!",
    );
  });

  it("spends neither the free reset nor reputation on an empty tree", async () => {
    await insertUsers([
      { userId, username: "Resetter", federalStatus: "NONE", reputationPoints: 100 },
    ]);
    const db = await getTestDatabase();
    const caller = callerForDatabase(skillTreeRouter, userId, db);
    const empty = await caller.resetSkillPoints({ expectFree: true });
    expect(empty).toMatchObject({
      success: false,
      message: "You have no activated skills to reset",
    });
    expect((await resetWithSkill({ expectFree: true })).success).toBe(true);
    expect((await caller.resetSkillPoints({ expectFree: false })).success).toBe(false);
    const user = await requireUser(userId, db);
    expect(user.reputationPoints).toBe(100);
  });
});
