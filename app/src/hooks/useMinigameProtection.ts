"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import {
  MINIGAME_PROTECTION_SECONDS,
  MINIGAME_RENEW_INTERVAL_MS,
  RANKS_RESTRICTED_FROM_PVP,
} from "@/drizzle/constants";
import type { MinigameGame } from "@/libs/minigame";
import { useUserDataSelector, useUserInfo } from "@/utils/UserContext";

type View = {
  protected: boolean;
  expiresAt: number;
  message: string;
  leaveUnconfirmed?: boolean;
};
const paused: View = {
  protected: false,
  expiresAt: 0,
  message: "Attack protection paused.",
};

/** Hold protection only for the run on this page; renewals cannot restart protection ended by another action. */
export const useMinigameProtection = (game: MinigameGame) => {
  const { pusher, prepareUserUpdate, updateUser } = useUserInfo();
  const { data: user } = useUserDataSelector((profile) => ({
    rank: profile.rank,
    userId: profile.userId,
  }));
  const enabled = !!user && !RANKS_RESTRICTED_FROM_PVP.includes(user.rank);
  const { mutateAsync: request } = api.minigame.protection.useMutation({
    meta: { handlesTransportError: true },
  });
  const [session, setSession] = useState<string | null>(null);
  const [view, setView] = useState<View>(paused);
  const [pending, setPending] = useState(false);
  const current = useRef<string | null>(null);
  const sequence = useRef(0);
  const entering = useRef<Promise<void> | null>(null);
  const owner = useRef<string | null>(null);
  const eventRevision = useRef(0);

  const send = useCallback(
    async (token: string, renew: boolean): Promise<void> => {
      let isRenewal = renew;
      while (true) {
        const id = ++sequence.current;
        const eventsAtSend = eventRevision.current;
        const sentAt = Date.now();
        const revision = prepareUserUpdate();
        if (!isRenewal) {
          owner.current = null;
          setPending(true);
        }
        const answer = await request({ game, session: token, renew: isRenewal }).catch(
          () => null,
        );
        if (current.current !== token || id !== sequence.current) return;
        // Events can precede their acquisition response or arrive out of order across tabs.
        // A guarded renewal confirms ownership without reacquiring protection ended elsewhere.
        if (answer?.protected && eventsAtSend !== eventRevision.current) {
          isRenewal = true;
          continue;
        }
        setPending(false);
        if (answer?.userPatch) {
          owner.current = answer.userPatch.minigameRunId ?? null;
          void updateUser(answer, { revision });
        }
        setView(
          answer
            ? {
                protected:
                  answer.protected &&
                  Date.now() < sentAt + MINIGAME_PROTECTION_SECONDS * 1000,
                expiresAt: answer.protected
                  ? sentAt + MINIGAME_PROTECTION_SECONDS * 1000
                  : 0,
                message: answer.message,
              }
            : {
                ...paused,
                message: "Could not confirm attack protection. Resume to try again.",
              },
        );
        return;
      }
    },
    [game, prepareUserUpdate, request, updateUser],
  );

  const endRequest = useCallback(
    async (token: string) => {
      const revision = prepareUserUpdate();
      const answer = await request({ game, session: token, leave: true }).catch(
        () => null,
      );
      if (answer?.userPatch) void updateUser(answer, { revision });
      return answer;
    },
    [game, prepareUserUpdate, request, updateUser],
  );

  const leave = useCallback(async () => {
    const token = current.current;
    if (!token) return;
    const id = ++sequence.current;
    owner.current = null;
    setView(paused);
    setPending(true);
    // A leave arriving before an enter must not leave the late enter holding protection.
    await entering.current;
    const answer = await endRequest(token);
    if (current.current === token && id === sequence.current) {
      setPending(false);
      if (!answer?.success)
        setView({
          ...paused,
          leaveUnconfirmed: true,
          message:
            "Could not confirm leaving attack protection. Retry leaving to end it.",
        });
    }
  }, [endRequest]);

  const track = useCallback(
    (token: string | null) => {
      const next = enabled ? token : null;
      if (next === current.current) return;
      const previous = current.current;
      const waiting = entering.current;
      current.current = next;
      owner.current = null;
      ++sequence.current;
      setSession(next);
      setView(paused);
      setPending(false);
      if (previous)
        void (async () => {
          await waiting;
          if (current.current === previous) return;
          await endRequest(previous);
        })();
      if (next) entering.current = send(next, false);
    },
    [enabled, endRequest, send],
  );

  useEffect(() => {
    if (!session || !view.protected) return;
    const renew = () => {
      if (document.visibilityState === "visible") void send(session, true);
    };
    const interval = setInterval(renew, MINIGAME_RENEW_INTERVAL_MS);
    document.addEventListener("visibilitychange", renew);
    const expiry = setTimeout(
      () =>
        setView({
          ...paused,
          message: "Attack protection expired. Resume to protect this run.",
        }),
      Math.max(0, view.expiresAt - Date.now()),
    );
    return () => {
      clearInterval(interval);
      clearTimeout(expiry);
      document.removeEventListener("visibilitychange", renew);
    };
  }, [send, session, view.expiresAt, view.protected]);

  useEffect(
    () => () => {
      const token = current.current;
      const waiting = entering.current;
      current.current = null;
      ++sequence.current;
      if (token)
        void (async () => {
          await waiting;
          if (current.current === token) return;
          await endRequest(token);
        })();
    },
    [endRequest],
  );

  useEffect(() => {
    if (!pusher || !user?.userId) return;
    const channel = pusher.subscribe(user.userId);
    const onEvent = (event: { type: string; runId?: string; ended?: boolean }) => {
      if (event.type !== "minigameProtection" || !current.current) return;
      ++eventRevision.current;
      if (!owner.current) return;
      if (
        (event.ended && event.runId === owner.current) ||
        (!event.ended && event.runId !== owner.current)
      ) {
        if (event.ended) setView(paused);
        void send(current.current, true);
      }
    };
    channel.bind("event", onEvent);
    return () => {
      channel.unbind("event", onEvent);
    };
  }, [pusher, send, user?.userId]);

  const resume = () => {
    const token = current.current;
    if (token) entering.current = send(token, false);
  };
  return { ...view, pending, visible: enabled && !!session, track, leave, resume };
};

export type MinigameProtection = ReturnType<typeof useMinigameProtection>;
