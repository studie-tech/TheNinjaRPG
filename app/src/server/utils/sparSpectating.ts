import { PRIVATE_SPAR_MESSAGE } from "@/libs/sparPrivacy";
import { findUserRoleById } from "@/queries/profile";
import { serverError } from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { canModerate } from "@/utils/permissions";

/**
 * Reject a viewer of a battle that a non-spectatable spar challenge started, unless they
 * fought in it or moderate (reported battle logs are reviewed by staff). `spar` is that
 * battle's accepted challenge (`findSparChallengeForBattle`), read alongside the caller's
 * own query; battles no challenge started, and spars opened to spectators, stay open.
 */
export const assertSparViewable = async (
  client: DrizzleClient,
  viewerId: string,
  spar: SparChallenge | null | undefined,
) => {
  if (!isPrivateSparForViewer(spar, viewerId)) return;
  const viewer = await findUserRoleById(client, viewerId);
  if (!viewer || !canModerate(viewer.role))
    throw serverError("UNAUTHORIZED", PRIVATE_SPAR_MESSAGE);
};

/**
 * The viewer a battle history listing must leave private spars out for: nobody when they
 * list their own history (they fought every battle in it) or moderate, like
 * `assertSparViewable`; otherwise the viewer, so the listing never links a battle log
 * that would refuse them.
 */
export const privateSparsHiddenFrom = async (
  client: DrizzleClient,
  viewerId: string,
  listedUserId: string,
) => {
  if (viewerId === listedUserId) return undefined;
  const viewer = await findUserRoleById(client, viewerId);
  return viewer && canModerate(viewer.role) ? undefined : viewerId;
};

/** Whether a spar challenge keeps its battle from this viewer, before any staff exemption. */
export const isPrivateSparForViewer = (
  spar: SparChallenge | null | undefined,
  viewerId: string,
) =>
  !!spar &&
  !spar.spectatable &&
  spar.senderId !== viewerId &&
  spar.receiverId !== viewerId;

type SparChallenge = {
  senderId: string;
  receiverId: string;
  spectatable: boolean | null;
};
