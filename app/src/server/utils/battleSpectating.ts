import { PRIVATE_COMMANDER_MESSAGE, PRIVATE_SPAR_MESSAGE } from "@/libs/battlePrivacy";
import { findBattleRestriction } from "@/queries/combat";
import { findUserRoleById } from "@/queries/profile";
import { serverError } from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { canModerate } from "@/utils/permissions";

/** Moderators can review reported fights. Everyone else needs the fighter's consent. */
export const battleViewRestriction = async (
  client: DrizzleClient,
  viewerId: string,
  battleId: string,
  privateWarCampUserId?: string,
) => {
  const restriction = privateWarCampUserId
    ? privateWarCampUserId === viewerId
      ? undefined
      : { kind: "commander" }
    : (await findBattleRestriction(client, battleId, viewerId))[0];
  if (!restriction) return;
  const viewer = await findUserRoleById(client, viewerId);
  if (!viewer || !canModerate(viewer.role))
    return restriction.kind === "spar"
      ? PRIVATE_SPAR_MESSAGE
      : PRIVATE_COMMANDER_MESSAGE;
};

/** Query callers show a private battle notice instead of rendering a replay. */
export const assertBattleViewable = async (
  ...args: Parameters<typeof battleViewRestriction>
) => {
  const reason = await battleViewRestriction(...args);
  if (reason) throw serverError("UNAUTHORIZED", reason);
};

/** Self and moderator history includes all fights. Other listings apply the viewer's access before pagination. */
export const privateBattlesHiddenFrom = async (
  client: DrizzleClient,
  viewerId: string,
  listedUserId: string,
) => {
  if (viewerId === listedUserId) return undefined;
  const viewer = await findUserRoleById(client, viewerId);
  return viewer && canModerate(viewer.role) ? undefined : viewerId;
};
