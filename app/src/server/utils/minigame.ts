import * as Sentry from "@sentry/nextjs";
import { after } from "next/server";
import { getServerPusher, updateUserOnMap } from "@/libs/pusher";
import { isUserCurrentlyStealthed } from "@/libs/stealth";
import { findMinigameBroadcastUser } from "@/queries/minigame";
import type { DrizzleClient } from "@/server/db";

/**
 * After the response, show a minigame status change on the player's sector (unless
 * stealthed) and tell the player's other tabs to refresh their profile. The event carries no
 * status, so events arriving out of order are harmless. The sector sees the row's status as
 * it stands after the write, such as BATTLE when a quest challenge's follow-up fight began. Called by every write that enters or
 * ends protection: `enter`, a demoting stamp, `leave`, and the claim and match-end restores.
 */
export const publishMinigameStatus = (
  client: DrizzleClient,
  userId: string,
  originSocketId?: string,
) => {
  after(async () => {
    try {
      const pusher = getServerPusher();
      const [user] = await findMinigameBroadcastUser(client, userId);
      await Promise.all([
        pusher.trigger(userId, "event", { type: "minigameStatus", originSocketId }),
        user && !isUserCurrentlyStealthed(user)
          ? updateUserOnMap(pusher, user.sector, user)
          : undefined,
      ]);
    } catch (error) {
      // The status change is committed; other tabs and maps catch up on their next read.
      Sentry.captureException(error, { tags: { source: "minigame.publish" } });
    }
  });
};

/**
 * A claim's minigame restore that failed: reported, and answered as no restore so the claim
 * goes on; the presence lapses within the lapse time.
 */
export const reportFailedMinigameRestore = (error: unknown) => {
  Sentry.captureException(error, { tags: { source: "minigame.claimRestore" } });
  return { rowsAffected: 0 };
};
