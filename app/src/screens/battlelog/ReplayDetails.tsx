import { type ComponentProps, useState } from "react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import CombatHistory from "@/layout/CombatHistory";
import NavTabs from "@/layout/NavTabs";
import type { ReturnedBattle } from "@/libs/combat/types";
import { cn } from "@/libs/shadui";
import { ReplayFighters, ReplayNextRound } from "@/screens/battlelog/ReplayFighters";

/** Detailed effects and history stay available without displacing the fitted battlefield. */
export const ReplayDetails = ({
  battle,
  battleId,
  battleRound,
  entries,
  isFinished,
  isFullscreen,
}: {
  battle: ReturnedBattle;
  battleId: string;
  battleRound?: number;
  entries: NonNullable<ComponentProps<typeof CombatHistory>["entries"]>;
  isFinished: boolean;
  isFullscreen: boolean;
}) => {
  const [detailView, setDetailView] = useState("Fighters");
  // Wide screens have room for fighter panels and a separately scrollable log.
  const wideDetails = useMediaQuery("(min-width: 1600px)");
  const selectedDetails =
    wideDetails && detailView === "Fighters" ? "Action log" : detailView;
  return (
    <div
      className={cn(
        isFullscreen
          ? "@container/details flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border p-2 min-[1600px]:grid min-[1600px]:grid-cols-2 min-[1600px]:grid-rows-[auto_minmax(0,1fr)] min-[1600px]:gap-3"
          : "contents",
      )}
    >
      {isFullscreen && (
        <nav aria-label="Replay details" className="shrink-0 min-[1600px]:col-start-2">
          <NavTabs
            current={selectedDetails}
            options={
              wideDetails
                ? ["Next round", "Action log"]
                : ["Fighters", "Next round", "Action log"]
            }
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
            "@container min-h-0 flex-1 overflow-y-auto overscroll-contain min-[1600px]:col-start-1 min-[1600px]:row-span-2 min-[1600px]:row-start-1",
        )}
      >
        <ReplayFighters
          battle={battle}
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
        hidden={isFullscreen && selectedDetails !== "Next round"}
        className={cn(
          isFullscreen &&
            "@container min-h-0 flex-1 overflow-y-auto overscroll-contain min-[1600px]:col-start-2 min-[1600px]:row-start-2",
        )}
      >
        <ReplayNextRound battle={battle} isFinished={isFinished} />
      </section>
      <section
        tabIndex={isFullscreen ? 0 : undefined}
        aria-label="Action log"
        hidden={isFullscreen && selectedDetails !== "Action log"}
        className={cn(
          isFullscreen &&
            "min-h-0 flex-1 overflow-y-auto overscroll-contain min-[1600px]:col-start-2 min-[1600px]:row-start-2",
        )}
      >
        {isFullscreen && entries.length === 0 && (
          <p className="text-muted-foreground p-3 text-sm">
            The battle log starts with the first action.
          </p>
        )}
        <CombatHistory
          battleId={battleId}
          battleRound={battleRound}
          entries={entries}
        />
      </section>
    </div>
  );
};
