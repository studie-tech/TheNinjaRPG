import { beforeEach, expect, it } from "bun:test";
import { TUTORIAL_STEPS_FINGERPRINT } from "@/drizzle/constants";
import { userData, userVote } from "@/drizzle/schema";
import { profileRouter } from "@/server/api/routers/profile";
import { insertUsers, insertUserVotes } from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  resetTables,
} from "../../../../setup/testDatabase";
import { requireUser } from "../../../../setup/userReads";

const USER_ID = "student";

describeWithDatabase("profile.updateTutorialStep", () => {
  beforeEach(async () => {
    await resetTables(userVote, userData);
    await insertUsers([
      { userId: USER_ID, rank: "STUDENT", tutorialStep: 22 } as never,
    ]);
    await insertUserVotes([{ userId: USER_ID }]);
  });

  it("saves a step chosen under the server's lesson order", async () => {
    const api = await callerFor(profileRouter, USER_ID);
    const result = await api.updateTutorialStep({
      step: 23,
      fingerprint: TUTORIAL_STEPS_FINGERPRINT,
    });
    expect(result.success).toBe(true);
    expect((await requireUser(USER_ID)).tutorialStep).toBe(23);
  });

  it("refuses a step chosen under another lesson order and keeps the saved one", async () => {
    const api = await callerFor(profileRouter, USER_ID);
    const result = await api.updateTutorialStep({
      step: 13,
      fingerprint: "older-order",
    });
    expect(result.success).toBe(false);
    expect(result.message).toContain("Reload the page");
    expect((await requireUser(USER_ID)).tutorialStep).toBe(22);
  });
});
