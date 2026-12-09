import type { UserStatus } from "@/drizzle/constants";
import type { UserCachePatch } from "@/validators/userCache";

/**
 * The player's own profile change after a minigame enter, stamp or leave: the status the
 * statement wrote or the reason lookup read, and none when neither is known.
 */
export const getMinigameStatusUpdate = (
  status: UserStatus | undefined,
): { userPatch?: UserCachePatch } => (status ? { userPatch: { status } } : {});

/**
 * Add the `AWAKE` status of a claim or match end that restored the player from a minigame.
 * A status the response already carries, such as a battle a quest challenge started, takes
 * precedence.
 */
export const withMinigameRestorePatch = <T extends { userPatch?: UserCachePatch }>(
  update: T,
  restored: boolean,
): T =>
  restored
    ? { ...update, userPatch: { status: "AWAKE", ...update.userPatch } }
    : update;
