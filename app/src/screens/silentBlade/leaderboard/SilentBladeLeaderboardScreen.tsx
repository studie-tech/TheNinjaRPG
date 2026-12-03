"use client";

import { CalendarDays, Play, Target } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import type { z } from "zod";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import AvatarImage from "@/layout/Avatar";
import ContentBox from "@/layout/ContentBox";
import Countdown from "@/layout/Countdown";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { formatSbClock, SbModifierChips, SbStars } from "@/layout/SilentBladeHud";
import { SilentBladeStandings } from "@/layout/SilentBladeStandings";
import Table, { type ColumnDefinitionType } from "@/layout/Table";
import { SB_REGION_INFO, SB_STARS, SB_TPS } from "@/libs/silentBlade/content";
import { sbDailyPlan, sbElusivePlan } from "@/libs/silentBlade/level";
import {
  readSbProgress,
  sbElusiveTaken,
  watchSbProgress,
} from "@/libs/silentBlade/progress";
import { getUtcDayKey, getUtcWeekKey, nextUtcDayAt, nextUtcWeekAt } from "@/utils/time";
import type { ArrayElement } from "@/utils/typeutils";
import { useUserDataSelector } from "@/utils/UserContext";
import type { sbRankedLevelSchema } from "@/validators/silentBlade";

/**
 * Silent Blade's standings, all on one page: the week's village scores, a day's best
 * verified daily clears and the week's elusive clears, one per player.
 */
export function SilentBladeLeaderboardScreen() {
  return (
    <Suspense fallback={<SilentBladeLeaderboardSkeleton />}>
      <Boards />
    </Suspense>
  );
}

