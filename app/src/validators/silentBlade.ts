import { z } from "zod";
import {
  SB_CONTRACTS,
  SB_HEAT_LEVELS,
  SB_REGIONS,
  SB_TPS,
  SB_TRAINING,
} from "@/libs/silentBlade/content";
import { SB_MAX_SECONDS } from "@/libs/silentBlade/sim";
import { questChallengeRequestSchema } from "@/validators/questChallenge";

/** Longest run a claim may replay: a contract at its time limit, which ends itself there. */
export const SB_MAX_TICKS = SB_MAX_SECONDS * SB_TPS;
/** Most actions a claim may carry: a walking change on every tick, and its smoke bombs. */
export const SB_MAX_ACTIONS = SB_MAX_TICKS + 20;
/** Longest encoded log a claim may carry. */
export const SB_MAX_LOG_CHARS = 120_000;

/** A daily or elusive contract, whose clears rank on a leaderboard. */
export const sbRankedLevelSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("daily"), day: z.iso.date() }),
  z.object({ kind: z.literal("elusive"), week: z.iso.date() }),
]);

/**
 * A contract to play: one of a region's, a region's heat level, the day's shared contract
 * or the week's elusive contract.
 */
export const sbLevelRefSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("contract"),
    region: z.enum(SB_REGIONS),
    index: z
      .int()
      .min(0)
      .max(SB_CONTRACTS - 1),
  }),
  z.object({
    kind: z.literal("heat"),
    region: z.enum(SB_REGIONS),
    heat: z.int().min(1).max(SB_HEAT_LEVELS),
  }),
  ...sbRankedLevelSchema.options,
]);

/** What the server signs when a run starts; the claim replays exactly this. */
export const silentBladeRunTokenSchema = z.object({
  game: z.literal("silentBlade"),
  v: z.literal(1),
  userId: z.string(),
  nonce: z.string(),
  level: sbLevelRefSchema,
  training: z.partialRecord(z.enum(SB_TRAINING), z.int().min(0)),
  issuedAt: z.int(),
  /** The quest objective this run is a challenge for, and whether it asks for a ghost. */
  challenge: questChallengeRequestSchema.extend({ ghost: z.boolean() }).optional(),
});
export type SilentBladeRunToken = z.infer<typeof silentBladeRunTokenSchema>;
