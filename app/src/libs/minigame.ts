import {
  MINIGAME_LAPSE_MINUTES,
  MINIGAME_PVP_DELAY_SECONDS,
  type UserStatus,
} from "@/drizzle/constants";
import { actionStatusMessage } from "@/libs/actionReadiness";

/**
 * Single-player minigames whose open page can hold the `MINIGAME` status. Each names its
 * session: the signed run token for the run games, the match id for Kessen NPC play.
 */
export const MINIGAME_GAMES = [
  "towerDefense",
  "chakraStorm",
  "silentBlade",
  "kessen",
] as const;
export type MinigameGame = (typeof MINIGAME_GAMES)[number];

/** Named eligibility conditions, in the order the first failing one becomes the reason. */
export const MINIGAME_ELIGIBILITY = [
  "notBanned",
  "notInBattle",
  "notInIsolatedPyramid",
  "noActivityReservation",
  "sleepLocation",
  "noWarCamp",
  "noWarMission",
  "notAggressor",
  "attackableRank",
] as const;
export type MinigameEligibility = (typeof MINIGAME_ELIGIBILITY)[number];

/** Why protection is not granted: another status, or the first failing eligibility condition. */
export type MinigameReason =
  | Exclude<UserStatus, "AWAKE" | "MINIGAME">
  | MinigameEligibility;

/** Player-facing explanation of each reason, completing "Not protected here: …". */
export const MINIGAME_REASON_TEXT: Record<MinigameReason, string> = {
  ASLEEP: "you are asleep, which already protects you",
  HOSPITALIZED: "you are in the hospital",
  TRAVEL: "you are traveling",
  BATTLE: "you are in a battle",
  QUEUED: "you are queued for an activity",
  notBanned: "you are banned",
  notInBattle: "you are in a battle",
  notInIsolatedPyramid: "you are inside the Battle Pyramid",
  noActivityReservation: "a dungeon party or caravan escort holds you",
  sleepLocation: "only where you could sleep, or on Wake Island",
  noWarCamp: "a war camp is active in this sector",
  noWarMission: "you are on a war mission",
  notAggressor: "you attacked another player recently",
  attackableRank: "your rank cannot be attacked anyway",
};

/** Answer of `enter` and `seen`: protected, the session ended, or why it is not protected. */
export type MinigameAnswer =
  | { protected: true }
  | { protected: false; ended: true }
  | { protected: false; reason?: MinigameReason };

/** The reason lookup's row: the caller's status, session and each eligibility condition. */
export type MinigameLookup = {
  status: UserStatus;
  session: boolean;
} & Record<MinigameEligibility, boolean>;

const LAPSE_MS = MINIGAME_LAPSE_MINUTES * 60_000;
const DELAY_MS = MINIGAME_PVP_DELAY_SECONDS * 1000;

type MinigamePresence = { status: UserStatus; minigameSeenAt?: Date | null };

/** The player's page reported in within the lapse time (SQL `minigameLive`). */
export const isMinigameLive = (user: MinigamePresence, now: Date) =>
  user.status === "MINIGAME" &&
  !!user.minigameSeenAt &&
  user.minigameSeenAt.getTime() > now.getTime() - LAPSE_MS;

/**
 * The status other players see on map and attack surfaces: `MINIGAME` while the presence is
 * live, `AWAKE` once it lapsed, and the stored status otherwise.
 */
export const publicStatus = (user: MinigamePresence, now: Date): UserStatus =>
  user.status !== "MINIGAME"
    ? user.status
    : isMinigameLive(user, now)
      ? "MINIGAME"
      : "AWAKE";

/**
 * When minigame protection ended, or ends at the latest while the row is still `MINIGAME`
 * (SQL `minigameProtectionEnd`); null when the player never held it.
 */
export const protectionEnd = (user: MinigamePresence): Date | null => {
  if (!user.minigameSeenAt) return null;
  const seen = user.minigameSeenAt.getTime();
  return new Date(user.status === "MINIGAME" ? seen + LAPSE_MS : seen);
};

/**
 * The leave time a leave stores (SQL `minigameLeaveSeenAt`): now for a live presence, the
 * moment it lapsed for a lapsed one; null without a presence.
 */
export const minigameLeftAt = (user: MinigamePresence, now: Date): Date | null =>
  user.minigameSeenAt
    ? new Date(Math.min(now.getTime(), user.minigameSeenAt.getTime() + LAPSE_MS))
    : null;

/**
 * Why this player may not start PvP yet: a live minigame presence, or less than the PvP delay
 * since protection ended (a leave or a lapse). `name` words the refusal for another raider.
 * Null when PvP may start.
 */
export const minigamePvpRefusal = (
  user: MinigamePresence,
  now: Date,
  name?: string,
): string | null => {
  if (isMinigameLive(user, now)) return actionStatusMessage("MINIGAME", name);
  const end = protectionEnd(user);
  if (!end) return null;
  const remaining = end.getTime() + DELAY_MS - now.getTime();
  if (remaining <= 0) return null;
  return name
    ? `${name} left a minigame a moment ago.`
    : `You left a minigame a moment ago. You can start a fight in ${Math.ceil(remaining / 1000)} s.`;
};

/**
 * Answer a refused `enter`, or a stamp that touched no row, from the reason lookup: an
 * inactive session ends, another status is its own reason, and otherwise the first failing
 * eligibility condition is. A row still `MINIGAME` on an active session that passes
 * everything is protected (a concurrent `enter` won the race).
 */
export const minigameAnswerFrom = (
  lookup: MinigameLookup | undefined,
): MinigameAnswer => {
  if (!lookup?.session) return { protected: false, ended: true };
  if (!(["AWAKE", "MINIGAME"] as UserStatus[]).includes(lookup.status))
    return {
      protected: false,
      reason: lookup.status as Exclude<UserStatus, "AWAKE" | "MINIGAME">,
    };
  const failing = firstFailingEligibility(lookup);
  if (failing) return { protected: false, reason: failing };
  return lookup.status === "MINIGAME" ? { protected: true } : { protected: false };
};

/** Read a reason lookup row; drivers return its booleans as numbers or strings. */
export const toMinigameLookup = (
  row: ({ status: UserStatus } & Record<string, unknown>) | undefined,
): MinigameLookup | undefined =>
  row &&
  ({
    status: row.status,
    session: Boolean(Number(row.session)),
    ...Object.fromEntries(
      MINIGAME_ELIGIBILITY.map((condition) => [
        condition,
        Boolean(Number(row[condition])),
      ]),
    ),
  } as MinigameLookup);

/** The first eligibility condition the lookup reports as false. */
export const firstFailingEligibility = (
  lookup: Record<MinigameEligibility, boolean>,
): MinigameEligibility | undefined =>
  MINIGAME_ELIGIBILITY.find((condition) => !lookup[condition]);

/** The player-facing message of an `enter` or `seen` answer. */
export const minigameAnswerMessage = (found: MinigameAnswer): string =>
  found.protected
    ? "Protected from attacks."
    : "ended" in found && found.ended
      ? "This game session ended."
      : "reason" in found && found.reason
        ? `Not protected here: ${MINIGAME_REASON_TEXT[found.reason]}.`
        : "Protection paused.";
