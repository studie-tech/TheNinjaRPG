import { buildPlaybackFrames, type CombatPlaybackFrame } from "@/libs/combat/playback";
import type { LoggedHealth, ReturnedBattle } from "@/libs/combat/types";

/** Longest one action may hold the queue when art or a cue never reports back. */
const FRAME_TIMEOUT_MS = 4000;
/** A landed strike reads before the next action starts. */
const IMPACT_HOLD_MS = 120;
/** Long authored clips still land their hit promptly, whatever their own length. */
const MAX_WINDUP_MS = 550;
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
  let current:
    | {
        frame: CombatPlaybackFrame;
        batch: number;
        landed: boolean;
        startedAt: number;
        landedAt: number;
        cueAt?: number;
        travelling: boolean;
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
      const kept = queue.filter((entry) => entry.batch >= batch - 1);
      if (kept.length !== queue.length) landed.complete = false;
      queue = [...kept, ...frames.map((frame) => ({ frame, batch }))];
      if (queue.length > MAX_QUEUED_FRAMES) {
        queue = queue.slice(queue.length - MAX_QUEUED_FRAMES);
        landed.complete = false;
      }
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
      cue: (actorId: string, cueId: string) => number;
      /** Flights finish on the renderer clock, after their artwork is ready. */
      projectilesArrived: (now: number) => boolean;
    }) => {
      const { now, moving } = input;
      impactActors.clear();
      if (input.instant) {
        if (current || queue.length) finish();
        return presented;
      }
      const timeout =
        current && behind(current.batch) ? CATCH_UP_TIMEOUT_MS : FRAME_TIMEOUT_MS;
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
        if (now - current.startedAt < timeout) return presented;
      }
      if (current && now - current.startedAt >= timeout) {
        land(now);
        current = undefined;
      }
      if (current) {
        const { frame } = current;
        const progress = frame.cueId ? input.cue(frame.actorId, frame.cueId) : 1;
        if (!current.landed && !moving && current.travelling) {
          if (input.projectilesArrived(now)) land(now);
        } else if (!current.landed && !moving) {
          if (progress > 0) current.cueAt ??= now;
          const overdue =
            current.cueAt !== undefined && now - current.cueAt >= MAX_WINDUP_MS;
          if (progress >= frame.impact || overdue) {
            if (frame.travel) {
              current.travelling = true;
              presented = frame.travel;
            } else land(now);
          }
        }
        const held = !frame.cueId || now - current.landedAt >= IMPACT_HOLD_MS;
        // Once overtaken, the next action starts after the hit reads, not after the clip ends.
        const finished = progress >= 1 || behind(current.batch);
        if (current.landed && !moving && finished && held) current = undefined;
      }
      if (!current) {
        const next = queue.shift();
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
