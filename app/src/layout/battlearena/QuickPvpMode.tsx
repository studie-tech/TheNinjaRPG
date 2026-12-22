"use client";

import { ChevronDown, Swords, TriangleAlert, Users } from "lucide-react";
import type React from "react";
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
import { canManageQuickPvp } from "@/utils/permissions";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Present queue entry/exit, shared Silver progress and the authorized staff availability switch. */
export function QuickPvpMode() {
  const { data: user } = useRequiredUserDataSelector((u) => ({
    username: u.username,
    avatar: u.avatar,
    rank: u.rank,
    role: u.role,
  }));
  const { data, error, refetch } = api.quickPvp.status.useQuery(undefined, {
    staleTime: 15000,
    refetchInterval: 15000,
  });
  const join = useQuickQueueAction("join");
  const leave = useQuickQueueAction("leave");
  const toggle = useQuickPvpSwitch();
  if (error)
    return (
      <Button variant="outline" onClick={() => void refetch()}>
        Retry loading Quick PvP
      </Button>
    );
  if (!data || !user) return <Loader explanation="Loading Quick PvP" />;
  const isEligible = hasRequiredRank(user.rank, QUICK_PVP_REQUIRED_RANK);
  const action = data.inQueue ? leave : join;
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
          className="absolute inset-0 -z-10 bg-linear-to-t from-black/80 via-black/25 to-transparent"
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
                <QueueTimer createdAt={data.queuedAt} />
              </span>
            ) : (
              <span className="text-4xl font-extrabold italic">VS</span>
            )}
            {/* The timer stays outside, or screen readers would announce every second. */}
            <span role="status" className="text-sm font-semibold">
              {data.inQueue && "Finding an opponent"}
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

        <div className="flex flex-col items-center gap-2">
          {data.inQueue ? (
            <Button
              variant="outline"
              className="h-[44px] w-full max-w-sm"
              disabled={leave.isPending}
              onClick={() => action.mutate()}
            >
              {leave.isPending ? "Leaving…" : "Leave queue"}
            </Button>
          ) : (
            <Button
              size="xl"
              decoration="gold"
              animation="pulse"
              className="w-full max-w-sm text-xl italic"
              disabled={join.isPending || !isEligible || !data.enabled}
              onClick={() => action.mutate()}
            >
              <Swords className="mr-3 h-7 w-7" aria-hidden />
              {join.isPending ? "Joining…" : "Find quick match"}
            </Button>
          )}
          <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
            <Users className="h-4 w-4" aria-hidden />
            <span role="status">{describeQueue(data, isEligible)}</span>
          </p>
          {action.data && !action.data.success && (
            <p role="alert">{action.data.message}</p>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-2 text-center @min-[520px]:grid-cols-[1fr_1fr_1.4fr]">
          <Reward label="Win" silver={QUICK_PVP_WIN_SILVER} />
          <Reward label="Any other result" silver={QUICK_PVP_PARTICIPATION_SILVER} />
          <div className="bg-muted/60 col-span-2 flex flex-col justify-center gap-1.5 rounded-lg px-3 py-2 @min-[520px]:col-span-1">
            <div className="flex items-baseline justify-between gap-2">
              <dt className="text-sm">PvP Silver today</dt>
              <dd className="font-bold tabular-nums">
                {data.earned} / {DAILY_PVP_SILVER_CAP}
              </dd>
            </div>
            <Progress
              aria-label="PvP Silver earned today"
              value={(data.earned / DAILY_PVP_SILVER_CAP) * 100}
            />
            <p className="text-muted-foreground text-left text-xs">
              Resets at midnight UTC
            </p>
          </div>
        </dl>

        <p className="flex items-start gap-2 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-100">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            <b>This is real PvP.</b> Items you use are gone, gear wears down and losing
            can send you to the hospital.
          </span>
        </p>

        <details className="group -my-2 text-sm">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 font-semibold [&::-webkit-details-marker]:hidden">
            Who you can face and what counts
            <ChevronDown
              className="h-4 w-4 transition-transform group-open:rotate-180"
              aria-hidden
            />
          </summary>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Opponents are Chunin or higher from outside your village and its allies.
              Outlaws can also face other outlaws.
            </li>
            <li>Your elements and Sage Mode come with you too.</li>
            <li>
              A win counts for standard PvP missions if you haven’t faced that player in
              Quick PvP in the past hour.
            </li>
            <li>War missions need a war battle, so Quick PvP wins don’t count.</li>
          </ul>
        </details>
        {canManageQuickPvp(user.role) && (
          <Button
            variant="outline"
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
    <div className="mx-auto flex w-24 min-w-0 flex-col items-center gap-1 @min-[520px]:w-28">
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
        <span className="text-muted-foreground text-xs">Seichi Silver</span>
      </dd>
    </div>
  );
}

/** Why the queue cannot be joined, or how many players are in it. */
const describeQueue = (
  queue: { enabled: boolean; inQueue: boolean; count: number },
  isEligible: boolean,
) => {
  if (!queue.enabled) return "The queue is closed right now";
  if (!isEligible) return "Requires Chunin or higher";
  if (queue.count === 0) return "The queue is empty";
  if (queue.count > 1) return `${queue.count} players in the queue`;
  return queue.inQueue ? "You are the only one in the queue" : "1 player in the queue";
};
