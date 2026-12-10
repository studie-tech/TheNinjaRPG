import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  quest,
  questHistory,
  recruitmentRewards,
  staffAudit,
  storeUserIdAlias,
  userData,
  userVote,
} from "@/drizzle/schema";
import { profileRouter } from "@/server/api/routers/profile";
import { updateRewards } from "@/server/utils/questRewards";
import { PostProcessedRewardSchema } from "@/validators/rewards";
import { insertUsers } from "../../../../setup/factories";
import {
  beforeStatements,
  interceptExecute,
  sqlText,
} from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const RECRUITER = "boost-recruiter";
const RECRUIT = "boost-recruit";
const seed = async (recruiterXp = 1400, recruitXp = 600, kills = 0) => {
  await insertUsers([
    {
      userId: RECRUITER,
      username: RECRUITER,
      pvpExperience: recruiterXp,
      weeklyPvpKills: kills,
      weeklyPvpKillsAt: new Date(),
      bank: 0,
      villagePrestige: 0,
    },
    {
      userId: RECRUIT,
      username: RECRUIT,
      pvpExperience: recruitXp,
      recruiterId: RECRUITER,
      level: 10,
      rank: "JONIN",
      experience: 100000,
      regeneration: 0,
      villagePrestige: 0,
    },
  ]);
};

