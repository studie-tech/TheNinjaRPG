import { getQueryKey } from "@trpc/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import {
  getSilentBladeClaimUpdate,
  getSilentBladeTrainingUpdate,
} from "@/deltas/silentBlade";
import { useMinigameSession } from "@/hooks/useMinigameSession";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import { encodeSbActions } from "@/libs/silentBlade/actionLog";
import {
  SB_TICK_SECONDS,
  type SbModifier,
  type SbRegion,
  type SbTraining,
  sbNoTraining,
} from "@/libs/silentBlade/content";
import { type SbLevelRef, sbLevelKey } from "@/libs/silentBlade/level";
import {
  buySbTraining,
  latestSbProgress,
  readSbProgress,
  SB_EMPTY_PROGRESS,
  type SbProgress,
  type SbRunResult,
  settleSbRun,
  watchSbProgress,
  writeSbProgress,
} from "@/libs/silentBlade/progress";
import {
  applySbAction,
  createSbRun,
  SB_SIM_VERSION,
  type SbAction,
  type SbEvent,
  type SbRunConfig,
  type SbState,
  sbChallengeWon,
  sbEndTick,
  sbHeroHidden,
  sbRunResult,
  sbSeconds,
  sbTargets,
  stepSb,
} from "@/libs/silentBlade/sim";
import { showMutationToast } from "@/libs/toast";
import { useUserInfo } from "@/utils/UserContext";
import type { QuestChallengeRequest } from "@/validators/questChallenge";
import type { SilentBladeRunToken } from "@/validators/silentBlade";

/** The most ticks one frame simulates, so a stalled tab catches up gently. */
const MAX_TICKS_PER_FRAME = 6;
/** How often the HUD snapshot refreshes while nothing else changes it. */
const HUD_INTERVAL_MS = 150;
/** How long a banner stays on screen. */
const ANNOUNCEMENT_MS = 2200;

/** Where the Silent Blade screen stands: between contracts, in a camp, or on its results. */
export type SilentBladePhase = "lobby" | "playing" | "over";

/** A finished contract as the results screen shows it. */
export interface SilentBladeOutcome extends SbRunResult {
  level: SbLevelRef;
  par: number;
  marks: number;
  /** A region this contract opened. */
  unlocked?: SbRegion;
  /**
   * Where the rewards stand: kept on this device for guests, or for a signed-in player
   * being verified, paid, or refused with a message (and whether a retry can help).
   */
  claim: "local" | "pending" | "paid" | "failed";
  message?: string;
  retryable?: boolean;
  dailyReward?: { ryo: number; prestige: number; villageTokens: number };
  /** The elusive bounty a signed-in player's elusive target paid. */
  bounty?: { ryo: number; prestige: number; villageTokens: number };
  /** The quest objective this contract was a challenge for. */
  challenge?: QuestChallengeRequest;
  /** Why a failed contract ended: caught, given up, out of time, at dawn, or seen. */
  cause?: "caught" | "abandoned" | "timeout" | "dawn" | "seen";
}

/** A moment worth a banner across the camp. */
export interface SilentBladeAnnouncement {
  id: number;
  title: string;
  detail?: string;
  tone: "danger" | "reward" | "info";
}

/**
 * A Silent Blade contract in this tab and the progress behind it. Signed-in players' runs
 * are signed by the server when they start and claimed when they end: the server replays
 * the action log and pays marks, records and the daily contract's report, and the Shadow
 * Den spends server-held marks. Guests play the same contracts with progress kept on
 * their device. The run waits on the camp overview until the first step; then the live
 * simulation stays in a ref the renderer reads every frame and the HUD renders an
 * immutable snapshot. Each walking change is recorded as an action at its tick, so the
 * log replays the run exactly.
 */
