import { z } from "zod";
import {
  listPublicStaffAudit,
  listPublicStaffAuditSubjects,
} from "@/queries/staffAudit";
import { createTRPCRouter, publicProcedure } from "@/server/api/trpc";
import { nextUtcDayAt } from "@/utils/time";
import { STAFF_AUDIT_KINDS } from "@/validators/staffAudit";

export const staffAuditRouter = createTRPCRouter({
  getSubjects: publicProcedure.query(({ ctx }) =>
    listPublicStaffAuditSubjects(ctx.drizzle),
  ),
  getEvents: publicProcedure
    .input(
      z
        .object({
          participantId: z.string().trim().min(1).max(191).optional(),
          search: z.string().trim().max(191).optional(),
          kind: z.enum(STAFF_AUDIT_KINDS).optional(),
          startDate: z.iso.date().optional(),
          endDate: z.iso.date().optional(),
          cursor: z.object({ at: z.iso.datetime(), id: z.string().max(191) }).nullish(),
          limit: z.number().int().min(1).max(50).default(20),
        })
        .refine(
          (value) =>
            !value.startDate || !value.endDate || value.startDate <= value.endDate,
          { message: "Start date must be on or before end date." },
        ),
    )
    .query(async ({ ctx, input }) => {
      const rows = await listPublicStaffAudit(ctx.drizzle, {
        ...input,
        start: input.startDate ? new Date(input.startDate) : undefined,
        end: input.endDate ? nextUtcDayAt(new Date(input.endDate)) : undefined,
        cursor: input.cursor
          ? { at: new Date(input.cursor.at), id: input.cursor.id }
          : undefined,
      });
      const hasMore = rows.length > input.limit;
      const data = rows.slice(0, input.limit);
      const last = data.at(-1);
      return {
        data,
        nextCursor:
          hasMore && last?.appliedAt
            ? { at: last.appliedAt.toISOString(), id: last.id }
            : null,
      };
    }),
});
