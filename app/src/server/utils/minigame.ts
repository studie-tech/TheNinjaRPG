import * as Sentry from "@sentry/nextjs";
import { after } from "next/server";
import type { MinigameGame } from "@/libs/minigame";
import { minigameRunKey } from "@/libs/minigame";
import { getServerPusher } from "@/libs/pusher";
import { protectMinigameRun } from "@/queries/minigame";
import type { DrizzleClient } from "@/server/db";

/** Arm a persisted run before returning its token; a protection failure must not consume a run or an elusive attempt. */
export const startMinigameProtection = async (
  client: DrizzleClient,
  userId: string,
  game: MinigameGame,
  id: string,
) => {
  await protectMinigameRun(client, userId, game, id)
    .then((result) => {
      if (result.rowsAffected)
        publishMinigameProtection(userId, minigameRunKey(game, id), false);
    })
    .catch((error) => {
      Sentry.captureException(error, { tags: { source: "minigame.startProtection" } });
    });
};

/** Notify the account's game pages without refetching its profile or publishing private run IDs to other players. */
export const publishMinigameProtection = (
  userId: string,
  runId: string,
  ended: boolean,
) => {
  after(async () => {
    await getServerPusher()
      .trigger(userId, "event", { type: "minigameProtection", runId, ended })
      .catch((error) => {
        Sentry.captureException(error, { tags: { source: "minigame.publish" } });
      });
  });
};
