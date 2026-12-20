/** A refused replay and its history query share a single, inline privacy notice. */
export const PRIVATE_SPAR_MESSAGE = "This spar is private to its fighters";
export const PRIVATE_COMMANDER_MESSAGE = "This War Commander fight is private";

export const privateBattleReason = (error: unknown) => {
  if (!(error instanceof Error)) return;
  if (error.message === PRIVATE_SPAR_MESSAGE) return "spar";
  if (error.message === PRIVATE_COMMANDER_MESSAGE) return "commander";
};
