import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  CappedMasteryNames,
  MasteryNames,
  TOTAL_MASTERY_CAP,
} from "@/drizzle/constants";
import { quest, questHistory, userData } from "@/drizzle/schema";
import { masteryTotal } from "@/libs/masteryProgression";
import { isAvailableUserQuests } from "@/libs/quest/availability";
import { fetchQuestDiscoverySummaryCandidates } from "@/queries/quests";
import {
  masteryGainUpdates,
  masteryRankUpdate,
} from "@/server/utils/masteryProgression";
import { QuestReward } from "@/validators/rewardPackages";
import { ObjectiveReward } from "@/validators/rewards";

import { insertUsers } from "../../setup/factories";
import { masteryQuestTemplates } from "../../setup/mastery";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

const USER_ID = "mastery-concurrency";
const readPlayer = async () =>
  (
    await (
      await getTestDatabase()
    )
      .select()
      .from(userData)
      .where(eq(userData.userId, USER_ID))
  )[0]!;
const grantMastery = async (gains: Parameters<typeof masteryGainUpdates>[0]) =>
  (await getTestDatabase())
    .update(userData)
    .set(masteryGainUpdates(gains))
    .where(eq(userData.userId, USER_ID));

describeWithDatabase("atomic mastery caps and promotion discovery", () => {
  beforeEach(async () => {
    await resetTables(userData, quest, questHistory);
  });
  it("shares the last total points between simultaneous multi-discipline grants", async () => {
    await insertUsers([
      {
        userId: USER_ID,
        ...Object.fromEntries(
          MasteryNames.map((stat) => [
            stat,
            TOTAL_MASTERY_CAP / CappedMasteryNames.length - 1,
          ]),
        ),
        masteryRanks: Object.fromEntries(MasteryNames.map((stat) => [stat, "MASTER"])),
      },
    ]);
    await Promise.all([
      grantMastery({ ninjutsuMastery: 10, genjutsuMastery: 10 }),
      grantMastery({ taijutsuMastery: 10, sageMastery: 10 }),
    ]);
    const player = await readPlayer();
    expect(masteryTotal(player)).toBe(TOTAL_MASTERY_CAP);
    expect(
      MasteryNames.every(
        (stat) => player[stat] >= TOTAL_MASTERY_CAP / CappedMasteryNames.length - 1,
      ),
    ).toBe(true);
    expect(player.sageMastery).toBe(TOTAL_MASTERY_CAP / CappedMasteryNames.length + 9);
  });
  it("grants Bloodline and Sage independently at or above the shared cap while preserving rank caps", async () => {
    for (const excess of [0, 100]) {
      await insertUsers([
        {
          userId: `${USER_ID}-${excess}`,
          username: `mastery-${excess}`,
          ...Object.fromEntries(
            CappedMasteryNames.map((stat) => [
              stat,
              TOTAL_MASTERY_CAP / CappedMasteryNames.length + excess,
            ]),
          ),
          bloodlineMastery: 374997,
          sageMastery: 374998,
          masteryRanks: Object.fromEntries(
            CappedMasteryNames.map((stat) => [stat, "MASTER"]),
          ),
        },
      ]);
      const db = await getTestDatabase();
      await Promise.all(
        [1, 2].map(() =>
          db
            .update(userData)
            .set(
              masteryGainUpdates({
                ninjutsuMastery: 10,
                bloodlineMastery: 10,
                sageMastery: 10,
              }),
            )
            .where(eq(userData.userId, `${USER_ID}-${excess}`)),
        ),
      );
      const [player] = await db
        .select()
        .from(userData)
        .where(eq(userData.userId, `${USER_ID}-${excess}`));
      expect(player).toMatchObject({
        ninjutsuMastery: TOTAL_MASTERY_CAP / CappedMasteryNames.length + excess,
        bloodlineMastery: 375000,
        sageMastery: 375000,
      });
    }
  });
  it("caps the current rank and advances only the immediately next rank", async () => {
    await insertUsers([{ userId: USER_ID, ninjutsuMastery: 374999 }]);
    await Promise.all([
      grantMastery({ ninjutsuMastery: 10 }),
      grantMastery({ ninjutsuMastery: 10 }),
    ]);
    expect((await readPlayer()).ninjutsuMastery).toBe(375000);
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ masteryRanks: masteryRankUpdate("ninjutsuMastery", "MASTER") })
      .where(eq(userData.userId, USER_ID));
    expect((await readPlayer()).masteryRanks).toEqual({});
    await db
      .update(userData)
      .set({ masteryRanks: masteryRankUpdate("ninjutsuMastery", "NOVICE") })
      .where(eq(userData.userId, USER_ID));
    await grantMastery({ ninjutsuMastery: 10 });
    expect(await readPlayer()).toMatchObject({
      ninjutsuMastery: 375010,
      masteryRanks: { ninjutsuMastery: "NOVICE" },
    });
    await db
      .update(userData)
      .set({ masteryRanks: masteryRankUpdate("ninjutsuMastery", "NOVICE") })
      .where(eq(userData.userId, USER_ID));
    expect((await readPlayer()).masteryRanks).toEqual({ ninjutsuMastery: "NOVICE" });
  });
  it("preserves earned values already above the total cap", async () => {
    await insertUsers([
      {
        userId: USER_ID,
        ...Object.fromEntries(MasteryNames.map((stat) => [stat, 1500000])),
        masteryRanks: { ninjutsuMastery: "LEGENDARY" },
      },
    ]);
    await grantMastery({ ninjutsuMastery: 100, genjutsuMastery: 100 });
    const user = await readPlayer();
    expect(MasteryNames.reduce((sum, stat) => sum + user[stat], 0)).toBe(9000000);
    expect(MasteryNames.every((stat) => user[stat] === 1500000)).toBe(true);
  });
  it("awards the next rank below the default threshold without replaying or downgrading it", async () => {
    await insertUsers([
      {
        userId: USER_ID,
        ninjutsuMastery: 599999.85,
        masteryRanks: { ninjutsuMastery: "NOVICE" },
      },
    ]);
    const db = await getTestDatabase();
    const promote = (rank: Parameters<typeof masteryRankUpdate>[1]) =>
      db
        .update(userData)
        .set({ masteryRanks: masteryRankUpdate("ninjutsuMastery", rank) })
        .where(eq(userData.userId, USER_ID));
    await Promise.all([promote("ADEPT"), promote("ADEPT")]);
    expect(await readPlayer()).toMatchObject({
      ninjutsuMastery: 599999.85,
      masteryRanks: { ninjutsuMastery: "ADEPT" },
    });
    await promote("NOVICE");
    await promote("LEGENDARY");
    expect((await readPlayer()).masteryRanks).toEqual({ ninjutsuMastery: "ADEPT" });
  });
  it("includes mastery gates and rank rewards in compact dashboard discovery without objectives", async () => {
    await insertUsers([
      {
        userId: USER_ID,
        ninjutsuMastery: 599999.85,
        masteryRanks: { ninjutsuMastery: "NOVICE" },
      },
    ]);
    const db = await getTestDatabase();
    const template = {
      ...masteryQuestTemplates()[1]!,
      hidden: false,
      questType: "event" as const,
      requiredNinjutsuMastery: 500000,
    };
    await db.insert(quest).values(template);
    const candidates = await fetchQuestDiscoverySummaryCandidates(db, USER_ID, {
      questTypes: ["event"],
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      requiredNinjutsuMastery: 500000,
      content: {
        reward: {
          reward_mastery_stat: "ninjutsuMastery",
          reward_mastery_rank: "ADEPT",
        },
      },
    });
    expect(candidates[0]!.content).not.toHaveProperty("objectives");
    const user = { ...(await readPlayer()), completedQuests: [] };
    expect(isAvailableUserQuests(candidates[0]!, user).check).toBe(true);
    expect(
      isAvailableUserQuests(candidates[0]!, { ...user, ninjutsuMastery: 499999 }).check,
    ).toBe(false);
  });
  it("preserves choice mode so compact and full promotion eligibility agree", async () => {
    await insertUsers([
      { userId: USER_ID, masteryRanks: { genjutsuMastery: "NOVICE" } },
    ]);
    const db = await getTestDatabase();
    const template = masteryQuestTemplates()[1]!;
    const chosen = {
      ...template,
      hidden: false,
      questType: "event" as const,
      requiredNinjutsuMastery: 0,
      content: {
        ...template.content,
        rewardMode: "choose" as const,
        reward: QuestReward.parse({
          reward_packages: ["genjutsuMastery", "ninjutsuMastery"].map((stat) => ({
            id: stat,
            packageId: stat,
            name: stat,
            description: "",
            rewards: ObjectiveReward.parse({
              reward_mastery_stat: stat,
              reward_mastery_rank: "ADEPT",
            }),
          })),
        }),
      },
    };
    await db.insert(quest).values(chosen);
    const candidates = await fetchQuestDiscoverySummaryCandidates(db, USER_ID, {
      questTypes: ["event"],
    });
    expect(candidates[0]?.content.rewardMode).toBe("choose");
    expect(candidates[0]!.content).not.toHaveProperty("objectives");
    const player = { ...(await readPlayer()), completedQuests: [] };
    expect(isAvailableUserQuests(chosen, player).check).toBe(true);
    expect(isAvailableUserQuests(candidates[0]!, player)).toEqual(
      isAvailableUserQuests(chosen, player),
    );
  });
});
