"use client";

import { Crown, Shield, Star, Users } from "lucide-react";
import Image from "@/layout/Image";
import { cn } from "@/libs/shadui";
import { SB_VILLAGE_POINTS, SB_VILLAGE_PRIZE } from "@/libs/silentBlade/content";

/** One village's score this week, as `silentBlade.getVillageStandings` returns it. */
export interface SbVillageStanding {
  id: string;
  name: string;
  hexColor: string;
  villageLogo: string;
  points: number;
  agents: number;
}

/**
 * The week's village standings: each village's points as a bar against the leader's, its
 * agents, and the caller's own village picked out.
 */
export const SilentBladeStandings = (props: {
  standings: SbVillageStanding[] | undefined;
  isLoading?: boolean;
  /** The viewer's village, highlighted. */
  villageId?: string | null;
  /** The week before's settlement, naming the villages that won its prize. */
  previous?: { winners: { villageId: string; name: string }[]; members: number } | null;
  /** One line on the prize in place of the full rules, where the leaderboard is a link away. */
  brief?: boolean;
  className?: string;
}) => {
  const previousWinners = props.previous?.winners ?? [];
  const top = Math.max(1, ...(props.standings ?? []).map((entry) => entry.points));
  return (
    <div className={cn("@container space-y-2", props.className)}>
      {previousWinners.length > 0 && (
        <p className="flex items-start gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 p-2 text-sm">
          <Crown className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            <span className="font-bold">
              Last week: {previousWinners.map((winner) => winner.name).join(" and ")}
            </span>{" "}
            won the Shadow Den standings, and {props.previous?.members ?? 0} of their
            members took home the prize.
          </span>
        </p>
      )}
      {/* Two columns once each gets about 240px (40rem is 480px at the 12px root). */}
      <ol className="grid grid-cols-1 gap-1.5 @[40rem]:grid-cols-2">
        {props.isLoading || !props.standings
          ? Array.from({ length: 6 }, (_, index) => (
              <li
                key={index}
                className="bg-muted/60 h-[3.25rem] animate-pulse rounded-lg border"
              />
            ))
          : props.standings.map((entry, _index, all) => {
              const mine = !!props.villageId && entry.id === props.villageId;
              // Villages level on points share a rank.
              const rank = all.findIndex((other) => other.points === entry.points) + 1;
              return (
                <li
                  key={entry.id}
                  className={cn(
                    "bg-card flex items-center gap-2 rounded-lg border p-1.5",
                    mine && "border-amber-500/70 bg-amber-500/10",
                  )}
                >
                  <span className="text-muted-foreground w-5 shrink-0 text-center text-base font-black tabular-nums">
                    {rank}
                  </span>
                  {entry.villageLogo ? (
                    <Image
                      src={entry.villageLogo}
                      alt=""
                      width={64}
                      height={64}
                      className="h-9 w-9 shrink-0 rounded-md object-contain"
                    />
                  ) : (
                    <span className="bg-muted flex h-9 w-9 shrink-0 items-center justify-center rounded-md">
                      <Shield className="h-5 w-5" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-base leading-tight font-bold">
                        {entry.name}
                        {mine && (
                          <span className="ml-1.5 text-sm font-semibold text-amber-700 dark:text-amber-300">
                            your village
                          </span>
                        )}
                      </span>
                      <span
                        className="flex shrink-0 items-center gap-0.5 text-base font-black tabular-nums"
                        title="Points this week"
                      >
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                        {entry.points.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="bg-muted h-2 flex-1 overflow-hidden rounded-full">
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${(entry.points / top) * 100}%`,
                            backgroundColor: barColor(entry.hexColor),
                          }}
                        />
                      </span>
                      <span
                        className="text-muted-foreground flex shrink-0 items-center gap-0.5 text-sm whitespace-nowrap tabular-nums"
                        title="Members who scored this week"
                      >
                        <Users className="h-3.5 w-3.5" />
                        {entry.agents} scoring
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
      </ol>
      <p className="text-muted-foreground text-sm">
        {props.brief ? (
          <>
            Members' stars score for their village, and each Monday the leader wins{" "}
            {SB_VILLAGE_PRIZE.villageTokens.toLocaleString()} village tokens.
          </>
        ) : (
          <>
            Every member's best clear of each daily contract scores a point per star for
            their village; the elusive contract scores {SB_VILLAGE_POINTS.elusive} per
            star. Villages level on points share a rank. The standings reset every
            Monday at midnight UTC, and early that morning the leading village wins{" "}
            {SB_VILLAGE_PRIZE.villageTokens.toLocaleString()} village tokens, and each
            of its members who scored earns {SB_VILLAGE_PRIZE.prestige} prestige and{" "}
            {SB_VILLAGE_PRIZE.marks} marks.
          </>
        )}
      </p>
    </div>
  );
};

/** A village's colour for its bar; black and white villages get readable stand-ins. */
const barColor = (hex: string) => {
  const value = hex.toLowerCase();
  if (value === "#ffffff") return "rgb(148 163 184)";
  if (value === "#000000") return "rgb(63 63 70)";
  return /^#[0-9a-f]{6}$/.test(value) ? value : "rgb(100 116 139)";
};
