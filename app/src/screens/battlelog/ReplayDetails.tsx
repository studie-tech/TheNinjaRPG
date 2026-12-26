import { useState } from "react";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import NavTabs from "@/layout/NavTabs";
import type { ReturnedBattle } from "@/libs/combat/types";
import { cn } from "@/libs/shadui";
import {
  ReplayFighterDetails,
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
  scrollWithTabs,
}: {
  battle: ReturnedBattle;
  outcomes?: ReplayFighterOutcomes;
  isFinished: boolean;
  isFullscreen: boolean;
  scrollWithTabs: boolean;
}) => {
  const [detailView, setDetailView] = useState("Fighters");
  const Panel = isFullscreen ? TabsContent : "section";
  // A fixed tab strip can consume nearly all the available height on short phones.
  const panelClassName = cn(
    isFullscreen && "@container",
    isFullscreen &&
      !scrollWithTabs &&
      "min-h-0 flex-1 overflow-y-auto overscroll-contain",
  );
  return (
    <Tabs
      value={detailView === "Fighters" ? "fighters" : "next-round"}
      onValueChange={(value) =>
        setDetailView(value === "fighters" ? "Fighters" : "Next round")
      }
      className={cn(
        isFullscreen
          ? "@container/details min-h-0 min-w-0 rounded-md border p-2"
          : "contents",
        isFullscreen &&
          (scrollWithTabs
            ? "overflow-y-auto overscroll-contain"
            : "flex flex-col overflow-hidden"),
      )}
    >
      {isFullscreen && (
        <nav aria-label="Replay details" className="shrink-0">
          <NavTabs
            values={{ Fighters: "fighters", "Next round": "next-round" }}
            accessibleTabs
            current={detailView}
            options={["Fighters", "Next round"]}
            setValue={setDetailView}
            remember={false}
            fontSize="text-xs"
          />
        </nav>
      )}
      <Panel
        value="fighters"
        {...(isFullscreen && { forceMount: true })}
        tabIndex={isFullscreen ? 0 : undefined}
        aria-label="Fighter details"
        hidden={isFullscreen && detailView !== "Fighters"}
        className={panelClassName}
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
      </Panel>
      <Panel
        value="next-round"
        {...(isFullscreen && { forceMount: true })}
        tabIndex={isFullscreen ? 0 : undefined}
        aria-label="Pending effects"
        hidden={isFullscreen && detailView !== "Next round"}
        className={panelClassName}
      >
        <ReplayNextRound battle={battle} isFinished={isFinished} />
      </Panel>
    </Tabs>
  );
};

/** Wide replay rails group each side's public fighters with their own next-round effects. */
export const ReplaySideDetails = ({
  battle,
  side,
  outcomes,
  isFinished,
}: {
  battle: ReturnedBattle;
  side: "left" | "right";
  outcomes?: ReplayFighterOutcomes;
  isFinished: boolean;
}) => (
  <section
    aria-label={side === "left" ? "Blue side details" : "Red side details"}
    // biome-ignore lint/a11y/noNoninteractiveTabindex: Focus lets keyboard users scroll long fighter and effect lists in browsers that do not focus scroll containers.
    tabIndex={0}
    className={cn(
      "@container min-h-0 w-full max-w-[52rem] min-w-0 space-y-3 overflow-y-auto overscroll-contain p-1",
      side === "left" ? "justify-self-end" : "justify-self-start",
    )}
  >
    {battle.usersState
      .filter((user) => !user.hidden && user.direction === side)
      .map((user) => (
        <ReplayFighterDetails
          key={user.userId}
          battle={battle}
          user={user}
          outcomes={outcomes}
          isFinished={isFinished}
        />
      ))}
  </section>
);
