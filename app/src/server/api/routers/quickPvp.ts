import { nanoid } from "nanoid";
import { z } from "zod";
import { getLeavePvpQueueUserUpdate, getPvpQueueUserUpdate } from "@/deltas/pvprank";
import {
  QUICK_PVP_REQUIRED_RANK,
  QUICK_PVP_SETTING,
  RANKED_PVP_STATS,
} from "@/drizzle/constants";
import { pvpSilverToday } from "@/libs/pvpSilver";
import { hasRequiredRank } from "@/libs/rank";
import { fetchAllGameSettings, fetchUser } from "@/queries/profile";
import {
  claimQuickEntry,
  deleteQuickEntries,
  oldestQuickOpponent,
  provisionQuickEntry,
  quickEntries,
  quickPlayer,
  quickPopulation,
  releaseQuickEntry,
  setQuickEnabled,
} from "@/queries/quickPvp";
import { initiateBattle } from "@/routers/combat";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
} from "@/server/api/trpc";
import {
  actionReadinessResponse,
  prepareActionReadiness,
} from "@/server/utils/actionReadiness";
import {
  fetchGameSettings,
  invalidateGameSettings,
} from "@/server/utils/caches/gameSettings";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { fetchActionUser } from "@/server/utils/profileDefinitions";
import { canManageQuickPvp } from "@/utils/permissions";
import { userDeltaResponseSchema } from "@/validators/userCache";

const enabled = (settings: { id: string; value: number }[]) =>
  settings.some((s) => s.id === QUICK_PVP_SETTING && s.value === 1);

export const quickPvpRouter = createTRPCRouter({
  status: protectedProcedure.query(async ({ ctx }) => {
    const [settings, [entry], count, user] = await Promise.all([
      fetchGameSettings(ctx.drizzle),
      quickEntries(ctx.drizzle, ctx.userId),
      quickPopulation(ctx.drizzle),
      quickPlayer(ctx.drizzle, ctx.userId),
    ]);
    return {
      enabled: enabled(settings),
      count,
      inQueue: !!entry,
      queuedAt: entry?.createdAt,
      earned: user ? pvpSilverToday(user, new Date()) : 0,
    };
  }),
  setEnabled: protectedProcedure
    .input(z.object({ enabled: z.boolean() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!canManageQuickPvp(user.role)) return errorResponse("Not allowed");
      await retryOnDeadlock(() => setQuickEnabled(ctx.drizzle, input.enabled));
      await invalidateGameSettings();
      return {
        success: true,
        message: input.enabled ? "Quick PvP enabled" : "Quick PvP disabled",
      };
    }),
  join: protectedProcedure.output(userDeltaResponseSchema).mutation(async ({ ctx }) => {
    const [user, settings] = await Promise.all([
      fetchActionUser(ctx.drizzle, ctx.userId),
      fetchAllGameSettings(ctx.drizzle),
    ]);
    if (!enabled(settings)) return errorResponse("Quick PvP is closed");
    if (user.isBanned) return errorResponse("You are banned.");
    const readiness = prepareActionReadiness(user, settings);
    if (readiness.error) return errorResponse(readiness.error);
    if (!hasRequiredRank(readiness.user.rank, QUICK_PVP_REQUIRED_RANK))
      return errorResponse("Quick PvP requires Chunin or higher");
    const id = nanoid();
    await provisionQuickEntry(ctx.drizzle, ctx.userId, id);
    let claimed = false;
    try {
      const result = await retryOnDeadlock(() =>
        claimQuickEntry(ctx.drizzle, ctx.userId, id, readiness),
      );
      claimed = result.rowsAffected > 0;
    } finally {
      if (!claimed)
        await retryOnDeadlock(() => deleteQuickEntries(ctx.drizzle, [id], true));
    }
    if (!claimed) return errorResponse("Queue or character changed. Try again.");
    return actionReadinessResponse(
      {
        success: true,
        message: "Queued for Quick PvP",
        ...getPvpQueueUserUpdate(false),
      },
      readiness,
      ctx.drizzle,
      { status: "QUEUED" },
    );
  }),
  leave: protectedProcedure
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx }) => {
      const [entry] = await quickEntries(ctx.drizzle, ctx.userId);
      if (!entry) return errorResponse("No longer queued for Quick PvP");
      const result = await retryOnDeadlock(() =>
        releaseQuickEntry(ctx.drizzle, ctx.userId, entry.id),
      );
      if (!result.rowsAffected)
        return errorResponse("Queue changed. Checking your battle.");
      // The claim is retired; the one-day queue cleanup removes any leftover row.
      await deleteQuickEntries(ctx.drizzle, [entry.id], true).catch(() => undefined);
      return {
        success: true,
        message: "Left Quick PvP",
        ...getLeavePvpQueueUserUpdate(true),
      };
    }),
  match: protectedProcedure
    .input(z.object({ originSocketId: z.string().max(128).optional() }).nullish())
    .mutation(async ({ ctx, input }) => {
      const [[entry], [opponent], user] = await Promise.all([
        quickEntries(ctx.drizzle, ctx.userId),
        oldestQuickOpponent(ctx.drizzle, ctx.userId),
        quickPlayer(ctx.drizzle, ctx.userId),
      ]);
      if (!entry)
        return {
          inQueue: false,
          battleId: user?.status === "BATTLE" ? user.battleId : undefined,
        };
      if (entry.expired) {
        await retryOnDeadlock(() =>
          releaseQuickEntry(ctx.drizzle, ctx.userId, entry.id),
        );
        return { inQueue: false };
      }
      const own = { ...entry, userId: ctx.userId };
      if (!opponent) return { inQueue: true };
      // Both pollers use the same sides so the initiator's rewards do not depend on latency.
      const isFirst =
        own.createdAt.getTime() === opponent.createdAt.getTime()
          ? own.id < opponent.id
          : own.createdAt < opponent.createdAt;
      const [first, second] = isFirst ? [own, opponent] : [opponent, own];
      const quickEntryIds = [first.id, second.id];
      const result = await initiateBattle(
        {
          client: ctx.drizzle,
          cacheUserId: ctx.userId,
          actionUserId: ctx.userId,
          originSocketId: input?.originSocketId,
          userIds: [first.userId],
          targetIds: [second.userId],
          biome: "arena",
          quickEntryIds,
          userStatDistribution: RANKED_PVP_STATS,
          targetStatDistribution: RANKED_PVP_STATS,
        },
        "QUICK_PVP",
      );
      if (!result.success || !result.battleId)
        return { inQueue: true, message: result.message };
      await retryOnDeadlock(() => deleteQuickEntries(ctx.drizzle, quickEntryIds));
      return { ...result, inQueue: false };
    }),
});
