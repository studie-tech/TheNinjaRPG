"use client";

import { hashKey, useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import {
  MINIGAME_LAPSE_MINUTES,
  MINIGAME_STAMP_INTERVAL_MS,
  RANKS_RESTRICTED_FROM_PVP,
  type UserRank,
  type UserStatus,
} from "@/drizzle/constants";
import type { MinigameGame, MinigameReason } from "@/libs/minigame";
import { useUserDataSelector } from "@/utils/UserContext";

/** What the protection widget of a game page shows. */
export type MinigameProtectionState = "hidden" | "protected" | "unprotected" | "paused";

/**
 * How a page holds its session: `enter` right after a successful start, `stamp` when it
 * picks up a session that may already be protected (a reload).
 */
export type MinigameTrackMode = "enter" | "stamp";

type Answer = RouterOutputs["minigame"]["seen"];
type View = { state: MinigameProtectionState; reason?: MinigameReason };
type RequestKind = "enter" | "stamp" | "leave";

const LAPSE_MS = MINIGAME_LAPSE_MINUTES * 60_000;

/**
 * The minigame protection of one game page. The page names its session (`track`), and
 * the hook enters protection after a start, reports in when the session is named and then
 * every 2.5 minutes while the page is visible and the profile holds MINIGAME, and maps each
 * answer to one of four states. Requests are ordered by one
 * counter: no stamp is sent while an `enter` or `leave` is pending, and an answer older
 * than the latest `enter`, `leave` or end request is dropped. Claims and match ends call
 * `end` first, which waits for a pending `enter`. Restricted ranks and guests never
 * call the server, and the widget stays hidden for them.
 */
export const useMinigameSession = (game: MinigameGame) => {
  const {
    data: profile,
    pusher,
    prepareUserUpdate,
    updateUser,
  } = useUserDataSelector(selectMinigameUser);
  const enabled = !!profile && !RANKS_RESTRICTED_FROM_PVP.includes(profile.rank);
  const queryClient = useQueryClient();
  // Automatic requests stay quiet on transport errors: the page shows `paused` instead.
  const { mutateAsync: enterQuietly } = api.minigame.enter.useMutation({
    meta: { handlesTransportError: true },
  });
  const { mutateAsync: enterOnRequest } = api.minigame.enter.useMutation();
  const { mutateAsync: reportSeen } = api.minigame.seen.useMutation({
    meta: { handlesTransportError: true },
  });
  const { mutateAsync: leaveNow } = api.minigame.leave.useMutation();
  const socketId = pusher?.connection.socket_id;

  const [view, setView] = useState<View>({ state: "hidden" });
  const [session, setSession] = useState<string | null>(null);
  const [pending, setPending] = useState<RequestKind | null>(null);
  /** When the newest request answered `protected` was sent. */
  const [confirmedAt, setConfirmedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const sessionRef = useRef<string | null>(null);
  const viewRef = useRef<View>(view);
  const endedRef = useRef(false);
  const counter = useRef(0);
  /** The id of the latest enter, leave or end request; older answers are dropped. */
  const barrier = useRef(0);
  const lastSentAt = useRef(0);
  const pendingBarrier = useRef<{ kind: RequestKind; done: Promise<void> } | null>(
    null,
  );

  const show = useCallback((next: View) => {
    viewRef.current = next;
    setView(next);
  }, []);

  /** A status that is not MINIGAME pauses the page; `unprotected` keeps its reason. */
  const pauseUnlessUnprotected = useCallback(() => {
    const current = viewRef.current.state;
    if (current === "hidden" || current === "unprotected") return;
    show({ state: "paused" });
  }, [show]);

  const send = useCallback(
    async (
      kind: RequestKind,
      request: () => Promise<Answer>,
    ): Promise<{ answer?: Answer; dropped: boolean; failed: boolean }> => {
      const id = ++counter.current;
      const sentAt = Date.now();
      lastSentAt.current = sentAt;
      if (kind !== "stamp") barrier.current = id;
      const revision = prepareUserUpdate();
      let answer: Answer | undefined;
      try {
        answer = await request();
      } catch {
        answer = undefined;
      }
      const dropped = endedRef.current || id < barrier.current;
      if (!answer) return { dropped, failed: true };
      // A leave's status always reaches the profile, even after the session ended (an
      // abandoned run); its revision guards against older data.
      if (answer.userPatch && (kind === "leave" || !dropped))
        void updateUser(answer, { revision });
      if (dropped) return { answer, dropped, failed: false };
      // A page that stopped showing protection (a discarded run) keeps it hidden.
      if (viewRef.current.state === "hidden") return { answer, dropped, failed: false };
      if ("ended" in answer && answer.ended) {
        endedRef.current = true;
        show({ state: "hidden" });
      } else if (answer.protected) {
        setConfirmedAt((previous) => Math.max(previous, sentAt));
        show({ state: "protected" });
      } else if (answer.reason) show({ state: "unprotected", reason: answer.reason });
      else if (kind === "leave") show({ state: "paused" });
      else pauseUnlessUnprotected();
      return { answer, dropped, failed: false };
    },
    [pauseUnlessUnprotected, prepareUserUpdate, show, updateUser],
  );

  const stamp = useCallback(async () => {
    const current = sessionRef.current;
    if (!enabled || !current || endedRef.current || pendingBarrier.current) return;
    const result = await send("stamp", () =>
      reportSeen({ game, session: current, originSocketId: socketId }),
    );
    if (result.failed && !result.dropped) pauseUnlessUnprotected();
  }, [enabled, game, pauseUnlessUnprotected, reportSeen, send, socketId]);

  /** Send an enter or leave; transport errors are followed by one stamp. */
  const sendBarrier = useCallback(
    async (kind: "enter" | "leave", request: () => Promise<Answer>) => {
      let finish = () => {};
      const done = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const entry = { kind, done };
      pendingBarrier.current = entry;
      setPending(kind);
      const result = await send(kind, request);
      if (pendingBarrier.current === entry) {
        pendingBarrier.current = null;
        setPending(null);
      }
      finish();
      if (result.failed && !result.dropped) {
        pauseUnlessUnprotected();
        void stamp();
      }
      return result;
    },
    [pauseUnlessUnprotected, send, stamp],
  );

  const enter = useCallback(
    (quiet: boolean) => {
      const current = sessionRef.current;
      if (!enabled || !current || endedRef.current) return Promise.resolve();
      const request = quiet ? enterQuietly : enterOnRequest;
      return sendBarrier("enter", () =>
        request({ game, session: current, originSocketId: socketId }),
      ).then(() => undefined);
    },
    [enabled, enterOnRequest, enterQuietly, game, sendBarrier, socketId],
  );

  /**
   * Name the page's session. `enter` protects it right away (after a start); `stamp` only
   * reports in, so a reload never turns an awake player into MINIGAME. Null clears it.
   */
  const track = useCallback(
    (next: string | null, mode: MinigameTrackMode) => {
      sessionRef.current = next;
      setSession(next);
      endedRef.current = !next;
      if (!next || !enabled) {
        show({ state: "hidden" });
        return;
      }
      show({ state: "paused" });
      if (mode === "enter") void enter(true);
      else void stamp();
    },
    [enabled, enter, show, stamp],
  );

  /** The player's Resume: a user action whose errors show as usual. */
  const resume = useCallback(() => enter(false), [enter]);

  /**
   * End protection on request. `paused` keeps the session (the Leave button); `hidden`
   * ends it (a discarded or abandoned run).
   */
  const leave = useCallback(
    async (next: "paused" | "hidden" = "paused") => {
      if (!enabled) return;
      const waiting = pendingBarrier.current;
      if (waiting?.kind === "enter") {
        // The Leave button waits for the enter; ending the session waits for it to answer.
        if (next === "paused") return;
        await waiting.done;
      }
      // Hiding first stops the reporting; the leave's own answer still patches the profile.
      const leaving = sessionRef.current;
      if (next === "hidden") show({ state: "hidden" });
      await sendBarrier("leave", () => leaveNow({ originSocketId: socketId }));
      // A session tracked while the leave was in flight is not ended by its answer.
      if (next === "hidden" && sessionRef.current === leaving) endedRef.current = true;
    },
    [enabled, leaveNow, sendBarrier, show, socketId],
  );

  /**
   * A claim or match end starts: wait for a pending `enter`, drop every older answer and
   * stop reporting in. The game's own result shows from here on.
   */
  const end = useCallback(async () => {
    const waiting = pendingBarrier.current;
    if (waiting?.kind === "enter") await waiting.done;
    barrier.current = ++counter.current;
    endedRef.current = true;
    show({ state: "hidden" });
  }, [show]);

  /** A Kessen turn or concession starts: older stamp answers no longer count. */
  const beginTurn = useCallback(() => {
    barrier.current = ++counter.current;
  }, []);

  /**
   * A Kessen turn or concession answered: a match that is no longer ACTIVE ends the session,
   * and an AWAKE status while it goes on (a stale turn after the restore) pauses the page.
   */
  const finishTurn = useCallback(
    (outcome: { active: boolean; status?: UserStatus }) => {
      if (!outcome.active) {
        endedRef.current = true;
        show({ state: "hidden" });
      } else if (outcome.status && outcome.status !== "MINIGAME")
        pauseUnlessUnprotected();
    },
    [pauseUnlessUnprotected, show],
  );

  // Only a MINIGAME status has anything to report: a page that is not protected (outside
  // an eligible place, or after a leave) stops stamping until an enter, a Resume or a
  // profile refetch shows MINIGAME again.
  const reportsIn =
    enabled && !!session && view.state !== "hidden" && profile?.status === "MINIGAME";

  // Report in whenever the page becomes visible and every interval while visible.
  useEffect(() => {
    if (!reportsIn) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const schedule = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
      if (document.visibilityState !== "visible") return;
      timer = setInterval(() => void stamp(), MINIGAME_STAMP_INTERVAL_MS);
    };
    const onVisibility = () => {
      schedule();
      if (document.visibilityState === "visible") void stamp();
    };
    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [reportsIn, stamp]);

  // Profile changes: a patch to another status pauses the page; a refetch that started
  // after this page's latest request also pauses it, or stamps at once when it shows a
  // MINIGAME status the page does not.
  useEffect(() => {
    if (!enabled) return;
    const profileHash = hashKey(getQueryKey(api.profile.getUser, undefined, "query"));
    let fetchStartedAt = 0;
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.query.queryHash !== profileHash) return;
      const { action } = event;
      if (action.type === "fetch") {
        fetchStartedAt = Date.now();
        return;
      }
      if (action.type !== "success") return;
      const status = (action.data as { userData?: { status?: UserStatus } } | undefined)
        ?.userData?.status;
      if (!status || viewRef.current.state === "hidden") return;
      if (!action.manual && fetchStartedAt < lastSentAt.current) return;
      if (status !== "MINIGAME") pauseUnlessUnprotected();
      else if (!action.manual && viewRef.current.state !== "protected") void stamp();
    });
  }, [enabled, pauseUnlessUnprotected, queryClient, stamp]);

  // "Protected" holds only while the newest confirmation is younger than the lapse time.
  const lapsesAt = confirmedAt + LAPSE_MS;
  useEffect(() => {
    if (view.state !== "protected") return;
    const wait = Math.max(0, lapsesAt - Date.now());
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [lapsesAt, view.state]);

  const isReconnecting = view.state === "protected" && now >= lapsesAt;
  const state: MinigameProtectionState = isReconnecting ? "paused" : view.state;

  return {
    /** Signed in with a rank that can be attacked: the only players who hold protection. */
    isAvailable: enabled,
    state,
    reason: view.state === "unprotected" ? view.reason : undefined,
    isReconnecting,
    isEntering: pending === "enter",
    isLeaving: pending === "leave",
    /** Resume needs an awake player and no request in flight. */
    canResume: profile?.status === "AWAKE" && pending === null,
    /** Leave waits for a pending `enter`. */
    canLeave: pending !== "enter",
    track,
    resume,
    leave,
    end,
    beginTurn,
    finishTurn,
  };
};

export type MinigameSession = ReturnType<typeof useMinigameSession>;

const selectMinigameUser = (user: { status: UserStatus; rank: UserRank }) => ({
  status: user.status,
  rank: user.rank,
});
