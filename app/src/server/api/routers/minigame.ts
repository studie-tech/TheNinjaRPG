import { after } from "next/server";
import { z } from "zod";
import { getMinigameStatusUpdate } from "@/deltas/minigame";
import type { UserStatus } from "@/drizzle/constants";
import {
  MINIGAME_ELIGIBILITY,
  MINIGAME_GAMES,
  type MinigameAnswer,
  type MinigameGame,
  minigameAnswerFrom,
  toMinigameLookup,
} from "@/libs/minigame";
import { getServerPusher, updateUserOnMap } from "@/libs/pusher";
import { isUserCurrentlyStealthed } from "@/libs/stealth";
import {
  demoteMinigame,
  enterMinigame,
  findMinigameBroadcastUser,
  leaveMinigame,
  type MinigameSession,
  selectMinigameLookup,
  stampMinigame,
} from "@/queries/minigame";
import {
  createTRPCRouter,
  protectedProcedure,
  ratelimitMiddleware,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { verifyRunToken } from "@/server/utils/runTokens";
import { chakraStormRunTokenSchema } from "@/validators/chakraStorm";
import { silentBladeRunTokenSchema } from "@/validators/silentBlade";
import { towerDefenseRunTokenSchema } from "@/validators/towerDefense";
import { userDeltaResponseSchema } from "@/validators/userCache";

const sessionInput = z.object({
  game: z.enum(MINIGAME_GAMES),
  /** The signed run token of a run game, or the Kessen match id. */
  session: z.string().min(1).max(8000),
  /** The page's own socket, which learns the change from this response. */
  originSocketId: z.string().max(128).optional(),
});

const answerOutput = userDeltaResponseSchema.extend({
  protected: z.boolean(),
  ended: z.boolean().optional(),
  reason: z
    .enum([
      "ASLEEP",
      "HOSPITALIZED",
      "TRAVEL",
      "BATTLE",
      "QUEUED",
      ...MINIGAME_ELIGIBILITY,
    ])
    .optional(),
});

export const minigameRouter = createTRPCRouter({
  /**
   * Protect the caller from PvP for an active minigame session, where they could also fall
   * asleep or on Wake Island. The page then keeps reporting in with `seen` and ends with
   * `leave` or the game's own claim or match end.
   */
  enter: protectedProcedure
    .meta({
      mcp: {
        description:
          "Protect yourself from PvP while playing a single-player minigame (Tower Defense, Chakra Storm, Silent Blade or a Kessen NPC match). Only where you could sleep, or on Wake Island. You must then call minigame.seen every 2.5 minutes or protection lapses after 8, and you cannot move or start PvP until you call minigame.leave or act; starting PvP stays refused for 60 seconds after protection ends",
      },
    })
    .use(ratelimitMiddleware)
    .input(sessionInput)
    .output(answerOutput)
    .mutation(async ({ ctx, input }) => {
      const session = resolveSession(ctx.userId, input);
      if (!session) return answer({ protected: false, ended: true });
      const entered = await enterMinigame(ctx.drizzle, ctx.userId, session);
      if (entered.rowsAffected > 0) {
        publishStatus(ctx.drizzle, ctx.userId, "MINIGAME", input.originSocketId);
        return answer({ protected: true }, "MINIGAME");
      }
      const lookup = toMinigameLookup(
        (await selectMinigameLookup(ctx.drizzle, ctx.userId, session))[0],
      );
      return answer(minigameAnswerFrom(lookup), lookup?.status);
    }),

  /**
   * Report that the minigame page is still open. Confirms protection while the session is
   * active and eligible; ends it when the presence lapsed or is no longer eligible. A stamp
   * never revives a lapsed presence and never protects an awake player.
   */
  seen: protectedProcedure
    .meta({
      mcp: {
        description:
          "Report that your minigame is still open, every 2.5 minutes while protected; answers whether you are still protected",
      },
    })
    .use(ratelimitMiddleware)
    .input(sessionInput)
    .output(answerOutput)
    .mutation(async ({ ctx, input }) => {
      const session = resolveSession(ctx.userId, input);
      if (!session) return answer({ protected: false, ended: true });
      const stamped = await stampMinigame(ctx.drizzle, ctx.userId, session);
      if (stamped.rowsAffected > 0) return answer({ protected: true }, "MINIGAME");
      const demoted = await demoteMinigame(ctx.drizzle, ctx.userId, session);
      const lookup = toMinigameLookup(
        (await selectMinigameLookup(ctx.drizzle, ctx.userId, session))[0],
      );
      if (demoted.rowsAffected > 0) {
        publishStatus(ctx.drizzle, ctx.userId, "AWAKE", input.originSocketId);
        // The lookup never reads `live`; with every condition met, the presence lapsed.
        const found = minigameAnswerFrom(lookup && { ...lookup, status: "AWAKE" });
        return answer(
          "reason" in found && found.reason ? found : { protected: false },
          "AWAKE",
        );
      }
      return answer(minigameAnswerFrom(lookup), lookup?.status);
    }),

  /** End the caller's minigame protection now. */
  leave: protectedProcedure
    .meta({ mcp: { description: "End your minigame protection" } })
    .use(ratelimitMiddleware)
    .input(z.object({ originSocketId: z.string().max(128).optional() }).optional())
    .output(answerOutput)
    .mutation(async ({ ctx, input }) => {
      const left = await leaveMinigame(ctx.drizzle, ctx.userId);
      if (left.rowsAffected > 0)
        publishStatus(ctx.drizzle, ctx.userId, "AWAKE", input?.originSocketId);
      return {
        ...answer({ protected: false }),
        message: left.rowsAffected > 0 ? "You left the minigame." : "",
        ...(left.rowsAffected > 0 ? getMinigameStatusUpdate("AWAKE") : {}),
      };
    }),
});

/** Run tokens signed for each run game; Kessen names its match directly. */
const RUN_TOKEN_SCHEMAS = {
  towerDefense: towerDefenseRunTokenSchema,
  chakraStorm: chakraStormRunTokenSchema,
  silentBlade: silentBladeRunTokenSchema,
} satisfies Record<Exclude<MinigameGame, "kessen">, unknown>;

/**
 * The session a page names: the nonce of the caller's own signed run, or a Kessen match id
 * the statements check against the caller. Null for a token that is invalid or another
 * player's.
 */
const resolveSession = (
  userId: string,
  input: { game: MinigameGame; session: string },
): MinigameSession | null => {
  if (input.game === "kessen")
    return input.session.length <= 191 ? { game: "kessen", id: input.session } : null;
  const token = verifyRunToken(input.session, RUN_TOKEN_SCHEMAS[input.game]);
  return token && token.userId === userId
    ? { game: input.game, id: token.nonce }
    : null;
};

/** The response for an answer, with the caller's status when it is known. */
const answer = (found: MinigameAnswer, status?: UserStatus) => ({
  success: found.protected,
  message: "",
  ...found,
  ...getMinigameStatusUpdate(status),
});

/**
 * After the response, show the new status on the player's sector (unless stealthed) and tell
 * the player's other tabs to refresh their profile. The event carries no status, so events
 * arriving out of order are harmless.
 */
const publishStatus = (
  client: DrizzleClient,
  userId: string,
  status: UserStatus,
  originSocketId: string | undefined,
) => {
  after(async () => {
    const pusher = getServerPusher();
    const [user] = await findMinigameBroadcastUser(client, userId);
    await Promise.all([
      pusher.trigger(userId, "event", { type: "minigameStatus", originSocketId }),
      user && !isUserCurrentlyStealthed(user)
        ? updateUserOnMap(pusher, user.sector, { ...user, status })
        : undefined,
    ]);
  });
};
