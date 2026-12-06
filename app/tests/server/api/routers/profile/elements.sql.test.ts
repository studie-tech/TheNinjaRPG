import { afterEach, beforeEach, expect, it, setSystemTime } from "bun:test";
import { eq } from "drizzle-orm";
import { BasicElementName } from "@/drizzle/constants";
import { userData, userVote } from "@/drizzle/schema";
import { fetchUpdatedUser } from "@/server/api/routers/profile";
import { insertUsers, insertUserVotes } from "../../../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";
import { requireUser } from "../../../../setup/userReads";

const NOW = new Date("2026-11-21T12:00:00Z");
const USER_ID = "element-graduate";

describeWithDatabase("automatic innate element awakening", () => {
  beforeEach(async () => {
    setSystemTime(NOW);
    await resetTables(userData, userVote);
    await insertUsers([
      {
        userId: USER_ID,
        rank: "STUDENT",
        status: "AWAKE",
        updatedAt: NOW,
        regenAt: NOW,
        lastActiveAt: NOW,
        primaryElement: null,
        secondaryElement: null,
        reputationPoints: 0,
      },
    ]);
    await insertUserVotes([{ userId: USER_ID }]);
  });
  afterEach(() => setSystemTime());

  it("awakens a primary on the first read after Genin graduation inside the throttle", async () => {
    const db = await getTestDatabase();
    expect(
      (await fetchUpdatedUser({ client: db, userId: USER_ID })).user?.primaryElement,
    ).toBeNull();
    await db
      .update(userData)
      .set({ rank: "GENIN" })
      .where(eq(userData.userId, USER_ID));
    const mutationRead = await fetchUpdatedUser({ client: db, userId: USER_ID });
    expect(mutationRead.user?.primaryElement).toBeNull();
    expect((await requireUser(USER_ID)).updatedAt).toEqual(NOW);
    const result = await fetchUpdatedUser({
      client: db,
      userId: USER_ID,
      initializeElements: true,
    });
    expect(
      BasicElementName.some((element) => element === result.user?.primaryElement),
    ).toBe(true);
    expect(result.user?.secondaryElement).toBeNull();
    expect(await requireUser(USER_ID)).toMatchObject({
      primaryElement: result.user!.primaryElement,
      secondaryElement: null,
      reputationPoints: 0,
    });
    expect(
      (await fetchUpdatedUser({ client: db, userId: USER_ID })).user?.primaryElement,
    ).toBe(result.user!.primaryElement);
  });

  it("awakens a distinct secondary at Chunin while preserving the primary", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ rank: "CHUNIN", primaryElement: "Fire" })
      .where(eq(userData.userId, USER_ID));
    const result = await fetchUpdatedUser({
      client: db,
      userId: USER_ID,
      initializeElements: true,
    });
    expect(result.user?.primaryElement).toBe("Fire");
    expect(
      BasicElementName.some((element) => element === result.user?.secondaryElement),
    ).toBe(true);
    expect(result.user?.secondaryElement).not.toBe("Fire");
    expect(await requireUser(USER_ID)).toMatchObject({
      primaryElement: "Fire",
      secondaryElement: result.user!.secondaryElement,
      reputationPoints: 0,
    });
  });
});
