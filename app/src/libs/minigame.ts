/** Solo games whose existing run records can hold attack protection. */
export const MINIGAME_GAMES = [
  "towerDefense",
  "chakraStorm",
  "silentBlade",
  "kessen",
] as const;
export type MinigameGame = (typeof MINIGAME_GAMES)[number];

/** Identify the owner across games as well as across runs of the same game. */
export const minigameRunKey = (game: MinigameGame, id: string) => `${game}:${id}`;

/** Suppress passive awake-only triggers while this profile holds a live run-protection lease. */
export const hasLiveMinigameProtection = (
  user:
    | { minigameRunId?: string | null; minigameProtectionUntil?: Date | null }
    | null
    | undefined,
  now = Date.now(),
) =>
  !!user?.minigameRunId &&
  !!user.minigameProtectionUntil &&
  user.minigameProtectionUntil.getTime() > now;
