import { z } from "zod";
import { getMinigameProtectionUpdate } from "@/deltas/minigame";
import { MINIGAME_PROTECTION_SECONDS } from "@/drizzle/constants";
import { MINIGAME_GAMES, type MinigameGame, minigameRunKey } from "@/libs/minigame";
import { leaveMinigameRun, protectMinigameRun } from "@/queries/minigame";
import {
  createTRPCRouter,
  protectedProcedure,
  ratelimitMiddleware,
} from "@/server/api/trpc";
import { publishMinigameProtection } from "@/server/utils/minigame";
import { verifyRunToken } from "@/server/utils/runTokens";
import { chakraStormRunTokenSchema } from "@/validators/chakraStorm";
import { silentBladeRunTokenSchema } from "@/validators/silentBlade";
import { towerDefenseRunTokenSchema } from "@/validators/towerDefense";
import { userDeltaResponseSchema } from "@/validators/userCache";

const input = z.object({
  game: z.enum(MINIGAME_GAMES),
  session: z.string().min(1).max(8000),
  renew: z.boolean().default(false),
  leave: z.boolean().default(false),
});
const tokens: Record<
  Exclude<MinigameGame, "kessen">,
  z.ZodType<{ userId: string; nonce: string }>
> = {
  towerDefense: towerDefenseRunTokenSchema,
  chakraStorm: chakraStormRunTokenSchema,
  silentBlade: silentBladeRunTokenSchema,
};

export const minigameRouter = createTRPCRouter({
  protection: protectedProcedure
    .meta({
      mcp: {
        description:
          "Protect an existing solo minigame run from incoming map PvP and robbery. Pass its signed run token or Kessen NPC match ID. Renew while the page is open; leave ends only that run's protection. Main-game actions end protection and a renewal cannot restart it.",
      },
    })
    .use(ratelimitMiddleware)
    .input(input)
    .output(
      userDeltaResponseSchema.extend({
        protected: z.boolean(),
        expiresAt: z.date().nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const token =
        input.game === "kessen"
          ? null
          : verifyRunToken(input.session, tokens[input.game]);
      const id =
        input.game === "kessen"
          ? input.session.length <= 191
            ? input.session
            : null
          : token?.userId === ctx.userId
            ? token.nonce
            : null;
      if (!id)
        return {
          success: false,
          message: "This game session is no longer available.",
          protected: false,
          expiresAt: null,
        };
      const key = minigameRunKey(input.game, id);
      if (input.leave) {
        const left = await leaveMinigameRun(ctx.drizzle, ctx.userId, input.game, id);
        if (left.rowsAffected) publishMinigameProtection(ctx.userId, key, true);
        return {
          success: true,
          message: "Attack protection ended.",
          ...(left.rowsAffected ? getMinigameProtectionUpdate(null, null) : {}),
          protected: false,
          expiresAt: null,
        };
      }
      const sentAt = Date.now();
      const result = await protectMinigameRun(
        ctx.drizzle,
        ctx.userId,
        input.game,
        id,
        input.renew,
      );
      if (result.rowsAffected) {
        if (!input.renew) publishMinigameProtection(ctx.userId, key, false);
        const expiresAt = new Date(sentAt + MINIGAME_PROTECTION_SECONDS * 1000);
        return {
          ...getMinigameProtectionUpdate(key, expiresAt),
          success: true,
          message: "Protected from map attacks and robbery.",
          protected: true,
          expiresAt,
        };
      }
      const ended = input.renew
        ? await leaveMinigameRun(ctx.drizzle, ctx.userId, input.game, id, true)
        : undefined;
      if (ended?.rowsAffected) publishMinigameProtection(ctx.userId, key, true);
      return {
        ...(ended?.rowsAffected ? getMinigameProtectionUpdate(null, null) : {}),
        success: true,
        message:
          "Minigame protection is unavailable: the run ended, another action ended protection, or combat, recent PvP or war activity prevents it.",
        protected: false,
        expiresAt: null,
      };
    }),
});