/** Preserve the standings heading, back navigation and contract sections during prerendering. */
const SilentBladeLeaderboardSkeleton = () => (
  <>
    <ContentBox
      title="Village Standings"
      subtitle="Silent Blade"
      defaultBackHref="/silentBlade"
    >
      <SilentBladeStandings standings={undefined} isLoading />
    </ContentBox>
    <ContentBox
      title="Daily Contract"
      subtitle="Silent Blade"
      initialBreak
      padding={false}
    >
      <BoardIntro
        id="sb-daily-board"
        tone="sky"
        icon={<CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-sky-500" />}
        text={DAILY_BOARD_DESCRIPTION}
        countdown={null}
      />
      <Loader explanation="Loading leaderboard..." />
    </ContentBox>
    <ContentBox
      title="Elusive Contract"
      subtitle="Silent Blade"
      initialBreak
      padding={false}
    >
      <BoardIntro
        id="sb-elusive-board"
        tone="rose"
        icon={<Target className="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />}
        text={ELUSIVE_BOARD_DESCRIPTION}
        countdown={null}
      />
      <Loader explanation="Loading leaderboard..." />
    </ContentBox>
  </>
);

const Boards = () => {
  const searchParams = useSearchParams();
  const asked = searchParams.get("day");
  const { data: user } = useUserDataSelector((profile) => ({
    villageId: profile.villageId,
    silentBladeElusiveAt: profile.silentBladeElusiveAt,
  }));
  // Today and a guest's spent elusive week are read after hydration, so the prerendered
  // page and the browser agree. Today moves on at UTC midnight, and a guest's attempt
  // follows their other tabs.
  const [now, setNow] = useState<Date | null>(null);
  const [guestElusiveWeek, setGuestElusiveWeek] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      const current = new Date();
      setNow(current);
      timer = setTimeout(refresh, nextUtcDayAt(current).getTime() - current.getTime());
    };
    refresh();
    setGuestElusiveWeek(readSbProgress().elusiveWeek);
    const unwatch = watchSbProgress((progress) =>
      setGuestElusiveWeek(progress.elusiveWeek),
    );
    return () => {
      clearTimeout(timer);
      unwatch();
    };
  }, []);
  const today = now ? getUtcDayKey(now) : null;
  const week = now ? getUtcWeekKey(now) : null;
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today;
  const { data: standings, isPending: isLoadingStandings } =
    api.silentBlade.getVillageStandings.useQuery(
      { week: week ?? "2000-01-03" },
      { enabled: !!week },
    );
  const plan = day ? sbDailyPlan(day) : null;
  const canHunt = !(
    now &&
    (user ? sbElusiveTaken(user.silentBladeElusiveAt, now) : guestElusiveWeek === week)
  );
  const elusive = week ? sbElusivePlan(week) : null;
  return (
    <>
      <ContentBox
        title="Village Standings"
        subtitle={week ? `Week of ${week}` : "Silent Blade"}
        defaultBackHref="/silentBlade"
      >
        <SilentBladeStandings
          standings={standings?.villages}
          previous={standings?.previous}
          isLoading={!week || isLoadingStandings}
          villageId={user?.villageId}
        />
      </ContentBox>
      <ContentBox
        title="Daily Contract"
        subtitle={
          plan ? `${day} · ${SB_REGION_INFO[plan.region].name}` : "Silent Blade"
        }
        initialBreak
        padding={false}
      >
        <BoardIntro
          id="sb-daily-board"
          tone="sky"
          icon={<CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-sky-500" />}
          text={DAILY_BOARD_DESCRIPTION}
          playLabel={user && day === today ? "Play today's contract" : undefined}
          countdown={
            day === today ? (
              <>
                Next contract in:{" "}
                <Countdown targetDate={nextUtcDayAt()} className="font-bold" />
              </>
            ) : null
          }
        />
        {day ? (
          <Board level={{ kind: "daily", day }} canPlay={!!user && day === today} />
        ) : (
          <Loader explanation="Loading leaderboard..." />
        )}
      </ContentBox>
      <ContentBox
        title="Elusive Contract"
        subtitle={
          elusive && week
            ? `Week of ${week} · ${SB_REGION_INFO[elusive.region].name}`
            : "Silent Blade"
        }
        initialBreak
        padding={false}
      >
        <BoardIntro
          id="sb-elusive-board"
          tone="rose"
          icon={<Target className="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />}
          text={ELUSIVE_BOARD_DESCRIPTION}
          rules={elusive ? <SbModifierChips modifiers={elusive.modifiers} /> : null}
          playLabel={canHunt ? "Hunt the target" : undefined}
          countdown={
            <>
              New target in:{" "}
              <Countdown targetDate={nextUtcWeekAt()} className="font-bold" />
            </>
          }
        />
        {week ? (
          <Board level={{ kind: "elusive", week }} canPlay={canHunt} />
        ) : (
          <Loader explanation="Loading leaderboard..." />
        )}
      </ContentBox>
    </>
  );
};

const DAILY_BOARD_DESCRIPTION =
  "Everyone plays the same camp each day. Most stars first, then the fastest.";
const ELUSIVE_BOARD_DESCRIPTION =
  "One attempt each, all week, at the same captain. Most stars first, then the fastest.";

/** What a board ranks and how to join it. */
const BoardIntro = (props: {
  id: string;
  tone: "sky" | "rose";
  icon: React.ReactNode;
  text: string;
  rules?: React.ReactNode;
  playLabel?: string;
  countdown: React.ReactNode;
}) => (
  <div id={props.id} className="scroll-mt-16 border-b p-4">
    <div
      className={
        props.tone === "sky"
          ? "flex items-start gap-3 rounded-lg border border-sky-500/30 bg-sky-500/10 p-3"
          : "flex items-start gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3"
      }
    >
      {props.icon}
      <div className="min-w-0 space-y-1.5">
        <p
          className={
            props.tone === "sky"
              ? "font-semibold text-sky-700 dark:text-sky-300"
              : "font-semibold text-rose-700 dark:text-rose-300"
          }
        >
          {props.text}
        </p>
        {props.rules}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {props.playLabel && (
            <Button asChild size="sm">
              <Link href="/silentBlade">
                <Play className="mr-1.5 h-4 w-4" />
                {props.playLabel}
              </Link>
            </Button>
          )}
          {props.countdown && (
            <span className="text-muted-foreground text-sm">{props.countdown}</span>
          )}
        </div>
      </div>
    </div>
  </div>
);

/** A daily or elusive contract's best verified clears, one per player. */
const Board = (props: {
  level: z.infer<typeof sbRankedLevelSchema>;
  /** Whether the viewer can still play this contract, so the empty board invites them. */
  canPlay: boolean;
}) => {
  const { data: runs, isPending } = api.silentBlade.getLeaderboard.useQuery({
    level: props.level,
    limit: 50,
  });

  const tableData = runs?.map((run, index) => ({
    rank: index + 1,
    result: (
      <div className="flex flex-col items-start gap-0.5">
        <SbStars
          stars={SB_STARS.slice(0, run.stars)}
          className="text-muted-foreground"
        />
        <span className="font-semibold tabular-nums">
          {formatSbClock(run.ticks / SB_TPS)}
        </span>
      </div>
    ),
    alarms: run.alarms,
    user: (
      <div className="flex items-center gap-2">
        <Link href={`/username/${run.user.username}`}>
          <div className="w-10">
            <AvatarImage href={run.user.avatar} alt={run.user.username} size={100} />
          </div>
        </Link>
        <div>
          <Link href={`/username/${run.user.username}`} className="font-bold">
            {run.user.username}
          </Link>
          <p className="text-muted-foreground text-xs">{run.user.rank}</p>
        </div>
      </div>
    ),
  }));

  type Row = ArrayElement<typeof tableData>;

  const columns: ColumnDefinitionType<Row, keyof Row>[] = [
    { key: "rank", header: "Rank", type: "number" },
    { key: "user", header: "Player", type: "jsx" },
    { key: "result", header: "Stars and time", type: "jsx" },
  ];
  // Any alarm loses an elusive contract, so only the daily board has alarms to show.
  if (props.level.kind === "daily")
    columns.push({ key: "alarms", header: "Alarms", type: "number" });

  if (isPending) return <Loader explanation="Loading leaderboard..." />;
  if (!tableData || tableData.length === 0)
    return (
      <p className="text-muted-foreground p-6 text-center">
        No verified clears yet.{" "}
        {props.canPlay && (
          <Link href="/silentBlade" className="font-semibold underline">
            Be the first.
          </Link>
        )}
      </p>
    );
  return <Table data={tableData} columns={columns} />;
};
