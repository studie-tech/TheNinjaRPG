import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  actionLog,
  survey,
  surveyResponse,
  userData,
  userSurveyParticipation,
} from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import type { CreateSurveySchema, SubmitSurveySchema } from "@/validators/survey";

/** List only open survey IDs for the shared notification gate. */
export const selectOpenSurveys = (client: Pick<DrizzleClient, "select">) =>
  client.select({ id: survey.id }).from(survey).where(eq(survey.isActive, true));

/** List survey prompts with this player's participation flag, never response content. */
export const listSurveys = (
  client: DrizzleClient,
  userId: string,
  isOwner: boolean,
  skip: number,
  limit: number,
) =>
  client
    .select({
      id: survey.id,
      title: survey.title,
      description: survey.description,
      reputationReward: survey.reputationReward,
      isActive: survey.isActive,
      answered: sql<boolean>`${userSurveyParticipation.userId} IS NOT NULL`.mapWith(
        (value) => Number(value) === 1,
      ),
    })
    .from(survey)
    .leftJoin(
      userSurveyParticipation,
      and(
        eq(userSurveyParticipation.surveyId, survey.id),
        eq(userSurveyParticipation.userId, userId),
      ),
    )
    .where(isOwner ? undefined : eq(survey.isActive, true))
    .orderBy(desc(survey.createdAt), asc(survey.id))
    .offset(skip)
    .limit(limit);

/** Check unanswered surveys independently of page pagination and optionally omit a committed submission. */
export const selectUnansweredSurveys = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  exceptSurveyId?: string,
) =>
  client
    .select({ id: survey.id })
    .from(survey)
    .leftJoin(
      userSurveyParticipation,
      and(
        eq(userSurveyParticipation.surveyId, survey.id),
        eq(userSurveyParticipation.userId, userId),
      ),
    )
    .where(
      and(
        eq(survey.isActive, true),
        isNull(userSurveyParticipation.userId),
        exceptSurveyId ? ne(survey.id, exceptSurveyId) : undefined,
      ),
    )
    .limit(1);

/** Load immutable prompt and reward settings for submission guards. */
export const findSurvey = (client: DrizzleClient, id: string) =>
  client.query.survey.findFirst({ where: eq(survey.id, id) });

/** Create a survey with its reward fixed for every participant. */
export const insertSurvey = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
  input: CreateSurveySchema,
) => client.insert(survey).values({ id, ...input });

/** Change availability without altering the question or its promised reward. */
export const setSurveyActive = (
  client: Pick<DrizzleClient, "update">,
  id: string,
  isActive: boolean,
) => client.update(survey).set({ isActive }).where(eq(survey.id, id));

/** Record owner management actions without logging participants or response content. */
export const insertSurveyActionLog = (
  client: Pick<DrizzleClient, "insert">,
  userId: string,
  surveyId: string,
  message: string,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId,
    tableName: "Survey",
    relatedId: surveyId,
    changes: [message],
    relatedMsg: message,
  });

/** Claim participation only while the survey is open; its primary key rejects duplicate submissions. */
export const claimSurveyParticipation = (
  client: Pick<DrizzleClient, "execute">,
  userId: string,
  surveyId: string,
) =>
  client.execute(sql`INSERT INTO ${userSurveyParticipation} (userId, surveyId)
    SELECT ${userId}, ${survey.id} FROM ${survey}
    INNER JOIN ${userData} ON ${userData.userId} = ${userId} AND ${userData.isBanned} = false
    WHERE ${survey.id} = ${surveyId} AND ${survey.isActive} = true`);

/** Persist an unlinkable response with an independently random identifier. */
export const insertSurveyResponse = (
  client: Pick<DrizzleClient, "insert">,
  input: SubmitSurveySchema,
) => client.insert(surveyResponse).values({ id: nanoid(), ...input });

/** Credit the survey reward with SQL increments, preserving concurrent balance changes. */
export const grantSurveyReward = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
  reward: number,
) =>
  client
    .update(userData)
    .set({
      reputationPoints: sql`${userData.reputationPoints} + ${reward}`,
      reputationPointsTotal: sql`${userData.reputationPointsTotal} + ${reward}`,
    })
    .where(and(eq(userData.userId, userId), eq(userData.isBanned, false)));

/** Read anonymous scores and descriptions in stable random-ID order for owner-only pagination. */
export const listSurveyResponses = (
  client: Pick<DrizzleClient, "select">,
  surveyId: string,
  skip: number,
  limit: number,
) =>
  client
    .select({
      id: surveyResponse.id,
      score: surveyResponse.score,
      description: surveyResponse.description,
    })
    .from(surveyResponse)
    .where(eq(surveyResponse.surveyId, surveyId))
    .orderBy(asc(surveyResponse.id))
    .offset(skip)
    .limit(limit);

/** Aggregate owner-only survey results without consulting participation records. */
export const selectSurveySummary = (
  client: Pick<DrizzleClient, "select">,
  surveyId: string,
) =>
  client
    .select({
      count: sql<number>`count(*)`.mapWith(Number),
      average: sql<number | null>`avg(${surveyResponse.score})`.mapWith((v) =>
        v === null ? null : Number(v),
      ),
    })
    .from(surveyResponse)
    .where(eq(surveyResponse.surveyId, surveyId));
