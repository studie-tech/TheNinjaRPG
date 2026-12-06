import { viewFor } from "@/libs/kessen/engine";
import type { MatchState, MatchView } from "@/libs/kessen/types";

/** Public board snapshots, with only changed top-level fields stored per decision. */
export interface KessenDuelRecording {
  start: MatchView;
  steps: Partial<MatchView>[];
}

/** Start a recording through the same privacy boundary used by live spectators. */
export const startKessenDuelRecording = (engine: MatchState): KessenDuelRecording => ({
  start: viewFor(engine, null),
  steps: [],
});

/** Capture exact public changes in memory for the turn's atomic version-guarded write. */
export const appendKessenDuelRecording = (
  recording: KessenDuelRecording,
  before: MatchState,
  after: MatchState,
): KessenDuelRecording => {
  const previous = viewFor(before, null);
  const next = viewFor(after, null);
  const patch = Object.fromEntries(
    Object.entries(next).filter(
      ([key, value]) =>
        JSON.stringify(previous[key as keyof MatchView]) !== JSON.stringify(value),
    ),
  ) as Partial<MatchView>;
  return { ...recording, steps: [...recording.steps, patch] };
};

/** Reconstruct exact recorded views without running current game rules or revealing cards. */
export const kessenDuelReplayFrames = (recording: KessenDuelRecording): MatchView[] => {
  const frames = [recording.start];
  let current = recording.start;
  for (const patch of recording.steps) {
    current = { ...current, ...patch };
    frames.push(current);
  }
  return frames;
};
