/**
 * Shown to a player who opens a spar its fighters did not open to spectators. The battle
 * log screen matches on it to explain the refusal, and the server and edge Sentry configs
 * ignore it: the refusal is the access rule working, not a defect.
 */
export const PRIVATE_SPAR_MESSAGE = "This spar is private to its fighters";

/** Whether a request failed because the viewer is outside a private spar. */
export const isPrivateSparError = (error: unknown) =>
  error instanceof Error && error.message === PRIVATE_SPAR_MESSAGE;
