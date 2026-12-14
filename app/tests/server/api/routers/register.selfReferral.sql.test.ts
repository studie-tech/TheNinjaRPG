import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  bloodline,
  bloodlineRolls,
  historicalIp,
  questHistory,
  recruitReferral,
  userAttribute,
  userData,
  userItem,
  village,
} from "@/drizzle/schema";
import {
  insertRegistrationContent,
  registerCharacter,
} from "../../../setup/registration";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const register = (userId: string, recruiterUserId?: string) =>
  registerCharacter(
    userId,
    {
      username: userId,
      bloodlineId: "selfref-bloodline",
      recruiter_userid: recruiterUserId,
    },
    { userIp: "203.0.113.77" },
  );

describeWithDatabase("createCharacter recruiter", () => {
  beforeEach(async () => {
    await resetTables(
      actionLog,
      bloodline,
      bloodlineRolls,
      historicalIp,
      questHistory,
      recruitReferral,
      userAttribute,
      userData,
      userItem,
      village,
    );
    await insertRegistrationContent("selfref");
  });

  it("ignores a registrant naming themselves as recruiter", async () => {
    expect(await register("SelfNinja", "SelfNinja")).toMatchObject({ success: true });
    const database = await getTestDatabase();
    const [user] = await database
      .select({ recruiterId: userData.recruiterId, nRecruited: userData.nRecruited })
      .from(userData)
      .where(eq(userData.userId, "SelfNinja"));
    expect(user).toEqual({ recruiterId: null, nRecruited: 0 });
    expect(await database.select().from(recruitReferral)).toHaveLength(0);
  });

  it("records another player as recruiter", async () => {
    await register("MentorNinja");
    expect(await register("RecruitNinja", "MentorNinja")).toMatchObject({
      success: true,
    });
    const database = await getTestDatabase();
    const [recruit] = await database
      .select({ recruiterId: userData.recruiterId })
      .from(userData)
      .where(eq(userData.userId, "RecruitNinja"));
    const [mentor] = await database
      .select({ nRecruited: userData.nRecruited })
      .from(userData)
      .where(eq(userData.userId, "MentorNinja"));
    expect(recruit?.recruiterId).toBe("MentorNinja");
    expect(mentor?.nRecruited).toBe(1);
  });
});
