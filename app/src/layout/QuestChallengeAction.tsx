import { Swords } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import Link from "@/layout/Link";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { isLocationObjective } from "@/libs/quest";
import type { ChallengeObjective } from "@/libs/quest/challenge";
import { useUserDataSelector } from "@/utils/UserContext";
import type { QuestChallengeTask } from "@/validators/objectives";

/** The sign at the site and the objective in the logbook open the same briefing.
 * Only an explicit second action inside that game can start the challenge. */
export function QuestChallengeAction({
  questId,
  objective,
  onNavigate,
  children,
}: {
  questId: string;
  objective: ChallengeObjective;
  onNavigate?: () => void;
  children?: ReactNode;
}) {
  const { data: here } = useUserDataSelector(
    (user) =>
      objective.hideLocation ||
      (isLocationObjective(user, objective) &&
        (!!children || canAttemptAwakeAction(user))),
  );
  const { page, label } = games[objective.task];
  const action = here && (
    <Button asChild size="sm" className="pointer-events-auto shrink-0">
      <Link
        onNavigate={onNavigate}
        href={`${page}?quest=${encodeURIComponent(questId)}&objective=${encodeURIComponent(objective.id)}`}
      >
        <Swords className="mr-2 size-4" aria-hidden="true" />
        {label}
      </Link>
    </Button>
  );
  if (!children) return action;
  return (
    <div className="@container mt-2 pr-3">
      <div className="flex flex-col gap-2 @md:flex-row @md:items-center">
        <p className="grow text-sm">
          {children}
          {!here && " Travel to the position above to start."}
        </p>
        {action}
      </div>
    </div>
  );
}

const games = {
  win_tower_defense: { page: "/towerDefense", label: "Take position" },
  win_chakra_storm: { page: "/chakraStorm", label: "Enter the storm" },
  win_silent_blade: { page: "/silentBlade", label: "Infiltrate" },
  win_kessen_challenge: { page: "/kessen", label: "Take a seat" },
} as const satisfies Record<QuestChallengeTask, { page: string; label: string }>;
