import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { activityStreakConfig, activityStreakReward, userData } from "@/drizzle/schema";
import { activityStreakRouter } from "@/server/api/routers/activityStreak";
import { ObjectiveReward } from "@/validators/rewards";
import { insertUsers } from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const configInput = (days: { dayNumber: number; reputation: number }[]) => ({
  name: "Event",
  totalDays: 2,
  streakType: "EVENT_PASS" as const,
  rewards: days.map(({ dayNumber, reputation }) => ({
    dayNumber,
    rewards: ObjectiveReward.parse({
      reward_money: 100,
      reward_reputation: reputation,
    }),
  })),
});

const storedReputation = async () => {
  const db = await getTestDatabase();
  const rows = await db.query.activityStreakReward.findMany({
    where: eq(activityStreakReward.configId, "pass"),
  });
  return Object.fromEntries(
    rows.map((row) => [row.dayNumber, row.rewards.reward_reputation]),
  );
};

describeWithDatabase("activity streak reputation rewards", () => {
  beforeEach(async () => {
    await resetTables(activityStreakReward, activityStreakConfig, userData);
    await insertUsers([
      { userId: "content-editor", role: "CONTENT" },
      { userId: "admin", role: "CONTENT-ADMIN" },
    ]);
    const db = await getTestDatabase();
    await db.insert(activityStreakConfig).values({
      id: "pass",
      name: "Event",
      streakType: "EVENT_PASS",
      totalDays: 2,
    });
    await db.insert(activityStreakReward).values({
      id: "reward-1",
      configId: "pass",
      dayNumber: 1,
      rewards: ObjectiveReward.parse({ reward_reputation: 5 }),
    });
  });

  it("saves no reputation on configurations content staff create", async () => {
    const caller = await callerFor(activityStreakRouter, "content-editor");
    const result = await caller.createConfig(
      configInput([{ dayNumber: 1, reputation: 1000 }]),
    );
    expect(result.success).toBe(true);
    const db = await getTestDatabase();
    const created = await db.query.activityStreakReward.findMany({
      where: eq(activityStreakReward.configId, result.message),
    });
    expect(created.map((row) => row.rewards.reward_reputation)).toEqual([0]);
  });

  it("keeps each day's stored reputation when content staff edit a configuration", async () => {
    const caller = await callerFor(activityStreakRouter, "content-editor");
    const result = await caller.updateConfig({
      id: "pass",
      ...configInput([
        { dayNumber: 1, reputation: 1000 },
        { dayNumber: 2, reputation: 1000 },
      ]),
    });
    expect(result.success).toBe(true);
    expect(await storedReputation()).toEqual({ 1: 5, 2: 0 });
  });

  it("lets reputation admins change a day's reputation", async () => {
    const caller = await callerFor(activityStreakRouter, "admin");
    const result = await caller.updateConfig({
      id: "pass",
      ...configInput([{ dayNumber: 1, reputation: 50 }]),
    });
    expect(result.success).toBe(true);
    expect(await storedReputation()).toEqual({ 1: 50 });
  });
});
