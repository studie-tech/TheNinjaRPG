"use client";

import { Swords, TriangleAlert, Users } from "lucide-react";
import type React from "react";
import { useEffect, useId, useRef } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  DAILY_PVP_SILVER_CAP,
  IMG_ARENA_MODE_ARENA,
  QUICK_PVP_PARTICIPATION_SILVER,
  QUICK_PVP_REQUIRED_RANK,
  QUICK_PVP_WIN_SILVER,
} from "@/drizzle/constants";
import { useQuickPvpSwitch, useQuickQueueAction } from "@/hooks/useQuickPvp";
import AvatarImage from "@/layout/Avatar";
import { QueueTimer } from "@/layout/Countdown";
import Image from "@/layout/Image";
import Loader from "@/layout/Loader";
import { hasRequiredRank } from "@/libs/rank";
import { cn } from "@/libs/shadui";
import { canManageQuickPvp, getContentRole } from "@/utils/permissions";
import { capitalizeFirstLetter } from "@/utils/string";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

const requiredRank = `${capitalizeFirstLetter(QUICK_PVP_REQUIRED_RANK)} or higher`;

/** Present queue entry/exit, shared Silver progress and the authorized staff availability switch. */
export function QuickPvpMode() {
  const { data: user } = useRequiredUserDataSelector((u) => ({
    username: u.username,
    avatar: u.avatar,
    rank: u.rank,
    role: getContentRole(u),
  }));
  const { data, error, refetch } = api.quickPvp.status.useQuery(undefined, {
    staleTime: 15000,
    refetchInterval: 15000,
  });
  const join = useQuickQueueAction("join");
  const leave = useQuickQueueAction("leave");
  const toggle = useQuickPvpSwitch();
  const isPending = join.isPending || leave.isPending;
  const { data: joinResult, reset: resetJoin } = join;
  const { data: leaveResult, reset: resetLeave } = leave;
  const queuedAt = data?.queuedAt?.getTime();
  const attemptedEntry = useRef<number | undefined>(undefined);

  // A new entry from another device supersedes either refusal, even after the player leaves.
  useEffect(() => {
    if (queuedAt === undefined || queuedAt === attemptedEntry.current) return;
    if (joinResult?.success === false) resetJoin();
    if (leaveResult?.success === false) resetLeave();
  }, [queuedAt, joinResult, leaveResult, resetJoin, resetLeave]);

  const warningId = useId();
  const actionRef = useRef<HTMLButtonElement>(null);
  const hasActed = useRef(false);
  // Joining and leaving swap the button, so hand keyboard focus to the one that replaced it.
  const isActionShown = !error && !!data && !!user;
  useEffect(() => {
    // A failed status read shows no action yet, so wait for the one that comes back.
    if (isPending || !isActionShown || !hasActed.current) return;
    hasActed.current = false;
    if (document.activeElement === document.body)
      actionRef.current?.focus({ preventScroll: true });
  }, [isPending, isActionShown]);
  const retry = () => {
    // The retry button goes away once the status loads.
    hasActed.current = true;
    void refetch();
  };
  if (error)
    return (
      <Button variant="outline" className="min-h-[44px]" onClick={retry}>
        Retry loading Quick PvP
      </Button>
    );
  if (!data || !user) return <Loader explanation="Loading Quick PvP" />;
  const isEligible = hasRequiredRank(user.rank, QUICK_PVP_REQUIRED_RANK);
  const [action, otherAction] = data.inQueue ? [leave, join] : [join, leave];
  // A refused exit usually means the entry is gone, which has already switched the action.
  const result = action.data ?? leave.data;
  const act = () => {
    hasActed.current = true;
    attemptedEntry.current = queuedAt;
    // Only the last attempt's refusal is shown.
    otherAction.reset();
    action.mutate();
  };
  return (
    <section
      aria-label="Quick PvP"
      className="bg-card @container flex flex-col overflow-hidden rounded-xl border"
    >
      <div className="relative isolate flex h-60 items-end justify-center overflow-hidden @min-[520px]:h-72">
        <Image
          src={IMG_ARENA_MODE_ARENA}
          alt=""
          width={1024}
          height={683}
          priority
          className="absolute inset-0 -z-20 h-full w-full object-cover object-[50%_62%]"
        />
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-linear-to-t from-black/80 via-black/40 to-transparent"
        />
        <div className="grid w-full max-w-lg grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 pb-4 text-white">
          <Fighter name={user.username}>
            <AvatarImage
              href={user.avatar}
              alt=""
              size={112}
              priority
              className="m-0 w-full rounded-xl border-2 border-white/80"
            />
          </Fighter>
          <div className="flex min-w-24 flex-col items-center pb-7 text-center text-shadow-lg">
            {data.queuedAt ? (
              <span className="text-3xl font-extrabold">
                <span className="sr-only">Time in queue: </span>
                <QueueTimer createdAt={data.queuedAt} />
              </span>
            ) : (
              <span className="text-4xl font-extrabold italic">VS</span>
            )}
            {/* The timer stays outside, or screen readers would announce every second. */}
            <span role="status" className="text-sm font-semibold">
              {data.inQueue ? (
                "Finding an opponent"
              ) : (
                <span className="sr-only">
                  {data.enabled ? isEligible && "Queue open" : "Queue closed"}
                </span>
              )}
            </span>
          </div>
          <Fighter name="Opponent">
            <span
              aria-hidden
              className={cn(
                "flex aspect-square w-full items-center justify-center rounded-xl border-2 border-dashed border-white/80 bg-black/55 text-5xl font-extrabold",
                data.inQueue && "motion-safe:animate-pulse",
              )}
            >
              ?
            </span>
          </Fighter>
        </div>
      </div>

      <div className="flex flex-col gap-4 p-4">
        <div className="text-center">
          <h2 className="text-xl font-bold">Quick PvP</h2>
          <p className="text-balance">
            Both fighters get maximum stats and masteries. You bring your own jutsu,
            gear and bloodline.
          </p>
        </div>

        <p
          id={warningId}
          className="flex items-start gap-2 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-100"
        >
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            <b>This is real PvP.</b> Items can be used up, gear wears down and losing
            can send you to the hospital.
          </span>
        </p>

        <div className="flex flex-col items-center gap-2">
          {data.inQueue ? (
            <Button
              ref={actionRef}
              className="h-[44px] w-full @min-[520px]:max-w-sm"
              disabled={isPending}
              onClick={act}
            >
              {leave.isPending ? "Leaving…" : "Leave queue"}
            </Button>
          ) : (
            <Button
              ref={actionRef}
              aria-describedby={warningId}
              size="xl"
              decoration="gold"
              animation="pulse"
              className="min-h-[44px] w-full text-xl italic focus-visible:animate-none @min-[520px]:max-w-sm"
              disabled={isPending || !isEligible || !data.enabled}
              onClick={act}
            >
              <Swords className="mr-3 h-7 w-7" aria-hidden />
              {join.isPending ? "Joining…" : "Find quick match"}
            </Button>
          )}
          <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
            <Users className="h-4 w-4" aria-hidden />
            {describeQueue(data, isEligible)}
          </p>
          {result?.success === false && <p role="alert">{result.message}</p>}
        </div>

        {/* The classic centre column fits three tiles; below 520px the daily total wraps. */}
        <dl className="grid grid-cols-2 gap-2 text-center @min-[520px]:grid-cols-[1fr_1fr_1.4fr]">
          <Reward label="Win" silver={QUICK_PVP_WIN_SILVER} />
          <Reward label="Any other result" silver={QUICK_PVP_PARTICIPATION_SILVER} />
          <div className="bg-muted/60 col-span-2 flex flex-col justify-center rounded-lg px-3 py-2 text-left @min-[520px]:col-span-1">
            <dt className="text-sm">Seichi Silver from PvP today</dt>
            <dd className="flex flex-col gap-1">
              <b className="tabular-nums">
                {data.earned} / {DAILY_PVP_SILVER_CAP}
              </b>
              <Progress
                aria-hidden
                value={(data.earned / DAILY_PVP_SILVER_CAP) * 100}
                indicatorClassName="dark:bg-amber-500"
              />
              <span className="text-muted-foreground text-[11px]">
                {data.earned >= DAILY_PVP_SILVER_CAP && "Daily limit reached. "}
                Resets at midnight UTC
              </span>
            </dd>
          </div>
        </dl>

        <div className="text-sm">
          <h3 className="mb-1 font-semibold">Who you can face and what counts</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Opponents are {requiredRank}, including outlaws, from outside your village
              and its allies. Outlaws can also face other outlaws.
            </li>
            <li>Your elements and Sage Mode come with you too.</li>
            <li>
              A win counts for standard PvP missions only if you haven’t faced that
              player in Quick PvP in the past hour.
            </li>
            <li>War missions need a war battle, so Quick PvP wins don’t count.</li>
          </ul>
        </div>
        {canManageQuickPvp(user.role) && (
          <Button
            variant="outline"
            className="min-h-[44px]"
            disabled={toggle.isPending}
            onClick={() => toggle.mutate({ enabled: !data.enabled })}
          >
            {data.enabled ? "Disable Quick PvP and clear queue" : "Enable Quick PvP"}
          </Button>
        )}
      </div>
    </section>
  );
}

/** One side of the face-off: a square portrait with its name below. */
function Fighter({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-24 min-w-0 flex-col items-center gap-1 @min-[520px]:max-w-28">
      {children}
      <span className="max-w-full truncate text-sm font-semibold text-shadow-lg">
        {name}
      </span>
    </div>
  );
}

/** The Seichi Silver one result pays. */
function Reward({ label, silver }: { label: string; silver: number }) {
  return (
    <div className="bg-muted/60 flex flex-col justify-center rounded-lg px-3 py-2">
      <dt className="text-sm">{label}</dt>
      <dd>
        <b className="block text-2xl leading-tight">+{silver}</b>
        <span className="text-muted-foreground text-[11px]">Seichi Silver</span>
      </dd>
    </div>
  );
}

/** Why the queue cannot be joined, or how many players are in it. */
const describeQueue = (
  queue: { enabled: boolean; count: number },
  isEligible: boolean,
) => {
  if (!isEligible) return `Requires ${requiredRank}`;
  if (!queue.enabled) return "The queue is closed right now";
  if (queue.count > 1) return `${queue.count} players in the queue`;
  return queue.count === 1 ? "1 player in the queue" : "The queue is empty";
};
