"use client";

import { DoorOpen, Swords } from "lucide-react";
import { useEffect } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { useLeaveRankedQueue } from "@/hooks/useLeaveRankedQueue";
import { useQuickMatch, useQuickQueueAction } from "@/hooks/useQuickPvp";
import Link from "@/layout/Link";
import { describeQueuedActivity } from "@/libs/queuedActivity";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import { useUserDataSelector, useUserInfo } from "@/utils/UserContext";

const UNKNOWN_REFETCH_MS = 5000;

/** Tell a queued player what holds them, with its exit, on every page of the game. */
export const QueueNotice: React.FC<{ className?: string }> = ({ className }) => {
  const { data: status } = useUserDataSelector((user) => user.status);
  return status === "QUEUED" ? <QueuedActivityNotice className={className} /> : null;
};

/** Mounted only while queued, so every queue entry reads its own activity. */
const QueuedActivityNotice: React.FC<{ className?: string }> = ({ className }) => {
  const utils = api.useUtils();
  const { prepareUserUpdate, updateUser } = useUserDataSelector((user) => user.userId);
  const { data: activity } = api.raids.getQueuedActivity.useQuery(undefined, {
    // Let the seat check handle focus and reconnect before a missing lobby
    // can replace the Cypher notice with UNKNOWN.
    staleTime: (query) => (query.state.data?.kind === "CYPHER_HUNT" ? Infinity : 0),
    gcTime: 0,
    // Admission claims the status before it stores the seat, so look again until it exists.
    refetchInterval: (query) =>
      query.state.data?.kind === "UNKNOWN" ? UNKNOWN_REFETCH_MS : false,
  });

  /** A refused exit means the queue moved on, so the notice reads it again. */
  const recover = (data: { success: boolean } | undefined, error: unknown) => {
    if (error) void utils.profile.getUser.invalidate();
    if (!data?.success) void utils.raids.getQueuedActivity.invalidate();
  };

  const { mutate: leaveRaid, isPending: isLeavingRaid } =
    api.raids.leaveRaidQueue.useMutation({
      onMutate: prepareUserUpdate,
      onSettled: recover,
      onSuccess: (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        void updateUser(data, { revision, delta: data.userDelta });
        void utils.raids.getUserRaidQueue.invalidate();
        void utils.raids.getActiveRaidTeams.invalidate();
      },
    });
  const { mutate: leaveShrine, isPending: isLeavingShrine } =
    api.shrine.leaveShrineBattle.useMutation({
      onMutate: prepareUserUpdate,
      onSettled: recover,
      onSuccess: (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        void updateUser(data, { revision });
        void utils.shrine.getShrineBattles.invalidate();
        void utils.shrine.getUserQueuedShrineBattle.invalidate();
      },
    });
  const { mutate: leaveClan, isPending: isLeavingClan } =
    api.clan.leaveClanBattle.useMutation({
      onMutate: prepareUserUpdate,
      onSettled: recover,
      onSuccess: (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        void updateUser(data, { revision });
        void utils.clan.getClanBattles.invalidate();
      },
    });
  const { mutate: leaveTerritory, isPending: isLeavingTerritory } =
    api.territoryWar.leaveTeam.useMutation({
      onMutate: prepareUserUpdate,
      onSettled: recover,
      onSuccess: (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        void updateUser(data, { revision });
        void utils.territoryWar.getCurrent.invalidate();
      },
    });
  const { mutate: leaveCypher, isPending: isLeavingCypher } =
    api.war.leaveCypherQueue.useMutation({
      onMutate: prepareUserUpdate,
      onSettled: recover,
      onSuccess: (data, _variables, revision) => {
        showMutationToast(data);
        void updateUser(data, { revision });
        void utils.war.getObjectiveWarInfo.invalidate();
      },
    });
  const { mutate: leaveRanked, isPending: isLeavingRanked } = useLeaveRankedQueue();

  const quick = useQuickQueueAction("leave");
  if (!activity) return null;
  const { text, href, linkLabel } = describeQueuedActivity(activity);
  const canLeave = !["DUNGEON", "CARAVAN", "UNKNOWN"].includes(activity.kind);
  const isLeaving =
    isLeavingRaid ||
    isLeavingShrine ||
    isLeavingClan ||
    isLeavingTerritory ||
    isLeavingCypher ||
    quick.isPending ||
    isLeavingRanked;
  const leave = () => {
    if (activity.kind === "RAID") leaveRaid();
    if (activity.kind === "SHRINE") leaveShrine({ shrineBattleId: activity.lobbyId });
    if (activity.kind === "CYPHER_HUNT") leaveCypher();
    if (activity.kind === "CLAN") leaveClan({ clanBattleId: activity.lobbyId });
    if (activity.kind === "TERRITORY") leaveTerritory({ teamId: activity.lobbyId });
    if (activity.kind === "QUICK") quick.mutate();
    if (activity.kind === "RANKED") leaveRanked();
  };

  return (
    <section
      aria-label="Queue status"
      className={cn(
        "bg-card text-card-foreground @container rounded-lg border border-orange-500 px-3 py-2 text-sm",
        className,
      )}
    >
      {/* @lg is 384px here: phones and the narrow classic column stack full-width actions. */}
      <div className="flex flex-col gap-2 @lg:flex-row @lg:items-center @lg:gap-3">
        <p className="flex min-w-0 flex-1 items-center gap-2 font-medium">
          <Swords className="h-5 w-5 shrink-0 text-orange-500" aria-hidden />
          <span>
            {text}
            {activity.kind === "QUICK" && <QuickMatchStatus />}
            {activity.kind === "CYPHER_HUNT" && (
              <CypherQueueStatus lobbyId={activity.lobbyId} />
            )}
          </span>
        </p>
        {(href || canLeave) && (
          <div className="flex gap-2 *:min-h-[44px] *:flex-1 @lg:*:min-h-0 @lg:*:flex-none">
            {href && (
              <Button asChild variant="outline">
                <Link href={href}>{linkLabel}</Link>
              </Button>
            )}
            {canLeave && (
              <Button onClick={leave} disabled={isLeaving}>
                <DoorOpen className="mr-2 h-4 w-4" aria-hidden />
                {isLeaving ? "Leaving..." : "Leave queue"}
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

function QuickMatchStatus() {
  const message = useQuickMatch();
  return message ? <span role="status"> {message}</span> : null;
}

/** Poll just the player's seat until the full activity needs to be identified again. */
function CypherQueueStatus({ lobbyId }: { lobbyId: string }) {
  const utils = api.useUtils();
  const { refreshUser } = useUserInfo();
  const seat = api.war.getCypherQueue.useQuery(undefined, {
    initialData: lobbyId,
    staleTime: 10_000,
    gcTime: 0,
    refetchInterval: 10_000,
  });
  // Only the profile can distinguish release from battle admission. A failed
  // refresh gets another chance on the next confirmed seat read.
  const changedAt =
    seat.isFetchedAfterMount && seat.isSuccess && seat.data !== lobbyId
      ? seat.dataUpdatedAt
      : null;
  useEffect(() => {
    if (!changedAt) return;
    void refreshUser().then((success) => {
      if (success && utils.profile.getUser.getData()?.userData?.status === "QUEUED")
        void utils.raids.getQueuedActivity.invalidate();
    });
  }, [changedAt, refreshUser, utils]);
  return null;
}
