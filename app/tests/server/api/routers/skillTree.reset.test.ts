import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { COST_SKILL_RESET } from "@/drizzle/constants";
import { actionLog, skillTree, userData, userSkill } from "@/drizzle/schema";
import { skillTreeRouter } from "@/server/api/routers/skillTree";
import { insertUsers } from "../../../setup/factories";
import { beforeStatements } from "../../../setup/statements";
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
    expect((await reset()).message).toBe(
      "Skill points reset! (Free monthly allowance)",
    );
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

  it("charges once for all active skills even when a second reset arrives before cleanup", async () => {
    await insertUsers([
      { userId, username: "Resetter", federalStatus: "NONE", reputationPoints: 100 },
    ]);
    await reset({ expectFree: true });
    const db = await getTestDatabase();
    const skill = { image: "", description: "", effects: [] };
    await db.insert(skillTree).values([
      { ...skill, id: "second", name: "Second" },
      { ...skill, id: "unlock", name: "Unlock", skillType: "SPECIAL" },
    ]);
    await db.insert(userSkill).values([
      { id: "first", userId, skillId: "skill" },
      { id: "second", userId, skillId: "second" },
      { id: "unlock", userId, skillId: "unlock", activated: false },
    ]);
    const paid = { expectFree: false };
    const other = callerForDatabase(skillTreeRouter, userId, db);
    const beforeCleanup = async () => {
      expect((await other.resetSkillPoints(paid)).success).toBe(false);
      // A skill reactivated after the reset must survive cleanup.
      await db
        .update(userSkill)
        .set({ activated: true })
        .where(eq(userSkill.id, "first"));
    };
    const client = beforeStatements(db, userSkill, [beforeCleanup], {
      operations: ["delete"],
    });
    const caller = callerForDatabase(skillTreeRouter, userId, client);
    expect((await caller.resetSkillPoints(paid)).message).toBe("Skill points reset!");
    const [user] = await db.select().from(userData).where(eq(userData.userId, userId));
    expect(user?.reputationPoints).toBe(100 - COST_SKILL_RESET);
    expect(user?.monthlySkillResets.count).toBe(2);
    expect(await db.select({ id: userSkill.id }).from(userSkill)).toEqual([
      { id: "first" },
    ]);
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
    const client = beforeStatements(db, userData, [deactivate], {
      operations: ["update", "execute"],
    });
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
