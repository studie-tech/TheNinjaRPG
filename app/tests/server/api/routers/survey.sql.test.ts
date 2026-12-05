import { afterEach, beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  survey,
  surveyResponse,
  userData,
  userSurveyParticipation,
} from "@/drizzle/schema";
import { fetchHasUnansweredSurveys } from "@/queries/profile";
import { surveyRouter } from "@/routers/survey";
import { invalidateOpenSurveys } from "@/server/utils/caches/openSurveys";
import { insertUsers } from "../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../../../setup/testDatabase";

const answer = {
  surveyId: "survey",
  score: 3,
  description: "More cooperative events please.",
};

describeWithDatabase("anonymous surveys", () => {
  beforeEach(async () => {
    await resetTables(
      actionLog,
      surveyResponse,
      userSurveyParticipation,
      survey,
      userData,
    );
    await invalidateOpenSurveys();
    await insertUsers([
      { userId: "owner", username: "Owner", role: "OWNER" },
      { userId: "admin", username: "Admin", role: "CODING-ADMIN" },
      {
        userId: "player",
        username: "Player",
        rank: "STUDENT",
        reputationPoints: 5,
        reputationPointsTotal: 8,
      },
      {
        userId: "other",
        username: "Other",
        reputationPoints: 0,
        reputationPointsTotal: 0,
      },
      { userId: "banned", username: "Banned", isBanned: true },
    ]);
    await (await getTestDatabase()).insert(survey).values({
      id: "survey",
      title: "Game feedback",
      description: "How is the game?",
      reputationReward: 10,
    });
  });
  afterEach(async () => {
    await runRawSql("DROP TRIGGER IF EXISTS fail_survey_reward");
    await resetTables(surveyResponse, userSurveyParticipation, survey);
    await invalidateOpenSurveys();
  });

  it("restricts creation, closing and response access to owners", async () => {
    const player = await callerFor(surveyRouter, "player");
    const admin = await callerFor(surveyRouter, "admin");
    const input = {
      title: "Next update",
      description: "What should we improve?",
      reputationReward: 2,
    };
    for (const caller of [player, admin]) {
      expect((await caller.create(input)).success).toBe(false);
      expect((await caller.setActive({ id: "survey", isActive: false })).success).toBe(
        false,
      );
      await expect(caller.getResponses({ surveyId: "survey" })).rejects.toThrow(
        "Only game owners",
      );
    }
    const owner = await callerFor(surveyRouter, "owner");
    expect((await owner.create(input)).success).toBe(true);
    expect((await owner.setActive({ id: "survey", isActive: false })).success).toBe(
      true,
    );
    expect((await player.getSurveys({})).data).toHaveLength(1);
    expect((await owner.getSurveys({})).data).toHaveLength(2);
    expect((await owner.getResponses({ surveyId: "survey" })).count).toBe(0);
  });

  it("stores unlinkable responses and credits one reward under concurrent retries", async () => {
    const database = await getTestDatabase();
    const player = await callerFor(surveyRouter, "player");
    expect((await player.getSurveys({})).data[0]?.answered).toBe(false);
    const results = await Promise.all([player.submit(answer), player.submit(answer)]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(results.find((result) => result.success)).toMatchObject({
      userDelta: { reputationPoints: 10, reputationPointsTotal: 10 },
      hasUnansweredSurveys: false,
    });
    expect(await database.query.userSurveyParticipation.findMany()).toEqual([
      { userId: "player", surveyId: "survey" },
    ]);
    const responses = await database.query.surveyResponse.findMany();
    expect(responses).toHaveLength(1);
    expect(Object.keys(responses[0]!).sort()).toEqual([
      "description",
      "id",
      "score",
      "surveyId",
    ]);
    expect(responses[0]).toMatchObject(answer);
    expect(
      await database.query.userData.findFirst({ where: eq(userData.userId, "player") }),
    ).toMatchObject({ reputationPoints: 15, reputationPointsTotal: 18 });
    const listing = await player.getSurveys({});
    expect(listing.data[0]?.answered).toBe(true);
    expect(JSON.stringify(listing)).not.toContain(answer.description);
    const resultsView = await (await callerFor(surveyRouter, "owner")).getResponses({
      surveyId: "survey",
    });
    expect(resultsView).toMatchObject({
      count: 1,
      average: 3,
      data: [{ score: 3, description: answer.description }],
    });
    expect(Object.keys(resultsView.data[0]!).sort()).toEqual([
      "description",
      "id",
      "score",
    ]);
    expect(await database.query.actionLog.findMany()).toEqual([]);
  });

  it("pays different participants atomically and allows zero-reward surveys", async () => {
    const database = await getTestDatabase();
    const [player, other] = await Promise.all([
      callerFor(surveyRouter, "player"),
      callerFor(surveyRouter, "other"),
    ]);
    const submitted = await Promise.all([
      player.submit(answer),
      other.submit({ ...answer, score: 1 }),
    ]);
    expect(submitted.every((result) => result.success)).toBe(true);
    expect(await database.query.surveyResponse.findMany()).toHaveLength(2);
    expect(
      await database.query.userData.findFirst({ where: eq(userData.userId, "other") }),
    ).toMatchObject({ reputationPoints: 10, reputationPointsTotal: 10 });
    await database.insert(survey).values({
      id: "free",
      title: "Free feedback",
      description: "Your thoughts",
      reputationReward: 0,
    });
    expect((await player.submit({ ...answer, surveyId: "free" })).success).toBe(true);
    expect((await player.submit({ ...answer, surveyId: "free" })).success).toBe(false);
    expect(
      await database.query.userData.findFirst({ where: eq(userData.userId, "player") }),
    ).toMatchObject({ reputationPoints: 15, reputationPointsTotal: 18 });
  });

  it("rolls back participation and response if crediting the reward fails", async () => {
    const database = await getTestDatabase();
    await runRawSql(
      "CREATE TRIGGER fail_survey_reward BEFORE UPDATE ON UserData FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic reward failure'",
    );
    const player = await callerFor(surveyRouter, "player");
    await expect(player.submit(answer)).rejects.toThrow("could not be saved");
    expect(await database.query.userSurveyParticipation.findMany()).toEqual([]);
    expect(await database.query.surveyResponse.findMany()).toEqual([]);
    await runRawSql("DROP TRIGGER fail_survey_reward");
    expect((await player.submit(answer)).success).toBe(true);
  });

  it("rejects closed, missing and banned submissions without rewarding", async () => {
    const database = await getTestDatabase();
    const player = await callerFor(surveyRouter, "player");
    expect(
      (await (await callerFor(surveyRouter, "banned")).submit(answer)).success,
    ).toBe(false);
    expect((await player.submit({ ...answer, surveyId: "missing" })).success).toBe(
      false,
    );
    await (await callerFor(surveyRouter, "owner")).setActive({
      id: "survey",
      isActive: false,
    });
    expect((await player.submit(answer)).success).toBe(false);
    expect(await database.query.surveyResponse.findMany()).toEqual([]);
    expect(await database.query.userSurveyParticipation.findMany()).toEqual([]);
  });

  it("clears answered alerts and follows owner open/close changes", async () => {
    const database = await getTestDatabase();
    const owner = await callerFor(surveyRouter, "owner");
    const alerts = () => fetchHasUnansweredSurveys(database, "player");
    expect(await alerts()).toEqual([{ id: "survey" }]);
    await owner.setActive({ id: "survey", isActive: false });
    expect(await alerts()).toEqual([]);
    await owner.setActive({ id: "survey", isActive: true });
    expect(await alerts()).toEqual([{ id: "survey" }]);
    await database.insert(survey).values({
      id: "second",
      title: "Another survey",
      description: "Another question",
    });
    const player = await callerFor(surveyRouter, "player");
    expect(await player.submit(answer)).toMatchObject({
      success: true,
      hasUnansweredSurveys: true,
    });
    expect(await alerts()).toEqual([{ id: "second" }]);
    expect(await player.submit({ ...answer, surveyId: "second" })).toMatchObject({
      success: true,
      hasUnansweredSurveys: false,
    });
    expect(await alerts()).toEqual([]);
  });

  it("paginates anonymous results and validates score and text", async () => {
    const player = await callerFor(surveyRouter, "player");
    for (const score of [0, 6, 1.5])
      await expect(player.submit({ ...answer, score })).rejects.toThrow();
    await expect(player.submit({ ...answer, description: "   " })).rejects.toThrow();
    const database = await getTestDatabase();
    await database.insert(surveyResponse).values([
      { id: "a", surveyId: "survey", score: 1, description: "First response" },
      { id: "b", surveyId: "survey", score: 5, description: "Second response" },
    ]);
    const owner = await callerFor(surveyRouter, "owner");
    expect(await owner.getResponses({ surveyId: "survey", limit: 1 })).toMatchObject({
      nextCursor: 1,
      count: 2,
      average: 3,
      data: [{ id: "a" }],
    });
    expect(
      await owner.getResponses({ surveyId: "survey", limit: 1, cursor: 1 }),
    ).toMatchObject({ data: [{ id: "b" }] });
  });
});