describeWithDatabase(
  "generated recruiter rewards use the recipient's PvP boost",
  () => {
    beforeEach(async () =>
      resetTables(
        staffAudit,
        storeUserIdAlias,
        recruitmentRewards,
        userData,
        userVote,
        quest,
        questHistory,
      ),
    );
    afterEach(() => vi.restoreAllMocks());

    it.each([
      {
        recruiterXp: 1400,
        recruitXp: 600,
        kills: 0,
        pvpBoostApplied: false,
        prestige: 115,
        recruitPrestige: 1000,
      },
      {
        recruiterXp: 600,
        recruitXp: 1400,
        kills: 0,
        pvpBoostApplied: false,
        prestige: 115,
        recruitPrestige: 1150,
      },
      {
        recruiterXp: 1400,
        recruitXp: 600,
        kills: 5,
        pvpBoostApplied: true,
        prestige: 116,
        recruitPrestige: 1000,
      },
    ])(
      "pays/logs $prestige prestige with recruiter XP=$recruiterXp and frozen=$pvpBoostApplied",
      async ({
        recruiterXp,
        recruitXp,
        kills,
        pvpBoostApplied,
        prestige,
        recruitPrestige,
      }) => {
        await seed(recruiterXp, recruitXp, kills);
        const db = await getTestDatabase();
        const recruit = (await db.query.userData.findFirst({
          where: eq(userData.userId, RECRUIT),
        }))!;
        await updateRewards({
          client: db,
          user: recruit,
          rewards: PostProcessedRewardSchema.parse({ reward_prestige: 1000 }),
          reason: "QUEST",
          pvpBoostApplied,
        });
        expect(
          await db.query.userData.findFirst({ where: eq(userData.userId, RECRUIT) }),
        ).toMatchObject({ villagePrestige: recruitPrestige });
        expect(
          await db.query.userData.findFirst({ where: eq(userData.userId, RECRUITER) }),
        ).toMatchObject({ villagePrestige: prestige });
        expect(await db.query.recruitmentRewards.findMany()).toMatchObject([
          {
            userId: RECRUITER,
            recruitedUserId: RECRUIT,
            amount: prestige,
            type: "PRESTIGE",
          },
        ]);
      },
    );

    it.each([
      { role: "CONTENT" as const },
      { staffAccount: true },
      { staffAuditTracked: true },
      {},
    ])("audits exactly the delivered level-up bank reward for %j", async (fields) => {
      await seed();
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ bank: 100, ...fields })
        .where(eq(userData.userId, RECRUITER));
      expect((await (await callerFor(profileRouter, RECRUIT)).levelUp()).success).toBe(
        true,
      );
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, RECRUITER) }),
      ).toMatchObject({ bank: 15406 });
      expect(await db.query.recruitmentRewards.findMany()).toMatchObject([
        { amount: 15306, type: "MONEY" },
      ]);
      const audits = await db.select().from(staffAudit);
      if (Object.keys(fields).length) {
        expect(audits).toHaveLength(1);
        expect(audits[0]).toMatchObject({
          kind: "RECRUITMENT_REWARD",
          actorId: RECRUIT,
          targetId: RECRUITER,
          isPublic: true,
          sourceId: "LEVEL_UP",
          changes: [
            {
              field: "bank",
              party: "target",
              effect: "delta",
              before: null,
              after: 15306,
            },
          ],
        });
        expect(audits[0]?.appliedAt).not.toBeNull();
      } else expect(audits).toHaveLength(0);
    });

    it("audits a recruiter promoted immediately before level-up payment", async () => {
      await seed();
      const db = await getTestDatabase();
      let promoted = false;
      const raced = interceptExecute(db, async (query, run) => {
        if (!promoted && sqlText(query).includes("AS recipient")) {
          promoted = true;
          await db
            .update(userData)
            .set({ role: "CONTENT", staffAuditTracked: true })
            .where(eq(userData.userId, RECRUITER));
        }
        return run();
      });
      expect(
        (await callerForDatabase(profileRouter, RECRUIT, raced).levelUp()).success,
      ).toBe(true);
      expect(promoted).toBe(true);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, RECRUITER) }),
      ).toMatchObject({ bank: 15306 });
      expect(await db.query.staffAudit.findFirst()).toMatchObject({
        kind: "RECRUITMENT_REWARD",
        targetRole: "CONTENT",
        isPublic: true,
        appliedAt: expect.any(Date),
      });
    });

    it("honors the admitted recruiter when its referral changes after the level claim", async () => {
      await seed();
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ role: "CONTENT" })
        .where(eq(userData.userId, RECRUITER));
      let changed = false;
      const raced = interceptExecute(db, async (query, run) => {
        if (!changed && sqlText(query).includes("AS recipient")) {
          changed = true;
          await db
            .update(userData)
            .set({ recruiterId: null })
            .where(eq(userData.userId, RECRUIT));
        }
        return run();
      });
      expect(
        (await callerForDatabase(profileRouter, RECRUIT, raced).levelUp()).success,
      ).toBe(true);
      expect(changed).toBe(true);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, RECRUITER) }),
      ).toMatchObject({ bank: 15306 });
      expect(await db.query.recruitmentRewards.findMany()).toMatchObject([
        { userId: RECRUITER, amount: 15306 },
      ]);
      expect(await db.query.staffAudit.findFirst()).toMatchObject({
        appliedAt: expect.any(Date),
      });
    });

    it("keeps the level-up when its recruiter retires before receipt publication", async () => {
      await seed();
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ role: "CONTENT" })
        .where(eq(userData.userId, RECRUITER));
      let retired = false;
      const raced = interceptExecute(db, async (query, run) => {
        if (
          !retired &&
          sqlText(query).includes("AS recipient") &&
          sqlText(query).includes("INNER JOIN `StaffAudit`")
        ) {
          retired = true;
          await db
            .insert(storeUserIdAlias)
            .values({ oldUserId: RECRUITER, newUserId: "retired-recruiter" });
        }
        return run();
      });
      expect(
        (await callerForDatabase(profileRouter, RECRUIT, raced).levelUp()).success,
      ).toBe(true);
      expect(retired).toBe(true);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, RECRUIT) }),
      ).toMatchObject({ level: 11 });
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, RECRUITER) }),
      ).toMatchObject({ bank: 0 });
      expect(await db.query.recruitmentRewards.findMany()).toHaveLength(0);
      expect(await db.query.staffAudit.findFirst()).toMatchObject({ appliedAt: null });
    });

    it.each([
      { recruiterXp: 1400, recruitXp: 600, kills: 0, amount: 15306 },
      { recruiterXp: 600, recruitXp: 1400, kills: 0, amount: 13310 },
      { recruiterXp: 1400, recruitXp: 600, kills: 5, amount: 15472 },
    ])(
      "pays/logs $amount integer level-up ryo with recruiter XP=$recruiterXp",
      async ({ recruiterXp, recruitXp, kills, amount }) => {
        await seed(recruiterXp, recruitXp, kills);
        const db = await getTestDatabase();
        expect(
          (await (await callerFor(profileRouter, RECRUIT)).levelUp()).success,
        ).toBe(true);
        expect(
          await db.query.userData.findFirst({ where: eq(userData.userId, RECRUITER) }),
        ).toMatchObject({ bank: amount });
        expect(await db.query.recruitmentRewards.findMany()).toMatchObject([
          { userId: RECRUITER, recruitedUserId: RECRUIT, amount, type: "MONEY" },
        ]);
      },
    );

    it("grants no referral reward when the level-up snapshot is rejected", async () => {
      await seed();
      const db = await getTestDatabase();
      const raced = beforeStatements(db, userData, [
        async () =>
          db.update(userData).set({ level: 11 }).where(eq(userData.userId, RECRUIT)),
      ]);
      expect(
        (await callerForDatabase(profileRouter, RECRUIT, raced).levelUp()).success,
      ).toBe(false);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, RECRUITER) }),
      ).toMatchObject({ bank: 0 });
      expect(await db.query.recruitmentRewards.findMany()).toHaveLength(0);
    });
  },
);