export const useSilentBladeRun = (userId: string | undefined) => {
  const signedIn = !!userId;
  const session = useRef<{
    state: SbState;
    pending: number;
    log: [number, SbAction][];
    /** The server's signature on this run; null for a guest's. */
    token: string | null;
    /** The direction the player holds, applied at the next tick. */
    move: number;
    /** Whether the contract has begun: the first step starts its clock. */
    started: boolean;
    publishedAt: number;
    /** The quest objective the server signed this run for. */
    challenge: SilentBladeRunToken["challenge"];
  } | null>(null);
  const [phase, setPhase] = useState<SilentBladePhase>("lobby");
  const [runId, setRunId] = useState<string | null>(null);
  const [hud, setHud] = useState<SilentBladeHud | null>(null);
  const [paused, setPausedState] = useState(false);
  const [localProgress, setLocalProgress] = useState<SbProgress>(SB_EMPTY_PROGRESS);
  const [outcome, setOutcome] = useState<SilentBladeOutcome | null>(null);
  const [announcement, setAnnouncement] = useState<SilentBladeAnnouncement | null>(
    null,
  );
  const pausedRef = useRef(false);
  /** Whether a claim is in flight; leaving then would let a new start replace its run. */
  const claiming = useRef(false);
  /** Whether a signed start is in flight; a second would replace the run it signs. */
  const starting = useRef(false);
  const localRef = useRef(localProgress);
  const announcementTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const utils = api.useUtils();
  const { prepareUserUpdate, updateUser, refreshUser, pusher } = useUserInfo();
  // A signed run holds minigame protection from its start until its claim; its token
  // lives only in this page, so a reload loses the run and its protection lapses.
  const minigame = useMinigameSession("silentBlade");
  const { track: trackMinigame, end: endMinigame, leave: leaveMinigame } = minigame;
  /** Signed runs whose claim paid, so leaving their results needs no leave request. */
  const paidTokens = useRef(new Set<string>());
  const progressQuery = api.silentBlade.getProgress.useQuery(undefined, {
    enabled: signedIn,
  });
  const { prepareUpdate, updateCache } = useQueryCacheUpdate<SbProgress>(
    getQueryKey(api.silentBlade.getProgress, undefined, "query"),
  );
  const { mutateAsync: startSigned, isPending: isStarting } =
    api.silentBlade.startRun.useMutation();
  // A claim uploads the log and replays it, so it travels alone.
  const { mutateAsync: claimSigned } = api.silentBlade.claimRun.useMutation({
    meta: { handlesTransportError: true },
    trpc: { context: { skipBatch: true } },
  });
  const { mutateAsync: trainSigned, isPending: isTraining } =
    api.silentBlade.train.useMutation();
  const progress = signedIn ? (progressQuery.data ?? SB_EMPTY_PROGRESS) : localProgress;

  useEffect(() => {
    const load = (stored: SbProgress) => {
      localRef.current = stored;
      setLocalProgress(stored);
    };
    load(readSbProgress());
    const unwatch = watchSbProgress(load);
    return () => {
      unwatch();
      if (announcementTimer.current) clearTimeout(announcementTimer.current);
    };
  }, []);

  const saveLocal = useCallback((next: SbProgress) => {
    localRef.current = next;
    setLocalProgress(next);
    writeSbProgress(next);
  }, []);

  const announce = useCallback((next: Omit<SilentBladeAnnouncement, "id">) => {
    if (announcementTimer.current) clearTimeout(announcementTimer.current);
    setAnnouncement({ ...next, id: performance.now() });
    announcementTimer.current = setTimeout(
      () => setAnnouncement(null),
      ANNOUNCEMENT_MS,
    );
  }, []);

  const publish = useCallback((now = performance.now()) => {
    const current = session.current;
    if (!current) return;
    current.publishedAt = now;
    setHud(snapshotRun(current.state, current.started, current.challenge));
  }, []);

  /** Ask the server to verify and pay a finished signed run; safe to call again. */
  const claim = useCallback(async () => {
    const current = session.current;
    if (!current?.token || !current.state.over) return;
    const { state } = current;
    setOutcome((previous) =>
      previous ? { ...previous, claim: "pending", message: undefined } : previous,
    );
    await endMinigame();
    const snapshot = prepareUpdate();
    const revision = prepareUserUpdate();
    claiming.current = true;
    const result = await claimSigned({
      token: current.token,
      actions: encodeSbActions(current.log),
      endTick: state.tick,
      simVersion: SB_SIM_VERSION,
      originSocketId: pusher?.connection.socket_id,
    }).catch(() => null);
    claiming.current = false;
    if (!result) {
      setOutcome((previous) =>
        previous
          ? {
              ...previous,
              claim: "failed",
              retryable: true,
              message:
                "We could not reach the server to verify this contract. Keep this tab open and try again.",
            }
          : previous,
      );
      return;
    }
    if (result.success) {
      if (!current.challenge)
        void updateCache(
          getSilentBladeClaimUpdate({
            marksEarned: result.marksEarned ?? 0,
            key: sbLevelKey(state.config.level),
            record: result.record ?? null,
            tookElusiveTarget: state.config.level.kind === "elusive" && state.won,
          }),
          snapshot,
        );
      void updateUser(result, { revision });
    } else if (result.alreadyClaimed) {
      // An earlier attempt paid out, but its response never arrived.
      void utils.silentBlade.getProgress.invalidate();
      void refreshUser();
    } else if (result.userPatch) {
      // A refusal can still have ended the run's minigame protection.
      void updateUser(result, { revision });
    }
    if (result.success || result.alreadyClaimed) paidTokens.current.add(current.token);
    setOutcome((previous) =>
      previous
        ? {
            ...previous,
            claim: result.success || result.alreadyClaimed ? "paid" : "failed",
            marks: result.marksEarned ?? 0,
            unlocked: result.unlocked,
            dailyReward: result.dailyReward,
            bounty: result.bounty,
            message: result.message,
            retryable: !result.permanent,
          }
        : previous,
    );
  }, [
    claimSigned,
    endMinigame,
    prepareUpdate,
    prepareUserUpdate,
    pusher,
    refreshUser,
    updateCache,
    updateUser,
    utils,
  ]);

  const finish = useCallback(
    (state: SbState) => {
      const challenge = session.current?.challenge;
      const won = sbChallengeWon(state.won, state.alarms, challenge);
      const result = sbRunResult(state);
      const run = { ...result, won, stars: won ? result.stars : [] };
      setPhase("over");
      const cause = won
        ? undefined
        : state.won
          ? ("seen" as const)
          : state.hero.hearts <= 0
            ? ("caught" as const)
            : state.tick >= sbEndTick(state)
              ? state.level.deadline === null
                ? ("timeout" as const)
                : ("dawn" as const)
              : ("abandoned" as const);
      const base = {
        ...run,
        level: state.config.level,
        par: state.level.par,
        challenge,
        cause,
      };
      if (session.current?.token) {
        setOutcome({ ...base, marks: 0, claim: "pending" });
        void claim();
        return;
      }
      const settled = settleSbRun(latestSbProgress(localRef.current), run);
      saveLocal(settled.progress);
      setOutcome({
        ...base,
        marks: settled.marks,
        unlocked: settled.unlocked,
        claim: "local",
      });
    },
    [claim, saveLocal],
  );

  /** Lessons the first contracts teach once each, the moment they apply. */
  const coached = useRef(new Set<string>());
  /** Banners for the moments the renderer is about to draw. */
  const announceEvents = useCallback(
    (state: SbState, events: SbEvent[]) => {
      const coach = (lesson: string, title: string, detail: string) => {
        if (state.level.difficulty > 1 || coached.current.has(lesson)) return;
        coached.current.add(lesson);
        announce({ title, detail, tone: "info" });
      };
      for (const event of events) {
        if (event.type === "suspect")
          coach("suspect", "They noticed something", "Leave the cone before it fills");
        else if (event.type === "bush")
          coach(
            "bush",
            "A hiding place",
            "Stand still in a bush and nobody can see you",
          );
        if (event.type === "alert")
          announce({
            title: "Spotted!",
            detail: "Break their line of sight",
            tone: "danger",
          });
        else if (event.type === "takedown" && event.target && !state.over) {
          const { left } = sbTargets(state);
          announce({
            title: "Target down",
            detail: `${left} ${left === 1 ? "target" : "targets"} left`,
            tone: "reward",
          });
        } else if (event.type === "body")
          announce({
            title: "A body was found",
            detail: "The camp is searching",
            tone: "danger",
          });
        else if (event.type === "substitute")
          announce({
            title: "Substitution",
            detail: "They lost you in the confusion",
            tone: "reward",
          });
      }
    },
    [announce],
  );

  const act = useCallback(
    (action: SbAction) => {
      const current = session.current;
      if (!current || !applySbAction(current.state, action)) return false;
      current.log.push([current.state.tick, action]);
      if (current.state.over) finish(current.state);
      publish();
      return true;
    },
    [finish, publish],
  );

  /**
   * Start a contract: a signed run for players, or a local one for guests. A quest
   * challenge takes its contract from the objective the server checks.
   */
  const start = useCallback(
    async (requested: SbLevelRef, challengeRequest?: QuestChallengeRequest) => {
      let token: string | null = null;
      let training = localRef.current.training;
      let level = requested;
      let challenge: SilentBladeRunToken["challenge"];
      if (signedIn) {
        if (starting.current) return;
        starting.current = true;
        const revision = prepareUserUpdate();
        const result = await startSigned({
          level: requested,
          challenge: challengeRequest,
        }).catch(() => null);
        starting.current = false;
        if (!result?.success || !result.token || !result.level) {
          if (result) showMutationToast(result);
          return;
        }
        // Starting the elusive contract spends the week's attempt on the profile.
        if (result.userPatch) void updateUser(result, { revision });
        token = result.token;
        training = { ...sbNoTraining(), ...result.training };
        level = result.level;
        challenge = result.challenge;
      } else if (requested.kind === "elusive") {
        // A guest's one attempt a week is kept on their device.
        const latest = latestSbProgress(localRef.current);
        if (latest.elusiveWeek === requested.week) {
          showMutationToast({
            success: false,
            message:
              "You already took this week's elusive contract. A new target arrives on Monday.",
          });
          return;
        }
        saveLocal({ ...latest, elusiveWeek: requested.week });
      }
      session.current = {
        state: createSbRun({ level, training: { ...training } }),
        pending: 0,
        log: [],
        token,
        move: -1,
        started: false,
        publishedAt: 0,
        challenge,
      };
      pausedRef.current = false;
      setPausedState(false);
      setOutcome(null);
      setAnnouncement(null);
      setRunId(`${sbLevelKey(level)}:${token ?? Date.now()}`);
      setPhase("playing");
      publish();
      trackMinigame(token, "enter");
    },
    [
      prepareUserUpdate,
      publish,
      saveLocal,
      signedIn,
      startSigned,
      trackMinigame,
      updateUser,
    ],
  );

  /**
   * Leave the camp. A contract still going pauses instead, so the player sees what giving
   * up would cost before choosing to; leaving from the results returns to the lobby.
   */
  const leave = useCallback(() => {
    if (claiming.current) return;
    const current = session.current;
    if (current && !current.state.over) {
      pausedRef.current = true;
      setPausedState(true);
      return;
    }
    // Leaving a signed run unclaimed gives up its protection.
    if (current?.token && !paidTokens.current.has(current.token))
      void leaveMinigame("hidden");
    session.current = null;
    setRunId(null);
    setHud(null);
    setAnnouncement(null);
    setPhase("lobby");
  }, [leaveMinigame]);

  const setPaused = useCallback((value: boolean) => {
    pausedRef.current = value;
    setPausedState(value);
  }, []);

  /** Buy the next Shadow Den level with server-held or device-held marks. */
  const train = useCallback(
    async (id: SbTraining) => {
      if (!signedIn) {
        const next = buySbTraining(latestSbProgress(localRef.current), id);
        if (next) saveLocal(next);
        return !!next;
      }
      const snapshot = prepareUpdate();
      const result = await trainSigned({ id }).catch(() => null);
      if (!result) return false;
      if (
        result.success &&
        result.level !== undefined &&
        result.marksSpent !== undefined
      ) {
        void updateCache(
          getSilentBladeTrainingUpdate(id, {
            level: result.level,
            marksSpent: result.marksSpent,
          }),
          snapshot,
        );
        return true;
      }
      showMutationToast(result);
      return false;
    },
    [prepareUpdate, saveLocal, signedIn, trainSigned, updateCache],
  );

  /** Hold a walking direction (0-15) or -1 to stand; the first step begins the contract. */
  const setMove = useCallback(
    (direction: number) => {
      const current = session.current;
      if (!current) return;
      current.move = direction;
      if (direction >= 0 && !current.started && !pausedRef.current) {
        current.started = true;
        publish();
      }
    },
    [publish],
  );

  /** Throw a smoke bomb; returns whether one was thrown. */
  const smoke = useCallback(() => {
    const current = session.current;
    if (!current?.started) return false;
    return act(["smoke"]);
  }, [act]);

  /** Advance by real elapsed seconds; the renderer calls this every frame. */
  const advance = useCallback(
    (seconds: number) => {
      const current = session.current;
      if (!current || current.state.over || !current.started) return;
      const { state } = current;
      if (pausedRef.current) {
        current.pending = 0;
        return;
      }
      current.pending = Math.min(
        current.pending + seconds,
        MAX_TICKS_PER_FRAME * SB_TICK_SECONDS,
      );
      const seen = state.events.length;
      const hearts = state.hero.hearts;
      while (current.pending >= SB_TICK_SECONDS && !state.over) {
        current.pending -= SB_TICK_SECONDS;
        if (current.move !== state.hero.move) {
          const action: SbAction = ["move", current.move];
          if (applySbAction(state, action)) current.log.push([state.tick, action]);
        }
        stepSb(state);
      }
      if (state.events.length > seen) announceEvents(state, state.events.slice(seen));
      if (state.over) {
        finish(state);
        publish();
        return;
      }
      const now = performance.now();
      if (
        state.events.length > seen ||
        state.hero.hearts !== hearts ||
        now - current.publishedAt > HUD_INTERVAL_MS
      )
        publish(now);
    },
    [announceEvents, finish, publish],
  );

  /** The live run, for the renderer. */
  const getSession = useCallback(() => session.current, []);

  return {
    phase,
    runId,
    hud,
    paused,
    progress,
    isLoadingProgress: signedIn && progressQuery.isPending,
    isStarting,
    isTraining,
    outcome,
    announcement,
    start,
    leave,
    act,
    smoke,
    train,
    retryClaim: claim,
    setMove,
    setPaused,
    advance,
    getSession,
    minigame,
  };
};

