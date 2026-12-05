"use client";

import { Flag, Maximize2, Minimize2 } from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { PortalContainerContext } from "@/components/ui/portal-container";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useCombatPreferences } from "@/hooks/combat";
import { useBattleReplay } from "@/hooks/useBattleReplay";
import { useFullscreenStage } from "@/hooks/useFullscreenStage";
import { BattleResultSummary } from "@/layout/BattleOutcomeLabel";
import CombatHistory from "@/layout/CombatHistory";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import NavTabs from "@/layout/NavTabs";
import ReportUser from "@/layout/Report";
import { UserCombatSettings } from "@/layout/UserCombatSettings";
import { cn } from "@/libs/shadui";
import {
  BattleReplayPlayer,
  BattleReplayUpdates,
} from "@/screens/battlelog/BattleReplay";
import { useRequiredUserData } from "@/utils/UserContext";

/** Spectate saved public actions without mounting combat drivers or touching a fighter's state. */
export function BattleLogScreen({ params }: { params: { battleid: string } }) {
  const battleId = params.battleid;
  const [tab, setTab] = useState("Replay");
  const config = useCombatPreferences();
  const fullscreen = useFullscreenStage();
  const replay = useBattleReplay(battleId);
  const logEntries = useMemo(
    () =>
      replay.entries.length > 0
        ? replay.entries.filter(
            (row) => row.actionId !== "start" && row.replay?.kind !== "start",
          )
        : undefined,
    [replay.entries],
  );
  const { data: userData } = useRequiredUserData();
  const history = api.combat.getBattleHistoryEntry.useQuery(
    { battleId },
    { enabled: !!battleId, staleTime: 0 },
  );
  const entry = history.data;
  const attackerId = entry?.attacker?.userId;
  const viewerId = userData?.userId;
  const otherUser = attackerId === viewerId ? entry?.defender : entry?.attacker;
  const date = entry?.createdAt?.toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <PortalContainerContext value={fullscreen.isFullscreen ? fullscreen.element : null}>
      <div
        ref={fullscreen.setStageElement}
        className={cn(
          fullscreen.isFullscreen &&
            "bg-background fixed inset-0 z-[100] overflow-y-auto p-3 sm:p-6",
        )}
      >
        <div className={cn(fullscreen.isFullscreen && "mx-auto max-w-7xl")}>
          <Tabs value={tab} onValueChange={setTab}>
            <ContentBox
              title="Spectate"
              subtitle={
                date
                  ? `Battle from ${date}`
                  : history.isError
                    ? "Could not load this battle"
                    : history.isPending
                      ? "Loading..."
                      : "Battle not found"
              }
              defaultBackHref="/profile"
              topRightItems={[
                {
                  key: "views",
                  priority: 1,
                  node: (
                    <NavTabs
                      current={tab}
                      options={["Replay", "Log"]}
                      setValue={setTab}
                      remember={false}
                      accessibleTabs
                      label="Battle view"
                    />
                  ),
                },
                {
                  key: "result",
                  priority: 1,
                  node: entry && <BattleResultSummary entry={entry} />,
                },
                {
                  key: "settings",
                  priority: 1,
                  node: (
                    <UserCombatSettings
                      config={config}
                      userData={userData}
                      spectator
                      supportsBattleFocus={false}
                    />
                  ),
                },
                {
                  key: "fullscreen",
                  priority: 1,
                  node: (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-10 w-10"
                      aria-label={
                        fullscreen.isFullscreen ? "Exit full screen" : "Full screen"
                      }
                      title={
                        fullscreen.isFullscreen ? "Exit full screen" : "Full screen"
                      }
                      aria-pressed={fullscreen.isFullscreen}
                      onClick={fullscreen.toggle}
                    >
                      {fullscreen.isFullscreen ? (
                        <Minimize2 className="h-5 w-5" />
                      ) : (
                        <Maximize2 className="h-5 w-5" />
                      )}
                    </Button>
                  ),
                },
                {
                  key: "report",
                  priority: 0,
                  node: otherUser && (
                    <ReportUser
                      button={<Flag className="h-4 w-4" />}
                      label="Report battle"
                      className="hover:bg-accent ml-2 flex size-11 items-center justify-center rounded-md border"
                      system="battle_log"
                      user={otherUser}
                      content={{
                        id: battleId,
                        title: "Report Battle Log",
                        content:
                          "Reporting this battle log keeps it available for 72 hours so a moderator can review it.",
                      }}
                    />
                  ),
                },
              ]}
            >
              <TabsContent value="Replay" forceMount hidden={tab !== "Replay"}>
                <BattleReplayPlayer
                  key={battleId}
                  battleId={battleId}
                  isActive={tab === "Replay"}
                  replay={replay}
                />
              </TabsContent>
              <TabsContent value="Log">
                <BattleReplayUpdates replay={replay} />
                {replay.query.hasNextPage && !replay.query.isFetchNextPageError && (
                  <Loader explanation="Loading battle log" />
                )}
                <CombatHistory
                  key={battleId}
                  battleId={battleId}
                  entries={logEntries}
                />
              </TabsContent>
            </ContentBox>
          </Tabs>
        </div>
      </div>
    </PortalContainerContext>
  );
}
