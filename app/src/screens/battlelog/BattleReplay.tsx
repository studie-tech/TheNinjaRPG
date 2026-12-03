"use client";

import {
  Pause,
  Play,
  Radio,
  RotateCcw,
  Share2,
  SkipBack,
  SkipForward,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useBattleReplay } from "@/hooks/useBattleReplay";
import CombatHistory from "@/layout/CombatHistory";
import { CombatLogDescription, CombatLogEffect } from "@/layout/combatLogText";
import Loader from "@/layout/Loader";
import { VisualizeEffects } from "@/layout/VisualizeEffects";
import { EFFECT_TEXT_COLORS } from "@/libs/combat/constants";
import { rebuildBattleReplay } from "@/libs/combat/replay";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getEffectiveCurPool, getEffectiveMaxPool } from "@/libs/combat/util";

/** Playback consumes saved public actions, including the recorded prefix of an ongoing fight. */
export const BattleReplay = ({
  battleId,
  onRefresh,
}: {
  battleId: string;
  onRefresh?: () => Promise<unknown>;
}) => {
  const { query, entries, complete, sync, isSyncing, syncError, isLiveConnected } =
    useBattleReplay(battleId);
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
  const frames = useMemo(() => rebuildBattleReplay(entries), [entries]);
  const last = Math.max(0, (frames?.length ?? 0) - 1);
  const position = Math.min(index, last);
  const desiredBattle = frames?.[position];
  const visiblePosition = playing ? Math.min(presentedIndex, last) : position;
  const battle = frames?.[visiblePosition];
  const entry = entries[visiblePosition];
  const assetIds = useMemo(
    () => [
      ...new Set(
        (frames ?? [])
          .flatMap((frame) =>
            [...frame.usersEffects, ...frame.groundEffects].flatMap((effect) => [
              effect.appearAnimation,
              effect.disappearAnimation,
              effect.projectileAnimation,
              effect.staticAnimation,
              effect.staticAssetPath,
            ]),
          )
          .filter((id): id is string => !!id),
      ),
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
    const follow = !match && !complete;
    const initial = follow ? last : Math.min(Number(match?.[1] ?? 0), last);
    setIndex(initial);
    setPresentedIndex(initial);
    setSeenLast(last);
    setFollowing(follow);
    setPlaying(follow);
    setSeek((value) => value + 1);
    setInitialized(true);
  }, [initialized, query.isPending, query.hasNextPage, frames, complete, last]);
  useEffect(() => {
    if (
      !initialized ||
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
    hasPresented,
    playing,
    following,
    position,
    presentedIndex,
    last,
    speed,
  ]);
  useEffect(() => {
    if (complete) void onRefresh?.();
  }, [complete, onRefresh]);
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
      <div className="flex flex-col gap-3">
        <p className="text-muted-foreground text-sm">
          This battle has no usable recording, or its recording has expired. Its saved
          action history is shown below.
        </p>
        <CombatHistory battleId={battleId} />
      </div>
    );

  return (
    <div className="@container flex flex-col gap-3">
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
      <section
        aria-label="Playback controls"
        className="bg-background/50 rounded-md border p-3"
      >
        <div className="mb-2 flex min-h-9 flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-medium tabular-nums">
            {visiblePosition === 0
              ? "Battle start"
              : `Action ${visiblePosition} / ${last} · Round ${entry?.battleRound}`}
          </span>
          <div role="status" className="text-muted-foreground flex items-center gap-2">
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
          </div>
        </div>
        <input
          aria-label="Replay action"
          type="range"
          min={0}
          max={last}
          value={position}
          onChange={(event) => jump(Number(event.target.value))}
          className="accent-primary mb-3 block h-6 w-full cursor-pointer"
        />
        {/* At 504px, stepping and playback tools fit beside each other, including the live action button. */}
        <div className="flex flex-col gap-2 @2xl:flex-row @2xl:items-center @2xl:justify-between">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              className="size-11"
              aria-label="Previous action"
              title="Previous action"
              onClick={() => jump(position - 1)}
              disabled={position === 0}
            >
              <SkipBack className="size-5" />
            </Button>
            <Button
              className="h-11 min-w-24 gap-2"
              aria-label={isPlaying ? "Pause replay" : "Play replay"}
              onClick={togglePlayback}
              disabled={complete && last === 0}
            >
              {isPlaying ? <Pause className="size-5" /> : <Play className="size-5" />}
              {isPlaying ? "Pause" : "Play"}
            </Button>
            <Button
              variant="outline"
              className="size-11"
              aria-label="Next action"
              title="Next action"
              onClick={() => jump(position + 1)}
              disabled={position === last}
            >
              <SkipForward className="size-5" />
            </Button>
            {((!complete && !following) || newActions > 0) && (
              <Button
                variant={newActions > 0 ? "default" : "outline"}
                className="ml-auto h-11 min-w-0 gap-1 px-2"
                aria-label={complete ? "Go to latest action" : "Go live"}
                title={
                  newActions > 0
                    ? `${newActions} new actions · ${complete ? "Go to latest action" : "Go live"}`
                    : "Go live"
                }
                onClick={followLive}
              >
                <Radio className="size-4 shrink-0" />
                <span className="truncate">
                  {newActions > 0
                    ? `${newActions} new · ${complete ? "Latest" : "Live"}`
                    : "Go live"}
                </span>
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              className="size-11"
              aria-label="Restart replay"
              title="Restart replay"
              onClick={() => jump(0)}
              disabled={position === 0}
            >
              <RotateCcw className="size-4" />
            </Button>
            <label className="text-muted-foreground flex h-11 items-center gap-2 text-sm">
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
              className="ml-auto h-11 gap-2"
              aria-label="Share replay"
              title="Share selected action"
              onClick={async () => {
                const url = new URL(window.location.href);
                url.hash = `replay=${visiblePosition}`;
                window.history.replaceState(null, "", url);
                try {
                  await navigator.clipboard.writeText(url.href);
                  setShareMessage("Replay link copied.");
                } catch {
                  setShareMessage("Copy the replay link from your address bar.");
                }
              }}
            >
              <Share2 className="size-4" />
              <span>Share</span>
            </Button>
          </div>
        </div>
        {newActions > 0 && (
          <p role="status" className="sr-only">
            {newActions} new {newActions === 1 ? "action" : "actions"} available. Your
            position is unchanged.
          </p>
        )}
        {!complete && !isLiveConnected && (
          <Button
            size="sm"
            variant="link"
            disabled={isSyncing}
            onClick={() => void sync()}
          >
            Check for updates
          </Button>
        )}
        {shareMessage && (
          <p role="status" className="text-muted-foreground mt-2 text-sm">
            {shareMessage}
          </p>
        )}
      </section>
      <ReplayField
        key={battleId}
        seek={seek}
        battle={desiredBattle}
        assetIds={assetIds}
        onPresent={present}
        actorId={entries[position]?.userId}
        animate={playing && position > 0 && position < last + 1}
      />
      {/* At 432px, the classic centre column fits two readable fighter panels. */}
      <div className="grid grid-cols-1 gap-3 @xl:grid-cols-2">
        {battle.usersState.map((user) => {
          const health = Math.max(0, getEffectiveCurPool(user, "Health"));
          const max = getEffectiveMaxPool(user, battle.usersEffects, "Health");
          return (
            <section
              key={user.userId}
              aria-label={`${user.username} status`}
              className="min-w-0 rounded-md border p-3"
            >
              <div className="mb-1 flex flex-wrap justify-between gap-1 font-semibold">
                <span>{user.username}</span>
                <span className="text-sm tabular-nums">
                  {Math.round(health).toLocaleString()} /{" "}
                  {Math.round(max).toLocaleString()} HP
                </span>
              </div>
              <Progress
                aria-label={`${user.username} health`}
                value={max > 0 ? (health / max) * 100 : 0}
                className="mb-3 h-2"
                indicatorClassName="bg-red-600"
              />
              {battle.extraState.preBattleGearModifiers?.[user.userId] && (
                <GearModifiers battle={battle} userId={user.userId} />
              )}
              <VisualizeEffects
                effects={battle.usersEffects.filter(
                  (effect) => effect.targetId === user.userId,
                )}
                userId={user.userId}
                diffuseDamage={user.diffuseDamage}
              />
            </section>
          );
        })}
      </div>
      {entry && (
        <section aria-label="Action log" className="rounded-md border p-3 text-sm">
          <div className="mb-2 font-semibold">
            <CombatLogDescription description={entry.description} />
          </div>
          {entry.appliedEffects.map((effect, effectIndex) => (
            <div
              key={`${entry.id}-${effectIndex}`}
              className={EFFECT_TEXT_COLORS[effect.color]}
            >
              <CombatLogEffect text={effect.txt} />
            </div>
          ))}
        </section>
      )}
      <p className="text-muted-foreground text-xs">
        Effects are shown as recorded in combat. Modifiers describe active effects; they
        do not predict damage. Replays expire with their battle logs.
      </p>
    </div>
  );
};

const ReplayField = dynamic(() => import("@/screens/battlelog/BattleReplayField"), {
  ssr: false,
  loading: () => <Loader explanation="Loading Battlefield" />,
});

/** Show frozen equipment and keystone modifiers beside recorded active effects. */
const GearModifiers = ({
  battle,
  userId,
}: {
  battle: ReturnedBattle;
  userId: string;
}) => {
  const gear = battle.extraState.preBattleGearModifiers?.[userId];
  if (!gear) return null;
  const rows = [
    [
      "Damage Given Buffs",
      gear.incDamageGivenFromGear + gear.incDamageGivenFromKeystone,
    ],
    ["Damage Given Reduction", gear.drGivenFromGear + gear.drGivenFromKeystone],
    ["Damage Taken Reduction", gear.drTakenFromGear + gear.drTakenFromKeystone],
    [
      "Damage Taken Increase",
      gear.incDamageTakenFromGear + gear.incDamageTakenFromKeystone,
    ],
  ] as const;
  return (
    <div className="mb-3 text-xs">
      {rows
        .filter(([, value]) => value !== 0)
        .map(([label, value]) => (
          <div key={label}>
            {label} (gear): {value}%
          </div>
        ))}
    </div>
  );
};
