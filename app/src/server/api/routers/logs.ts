import { z } from "zod";
import { ITEM_HISTORY_KINDS } from "@/drizzle/constants";
import { listItemHistory } from "@/queries/itemHistory";
import {
  findUserDataForGetContentChanges,
  listActionLogForGetContentChanges,
  listBloodlineForGetContentChanges,
  listBloodlineRollsForGetBloodlineHistory,
  listVillageForGetContentChanges,
} from "@/queries/logs";
import { fetchUser, fetchViewerRole, findUserRoleById } from "@/queries/profile";
import {
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
  serverError,
} from "@/server/api/trpc";
import { offsetPage } from "@/server/utils/pagination";
import { missingUserMessage } from "@/server/utils/sentry";
import { REDACTED_ACTOR, redactStaffActor } from "@/utils/actionLog";
import {
  canChangeContent,
  canSeeSecretData,
  getContentRole,
} from "@/utils/permissions";
import { extractValueFromJson } from "@/utils/regex";
import { actionLogSchema } from "@/validators/logs";

export const logsRouter = createTRPCRouter({
  /** Only run indexed, scoped investigations after verifying staff access. */
  getItemHistory: protectedProcedure
    .input(
      z
        .object({
          itemId: z.string().trim().min(1).max(191).optional(),
          userId: z.string().trim().min(1).max(191).optional(),
          questId: z.string().trim().min(1).max(191).optional(),
          kind: z.enum(ITEM_HISTORY_KINDS).optional(),
          cursor: z.object({ at: z.date(), id: z.string().length(21) }).nullish(),
          limit: z.number().int().min(1).max(50).default(30),
        })
        .refine(
          (input) => !!(input.itemId || input.userId || input.questId),
          "Select an item, player or quest",
        ),
    )
    .query(async ({ ctx, input }) => {
      const role = await fetchViewerRole(ctx.drizzle, ctx.userId);
      if (!canSeeSecretData(role))
        throw serverError("FORBIDDEN", "Staff access required.");
      const data = await listItemHistory(ctx.drizzle, input);
      const hasMore = data.length > input.limit;
      if (hasMore) data.pop();
      const last = data.at(-1);
      return {
        data,
        nextCursor: hasMore && last ? { at: last.createdAt, id: last.id } : undefined,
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
        ctx.userId ? findUserRoleById(ctx.drizzle, ctx.userId) : null,
        ctx.userId && input.username
          ? findUserDataForGetContentChanges(ctx.drizzle, { username: input.username })
          : null,
      ]);
      if (ctx.userId && !user)
        throw serverError("NOT_FOUND", missingUserMessage(ctx.userId));
      // Get entries
      // The clan page asks for one clan's logs; the manual lists them for every clan.
      const isClanPage = input.logtype === "clan" && !!input.relatedId;
      const authorRole = user && isClanPage ? getContentRole(user) : user?.role;
      const canSeeAuthors = !!authorRole && canSeeSecretData(authorRole);
      const rows = await listActionLogForGetContentChanges(
        ctx.drizzle,
        input,
        target,
        skip,
        !!user && canChangeContent(getContentRole(user)),
        canSeeAuthors,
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
