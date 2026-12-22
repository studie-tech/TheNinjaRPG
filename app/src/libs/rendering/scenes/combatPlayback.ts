import {
  buildPlaybackFrames,
  type CombatPlaybackFrame,
  strikeCue,
} from "@/libs/combat/playback";
import type { LoggedHealth, ReturnedBattle } from "@/libs/combat/types";

/** Longest one action may hold the queue when art or a cue never reports back. */
const FRAME_TIMEOUT_MS = 4000;
/** A landed strike reads before the next action starts. */
const IMPACT_HOLD_MS = 120;
/** Fallback for a cue with progress but no usable clip clock. */
const MAX_WINDUP_MS = 750;
/** A started strike may finish its recovery, but cannot hold a live backlog indefinitely. */
const MAX_ACTION_MS = 9000;
const CUE_GRACE_MS = 250;
/** Allow the projectile artwork to resolve and the flight to complete after launch. */
const FLIGHT_GRACE_MS = 1700;
/** Older actions are skipped past this, so a backlog never trails the live battle. */
const MAX_QUEUED_FRAMES = 8;
/** An action already overtaken by a newer update gives up on art that never reports back sooner. */
const CATCH_UP_TIMEOUT_MS = 1500;

/**
 * Decides which battle the field shows while committed actions replay in order. Rendering
 * lags the live battle, which stays authoritative for input and is always the final state.
 */
