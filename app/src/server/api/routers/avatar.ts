import { z } from "zod";
import {
  getCreatedAvatarUserUpdate,
  getGeneratedAvatarPatch,
  getSelectedAvatarPatch,
  getUnchargedAvatarUserUpdate,
} from "@/deltas/avatar";
import type { UserRole } from "@/drizzle/constants";
import { COST_GENERATE_AVATAR, ContentTypes } from "@/drizzle/constants";
import type { UserData } from "@/drizzle/schema";
import {
  createThumbnail,
  generateFastImageReplicate,
  getAvatarPrompt,
} from "@/libs/replicate";
import {
  deleteHistoricalAvatarForDeleteAvatar,
  fetchAvatar,
  findUserForCreateAvatar,
  insertHistoricalAvatarForCreateAvatar,
  listHistoricalAvatarForGetHistoricalAvatars,
  updateHistoricalAvatarForUpdateAvatar,
  updateUserAvatar,
  updateUserDataForCreateAvatar,
} from "@/queries/avatar";
import {
  fetchAttributes,
  fetchUser,
  findUserRoleById,
  refundUserReputationPoints,
} from "@/queries/profile";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  serverError,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { publishAvatarWithThumbnail } from "@/server/utils/avatarImages";
import { missingUserMessage } from "@/server/utils/sentry";
import { canChangeContent } from "@/utils/permissions";
import { mediaHistoryQuerySchema } from "@/validators/mediaHistory";
import { userDeltaResponseSchema } from "@/validators/userCache";

export const avatarRouter = createTRPCRouter({
  createAvatar: protectedProcedure
    .meta({ mcp: { description: "Generate a new AI avatar" } })
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx }) => {
      // Fetch user directly with a query that returns null if not found
      // This handles the case where the user was just created and the record
      // may not be immediately available due to database replication lag
      const [user, attributes] = await Promise.all([
        findUserForCreateAvatar(ctx.drizzle, ctx.userId),
        fetchAttributes(ctx.drizzle, ctx.userId),
      ]);
      // Guard
      if (!user) {
        return errorResponse("User not found. Please try again in a moment.");
      }
      // The conditional debit remains authoritative if another request spends points.
      if (user.reputationPoints < COST_GENERATE_AVATAR) {
        return errorResponse("Not enough reputation points");
      }
      if (user.isBanned) return errorResponse("You are banned");
      // Only a successful reservation may spend generation and upload credits.
      const debit = await updateUserDataForCreateAvatar(ctx.drizzle, ctx);
      if (debit.rowsAffected !== 1) {
        return errorResponse("Not enough reputation points");
      }
      const { avatarUrl, thumbnailUrl } = await createUserAvatar(
        ctx.drizzle,
        user,
        true,
        attributes,
      ).catch(async (error: unknown) => {
        await refundUserReputationPoints(ctx.drizzle, COST_GENERATE_AVATAR, ctx.userId);
        throw error;
      });
      if (!avatarUrl) {
        await refundUserReputationPoints(ctx.drizzle, COST_GENERATE_AVATAR, ctx.userId);
        return {
          ...errorResponse(
            "Your portrait could not be finished, and you were not charged. Please try again.",
          ),
          ...getUnchargedAvatarUserUpdate(),
        };
      }
      const userPatch = getGeneratedAvatarPatch(avatarUrl, thumbnailUrl);
      await Promise.all([
        updateUserAvatar(ctx.drizzle, userPatch, ctx.userId),
        insertHistoricalAvatarForCreateAvatar(ctx.drizzle, ctx, userPatch),
      ]);
      return {
        success: true,
        message: "Avatar created",
        ...getCreatedAvatarUserUpdate({ userPatch }),
      };
    }),
  getHistoricalAvatars: protectedProcedure
    .meta({ mcp: { description: "Get user's historical avatars" } })
    .input(mediaHistoryQuerySchema)
    .query(async ({ ctx, input }) => {
      const relationId = input.relationId ?? ctx.userId;
      const limit = input.limit ?? 50;
      const { cursor } = input;
      // Another relation's history is content artwork, listed only to content staff.
      const isOwnHistory = relationId === ctx.userId;
      const [user, avatars] = await Promise.all([
        isOwnHistory ? undefined : findUserRoleById(ctx.drizzle, ctx.userId),
        listHistoricalAvatarForGetHistoricalAvatars(
          ctx.drizzle,
          relationId,
          cursor,
          limit,
          !isOwnHistory,
        ),
      ]);
      if (!isOwnHistory && !user)
        throw serverError("NOT_FOUND", missingUserMessage(ctx.userId));
      if (user && !canChangeContent(user.role)) {
        return { data: [], nextCursor: undefined };
      }
      let nextCursor: number | undefined;
      if (avatars.length > limit) {
        const nextItem = avatars.pop();
        nextCursor = nextItem?.id;
      }
      return {
        data: avatars,
        nextCursor,
      };
    }),
  updateAvatar: protectedProcedure
    .meta({ mcp: { description: "Set active avatar from history" } })
    .input(z.object({ avatar: z.number(), type: z.enum(ContentTypes) }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, avatar] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchAvatar(ctx.drizzle, input.avatar),
      ]);
      // Guard
      if (!avatar) return errorResponse("Avatar not found");
      if (isHistoricalAvatarOffLimits(avatar, ctx.userId, user.role)) {
        return errorResponse("Not yours");
      }
      if (user.isBanned) return errorResponse("You are banned");
      // If no thumbnail, we need to generate one and save it for future usage
      let thumbnailUrl = avatar.avatarLight;
      if (!thumbnailUrl && avatar.avatar) {
        thumbnailUrl = await createThumbnail(avatar.avatar);
        await updateHistoricalAvatarForUpdateAvatar(ctx.drizzle, thumbnailUrl, input);
      }
      const data = getSelectedAvatarPatch(input.type, avatar.avatar, thumbnailUrl);
      if (
        data &&
        (user.avatar !== data.avatar || user.avatarLight !== data.avatarLight)
      ) {
        const result = await updateUserAvatar(ctx.drizzle, data, ctx.userId);
        if (result.rowsAffected === 0) {
          return errorResponse("Could not update avatar. Please try again");
        }
      }
      return {
        success: true,
        message: "Avatar updated",
        url: avatar.avatar,
        userPatch: data,
      };
    }),
  deleteAvatar: protectedProcedure
    .meta({ mcp: { description: "Delete an avatar from history" } })
    .input(z.object({ avatar: z.number() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [avatar, user] = await Promise.all([
        fetchAvatar(ctx.drizzle, input.avatar),
        fetchUser(ctx.drizzle, ctx.userId),
      ]);
      // Guard
      if (!avatar) {
        return errorResponse("Avatar not found");
      }
      if (isHistoricalAvatarOffLimits(avatar, ctx.userId, user.role)) {
        return errorResponse("Not your avatar");
      }
      // Mutation
      await deleteHistoricalAvatarForDeleteAvatar(ctx.drizzle, input);
      return { success: true, message: "Avatar deleted" };
    }),
});

