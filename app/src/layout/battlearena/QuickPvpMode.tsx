"use client";

import { Swords } from "lucide-react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  DAILY_PVP_SILVER_CAP,
  QUICK_PVP_PARTICIPATION_SILVER,
  QUICK_PVP_REQUIRED_RANK,
  QUICK_PVP_WIN_SILVER,
} from "@/drizzle/constants";
import { useQuickPvpSwitch, useQuickQueueAction } from "@/hooks/useQuickPvp";
import Loader from "@/layout/Loader";
import { hasRequiredRank } from "@/libs/rank";
import { canManageQuickPvp, getContentRole } from "@/utils/permissions";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Present queue entry/exit, shared Silver progress and the authorized staff availability switch. */
export function QuickPvpMode() {
  const { data: user } = useRequiredUserDataSelector((u) => ({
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
  if (error)
    return (
      <Button variant="outline" onClick={() => void refetch()}>
        Retry loading Quick PvP
      </Button>
    );
  if (!data || !user) return <Loader explanation="Loading Quick PvP" />;
  const eligible = hasRequiredRank(user.rank, QUICK_PVP_REQUIRED_RANK);
  const action = data.inQueue ? leave : join;
  return (
    <section
      aria-label="Quick PvP"
      className="bg-card flex flex-col gap-3 rounded-xl border p-4"
    >
      <h2 className="flex items-center gap-2 text-base font-bold">
        <Swords className="h-5 w-5" aria-hidden />
        Quick PvP
      </h2>
      <p>
        Fight Chunin or higher outside your village and its allies, including outlaws
        (outlaws can face other outlaws). Both players fight at maximum stats and
        masteries with their own jutsu, equipment, bloodline, elements and Sage Mode
        when matched.
      </p>
      <p className="font-semibold">
        Open-world PvP consequences apply. Items can be consumed, gear wears down and
        defeat can send you to hospital.
      </p>
      <p>
        Earn {QUICK_PVP_WIN_SILVER} Seichi Silver for a win or{" "}
        {QUICK_PVP_PARTICIPATION_SILVER} for any other result. For standard PvP
        missions, a win counts only if you haven’t faced that player in Quick PvP in the
        past hour. War missions require a war battle.
      </p>
      <p className="text-muted-foreground">
        PvP Silver today · {data.earned} / {DAILY_PVP_SILVER_CAP} · Resets at midnight
        UTC
      </p>
      <p role="status">
        {data.enabled ? `${data.count} in queue` : "Queue closed"}
        {data.inQueue
          ? " · Finding an opponent…"
          : !eligible
            ? " · Requires Chunin or higher"
            : ""}
      </p>
      <Button
        disabled={
          join.isPending ||
          leave.isPending ||
          (!data.inQueue && (!eligible || !data.enabled))
        }
        onClick={() => action.mutate()}
      >
        {action.isPending
          ? data.inQueue
            ? "Leaving…"
            : "Joining…"
          : data.inQueue
            ? "Leave queue"
            : "Find quick match"}
      </Button>
      {action.data && !action.data.success && <p role="alert">{action.data.message}</p>}
      {canManageQuickPvp(user.role) && (
        <Button
          variant="outline"
          disabled={toggle.isPending}
          onClick={() => toggle.mutate({ enabled: !data.enabled })}
        >
          {data.enabled ? "Disable Quick PvP and clear queue" : "Enable Quick PvP"}
        </Button>
      )}
    </section>
  );
}
