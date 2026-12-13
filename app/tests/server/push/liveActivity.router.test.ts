import { beforeEach, expect, it } from "bun:test";
import { and, eq } from "drizzle-orm";
import { LIVE_ACTIVITY_MAX_PER_KIND } from "@/drizzle/constants";
import { userData, userLiveActivity } from "@/drizzle/schema";
import { pushRouter } from "@/server/api/routers/push";
import { insertUsers } from "../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

const USER_ID = "live-activity-user";
const TOKEN_A = "a".repeat(64);
const TOKEN_B = "b".repeat(64);

describeWithDatabase("Live Activities across a player's devices", () => {
  beforeEach(async () => {
    await resetTables(userLiveActivity, userData);
    await insertUsers([{ userId: USER_ID, username: "liveactivity" }]);
  });

  it("keeps same-kind activities separate and ends only the addressed device", async () => {
    const api = await callerFor(pushRouter, USER_ID);
    const endsAt = new Date(Date.now() + 60_000);
    await api.registerActivity({
      activityId: "activity-a",
      kind: "hospital",
      pushToken: TOKEN_A,
      endsAt,
    });
    await api.registerActivity({
      activityId: "activity-b",
      kind: "hospital",
      pushToken: TOKEN_B,
      endsAt,
    });

    const database = await getTestDatabase();
    expect(await database.select().from(userLiveActivity)).toHaveLength(2);

    await api.endActivity({ activityId: "activity-a" });
    const remaining = await database
      .select()
      .from(userLiveActivity)
      .where(eq(userLiveActivity.userId, USER_ID));
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.activityId).toBe("activity-b");
  });

  it("evicts the oldest activities of a kind beyond the per-account cap", async () => {
    const api = await callerFor(pushRouter, USER_ID);
    const endsAt = new Date(Date.now() + 60_000);
    const total = LIVE_ACTIVITY_MAX_PER_KIND + 3;
    for (let index = 0; index < total; index++) {
      await api.registerActivity({
        activityId: `activity-${index}`,
        kind: "hospital",
        pushToken: `${index}`.padStart(64, "c"),
        endsAt,
      });
      // Registration order is what the eviction keeps, so give each row its own time.
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    await api.registerActivity({
      activityId: "training-activity",
      kind: "training",
      pushToken: TOKEN_A,
      endsAt,
    });

    const database = await getTestDatabase();
    const hospital = await database
      .select({ activityId: userLiveActivity.activityId })
      .from(userLiveActivity)
      .where(
        and(
          eq(userLiveActivity.userId, USER_ID),
          eq(userLiveActivity.kind, "hospital"),
        ),
      );
    expect(hospital).toHaveLength(LIVE_ACTIVITY_MAX_PER_KIND);
    const kept = new Set(hospital.map((row) => row.activityId));
    for (let index = 0; index < total - LIVE_ACTIVITY_MAX_PER_KIND; index++) {
      expect(kept.has(`activity-${index}`)).toBe(false);
    }
    expect(kept.has(`activity-${total - 1}`)).toBe(true);

    const training = await database
      .select()
      .from(userLiveActivity)
      .where(eq(userLiveActivity.kind, "training"));
    expect(training).toHaveLength(1);
  });
});
