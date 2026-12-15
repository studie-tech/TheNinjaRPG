import { after } from "next/server";
import { getServerPusher } from "@/libs/pusher";

/** Publishes a committed match version so seats and spectators refetch their own views. */
export const pushKessenDuelVersion = (matchId: string, version: number) =>
  after(() => getServerPusher().trigger(matchId, "event", { version }));