/** Users manage their own avatars; content-success avatars belong to content staff. */
const isHistoricalAvatarOffLimits = (
  avatar: { userId: string; status: string | null },
  userId: string,
  role: UserRole,
) =>
  (avatar.userId !== userId && avatar.status !== "content-success") ||
  (!canChangeContent(role) && avatar.status === "content-success");

const AVATAR_GENERATION_TIMEOUT_MS = 60_000;
/** Portraits take seconds; past this the fallback model gets the rest of the time. */
const AVATAR_FLUX_TIMEOUT_MS = 25_000;

/**
 * Create a user avatar
 * @param client - The DrizzleClient instance used to query the database.
 * @param user - The user to create the avatar for.
 * @param disable_safety_checker - Whether to disable Replicate's safety checker.
 * @param preloadedAttributes - Optional already-loaded user attributes for the prompt.
 * @returns The avatar URL and thumbnail URL, or no avatar URL when the provider ran out of
 * time or the upload was refused.
 */
export const createUserAvatar = async (
  client: DrizzleClient,
  user: Pick<UserData, "userId" | "rank" | "gender">,
  disable_safety_checker = false,
  preloadedAttributes?: { attribute: string }[],
) => {
  const prompt = await getAvatarPrompt(client, user, preloadedAttributes);
  const imageBytes = await generateFastImageReplicate({
    prompt,
    disable_safety_checker,
    aspect_ratio: "1:1",
    signal: AbortSignal.timeout(AVATAR_GENERATION_TIMEOUT_MS),
    fluxTimeoutMs: AVATAR_FLUX_TIMEOUT_MS,
  }).catch((error: unknown) => {
    if (!(error instanceof Error && error.name === "TimeoutError")) throw error;
    console.warn("Avatar generation timed out");
    return undefined;
  });
  if (!imageBytes) return { avatarUrl: undefined, thumbnailUrl: null };
  return publishAvatarWithThumbnail(imageBytes);
};