export const createCombatPlayback = (
  initial: ReturnedBattle,
  options: {
    /**
     * Called as an action starts; returns how long its announcement leads the windup.
     * The field holds its previous state meanwhile, so the announcement never covers it.
     */
    announce?: (frame: CombatPlaybackFrame, now: number) => number;
  } = {},
) => {
  let latest = initial;
  let presented = initial;
  /**
   * Each update that brings actions starts a new batch. A queued action whose batch is older
   * than the newest one has been overtaken: the player (or the opponent) already acted again.
   */
  let batch = 0;
  let queue: { frame: CombatPlaybackFrame; batch: number }[] = [];
  let skipped: CombatPlaybackFrame | undefined;
  let deferredMs = 0;
  let current:
    | {
        frame: CombatPlaybackFrame;
        batch: number;
        landed: boolean;
        startedAt: number;
        landedAt: number;
        cueAt?: number;
        timing?: ReturnType<typeof strikeWindow>;
        travelling: boolean;
        arrivalAt?: number;
        /** Earliest windup time after the announcement and any pending walk. */
        leadUntil?: number;
      }
    | undefined;
  /** Log rows above this version belong to actions the field has not reached. */
  let logVersion: number | undefined;
  /**
   * Logged health lines of the frames landed since the scene last took them. Any landed
   * frame without lines, or any frame skipped unlanded, leaves the scene its net change.
   */
  let landed = { frames: 0, hits: [] as LoggedHealth[], complete: true };
  const impactActors = new Map<string, string>();
  const record = (frame: CombatPlaybackFrame) => {
    for (const hit of frame.hits ?? []) impactActors.set(hit.userId, frame.actorId);
    landed.frames += 1;
    if (frame.hits) landed.hits.push(...frame.hits);
    else landed.complete = false;
  };

  /** Overtaken actions play their strike without the announcement or the clip's tail. */
  const behind = (frameBatch: number) => frameBatch < batch;
  const start = (
    next: { frame: CombatPlaybackFrame; batch: number },
    now: number,
    moving: boolean,
  ) => {
    const { frame } = next;
    const lead = behind(next.batch)
      ? 0
      : Math.max(0, options.announce?.(frame, now) ?? 0);
    current = {
      frame,
      batch: next.batch,
      landed: !frame.windup && !frame.travel,
      startedAt: now,
      landedAt: now,
      travelling: !frame.windup && !!frame.travel,
      ...((moving || lead > 0) && frame.windup ? { leadUntil: now + lead } : {}),
    };
    logVersion = current.landed ? frame.version : frame.version - 1;
    if (current.leadUntil !== undefined) return;
    presented = frame.windup ?? frame.travel ?? frame.battle;
    if (current.landed) record(frame);
  };
  const land = (now: number) => {
    if (!current) return;
    if (!current.landed) record(current.frame);
    current.landed = true;
    current.landedAt = now;
    presented = current.frame.battle;
    logVersion = current.frame.version;
  };
  const finish = () => {
    if ((current && !current.landed) || queue.length) landed.complete = false;
    current = undefined;
    queue = [];
    skipped = undefined;
    deferredMs = 0;
    presented = latest;
    logVersion = undefined;
  };

  return {
    /** Queue a newer battle; other identities restart, and equal versions refresh in place. */
    receive: (battle: ReturnedBattle, recordedHits?: LoggedHealth[]) => {
      if (battle === latest) return;
      if (battle.id !== latest.id || battle.version < latest.version) {
        latest = battle;
        finish();
        return;
      }
      const frames =
        battle.version > latest.version ? buildPlaybackFrames(latest, battle) : [];
      // Each recorded action supplies one frame. A cue-less change lands immediately.
      if (
        recordedHits?.length &&
        battle.version > latest.version &&
        !battle.playback?.length
      ) {
        const strike = frames[0];
        if (strike) strike.hits = recordedHits;
        else if (!current && !queue.length) {
          landed.frames += 1;
          landed.hits.push(...recordedHits);
        }
      }
      latest = battle;
      if (!frames.length) {
        if (!current && !queue.length) presented = battle;
        return;
      }
      batch += 1;
      // Only the update before this one still plays (quickly); anything older is skipped.
      for (const frame of frames) queue.push({ frame, batch });
      const first = queue.findIndex((entry) => entry.batch >= batch - 1);
      const drop = Math.max(first, queue.length - MAX_QUEUED_FRAMES);
      if (drop > 0) {
        skipped = queue[drop - 1]?.frame;
        queue = queue.slice(drop);
        deferredMs = 0;
        landed.complete = false;
      }
    },
    /** Recover only time lost to the frame cap while a later action is waiting. */
    catchUpMs: (elapsedMs: number, capMs: number) => {
      if (!current || !queue.length) return 0;
      if (elapsedMs > capMs) {
        deferredMs += elapsedMs - capMs;
        return 0;
      }
      // Keep every step within the cap and the scene clock at or below 1.2×.
      const extra = Math.min(deferredMs, elapsedMs * 0.2, capMs - elapsedMs);
      deferredMs -= extra;
      return extra;
    },
    /**
     * Advance on scene time. `cue` is the strike's progress from 0 to 1; 1 when the
     * fighter has no animated strike to wait for.
     */
    tick: (input: {
      now: number;
      /** Skip the replay: reduced motion, hidden pages and static previews. */
      instant: boolean;
      moving: boolean;
      cue: (actorId: string, cueId: string, now: number) => number;
      /** Optional, in the same scene time as now. Captured once when the pose starts. */
      timing?: (actorId: string, cueId: string) => StrikeTiming | undefined;
      /** Show the contact pose on the frame that releases a projectile or lands a blow. */
      contact?: (
        actorId: string,
        cueId: string,
        now: number,
        allowEquipmentFlight: boolean,
      ) => { arrivalAt: number } | undefined;
      /** Release the strike before another attacker can take over on this same frame. */
      finishCue?: (actorId: string, cueId: string) => void;
      /** Flights finish on the renderer clock, after their artwork is ready. */
      projectilesArrived: (now: number) => boolean;
    }) => {
      const { now, moving } = input;
      impactActors.clear();
      if (input.instant) {
        if (current || queue.length) finish();
        return presented;
      }
      // A walk from a separate update can still be in progress when the strike arrives.
      if (current?.leadUntil !== undefined) {
        if (now < current.leadUntil) return presented;
        if (!moving) {
          current.leadUntil = undefined;
          current.startedAt = now;
          current.landedAt = now;
          presented = current.frame.windup ?? current.frame.battle;
          // The renderer can only report cue progress after seeing this windup.
          return presented;
        }
        if (now - current.startedAt < FRAME_TIMEOUT_MS) return presented;
      }
      if (
        current?.frame.cueId &&
        !current.timing &&
        !current.landed &&
        !current.travelling
      ) {
        const { frame, startedAt } = current;
        const timing = input.timing?.(frame.actorId, current.frame.cueId);
        if (timing)
          current.timing = strikeWindow(timing, startedAt, now, !!frame.travel);
      }
      // An overtaken cue can give up on missing art sooner. A measured
      // strike still needs its contact frame and any projectile flight.
      const timeout =
        current && behind(current.batch) && !current.travelling
          ? CATCH_UP_TIMEOUT_MS
          : FRAME_TIMEOUT_MS;
      if (current && now >= (current.timing?.deadline ?? current.startedAt + timeout)) {
        const { actorId, cueId } = current.frame;
        if (cueId) input.finishCue?.(actorId, cueId);
        land(now);
        current = undefined;
      }
      if (current) {
        const { frame } = current;
        const progress = frame.cueId ? input.cue(frame.actorId, frame.cueId, now) : 1;
        if (!current.landed && !moving && current.travelling) {
          if (
            current.arrivalAt === undefined
              ? input.projectilesArrived(now)
              : now >= current.arrivalAt
          )
            land(now);
        } else if (!current.landed && !moving) {
          if (progress > 0) current.cueAt ??= now;
          const overdue = current.timing
            ? now >= current.timing.releaseBy
            : current.cueAt !== undefined && now - current.cueAt >= MAX_WINDUP_MS;
          // Fixed-step clocks can round the exact impact fraction down by a few ulps.
          const reached = current.timing
            ? progress >= current.timing.impact - 1e-9
            : progress >= frame.impact;
          if (reached || overdue) {
            // Artwork supplied by the action takes precedence over a thrown mesh.
            const flight =
              current.timing && frame.cueId && reached
                ? input.contact?.(frame.actorId, frame.cueId, now, !frame.travel)
                : undefined;
            if (frame.travel) {
              current.travelling = true;
              presented = frame.travel;
            } else if (flight) {
              current.travelling = true;
              current.arrivalAt = flight.arrivalAt;
            } else land(now);
          }
        }
        const held = !frame.cueId || now - current.landedAt >= IMPACT_HOLD_MS;
        // Overtaken strikes give up their recovery once the hit has read.
        const finished = progress >= 1 || behind(current.batch);
        if (current.landed && !moving && finished && held) {
          if (frame.cueId) input.finishCue?.(frame.actorId, frame.cueId);
          current = undefined;
        }
      }
      if (!current && skipped) {
        const last = skipped;
        skipped = undefined;
        // A later windup carries every other fighter's last action. Settle
        // their health and positions once, without restarting discarded cues.
        const earlier = new Map(
          presented.usersState.map((u) => [u.userId, u.spriteAction?.id]),
        );
        const changed = last.battle.usersState.filter(
          (u) => strikeCue(u) && u.spriteAction?.id !== earlier.get(u.userId),
        );
        const next = queue[0]?.frame;
        if (changed.some((u) => !next?.cueId || u.userId !== next.actorId)) {
          for (const user of changed)
            if (user.spriteAction) input.finishCue?.(user.userId, user.spriteAction.id);
          record(last);
          presented = last.battle;
          logVersion = last.version;
          landed.complete = false;
          return presented;
        }
      }
      if (!current) {
        const next = queue.shift();
        if (!queue.length) deferredMs = 0;
        if (next) start(next, now, moving);
        else if (presented !== latest || logVersion !== undefined) finish();
      }
      return presented;
    },
    isPlaying: () => !!current || queue.length > 0,
    /** A landed hit retains its attacker even when the next action has started. */
    actorId: (targetId?: string) =>
      (targetId ? impactActors.get(targetId) : undefined) ?? current?.frame.actorId,
    logVersion: () => logVersion,
    presented: () => presented,
    /**
     * Logged health lines landed since the last call, or undefined when the field moved
     * without them (a skip, a refresh, or a source without steps) and must use net change.
     */
    takeHits: () => {
      const { frames, hits, complete } = landed;
      landed = { frames: 0, hits: [], complete: true };
      return frames && complete ? hits : undefined;
    },
  };
};

type StrikeTiming = {
  startedAt: number;
  durationMs: number;
  /** Fraction of the clip at which the hit lands or the projectile leaves the hand. */
  impact: number;
};

const strikeWindow = (
  timing: StrikeTiming,
  windup: number,
  now: number,
  travel: boolean,
) => {
  const { startedAt, durationMs, impact } = timing;
  if (
    !(
      startedAt >= windup &&
      startedAt <= now &&
      startedAt < windup + FRAME_TIMEOUT_MS
    ) ||
    !(durationMs > 0 && durationMs <= MAX_ACTION_MS && impact > 0 && impact < 1)
  )
    return;
  const contact = startedAt + durationMs * impact;
  return {
    impact,
    releaseBy: Math.max(startedAt + MAX_WINDUP_MS, contact + CUE_GRACE_MS),
    deadline: Math.min(
      windup + MAX_ACTION_MS,
      Math.max(
        windup + FRAME_TIMEOUT_MS,
        startedAt + durationMs + CUE_GRACE_MS,
        contact + (travel ? FLIGHT_GRACE_MS : IMPACT_HOLD_MS),
      ),
    ),
  };
};
