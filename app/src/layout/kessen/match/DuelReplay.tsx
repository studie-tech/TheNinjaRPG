"use client";

import { Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { KessenCardDisplay } from "@/layout/kessen/kessenArt";
import {
  type KessenDuelRecording,
  kessenDuelReplayFrames,
} from "@/libs/kessen/duelReplay";
import type { KessenPvpMatchPayload } from "@/validators/kessen";
import { KessenMatchView } from "./MatchView";
import type { KessenMatchCatalog } from "./useMatchTable";

/** Read-only transport over committed public boards, independent of the current rules. */
export const KessenDuelReplay = ({
  match,
  recording,
  catalog,
  onClose,
}: {
  match: KessenPvpMatchPayload;
  recording: KessenDuelRecording;
  catalog: KessenMatchCatalog;
  onClose: () => void;
}) => {
  const frames = useMemo(() => kessenDuelReplayFrames(recording), [recording]);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const last = frames.length - 1;
  const atEnd = position === last;
  useEffect(() => {
    if (!playing || atEnd) return;
    const timer = window.setTimeout(() => setPosition((value) => value + 1), 1500);
    return () => window.clearTimeout(timer);
  }, [playing, atEnd, position]);
  const seek = (value: number) => {
    setPlaying(false);
    setPosition(Math.max(0, Math.min(last, value)));
  };
  const restart = () => {
    setPosition(0);
    setPlaying(true);
  };
  const frame = frames[position] ?? recording.start;
  const recordedCatalog = useMemo(() => {
    const entries =
      catalog instanceof Map
        ? [...catalog.values()]
        : Array.isArray(catalog)
          ? catalog
          : Object.values(catalog);
    const cards = new Map<string, KessenCardDisplay>(
      entries.map((card) => [card.id, card]),
    );
    // Keep artwork from the catalog and game values from the recorded match.
    for (const card of Object.values(frame.cards))
      cards.set(card.id, { ...cards.get(card.id), ...card });
    return cards;
  }, [catalog, frame.cards]);
  const payload: KessenPvpMatchPayload = {
    ...match,
    version: position + 1,
    view: frame,
    status: atEnd ? match.status : "ACTIVE",
    result: atEnd ? match.result : null,
    clock: { ...match.clock, deadline: null, acting: [] },
  };
  return (
    <KessenMatchView
      key={match.id}
      payload={payload}
      catalog={recordedCatalog}
      spectating
      onAction={refuse}
      onConcede={() => undefined}
      onClose={onClose}
      onRematch={restart}
      rematchLabel="Replay again"
      autoFocusResult={false}
      playbackControls={
        <nav
          aria-label="Kessen replay controls"
          className="relative z-10 flex shrink-0 flex-wrap items-center gap-2 border-b p-2"
        >
          <Button
            size="icon"
            className="h-[40px] w-[40px]"
            variant="outline"
            aria-label="Restart replay"
            onClick={restart}
          >
            <RotateCcw className="h-4 w-4" aria-hidden />
          </Button>
          <Button
            size="icon"
            className="h-[40px] w-[40px]"
            variant="outline"
            aria-label="Previous decision"
            disabled={position === 0}
            onClick={() => seek(position - 1)}
          >
            <SkipBack className="h-4 w-4" aria-hidden />
          </Button>
          <Button
            size="icon"
            className="h-[40px] w-[40px]"
            aria-label={playing && !atEnd ? "Pause replay" : "Play replay"}
            onClick={() => (atEnd ? restart() : setPlaying((value) => !value))}
          >
            {playing && !atEnd ? (
              <Pause className="h-4 w-4" aria-hidden />
            ) : (
              <Play className="h-4 w-4" aria-hidden />
            )}
          </Button>
          <Button
            size="icon"
            className="h-[40px] w-[40px]"
            variant="outline"
            aria-label="Next decision"
            disabled={atEnd}
            onClick={() => seek(position + 1)}
          >
            <SkipForward className="h-4 w-4" aria-hidden />
          </Button>
          <span className="text-[12px] tabular-nums" aria-live="polite">
            Decision {position} / {last}
          </span>
          <input
            type="range"
            aria-label="Replay position"
            min={0}
            max={last}
            value={position}
            onChange={(event) => seek(Number(event.target.value))}
            className="min-w-24 flex-1"
          />
        </nav>
      }
    />
  );
};

const refuse = async () => ({ ok: false, message: "Replays cannot be played." });
