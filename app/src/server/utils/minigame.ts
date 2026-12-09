import { after } from "next/server";
import type { UserStatus } from "@/drizzle/constants";
import { getServerPusher, updateUserOnMap } from "@/libs/pusher";
import { isUserCurrentlyStealthed } from "@/libs/stealth";
import { findMinigameBroadcastUser } from "@/queries/minigame";
import type { DrizzleClient } from "@/server/db";

/**
 * After the response, show a minigame status change on the player's sector (unless
 * stealthed) and tell the player's other tabs to refresh their profile. The event carries no
 * status, so events arriving out of order are harmless. Called by every write that enters or
 * ends protection: `enter`, a demoting stamp, `leave`, and the claim and match-end restores.
 */
export const publishMinigameStatus = (
  client: DrizzleClient,
  userId: string,
  status: UserStatus,
  originSocketId?: string,
) => {
  after(async () => {
    const pusher = getServerPusher();
    const [user] = await findMinigameBroadcastUser(client, userId);
    await Promise.all([
      pusher.trigger(userId, "event", { type: "minigameStatus", originSocketId }),
      user && !isUserCurrentlyStealthed(user)
        ? updateUserOnMap(pusher, user.sector, { ...user, status })
        : undefined,
    ]);
  });
};
