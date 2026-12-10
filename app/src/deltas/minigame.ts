/** Clear the confirmed attack-protection metadata when a main-game action takes over. */
export const getMinigameProtectionEndPatch = () => ({
  minigameRunId: null,
  minigameProtectionUntil: null,
});

/** Confirm the protection metadata on the player's existing profile cache. */
export const getMinigameProtectionUpdate = (
  runId: string | null,
  expiresAt: Date | null,
) => ({
  userPatch: { minigameRunId: runId, minigameProtectionUntil: expiresAt },
});
