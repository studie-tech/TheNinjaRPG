import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { and, eq } from "drizzle-orm";
import { IMG_AVATAR_DEFAULT } from "@/drizzle/constants";
import {
  actionLog,
  item,
  jutsu,
  skillTree,
  userData,
  userSkill,
} from "@/drizzle/schema";
import * as socials from "@/libs/socials";
import { skillTreeRouter } from "@/server/api/routers/skillTree";
import { insertUsers } from "../../../setup/factories";
import { beforeStatements } from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const userId = "skill-buyer";
const COST = 2;

const skill = (id: string) => ({
  id,
  name: id,
  image: "/skill.png",
  description: "test skill",
  effects: [],
  requiredSkillIds: [],
  costSkillPoints: COST,
});

/** Activate a skill the way a concurrent purchase of the same player would. */
const activateElsewhere = (skillId: string) => async () =>
  (await getTestDatabase())
    .insert(userSkill)
    .values({ id: `concurrent-${skillId}`, userId, skillId, activated: true });

const activated = async () =>
  (await getTestDatabase()).query.userSkill.findMany({
    where: and(eq(userSkill.userId, userId), eq(userSkill.activated, true)),
  });

describeWithDatabase("skill tree edits", () => {
  beforeEach(async () => {
    vi.spyOn(socials, "callDiscordContent").mockResolvedValue(undefined);
    await resetTables(actionLog, skillTree, userSkill, userData, item, jutsu);
    await insertUsers([{ userId, username: "SkillEditor", role: "CONTENT" }]);
    await (await getTestDatabase())
      .insert(skillTree)
      .values([skill("first"), skill("second")]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("preserves omitted restrictions and visibility and ignores a nested skill ID", async () => {
    const db = await getTestDatabase();
    await db
      .update(skillTree)
      .set({ hidden: true, restrictedSkillIds: ["second"] })
      .where(eq(skillTree.id, "first"));
    const editor = await callerFor(skillTreeRouter, userId);
    const data = { ...skill("first"), id: "other", tier: 1, image: "", folderId: "" };
    expect(await editor.update({ id: "first", data })).toMatchObject({ success: true });
    expect(
      await db.query.skillTree.findFirst({ where: eq(skillTree.id, "first") }),
    ).toMatchObject({
      hidden: true,
      restrictedSkillIds: ["second"],
      image: IMG_AVATAR_DEFAULT,
      folderId: null,
    });
  });

  it("keeps a skill purchased after the deletion checks", async () => {
    const db = await getTestDatabase();
    const raced = beforeStatements(db, skillTree, [activateElsewhere("first")]);
    const editor = callerForDatabase(skillTreeRouter, userId, raced);
    expect(await editor.delete({ id: "first" })).toMatchObject({ success: false });
    expect(
      await db.query.skillTree.findFirst({ where: eq(skillTree.id, "first") }),
    ).toBeDefined();
    expect(await db.query.actionLog.findMany()).toHaveLength(0);
    expect(socials.callDiscordContent).not.toHaveBeenCalled();
  });

  it.each(["update", "delete"] as const)(
    "rejects a stale %s after another skill adds a restriction",
    async (operation) => {
      const db = await getTestDatabase();
      const editor = await callerFor(skillTreeRouter, userId);
      const raced = beforeStatements(db, skillTree, [
        async () => {
          expect(
            await editor.update({
              id: "first",
              data: { ...skill("first"), tier: 1, restrictedSkillIds: ["second"] },
            }),
          ).toMatchObject({ success: true });
        },
      ]);
      const stale = callerForDatabase(skillTreeRouter, userId, raced);
      const result =
        operation === "delete"
          ? await stale.delete({ id: "second" })
          : await stale.update({
              id: "second",
              data: { ...skill("second"), tier: 2, requiredSkillIds: ["first"] },
            });
      expect(result).toMatchObject({
        success: false,
        message: "Skill tree changed. Refresh and try again.",
      });
      expect(
        await db.query.skillTree.findFirst({ where: eq(skillTree.id, "second") }),
      ).toMatchObject({ requiredSkillIds: [] });
      expect(await db.query.actionLog.findMany()).toHaveLength(1);
      expect(socials.callDiscordContent).toHaveBeenCalledTimes(1);
    },
  );
});

describeWithDatabase("skill purchases within the skill point budget", () => {
  beforeEach(async () => {
    await resetTables(userSkill, skillTree, userData);
    await insertUsers([
      { userId, username: "SkillBuyer", level: 30, status: "AWAKE", skillPoints: COST },
    ]);
    await (await getTestDatabase())
      .insert(skillTree)
      .values([skill("first"), skill("second")]);
  });

  it("buys a skill the unspent points cover and refuses the next", async () => {
    const api = await callerFor(skillTreeRouter, userId);
    expect(await api.purchaseSkill({ skillId: "first" })).toMatchObject({
      success: true,
    });
    expect(await api.purchaseSkill({ skillId: "second" })).toMatchObject({
      success: false,
      message: "Not enough skill points",
    });
    expect(await activated()).toHaveLength(1);
  });

  it.each([true, false])(
    "guards conflicting writes with spare points (reactivation: %s)",
    async (reactivate) => {
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ skillPoints: 2 * COST })
        .where(eq(userData.userId, userId));
      await db
        .update(skillTree)
        .set({ restrictedSkillIds: [reactivate ? "first" : "second"] })
        .where(eq(skillTree.id, reactivate ? "second" : "first"));
      if (reactivate)
        await db
          .insert(userSkill)
          .values({ id: "owned-first", userId, skillId: "first", activated: false });
      const raced = beforeStatements(db, userSkill, [activateElsewhere("second")], {
        operations: [reactivate ? "update" : "execute"],
      });
      const result = await callerForDatabase(
        skillTreeRouter,
        userId,
        raced,
      ).purchaseSkill({ skillId: "first" });
      expect(result.success).toBe(false);
      expect((await activated()).map((row) => row.skillId)).toEqual(["second"]);
    },
  );

  it.each(["deleted", "edited"])(
    "refuses a purchase if the skill was %s before the insert",
    async (change) => {
      const db = await getTestDatabase();
      const raced = beforeStatements(db, userSkill, [
        () =>
          change === "deleted"
            ? db.delete(skillTree).where(eq(skillTree.id, "first"))
            : db
                .update(skillTree)
                .set({ costSkillPoints: 2 * COST, updatedAt: new Date(0) })
                .where(eq(skillTree.id, "first")),
      ]);
      const api = callerForDatabase(skillTreeRouter, userId, raced);
      expect(await api.purchaseSkill({ skillId: "first" })).toMatchObject({
        success: false,
        message: "Your skills changed. Please try again.",
      });
      expect(await db.query.userSkill.findMany()).toHaveLength(0);
    },
  );

  it("refuses a purchase whose points a concurrent purchase spent", async () => {
    const db = await getTestDatabase();
    const raced = beforeStatements(db, userSkill, [activateElsewhere("second")], {
      operations: ["execute"],
    });
    const result = await callerForDatabase(
      skillTreeRouter,
      userId,
      raced,
    ).purchaseSkill({ skillId: "first" });
    expect(result.success).toBe(false);
    expect((await activated()).map((row) => row.skillId)).toEqual(["second"]);
  });

  it("refuses to reactivate an owned skill whose points a concurrent purchase spent", async () => {
    const db = await getTestDatabase();
    await db
      .insert(userSkill)
      .values({ id: "owned-first", userId, skillId: "first", activated: false });
    const raced = beforeStatements(db, userSkill, [activateElsewhere("second")], {
      operations: ["update"],
    });
    const result = await callerForDatabase(
      skillTreeRouter,
      userId,
      raced,
    ).purchaseSkill({ skillId: "first" });
    expect(result.success).toBe(false);
    expect((await activated()).map((row) => row.skillId)).toEqual(["second"]);
  });

  it("reactivates an owned skill the unspent points cover", async () => {
    await (await getTestDatabase())
      .insert(userSkill)
      .values({ id: "owned-first", userId, skillId: "first", activated: false });
    const api = await callerFor(skillTreeRouter, userId);
    expect(await api.purchaseSkill({ skillId: "first" })).toMatchObject({
      success: true,
    });
    expect((await activated()).map((row) => row.skillId)).toEqual(["first"]);
  });
});
