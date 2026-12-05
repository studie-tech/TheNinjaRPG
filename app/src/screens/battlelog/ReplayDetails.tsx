import { useState } from "react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import NavTabs from "@/layout/NavTabs";
import type { ReturnedBattle } from "@/libs/combat/types";
import { cn } from "@/libs/shadui";
import {
  type ReplayFighterOutcomes,
  ReplayFighters,
  ReplayNextRound,
} from "@/screens/battlelog/ReplayFighters";

/** Fighter status and upcoming effects stay available beside the fitted battlefield. */
export const ReplayDetails = ({
  battle,
  outcomes,
  isFinished,
  isFullscreen,
}: {
  battle: ReturnedBattle;
  outcomes?: ReplayFighterOutcomes;
  isFinished: boolean;
  isFullscreen: boolean;
}) => {
  const [detailView, setDetailView] = useState("Fighters");
  // Wide screens have room for fighter panels and upcoming effects together.
  const wideDetails = useMediaQuery("(min-width: 1600px)");
  return (
    <div
      className={cn(
        isFullscreen
          ? "@container/details flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border p-2 min-[1600px]:grid min-[1600px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] min-[1600px]:grid-rows-[minmax(0,1fr)] min-[1600px]:gap-3"
          : "contents",
      )}
    >
      {isFullscreen && !wideDetails && (
        <nav aria-label="Replay details" className="shrink-0">
          <NavTabs
            current={detailView}
            options={["Fighters", "Next round"]}
            setValue={setDetailView}
            remember={false}
            fontSize="text-xs"
          />
        </nav>
      )}
      <section
        tabIndex={isFullscreen ? 0 : undefined}
        aria-label="Fighter details"
        hidden={isFullscreen && !wideDetails && detailView !== "Fighters"}
        className={cn(
          isFullscreen &&
            "@container min-h-0 flex-1 overflow-y-auto overscroll-contain min-[1600px]:col-start-1 min-[1600px]:row-start-1",
        )}
      >
        <ReplayFighters
          battle={battle}
          outcomes={outcomes}
          isFinished={isFinished}
          compact={isFullscreen}
        />
        <p className="text-muted-foreground mt-2 text-xs">
          Modifier bars total active percentage points, including gear and keystones.
          Conditions are listed with each effect; these bars do not predict damage.
          Replays expire with their battle logs.
        </p>
      </section>
      <section
        tabIndex={isFullscreen ? 0 : undefined}
        aria-label="Pending effects"
        hidden={isFullscreen && !wideDetails && detailView !== "Next round"}
        className={cn(
          isFullscreen &&
            "@container min-h-0 flex-1 overflow-y-auto overscroll-contain min-[1600px]:col-start-2 min-[1600px]:row-start-1",
        )}
      >
        <ReplayNextRound battle={battle} isFinished={isFinished} />
      </section>
    </div>
  );
};