/** The run hook's API, passed to the playfield and its overlays. */
export type SilentBladeRun = ReturnType<typeof useSilentBladeRun>;

/** Everything the HUD reads, copied so a render never observes the live run. */
export interface SilentBladeHud {
  config: SbRunConfig;
  challenge: SilentBladeRunToken["challenge"];
  region: SbRegion;
  started: boolean;
  seconds: number;
  par: number;
  /** Seconds the contract may last under the dawn deadline. */
  deadline: number | null;
  modifiers: SbModifier[];
  hearts: number;
  maxHearts: number;
  smokes: number;
  substitutions: number;
  targetsLeft: number;
  targets: number;
  alarms: number;
  hidden: boolean;
  /** Outlaws hunting the infiltrator right now. */
  hunters: number;
}

const snapshotRun = (
  state: SbState,
  started: boolean,
  challenge: SilentBladeRunToken["challenge"],
): SilentBladeHud => {
  const { left, total } = sbTargets(state);
  const { hero } = state;
  return {
    config: state.config,
    challenge,
    region: state.level.region,
    started,
    seconds: sbSeconds(state),
    par: state.level.par,
    deadline: state.level.deadline,
    modifiers: state.level.modifiers,
    hearts: hero.hearts,
    maxHearts: hero.maxHearts,
    smokes: hero.smokes,
    substitutions: hero.substitutions,
    targetsLeft: left,
    targets: total,
    alarms: state.alarms,
    hidden: sbHeroHidden(state),
    hunters: state.guards.filter((guard) => guard.state === "alert").length,
  };
};
