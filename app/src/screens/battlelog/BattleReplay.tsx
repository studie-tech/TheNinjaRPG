"use client";

import {
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Share2,
  SkipBack,
  SkipForward,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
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
  const query = api.combat.getBattleReplay.useInfiniteQuery(
    { battleId },
    {
      getNextPageParam: (page) => page.nextCursor,
      // Reopening playback recovers recordings cached before their final actions.
      staleTime: 0,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  );
  const { fetchNextPage } = query;
  const [index, setIndex] = useState(0);
  const [presentedIndex, setPresentedIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [shareMessage, setShareMessage] = useState("");
  const [seek, setSeek] = useState(0);
  const entries = useMemo(
    () => query.data?.pages.flatMap((page) => page.entries) ?? [],
    [query.data],
  );
  const frames = useMemo(() => rebuildBattleReplay(entries), [entries]);
  const finalRecord = entries.at(-1)?.replay;
  const complete =
    !query.hasNextPage && finalRecord?.kind === "step" && finalRecord.complete;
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
    },
    [position, entries],
  );

  useEffect(() => {
    const match = /^#replay(?:=(\d+))?$/.exec(window.location.hash);
    setIndex(Math.min(Number(match?.[1] ?? 0), 100000));
  }, []);
  useEffect(() => {
    if (query.hasNextPage && !query.isFetchingNextPage && !query.isFetchNextPageError)
      void fetchNextPage();
  }, [
    query.hasNextPage,
    query.isFetchingNextPage,
    query.isFetchNextPageError,
    query.fetchNextPage,
  ]);
  useEffect(() => {
    if (!playing || position >= last || presentedIndex !== position) return;
    const timer = setTimeout(() => setIndex(position + 1), 3000 / speed);
    return () => clearTimeout(timer);
  }, [playing, position, presentedIndex, last, speed]);
  const jump = (next: number) => {
    setPlaying(false);
    setIndex(Math.max(0, Math.min(last, next)));
    // Scrubbing renders a static frame immediately rather than queuing earlier animations.
    setSeek((value) => value + 1);
  };

  /** Load newly saved actions without advancing combat or moving the selected frame. */
  const refresh = async () => {
    jump(visiblePosition);
    await Promise.all([query.refetch(), onRefresh?.()]);
  };
  const refreshButton = (
    <Button
      variant="outline"
      disabled={query.isFetching}
      onClick={() => void refresh()}
    >
      <RefreshCw className="mr-1 h-4 w-4" />
      Refresh
    </Button>
  );

  if (query.isError && !query.data)
    return (
      <div role="alert">
        Could not load the replay. <Button onClick={() => void refresh()}>Retry</Button>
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
      <div className="flex flex-col items-start gap-2 py-4">
        <p className="text-muted-foreground">
          Replay unavailable. This battle has no usable recording, or its action log has
          expired. Battles started before replay recording can still be read in the Log
          tab.
        </p>
        {refreshButton}
      </div>
    );

  return (
    <div className="@container flex flex-col gap-3">
      {query.isRefetchError && (
        <p role="alert" className="text-destructive text-sm">
          Could not refresh the replay. Saved actions are still shown.
        </p>
      )}
      {query.hasNextPage &&
        (query.isFetchNextPageError ? (
          <div role="alert" className="text-destructive text-sm">
            Could not load more saved actions. Saved actions are still shown.{" "}
            <Button disabled={query.isFetching} onClick={() => void fetchNextPage()}>
              Retry
            </Button>
          </div>
        ) : (
          <p role="status" className="text-muted-foreground text-sm">
            Loading more saved actions...
          </p>
        ))}
      {!complete && (
        <p role="status" className="text-muted-foreground text-sm">
          Only saved actions are shown. Refresh to check for more.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          aria-label="Restart replay"
          onClick={() => jump(0)}
          disabled={position === 0}
        >
          <RotateCcw className="h-4 w-4" />
        </Button>
        <Button
          variant="outline"
          aria-label="Previous action"
          onClick={() => jump(position - 1)}
          disabled={position === 0}
        >
          <SkipBack className="h-4 w-4" />
        </Button>
        <Button
          aria-label={playing && position < last ? "Pause replay" : "Play replay"}
          disabled={last === 0}
          onClick={() => {
            if (position === last) jump(0);
            setPresentedIndex(position === last ? 0 : position);
            setPlaying((value) => !value || position === last);
          }}
        >
          {playing && position < last ? (
            <Pause className="h-4 w-4" />
          ) : (
            <Play className="h-4 w-4" />
          )}
        </Button>
        <Button
          variant="outline"
          aria-label="Next action"
          onClick={() => jump(position + 1)}
          disabled={position === last}
        >
          <SkipForward className="h-4 w-4" />
        </Button>
        <label className="flex items-center gap-1 text-sm">
          Speed
          <select
            className="rounded border bg-background p-1"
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
          variant="outline"
          onClick={async () => {
            const url = new URL(window.location.href);
            url.hash = `replay=${position}`;
            window.history.replaceState(null, "", url);
            try {
              await navigator.clipboard.writeText(url.href);
              setShareMessage("Replay link copied.");
            } catch {
              setShareMessage("Copy the replay link from your address bar.");
            }
          }}
        >
          <Share2 className="mr-1 h-4 w-4" />
          Share
        </Button>
        {!complete && refreshButton}
      </div>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span>
          {visiblePosition === 0
            ? "Battle start"
            : `Action ${visiblePosition} / ${last} · Round ${entry?.battleRound}`}
        </span>
        <span role="status">
          {shareMessage ||
            (!query.hasNextPage && visiblePosition === last && last > 0
              ? "End of recording"
              : "")}
        </span>
      </div>
      <input
        aria-label="Replay action"
        type="range"
        min={0}
        max={last}
        value={position}
        onChange={(event) => jump(Number(event.target.value))}
        className="w-full"
      />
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
