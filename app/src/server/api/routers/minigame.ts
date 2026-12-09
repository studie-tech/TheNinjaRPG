import { z } from "zod";
import { getMinigameStatusUpdate } from "@/deltas/minigame";
import {
  MINIGAME_LAPSE_MINUTES,
  MINIGAME_PVP_DELAY_SECONDS,
  MINIGAME_STAMP_INTERVAL_MS,
  type UserStatus,
} from "@/drizzle/constants";
import {
  MINIGAME_ELIGIBILITY,
  MINIGAME_GAMES,
  type MinigameAnswer,
  type MinigameGame,
  minigameAnswerFrom,
  minigameAnswerMessage,
  toMinigameLookup,
} from "@/libs/minigame";
import {
  demoteMinigame,
  enterMinigame,
  leaveMinigame,
  type MinigameSession,
  selectMinigameLookup,
  stampMinigame,
} from "@/queries/minigame";
import { selectPlayerStatus } from "@/queries/profile";
import {
  createTRPCRouter,
  protectedProcedure,
  ratelimitMiddleware,
} from "@/server/api/trpc";
import { publishMinigameStatus } from "@/server/utils/minigame";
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

/** How often a page reports in, in minutes, as the MCP descriptions word it. */
const STAMP_MINUTES = MINIGAME_STAMP_INTERVAL_MS / 60_000;

const ENTER_DESCRIPTION = `Protect yourself from PvP while playing a single-player minigame (Tower Defense, Chakra Storm, Silent Blade or a Kessen NPC match). Pass game and session: the token returned by that game's startRun, or the Kessen match id from startMatch or startLesson. Only where you could sleep, or on Wake Island. Call minigame.seen every ${STAMP_MINUTES} minutes or protection lapses after ${MINIGAME_LAPSE_MINUTES}. Attacking or robbing is refused while protected and for ${MINIGAME_PVP_DELAY_SECONDS} seconds after protection ends; any other action that would wake a sleeper, moving included, ends protection. Call minigame.leave to end it yourself`;

const SEEN_DESCRIPTION = `Report that your minigame is still open, every ${STAMP_MINUTES} minutes while protected, with the same game and session as minigame.enter; answers whether you are still protected`;

export const minigameRouter = createTRPCRouter({
  /**
   * Protect the caller from PvP for an active minigame session, where they could also fall
   * asleep or on Wake Island. The page then keeps reporting in with `seen` and ends with
   * `leave` or the game's own claim or match end.
   */
  enter: protectedProcedure
    .meta({
      mcp: {
        description: ENTER_DESCRIPTION,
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
        publishMinigameStatus(ctx.drizzle, ctx.userId, input.originSocketId);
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
        description: SEEN_DESCRIPTION,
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
        publishMinigameStatus(ctx.drizzle, ctx.userId, input.originSocketId);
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
    .input(z.object({ originSocketId: z.string().max(128).optional() }).nullish())
    .output(answerOutput)
    .mutation(async ({ ctx, input }) => {
      const left = await leaveMinigame(ctx.drizzle, ctx.userId);
      if (left.rowsAffected > 0) {
        publishMinigameStatus(ctx.drizzle, ctx.userId, input?.originSocketId);
        return {
          success: true,
          message: "You left the minigame.",
          protected: false,
          ...getMinigameStatusUpdate("AWAKE"),
        };
      }
      // Nothing to end: the status the page shows is stale, so the answer corrects it.
      const [current] = await selectPlayerStatus(ctx.drizzle, ctx.userId);
      return { ...answer({ protected: false }, current?.status), message: "" };
    }),
});

/** Run tokens signed for each run game; Kessen names its match directly. */
const RUN_TOKEN_SCHEMAS: Record<
  Exclude<MinigameGame, "kessen">,
  z.ZodType<{ userId: string; nonce: string }>
> = {
  towerDefense: towerDefenseRunTokenSchema,
  chakraStorm: chakraStormRunTokenSchema,
  silentBlade: silentBladeRunTokenSchema,
};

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
  message: minigameAnswerMessage(found),
  ...found,
  ...getMinigameStatusUpdate(status),
});
