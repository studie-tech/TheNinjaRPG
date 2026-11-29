/**
 * Silent Blade claim verification.
 *
 * A claim pays out only what the server itself computes: the signed run token fixes the
 * contract and Shadow Den levels, the contract's key rebuilds its camp, and the
 * deterministic simulation replays the submitted action log to the run's end. A forged
 * log can only describe a run that really plays out that way, and the elapsed-time check
 * stops logs simulated faster than the game is played.
 */

import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { env } from "@/env/server.mjs";
import { SB_TPS, type SbStar, sbNoTraining } from "@/libs/silentBlade/content";
import {
  advanceSbReplay,
  createSbReplay,
  type SbAction,
  sbStars,
} from "@/libs/silentBlade/sim";
import { strictRateLimit } from "@/server/utils/rateLimit";
import type { SilentBladeRunToken } from "@/validators/silentBlade";

export const SILENT_BLADE_CLAIMS_PAUSED_MESSAGE =
  "Silent Blade rewards are temporarily paused.";
export const SILENT_BLADE_REPLAY_LIMIT_MESSAGE =
  "Too many contracts verified recently. Claim this one again in a few minutes.";

/** Tokens older than this can no longer be claimed. */
export const SB_TOKEN_LIFETIME_MS = 2 * 24 * 60 * 60 * 1000;
/** Allowance for clock skew and the request round trip in the elapsed-time check. */
const SB_TIME_SLACK_MS = 10_000;
/**
 * Replays a player may verify per window. Contracts last under a minute or two, so steady
 * play never meets the limit while scripted floods do.
 */
const SB_REPLAYS_PER_WINDOW = 40;
/** Ticks a claim replays between yields to the event loop. */
const SB_REPLAY_SLICE_TICKS = 2_000;

const replayLimiter = new Ratelimit({
  redis: Redis.fromEnv(),
  limiter: Ratelimit.slidingWindow(SB_REPLAYS_PER_WINDOW, "10 m"),
  prefix: "trpc-ratelimit-sb-replay",
});

/** Reserve a claim replay for a player through the shared Redis limiter. */
export const reserveSilentBladeReplay = (userId: string) =>
  strictRateLimit("replay", () => replayLimiter.limit(userId));

/**
 * Claims stay off unless `SILENT_BLADE_CLAIMS_ENABLED` is exactly "true". The switch is
 * checked inside the procedure, so it covers every caller.
 */
export const areSilentBladeClaimsEnabled = (): boolean =>
  env.SILENT_BLADE_CLAIMS_ENABLED === "true";

/** The receipt key for a claim; the nonce is server-generated and signed into the token. */
export const silentBladeClaimKey = (nonce: string): string => `run:${nonce}`;

/**
 * Refuse what the token and claimed length alone rule out: an expired token, or a run
 * longer than the time since it started allows, since the game plays in real time. An
 * expired token stays expired; a run that seems too fast can pass later.
 */
export const checkSilentBladeClaimTiming = (input: {
  token: SilentBladeRunToken;
  endTick: number;
  now: number;
}): { message: string; permanent: boolean } | null => {
  const elapsed = input.now - input.token.issuedAt;
  if (elapsed > SB_TOKEN_LIFETIME_MS)
    return { message: "This contract is too old to claim.", permanent: true };
  if (elapsed < (input.endTick * 1000) / SB_TPS - SB_TIME_SLACK_MS)
    return {
      message: "This contract finished faster than the game can be played.",
      permanent: false,
    };
  return null;
};

export type SilentBladeClaimResult =
  | {
      ok: true;
      won: boolean;
      stars: SbStar[];
      ticks: number;
      takedowns: number;
      alarms: number;
      pouchMarks: number;
      starMarks: number;
    }
  | { ok: false; message: string };

/**
 * Replay a claimed run and decide what it earned. The replay advances in slices and
 * yields between them; slicing never changes the result.
 */
export const verifySilentBladeRun = async (input: {
  token: SilentBladeRunToken;
  actions: readonly [number, SbAction][];
  endTick: number;
  sliceTicks?: number;
}): Promise<SilentBladeClaimResult> => {
  const { token, endTick } = input;
  const replay = createSbReplay(
    {
      level: token.level,
      training: { ...sbNoTraining(), ...token.training },
      challenge: token.challenge ? { ghost: token.challenge.ghost } : undefined,
    },
    input.actions,
  );
  const slice = input.sliceTicks ?? SB_REPLAY_SLICE_TICKS;
  while (!advanceSbReplay(replay, endTick, slice))
    await new Promise<void>((resolve) => setImmediate(resolve));
  const { state } = replay;
  if (replay.invalid)
    return {
      ok: false,
      message: "The contract's action log does not match its replay.",
    };
  // The timing check trusted the claimed end tick; the replay must end exactly there.
  if (!state.over || state.tick !== endTick)
    return { ok: false, message: "This contract has not ended yet." };
  return {
    ok: true,
    won: state.won,
    stars: sbStars(state),
    ticks: state.tick,
    takedowns: state.takedowns,
    alarms: state.alarms,
    pouchMarks: state.marks,
    starMarks: state.level.starMarks,
  };
};
