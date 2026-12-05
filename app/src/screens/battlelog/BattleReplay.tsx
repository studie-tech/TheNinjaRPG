"use client";

import {
  Ellipsis,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Share2,
  SkipBack,
  SkipForward,
} from "lucide-react";
import dynamic from "next/dynamic";
import { type CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  ID_SFX_MOVE,
  ID_SFX_TRANSFORMATION_BURST,
  ID_SFX_TRANSFORMATION_SURGE,
} from "@/drizzle/constants";
import { useBattleReplay } from "@/hooks/useBattleReplay";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import type { GameSettingsUser } from "@/layout/GameSettings";
import Loader from "@/layout/Loader";
import { rebuildBattleReplay } from "@/libs/combat/replay";
import { replayTimelineEntries } from "@/libs/combat/replayView";
import { hexGridHeightRatio } from "@/libs/hexgrid";
import { combatEffectAssetIds } from "@/libs/rendering/combatEffectAssets";
import { cn } from "@/libs/shadui";
import { ReplayDetails, ReplaySideDetails } from "@/screens/battlelog/ReplayDetails";
import type { ReplayFighterOutcomes } from "@/screens/battlelog/ReplayFighters";
import {
  ReplayNotifications,
  ReplayTimeline,
} from "@/screens/battlelog/ReplayTimeline";

/** Playback consumes saved public actions, including the recorded prefix of an ongoing fight. */
export const BattleReplay = ({
  battleId,
  isActive = true,
}: {
  battleId: string;
  isActive?: boolean;
}) => {
  const replay = useBattleReplay(battleId);
  return <BattleReplayPlayer battleId={battleId} isActive={isActive} replay={replay} />;
};

