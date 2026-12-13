import { findUserRoleForSparSpectating } from "@/queries/sparring";
import { serverError } from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { canModerate } from "@/utils/permissions";

/** Shown to a player who opens a spar its fighters did not open to spectators. */
export const PRIVATE_SPAR_MESSAGE = "This spar is private to its fighters";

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
  const viewer = await findUserRoleForSparSpectating(client, viewerId);
  if (!viewer || !canModerate(viewer.role))
    throw serverError("UNAUTHORIZED", PRIVATE_SPAR_MESSAGE);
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
