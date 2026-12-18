/**
 * Database access for avatar; authorization and transaction scopes stay in callers.
 */
import { and, desc, eq, gte, isNotNull, lte, sql } from "drizzle-orm";
import { COST_GENERATE_AVATAR } from "@/drizzle/constants";
import { historicalAvatar, userData } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";

/**
 * Fetches the avatar with the specified ID from the database.
 *
 * @param client - The DrizzleClient instance used to query the database.
 * @param id - The ID of the avatar to fetch.
 * @returns A promise that resolves to the fetched avatar.
 */
export const fetchAvatar = async (client: DrizzleClient, id: number) => {
  return await client.query.historicalAvatar.findFirst({
    where: eq(historicalAvatar.id, id),
  });
};

/** Load the user fields needed to authorize and prompt avatar generation. */
export const findUserForCreateAvatar = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    columns: {
      userId: true,
      rank: true,
      gender: true,
      reputationPoints: true,
      isBanned: true,
    },
    where: eq(userData.userId, userId),
  });

/**
 * Reserve the generation cost before provider work; the caller checks rowsAffected
 * and refunds failed generation.
 */
export const updateUserDataForCreateAvatar = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
) =>
  client
    .update(userData)
    .set({
      reputationPoints: sql`${userData.reputationPoints} - ${COST_GENERATE_AVATAR}`,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        gte(userData.reputationPoints, COST_GENERATE_AVATAR),
      ),
    );

/** Build the `historicalAvatar` insert for `createAvatar`. */
export const insertHistoricalAvatarForCreateAvatar = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  userPatch: { avatar: string; avatarLight: null | string },
) =>
  client.insert(historicalAvatar).values({
    userId: ctx.userId,
    ...userPatch,
    status: "success",
    done: true,
  });

/**
 * Build the `historicalAvatar` listing for `getHistoricalAvatars`, including predicates on
 * `userId`, `done`, `avatar`; `contentOnly` keeps only staff-generated content artwork.
 */
export const listHistoricalAvatarForGetHistoricalAvatars = (
  client: Pick<DrizzleClient, "query">,
  relationId: string,
  cursor: undefined | null | number,
  limit: number,
  contentOnly: boolean,
) =>
  client.query.historicalAvatar.findMany({
    where: and(
      eq(historicalAvatar.userId, relationId),
      eq(historicalAvatar.done, true),
      isNotNull(historicalAvatar.avatar),
      contentOnly ? eq(historicalAvatar.status, "content-success") : undefined,
      cursor != null ? lte(historicalAvatar.id, cursor) : undefined,
    ),
    limit: limit + 1,
    orderBy: [desc(historicalAvatar.id)],
  });

/** Build the `historicalAvatar` update for `updateAvatar`, setting `avatarLight`, using predicates on `id`. */
export const updateHistoricalAvatarForUpdateAvatar = (
  client: Pick<DrizzleClient, "update">,
  thumbnailUrl: null | string,
  input: { avatar: number },
) =>
  client
    .update(historicalAvatar)
    .set({ avatarLight: thumbnailUrl })
    .where(eq(historicalAvatar.id, input.avatar));

/** Build the avatar and light-avatar update for one user. */
export const updateUserAvatar = (
  client: Pick<DrizzleClient, "update">,
  data: Pick<import("@/drizzle/schema").UserData, "avatar" | "avatarLight">,
  userId: string,
) => client.update(userData).set(data).where(eq(userData.userId, userId));

/** Build the `historicalAvatar` deletion for `deleteAvatar`, using predicates on `id`. */
export const deleteHistoricalAvatarForDeleteAvatar = (
  client: Pick<DrizzleClient, "delete">,
  input: { avatar: number },
) => client.delete(historicalAvatar).where(eq(historicalAvatar.id, input.avatar));

/** Build the `historicalAvatar` lookup, using predicates on `avatar`. */
export const findHistoricalAvatarByImage = (
  client: Pick<DrizzleClient, "query">,
  input: { image: string },
) =>
  client.query.historicalAvatar.findFirst({
    where: eq(historicalAvatar.avatar, input.image),
  });

/** Build the `historicalAvatar` insert for `uploadHistoricalAvatar`. */
export const insertHistoricalAvatarForUploadHistoricalAvatar = (
  client: Pick<DrizzleClient, "insert">,
  fileUrl: string,
  thumbnailUrl: null | string,
  userId: string,
) =>
  client.insert(historicalAvatar).values({
    replicateId: null,
    avatar: fileUrl,
    avatarLight: thumbnailUrl,
    status: "succeeded",
    userId: userId,
    done: true,
  });

/** Build the `historicalAvatar` count for `createImg`, using predicates on `status`, `done`, `createdAt`. */
export const countHistoricalAvatarForCreateImg = (
  client: Pick<DrizzleClient, "$count">,
) =>
  client.$count(
    historicalAvatar,
    and(
      eq(historicalAvatar.status, "content-success"),
      eq(historicalAvatar.done, true),
      gte(historicalAvatar.createdAt, sql`NOW() - INTERVAL 1 DAY`),
    ),
  );

/** Build the `historicalAvatar` insert for `createImg`. */
export const insertHistoricalAvatarForCreateImg = (
  client: Pick<DrizzleClient, "insert">,
  resultUrls: string[],
  input: { relationId: string },
) =>
  client.insert(historicalAvatar).values(
    resultUrls.map((url) => ({
      avatar: url,
      userId: input.relationId,
      status: "content-success",
      done: true,
    })),
  );
