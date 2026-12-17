/**
 * The mercy rule of a quest's Duel at the Table (`win_kessen_challenge`): once the
 * player has lost the objective's `mercyLosses` matches in the UTC day, taking one round
 * of a match is enough. The server and the end screen both decide through these.
 */

/** Settings of a quest duel objective that predates them; see `WinKessenChallenge`. */
export const QUEST_DUEL_DEFAULTS = { deckShare: 90, mercyLosses: 3 } as const;

/**
 * A quest duel objective's deck share and mercy rule. Quest content is read as stored,
 * so an objective saved before these settings existed takes `QUEST_DUEL_DEFAULTS`.
 */
export const questDuelSettings = (objective: {
  deckShare?: number;
  mercyLosses?: number;
}) => ({
  deckShare: objective.deckShare ?? QUEST_DUEL_DEFAULTS.deckShare,
  mercyLosses: objective.mercyLosses ?? QUEST_DUEL_DEFAULTS.mercyLosses,
});

/** Whether a match started after `lossesToday` lost matches plays under the mercy rule. */
export const questDuelMercy = (lossesToday: number, mercyLosses: number) =>
  mercyLosses > 0 && lossesToday >= mercyLosses;

/**
 * Whether a finished quest duel completes its objective: a won match, or under the mercy
 * rule a match in which seat 0 took at least one round.
 */
export const questDuelCompletes = (input: {
  winner: number | null;
  rounds: readonly { winner: number | null }[];
  mercy: boolean;
}) =>
  input.winner === 0 ||
  (input.mercy && input.rounds.some((round) => round.winner === 0));