/** Present public recording frames with synchronized fighter and effect panels. */
export const BattleReplayPlayer = ({
  battleId,
  isActive = true,
  replay,
  isFullscreen = false,
  onOpenLog,
  outcomes,
  userData,
}: {
  battleId: string;
  isActive?: boolean;
  replay: ReturnType<typeof useBattleReplay>;
  isFullscreen?: boolean;
  onOpenLog?: () => void;
  outcomes?: ReplayFighterOutcomes;
  userData?: GameSettingsUser | null;
}) => {
  const {
    query,
    entries: recordedEntries,
    complete,
    sync,
    isSyncing,
    isLiveConnected,
  } = replay;
  // At least 1600px and a landscape aspect leave readable rails around the height-fitted map.
  const wideScreen = useMediaQuery("(min-width: 1600px) and (min-aspect-ratio: 3/2)");
  const hasSidePanels = isFullscreen && wideScreen;
  const { fetchNextPage } = query;
  const [index, setIndex] = useState(0);
  const [presentedIndex, setPresentedIndex] = useState(0);
  const [hasPresented, setHasPresented] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [following, setFollowing] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [seenLast, setSeenLast] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [shareMessage, setShareMessage] = useState("");
  const [seek, setSeek] = useState(0);
  const entries = useMemo(
    () => replayTimelineEntries(recordedEntries),
    [recordedEntries],
  );
  const frames = useMemo(
    () => rebuildBattleReplay(recordedEntries)?.slice(0, entries.length) ?? null,
    [recordedEntries, entries.length],
  );
  const last = Math.max(0, (frames?.length ?? 0) - 1);
  const position = Math.min(index, last);
  const desiredBattle = frames?.[position];
  const visiblePosition = playing ? Math.min(presentedIndex, last) : position;
  const battle = frames?.[visiblePosition];
  const entry = entries[visiblePosition];
  const assetIds = useMemo(
    () => [
      ...new Set([
        ID_SFX_MOVE,
        ID_SFX_TRANSFORMATION_BURST,
        ID_SFX_TRANSFORMATION_SURGE,
        ...combatEffectAssetIds(
          (frames ?? []).flatMap((frame) => [
            ...frame.usersEffects,
            ...frame.groundEffects,
          ]),
        ),
        ...(frames ?? [])
          .flatMap((frame) => [
            ...(frame.extraState.sfxAssets ?? []),
            ...[...frame.usersEffects, ...frame.groundEffects].flatMap((effect) => [
              effect.appearSfx,
              effect.disappearSfx,
            ]),
          ])
          .filter((id): id is string => !!id),
      ]),
    ],
    [frames],
  );
  const present = useCallback(
    (logVersion?: number) => {
      const shown =
        logVersion === undefined
          ? position
          : entries.reduce(
              (lastIndex, row, rowIndex) =>
                row.battleVersion <= logVersion ? rowIndex : lastIndex,
              0,
            );
      setPresentedIndex(Math.max(0, shown));
      setHasPresented(true);
    },
    [position, entries],
  );

  // Ordinary live visits start at the edge; shared action links and finished fights stay paused.
  useEffect(() => {
    if (initialized || query.isPending || query.hasNextPage || !frames?.length) return;
    const match = /^#replay(?:=(\d+))?$/.exec(window.location.hash);
    const follow = isActive && !match && !complete;
    const initial = follow ? last : Math.min(Number(match?.[1] ?? 0), last);
    setIndex(initial);
    setPresentedIndex(initial);
    setSeenLast(last);
    setFollowing(follow);
    setPlaying(follow);
    setSeek((value) => value + 1);
    setInitialized(true);
  }, [
    initialized,
    query.isPending,
    query.hasNextPage,
    frames,
    complete,
    last,
    isActive,
  ]);
  useEffect(() => {
    if (isActive || !playing) return;
    // Reading the full log pauses at the presented action and retains the replay position.
    setIndex(visiblePosition);
    setPlaying(false);
    setFollowing(false);
    setSeek((value) => value + 1);
  }, [isActive, playing, visiblePosition]);
  useEffect(() => {
    if (
      !initialized ||
      !isActive ||
      !hasPresented ||
      !playing ||
      position >= last ||
      presentedIndex !== position
    )
      return;
    // Live actions begin as soon as the preceding frame is presented; recorded playback uses the chosen pace.
    const timer = setTimeout(
      () => setIndex(position + 1),
      following ? 0 : 3000 / speed,
    );
    return () => clearTimeout(timer);
  }, [
    initialized,
    isActive,
    hasPresented,
    playing,
    following,
    position,
    presentedIndex,
    last,
    speed,
  ]);
  useEffect(() => {
    if (
      initialized &&
      playing &&
      !complete &&
      position === last &&
      presentedIndex === position
    ) {
      setFollowing(true);
      setSeenLast(last);
    }
  }, [initialized, playing, complete, position, presentedIndex, last]);
  const jump = (next: number) => {
    setInitialized(true);
    setPlaying(false);
    setFollowing(false);
    if (following || !initialized) setSeenLast(last);
    setIndex(Math.max(0, Math.min(last, next)));
    // Scrubbing renders a static frame immediately rather than queuing earlier animations.
    setSeek((value) => value + 1);
  };

  const followLive = () => {
    jump(last);
    setPresentedIndex(last);
    setSeenLast(last);
    setFollowing(!complete);
    setPlaying(!complete);
    void sync();
  };
  const togglePlayback = () => {
    setInitialized(true);
    if (!initialized) setSeenLast(last);
    if (playing && (!complete || visiblePosition < last)) {
      jump(visiblePosition);
    } else {
      const atLiveEdge = !complete && position === last;
      if (complete && position === last) jump(0);
      setPresentedIndex(complete && position === last ? 0 : position);
      setFollowing(atLiveEdge);
      setPlaying(true);
    }
  };
  const newActions = following ? 0 : Math.max(0, last - seenLast);
  const isCatchUpVisible = (!complete && !following) || newActions > 0;
  const isPlaying = playing && (!complete || visiblePosition < last);

  if (query.isError && !query.data)
    return (
      <div role="alert">
        Could not load the replay.{" "}
        <Button onClick={() => void query.refetch()}>Retry</Button>
      </div>
    );
  if (query.isPending || (query.hasNextPage && !battle))
    return (
      <div>
        <Loader explanation="Loading Replay" />
        {query.isFetchNextPageError && (
          <Button onClick={() => void fetchNextPage()}>Retry</Button>
        )}
      </div>
    );
  if (!battle || !desiredBattle || !frames)
    return (
      <div
        className={cn(
          "flex flex-col gap-3",
          isFullscreen && "h-full overflow-y-auto overscroll-contain",
        )}
      >
        <p className="text-muted-foreground text-sm">
          This battle has no usable recording, or its recording has expired. Its saved
          action history is available in the Log tab.
        </p>
        {onOpenLog && (
          <Button variant="outline" className="self-start" onClick={onOpenLog}>
            Open battle log
          </Button>
        )}
      </div>
    );

  return (
    <div
      className={cn(
        "@container/replay flex flex-col gap-3",
        isFullscreen && "h-full min-h-0 gap-2 overflow-hidden",
      )}
    >
      <div className="shrink-0 empty:hidden">
        <BattleReplayUpdates replay={replay} />
      </div>
      <div className="shrink-0">
        <ReplayNotifications
          battle={battle}
          entry={entry}
          playing={playing && isActive}
          isFinished={complete && visiblePosition === last}
          previousBattle={frames[visiblePosition - 1]}
          seek={seek}
        />
      </div>
      <div
        className={cn(
          isFullscreen
            ? "@container/stage [container-type:size] min-h-0 flex-1"
            : "contents",
        )}
        style={
          {
            "--replay-field-ratio": hexGridHeightRatio(battle.width, battle.height),
            "--replay-field-aspect":
              1 / hexGridHeightRatio(battle.width, battle.height),
          } as CSSProperties
        }
      >
        {/* Wide landscapes center a height-fitted field between two readable fighter rails. */}
        <div
          className={cn(
            hasSidePanels
              ? "grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,60%)_minmax(0,1fr)] supports-[width:1cqw]:grid-cols-[minmax(0,1fr)_minmax(0,min(60cqw,calc((100cqh_-_7rem)/var(--replay-field-ratio))))_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-3"
              : isFullscreen
                ? "grid h-full min-h-0 grid-rows-[minmax(0,60%)_minmax(0,1fr)] supports-[width:1cqw]:grid-rows-[minmax(0,min(calc(100cqw*var(--replay-field-ratio)_+_7rem),60cqh))_minmax(0,1fr)] not-supports-[width:1cqw]:min-[720px]:landscape:grid-cols-[minmax(0,62%)_minmax(0,1fr)] not-supports-[width:1cqw]:min-[720px]:landscape:grid-rows-[minmax(0,1fr)] gap-2 @min-[60rem]/replay:landscape:grid-cols-[minmax(0,min(62cqw,calc(100cqh/var(--replay-field-ratio))))_minmax(0,1fr)] @min-[60rem]/replay:landscape:grid-rows-[minmax(0,1fr)]"
                : "contents",
          )}
        >
          {hasSidePanels && (
            <ReplaySideDetails
              key="left"
              battle={battle}
              side="left"
              outcomes={outcomes}
              isFinished={complete && visiblePosition === last}
            />
          )}
          <div
            key="battlefield"
            className={cn(
              isFullscreen ? "flex min-h-0 min-w-0 flex-col gap-2" : "contents",
            )}
          >
            <div
              className={cn(
                isFullscreen
                  ? "bg-muted/30 [container-type:size] flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md"
                  : "contents",
              )}
            >
              <div
                // iOS 15.4 fits by height and aspect ratio when container units are unavailable.
                className={cn(
                  isFullscreen
                    ? "flex h-[calc(100%_-_2px)] w-auto max-w-full min-w-0 items-center [aspect-ratio:var(--replay-field-aspect)] supports-[width:1cqw]:h-auto"
                    : "contents",
                )}
                style={
                  isFullscreen
                    ? {
                        width:
                          "min(100cqw, calc((100cqh - 2px) / var(--replay-field-ratio)))",
                      }
                    : undefined
                }
              >
                <ReplayField
                  key={battleId}
                  seek={seek}
                  battle={desiredBattle}
                  resourceBattle={battle}
                  userData={userData}
                  assetIds={assetIds}
                  onPresent={present}
                  actorId={entries[position]?.userId}
                  actionEntry={entries[position]}
                  animate={isActive && playing && position > 0 && position < last + 1}
                />
              </div>
            </div>
            <div className="min-w-0 shrink-0">
              <section
                aria-label="Playback controls"
                className="flex min-w-0 flex-col gap-1"
              >
                <div className="bg-muted/20 flex min-w-0 flex-1 items-stretch overflow-hidden rounded-lg border">
                  <Button
                    variant="ghost"
                    className="bg-muted/30 h-auto min-h-14 w-14 shrink-0 self-stretch rounded-none border-r p-0 focus-visible:z-10 focus-visible:ring-inset"
                    aria-label={isPlaying ? "Pause replay" : "Play replay"}
                    title={isPlaying ? "Pause" : "Play"}
                    onClick={togglePlayback}
                    disabled={complete && last === 0}
                  >
                    {isPlaying ? (
                      <Pause className="size-5" />
                    ) : (
                      <Play className="size-5" />
                    )}
                  </Button>
                  <ReplayTimeline
                    entries={entries}
                    frames={frames}
                    position={visiblePosition}
                    onSelect={jump}
                    isActive={isActive && !isPlaying}
                  />
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="ghost"
                        className="bg-muted/30 data-[state=open]:bg-accent h-auto min-h-14 w-14 shrink-0 self-stretch rounded-none border-l p-0 focus-visible:z-10 focus-visible:ring-inset"
                        aria-label="More playback options"
                        title="Playback options"
                      >
                        <Ellipsis className="size-5" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="end"
                      aria-label="Playback options"
                      className="w-64 p-2"
                    >
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          className="h-11 flex-1 gap-1 px-2"
                          aria-label="Previous action"
                          onClick={() => jump(position - 1)}
                          disabled={position === 0}
                        >
                          <SkipBack className="size-4" />
                          Previous
                        </Button>
                        <Button
                          variant="ghost"
                          className="h-11 flex-1 gap-1 px-2"
                          aria-label="Next action"
                          onClick={() => jump(position + 1)}
                          disabled={position === last}
                        >
                          Next
                          <SkipForward className="size-4" />
                        </Button>
                      </div>
                      <label className="flex h-11 items-center justify-between gap-3 px-2 text-sm">
                        Speed
                        <select
                          aria-label="Playback speed"
                          className="bg-background text-foreground h-11 rounded-md border px-2"
                          value={speed}
                          onChange={(event) => setSpeed(Number(event.target.value))}
                        >
                          {[0.5, 1, 2, 4].map((value) => (
                            <option key={value} value={value}>
                              {value}×
                            </option>
                          ))}
                        </select>
                      </label>
                      <Button
                        variant="ghost"
                        className="h-11 w-full justify-start gap-2 px-2"
                        aria-label="Restart replay"
                        onClick={() => jump(0)}
                        disabled={position === 0}
                      >
                        <RotateCcw className="size-4" />
                        Restart replay
                      </Button>
                      <Button
                        variant="ghost"
                        className="h-11 w-full justify-start gap-2 px-2"
                        aria-label="Share replay"
                        onClick={async () => {
                          const url = new URL(window.location.href);
                          url.hash = `replay=${visiblePosition}`;
                          window.history.replaceState(null, "", url);
                          try {
                            await navigator.clipboard.writeText(url.href);
                            setShareMessage("Replay link copied.");
                          } catch {
                            setShareMessage(
                              "Copy the replay link from your address bar.",
                            );
                          }
                        }}
                      >
                        <Share2 className="size-4" />
                        Copy action link
                      </Button>
                      {shareMessage && (
                        <p
                          role="status"
                          className="text-muted-foreground px-2 pt-2 text-sm"
                        >
                          {shareMessage}
                        </p>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>
                <div className="flex min-h-8 min-w-0 shrink-0 items-center justify-between gap-2 text-sm">
                  <span
                    className="min-w-0 truncate tabular-nums"
                    title={
                      visiblePosition === 0
                        ? "Battle start"
                        : `Action ${visiblePosition} / ${last} · Round ${entry?.battleRound}`
                    }
                  >
                    {visiblePosition === 0
                      ? "Battle start"
                      : `Action ${visiblePosition} / ${last} · Round ${entry?.battleRound}`}
                  </span>

                  <span
                    role="status"
                    className={
                      isCatchUpVisible
                        ? "sr-only"
                        : "text-muted-foreground flex shrink-0 items-center gap-1"
                    }
                  >
                    {query.hasNextPage ? (
                      "Loading actions…"
                    ) : complete ? (
                      visiblePosition === last ? (
                        "Battle finished"
                      ) : (
                        "Recorded battle"
                      )
                    ) : following ? (
                      <>
                        <span className="size-2 rounded-full bg-green-600" />
                        {isLiveConnected
                          ? position === last
                            ? "Live · Waiting for action"
                            : "Live"
                          : "Live updates disconnected"}
                      </>
                    ) : playing ? (
                      "Playing recording"
                    ) : (
                      "Paused from live"
                    )}
                  </span>

                  {isCatchUpVisible && (
                    <Button
                      variant={newActions > 0 ? "default" : "outline"}
                      className="h-8 min-w-0 shrink-0 gap-1 px-2 text-xs"
                      aria-label={complete ? "Go to latest action" : "Go live"}
                      title={
                        newActions > 0
                          ? `${newActions} new actions · ${complete ? "Go to latest action" : "Go live"}`
                          : "Go live"
                      }
                      onClick={followLive}
                    >
                      <Radio className="size-3 shrink-0" />
                      {newActions > 0
                        ? `${newActions} new · ${complete ? "Latest" : "Live"}`
                        : "Go live"}
                    </Button>
                  )}
                </div>
                {newActions > 0 && (
                  <p role="status" className="sr-only">
                    {newActions} new {newActions === 1 ? "action" : "actions"}{" "}
                    available. Your position is unchanged.
                  </p>
                )}
                {!complete && !isLiveConnected && (
                  <Button
                    size="sm"
                    variant="link"
                    className="h-auto self-end p-0"
                    disabled={isSyncing}
                    onClick={() => void sync()}
                  >
                    Check for updates
                  </Button>
                )}
              </section>
            </div>
          </div>
          {hasSidePanels ? (
            <ReplaySideDetails
              key="right"
              battle={battle}
              side="right"
              outcomes={outcomes}
              isFinished={complete && visiblePosition === last}
            />
          ) : (
            <ReplayDetails
              key="details"
              battle={battle}
              outcomes={outcomes}
              isFinished={complete && visiblePosition === last}
              isFullscreen={isFullscreen}
            />
          )}
        </div>
      </div>
    </div>
  );
};

/** Keep loaded actions readable and retry the failed recording read from either view. */
export const BattleReplayUpdates = ({
  replay,
}: {
  replay: ReturnType<typeof useBattleReplay>;
}) => {
  const { query, syncError, sync, isSyncing } = replay;
  const { fetchNextPage } = query;
  return (
    <>
      {(query.isRefetchError || syncError || query.isFetchNextPageError) && (
        <div
          role="alert"
          className="text-destructive flex flex-wrap items-center justify-between gap-2 text-sm"
        >
          <span>Could not load new actions. Saved actions are still available.</span>
          <Button
            size="sm"
            variant="outline"
            disabled={query.isFetching || isSyncing}
            onClick={() =>
              void (query.isFetchNextPageError
                ? fetchNextPage()
                : query.isRefetchError
                  ? query.refetch()
                  : sync())
            }
          >
            Retry
          </Button>
        </div>
      )}
    </>
  );
};

const ReplayField = dynamic(() => import("@/screens/battlelog/BattleReplayField"), {
  ssr: false,
  loading: () => <Loader explanation="Loading Battlefield" />,
});
