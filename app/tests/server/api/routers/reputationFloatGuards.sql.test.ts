import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { COST_CHANGE_GENDER, COST_CHANGE_USERNAME } from "@/drizzle/constants";
import { userData } from "@/drizzle/schema";
import { updateUserDataForUpdateUsername } from "@/queries/profile";
import { blackMarketRouter } from "@/server/api/routers/blackmarket";
import { insertUsers } from "../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

// 10.7 is stored in the FLOAT column as 10.69999980926513671875 and read back as 10.7,
// so a guard comparing the read value against the column never matched.
const FRACTIONAL_REPUTATION = 10.7;

const storedUser = async () =>
  (await getTestDatabase()).query.userData.findFirst({
    where: eq(userData.userId, "buyer"),
  });

/** Reputation purchases debit fractional balances instead of reporting a concurrent change. */
describeWithDatabase("reputation purchases on fractional balances", () => {
  beforeEach(async () => {
    await resetTables(userData);
    await insertUsers([
      {
        userId: "buyer",
        username: "Buyer",
        gender: "Male",
        status: "AWAKE",
        reputationPoints: FRACTIONAL_REPUTATION,
      },
    ]);
  });

  it("changes gender and debits the cost", async () => {
    const caller = await callerFor(blackMarketRouter, "buyer");
    const result = await caller.changeUserGender({ gender: "Female" });
    expect(result.success).toBe(true);
    expect(result.userPatch).toEqual({
      gender: "Female",
      reputationPoints: Number((FRACTIONAL_REPUTATION - COST_CHANGE_GENDER).toFixed(6)),
    });
    const user = await storedUser();
    expect(user?.gender).toBe("Female");
    expect(user?.reputationPoints).toBeCloseTo(
      FRACTIONAL_REPUTATION - COST_CHANGE_GENDER,
      4,
    );
  });

  it("renames and debits the cost", async () => {
    const db = await getTestDatabase();
    const before = await storedUser();
    if (!before) throw new Error("missing fixture user");
    const result = await updateUserDataForUpdateUsername(
      db,
      { username: "Renamed" },
      { userId: "buyer" },
      before,
    );
    expect(result.rowsAffected).toBe(1);
    const user = await storedUser();
    expect(user?.username).toBe("Renamed");
    expect(user?.reputationPoints).toBeCloseTo(
      FRACTIONAL_REPUTATION - COST_CHANGE_USERNAME,
      4,
    );
  });

  it("still refuses a balance below the cost", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ reputationPoints: 4.7 })
      .where(eq(userData.userId, "buyer"));
    const before = await storedUser();
    if (!before) throw new Error("missing fixture user");
    const result = await updateUserDataForUpdateUsername(
      db,
      { username: "Renamed" },
      { userId: "buyer" },
      before,
    );
    expect(result.rowsAffected).toBe(0);
    expect((await storedUser())?.username).toBe("Buyer");
  });
});
