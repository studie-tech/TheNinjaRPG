import { nanoid } from "nanoid";
import { z } from "zod";
import { reservedContentDeletionError } from "@/libs/reservedContent";
import { fetchUser } from "@/queries/profile";
import {
  deleteRewardNodeForDeleteNode,
  deleteRewardPackageForDeletePackage,
  findRewardNodeForSaveNode,
  findRewardPackageForSavePackage,
  insertActionLogForDeleteNode,
  insertActionLogForDeletePackage,
  insertActionLogForSaveNode,
  insertActionLogForSavePackage,
  insertRewardNodeForSaveNode,
  insertRewardPackageForSavePackage,
  listRewardNodeForGetCatalog,
  listRewardPackageForGetCatalog,
  updateRewardNodeForSaveNode,
  updateRewardPackageForSavePackage,
} from "@/queries/rewardPackages";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  serverError,
} from "@/server/api/trpc";
import {
  prepareContentAudit,
  runContentAuditDeletion,
} from "@/server/utils/contentAudit";
import { validateTitleRewardIds } from "@/server/utils/titleRewards";
import { canAwardReputation, canManageRewards, isStaffRole } from "@/utils/permissions";
import { idSchema } from "@/validators/misc";
import {
  RewardNodeValidator,
  RewardPackageValidator,
} from "@/validators/rewardPackages";

/** Catalog package create/update input; an absent id creates a new source. */
const SaveRewardPackage = z.object({
  id: z.string().optional(),
  data: RewardPackageValidator,
});

/** Catalog node create/update input; an absent id creates a new grouping. */
const SaveRewardNode = z.object({
  id: z.string().optional(),
  data: RewardNodeValidator,
});

/** Staff reward catalog maintenance; reward delivery stays in the quest claim path. */
export const rewardPackagesRouter = createTRPCRouter({
  /** Load both catalogs in parallel after checking staff visibility. */
  getCatalog: protectedProcedure.query(async ({ ctx }) => {
    const user = await fetchUser(ctx.drizzle, ctx.userId);
    if (!isStaffRole(user.role))
      throw serverError("FORBIDDEN", "Rewards are only available to staff");
    const [packages, nodes] = await Promise.all([
      listRewardPackageForGetCatalog(ctx.drizzle),
      listRewardNodeForGetCatalog(ctx.drizzle),
    ]);
    return { packages, nodes };
  }),
  /** Save and audit a catalog source, preserving reputation amounts for restricted authors. */
  savePackage: protectedProcedure
    .input(SaveRewardPackage)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, entry, titleError] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        input.id
          ? findRewardPackageForSavePackage(ctx.drizzle, { id: input.id })
          : undefined,
        validateTitleRewardIds(ctx.drizzle, [input.data.rewards]),
      ]);
      if (user.isBanned || !canManageRewards(user.role))
        return errorResponse("Not allowed to maintain reward packages");
      if (input.id && !entry) return errorResponse("Reward package not found");
      if (titleError) return errorResponse(titleError);
      if (
        !canAwardReputation(user.role) &&
        input.data.rewards.reward_reputation !== (entry?.rewards.reward_reputation ?? 0)
      )
        return errorResponse("Not allowed to author reputation rewards");
      const id = entry?.id ?? nanoid();
      if (entry) {
        const contentAudit = await prepareContentAudit(
          ctx.drizzle,
          ctx.userId,
          "rewardPackage",
          entry,
          {},
        );
        if (!contentAudit)
          return errorResponse("Editor account changed. Refresh and retry.");
        const changed = await updateRewardPackageForSavePackage(
          ctx.drizzle,
          input,
          id,
          contentAudit,
        );
        if (!changed.rowsAffected)
          return errorResponse(
            "Reward package changed while saving. Refresh and retry.",
          );
      } else {
        await insertRewardPackageForSavePackage(ctx.drizzle, id, input);
      }
      await insertActionLogForSavePackage(ctx.drizzle, ctx, id, entry, input);
      return { success: true, message: "Reward package saved" };
    }),
  /** Save and audit editor field groupings without changing any saved reward payload. */
  saveNode: protectedProcedure
    .input(SaveRewardNode)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, entry] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        input.id ? findRewardNodeForSaveNode(ctx.drizzle, { id: input.id }) : undefined,
      ]);
      if (user.isBanned || !canManageRewards(user.role))
        return errorResponse("Not allowed to maintain reward nodes");
      if (input.id && !entry) return errorResponse("Reward node not found");
      const id = entry?.id ?? nanoid();
      await Promise.all([
        entry
          ? updateRewardNodeForSaveNode(ctx.drizzle, input, id)
          : insertRewardNodeForSaveNode(ctx.drizzle, id, input),
        insertActionLogForSaveNode(ctx.drizzle, ctx, id, entry, input),
      ]);
      return { success: true, message: "Reward node saved" };
    }),
  /** Delete only sources unused by visible, unexpired quests, using one guarded statement. */
  deletePackage: protectedProcedure
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, entry] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findRewardPackageForSavePackage(ctx.drizzle, input),
      ]);
      if (user.isBanned || !canManageRewards(user.role))
        return errorResponse("Not allowed to delete reward packages");
      const reservedError = reservedContentDeletionError("rewardPackage", input.id);
      if (reservedError) return errorResponse(reservedError);
      // Snapshots retain their payload even if a hidden quest is saved concurrently with deletion.
      if (!entry) return errorResponse("Reward package not found");
      const deleted = await runContentAuditDeletion(
        ctx.drizzle,
        ctx.userId,
        "rewardPackage",
        entry,
        (tx) =>
          deleteRewardPackageForDeletePackage(tx, {
            ...input,
            updatedAt: entry.updatedAt,
          }),
      );
      if (!deleted)
        return errorResponse(
          "Package not found or used by an active quest. Remove it from active quests first.",
        );
      await insertActionLogForDeletePackage(ctx.drizzle, ctx, input);
      return { success: true, message: "Reward package deleted" };
    }),
  /** Remove a catalog grouping; existing rewards remain accessible through fallback groups. */
  deleteNode: protectedProcedure
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (user.isBanned || !canManageRewards(user.role))
        return errorResponse("Not allowed to delete reward nodes");
      const reservedError = reservedContentDeletionError("rewardNode", input.id);
      if (reservedError) return errorResponse(reservedError);
      await deleteRewardNodeForDeleteNode(ctx.drizzle, input);
      await insertActionLogForDeleteNode(ctx.drizzle, ctx, input);
      return { success: true, message: "Reward node deleted" };
    }),
});
