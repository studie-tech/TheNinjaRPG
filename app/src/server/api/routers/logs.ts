import { z } from "zod";
import { reconcile } from "@/libs/economy";
import { currentStock, listFlows } from "@/queries/economy";
import {
  findUserDataForGetContentChanges,
  listActionLogForGetContentChanges,
  listBloodlineForGetContentChanges,
  listBloodlineRollsForGetBloodlineHistory,
  listVillageForGetContentChanges,
} from "@/queries/logs";
import { fetchUser, fetchViewerRole } from "@/queries/profile";
import {
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from "@/server/api/trpc";
import { offsetPage } from "@/server/utils/pagination";
import { REDACTED_ACTOR, redactStaffActor } from "@/utils/actionLog";
import {
  canChangeContent,
  canSeeSecretData,
  canViewEconomy,
} from "@/utils/permissions";
import { extractValueFromJson } from "@/utils/regex";
import { getUtcDayKey, getUtcDayWindowStart } from "@/utils/time";
import { actionLogSchema } from "@/validators/logs";

export const logsRouter = createTRPCRouter({
  economy: protectedProcedure.query(async ({ ctx }) => {
    if (!canViewEconomy(await fetchViewerRole(ctx.drizzle, ctx.userId))) return null;
    const [stock] = await currentStock(ctx.drizzle);
    return stock && { ...stock.players, escrow: stock.market.escrow };
  }),
  economyHistory: protectedProcedure.query(async ({ ctx }) => {
    if (!canViewEconomy(await fetchViewerRole(ctx.drizzle, ctx.userId))) return null;
    const rows = await listFlows(ctx.drizzle, getUtcDayKey(getUtcDayWindowStart(29)));
    return {
      rows: rows.filter((row) => row.source !== "Opening" && row.source !== "Escrow"),
      days: reconcile(rows),
    };
  }),
  getContentChanges: publicProcedure
    .input(
      actionLogSchema.extend({
        cursor: z.number().nullish(),
        limit: z.number().min(1).max(100),
        relatedId: z.string().optional(),
        username: z.string().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { skip, cursorAfter } = offsetPage(input);
      // Query
      const [user, target] = await Promise.all([
        ctx.userId ? fetchUser(ctx.drizzle, ctx.userId) : null,
        ctx.userId && input.username
          ? findUserDataForGetContentChanges(ctx.drizzle, { username: input.username })
          : null,
      ]);
      // Get entries
      const canSeeAuthors = !!user && canSeeSecretData(user.role);
      const rows = await listActionLogForGetContentChanges(
        ctx.drizzle,
        input,
        user,
        target,
        skip,
        !!user && canChangeContent(user.role),
      );
      // Searches already match the public text before pagination; response masking
      // removes author columns and images without changing the page's membership.
      const entries = rows.map(({ user: author, ...row }) => {
        const entry = {
          ...row,
          changes: row.changes as string[],
          user: author ? { username: author.username } : null,
        };
        if (canSeeAuthors) return entry;
        const actor = author && row.userId ? { ...author, userId: row.userId } : null;
        const redacted = redactStaffActor(entry, actor);
        return {
          ...redacted,
          userId: REDACTED_ACTOR,
          user: entry.user ? { username: REDACTED_ACTOR } : null,
        };
      });
      // Overwrite all villageIds, bloodlineIds, etc. with their names
      const villageIds = new Set<string>();
      const bloodlineIds = new Set<string>();
      entries.forEach((entry) => {
        entry.changes.forEach((change) => {
          const bloodlineId = extractValueFromJson(change, "bloodlineId");
          const villageId = extractValueFromJson(change, "villageId");
          if (bloodlineId) bloodlineIds.add(bloodlineId);
          if (villageId) villageIds.add(villageId);
        });
      });
      const [bloodlines, villages] = await Promise.all([
        bloodlineIds.size > 0
          ? listBloodlineForGetContentChanges(ctx.drizzle, bloodlineIds)
          : [],
        villageIds.size > 0
          ? listVillageForGetContentChanges(ctx.drizzle, villageIds)
          : [],
      ]);
      // Return
      const nextCursor = cursorAfter(rows);
      return {
        data: entries.map((entry) => ({
          ...entry,
          changes: entry.changes.map((change) => {
            bloodlines.forEach((b) => {
              change = change.replace(b.id, `${b.id} - ${b.name}`);
            });
            villages.forEach((v) => {
              change = change.replace(v.id, `${v.id} - ${v.name}`);
            });
            return change;
          }),
        })),
        nextCursor: nextCursor,
      };
    }),
  getBloodlineHistory: protectedProcedure
    .input(z.object({ userId: z.string() }))
    .query(async ({ ctx, input }) => {
      // Query
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      // Guard
      if (!canSeeSecretData(user.role)) {
        return [];
      }
      // Get bloodline history
      const userRolls = await listBloodlineRollsForGetBloodlineHistory(
        ctx.drizzle,
        input,
      );

      return userRolls
        .map((roll) => {
          if (!roll.bloodline) return null;
          return {
            ...roll.bloodline,
            type: roll.type,
            createdAt: roll.createdAt,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);
    }),
});
