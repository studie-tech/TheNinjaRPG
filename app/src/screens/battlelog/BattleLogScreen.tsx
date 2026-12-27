"use client";

import { Flag, Lock, Maximize2, Minimize2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button, buttonVariants } from "@/components/ui/button";
import { PortalContainerContext } from "@/components/ui/portal-container";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useCombatPreferences } from "@/hooks/combat";
import { useBattleReplay } from "@/hooks/useBattleReplay";
import { useFullscreenStage } from "@/hooks/useFullscreenStage";
import { useWorldStage } from "@/hooks/useWorldStage";
import { BattleOutcomeLabel } from "@/layout/BattleOutcomeLabel";
import CombatHistory from "@/layout/CombatHistory";
import ContentBox from "@/layout/ContentBox";
import { EmptyState } from "@/layout/EmptyState";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import NavTabs from "@/layout/NavTabs";
import ReportUser from "@/layout/Report";
import { UserCombatSettings } from "@/layout/UserCombatSettings";
import { privateBattleReason } from "@/libs/battlePrivacy";
import { cn } from "@/libs/shadui";
import {
  BattleReplayPlayer,
  BattleReplayUpdates,
} from "@/screens/battlelog/BattleReplay";
import type { ReplayFighterOutcomes } from "@/screens/battlelog/ReplayFighters";
import { useRequiredUserData } from "@/utils/UserContext";
import "../../styles/layout-sector.css";
import "../../styles/world-playfield.css";

/** Spectate saved public actions without mounting combat drivers or touching a fighter's state. */
export function BattleLogScreen({ params }: { params: { battleid: string } }) {
  const battleId = params.battleid;
  const [tab, setTab] = useState("Replay");
  const config = useCombatPreferences();
  const { setStageElement, element, isFullscreen, toggle, exit } = useFullscreenStage();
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
    // A private battle's refusal is explained below rather than toasted.
    { enabled: !!battleId, staleTime: 0, meta: { explainsPrivateBattle: true } },
  );
  const entry = history.data;
  const outcomes = useMemo<ReplayFighterOutcomes>(
    () =>
      entry
        ? {
            [entry.attackedId]: entry.attackerOutcome,
            [entry.defenderId]: entry.defenderOutcome,
          }
        : {},
    [entry],
  );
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

  const privacy =
    privateBattleReason(replay.query.error) || privateBattleReason(history.error);

  // Release the sector renderer while the public battlefield owns the world stage.
  const staged = useWorldStage(isFullscreen && !privacy);
  const immersive = isFullscreen && tab === "Replay";

  // A refused private battle replaces the stage with a page notice, so hand the screen back.
  useEffect(() => {
    if (privacy) exit();
  }, [exit, privacy]);

  if (privacy) {
    return (
      <ContentBox
        title="Spectate"
        subtitle={privacy === "spar" ? "Private spar" : "Private battle"}
        defaultBackHref="/profile"
      >
        <EmptyState
          icon={Lock}
          title={
            privacy === "spar"
              ? "This spar is private"
              : "This War Commander fight is private"
          }
          description={
            privacy === "spar"
              ? "Its fighters did not open it to spectators, so only they can watch the replay or read the battle log."
              : "Only the player who fought the War Commander and moderators can watch the replay or read the battle log."
          }
          action={
            <Link href="/colosseum" className={buttonVariants()}>
              Watch open battles
            </Link>
          }
        />
      </ContentBox>
    );
  }

  return (
    <PortalContainerContext value={isFullscreen ? element : null}>
      <div
        ref={setStageElement}
        className={cn(
          isFullscreen && "world-scene world-preview overflow-hidden",
          isFullscreen && !staged && "fixed inset-0 z-[100] h-dvh",
          isFullscreen && !immersive && "p-3",
        )}
      >
        <div className={cn(isFullscreen && "h-full min-h-0")}>
          <Tabs
            value={tab}
            onValueChange={setTab}
            className={cn(isFullscreen && "h-full min-h-0")}
          >
            <ContentBox
              title="Spectate"
              hideTitle={immersive}
              className={cn(
                immersive && "replay-window world-battle relative",
                isFullscreen && "flex h-full min-h-0 max-w-none flex-col sm:max-w-none",
              )}
              contentClassName={cn(
                isFullscreen && "min-h-0 flex-1 overflow-hidden shadow-none",
                immersive && "bg-transparent",
              )}
              padding={!isFullscreen}
              noBorder={isFullscreen}
              subtitle={
                isFullscreen
                  ? undefined
                  : date
                    ? `Battle from ${date}`
                    : history.isError
                      ? "Could not load this battle"
                      : history.isPending
                        ? "Loading..."
                        : "Battle not found"
              }
              defaultBackHref={immersive ? undefined : "/profile"}
              topRightItems={[
                {
                  key: "views",
                  priority: isFullscreen ? 0 : 1,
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
                  key: "settings",
                  priority: 1,
                  node: (
                    <div className="flex items-center px-1">
                      <UserCombatSettings
                        config={config}
                        userData={userData}
                        spectator
                        world={immersive}
                        supportsBattleFocus={false}
                      />
                    </div>
                  ),
                },
                {
                  key: "fullscreen",
                  priority: isFullscreen ? -1 : 1,
                  node: (
                    <div className="flex items-center px-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-10 w-10"
                        aria-label={isFullscreen ? "Exit full window" : "Full window"}
                        title={isFullscreen ? "Exit full window" : "Full window"}
                        aria-pressed={isFullscreen}
                        onClick={toggle}
                      >
                        {isFullscreen ? (
                          <Minimize2 className="h-5 w-5" />
                        ) : (
                          <Maximize2 className="h-5 w-5" />
                        )}
                      </Button>
                    </div>
                  ),
                },
                {
                  key: "report",
                  priority: 0,
                  node: otherUser && (
                    <div className="flex items-center px-1">
                      <ReportUser
                        button={<Flag className="h-5 w-5" />}
                        label="Report battle"
                        className={cn(
                          buttonVariants({ variant: "outline", size: "icon" }),
                          "h-10 w-10",
                        )}
                        system="battle_log"
                        user={otherUser}
                        content={{
                          id: battleId,
                          title: "Report Battle Log",
                          content:
                            "Reporting this battle log keeps it available for 72 hours so a moderator can review it.",
                        }}
                      />
                    </div>
                  ),
                },
              ]}
            >
              <TabsContent
                value="Replay"
                forceMount
                hidden={tab !== "Replay"}
                className={cn(isFullscreen && "mt-0 h-full min-h-0")}
              >
                <BattleReplayPlayer
                  userData={userData}
                  key={battleId}
                  battleId={battleId}
                  isActive={tab === "Replay"}
                  replay={replay}
                  outcomes={outcomes}
                  isFullscreen={isFullscreen}
                  onOpenLog={() => setTab("Log")}
                />
              </TabsContent>
              <TabsContent
                value="Log"
                className={cn(
                  isFullscreen && "mt-0 h-full overflow-y-auto overscroll-contain",
                )}
              >
                {entry && (entry.attackerOutcome || entry.defenderOutcome) && (
                  <section aria-label="Battle results" className="mb-3">
                    <dl className="flex flex-wrap gap-3 text-sm">
                      {[
                        {
                          id: entry.attackedId,
                          name: entry.attacker?.username ?? "Attacker",
                          outcome: entry.attackerOutcome,
                        },
                        {
                          id: entry.defenderId,
                          name: entry.defender?.username ?? "Defender",
                          outcome: entry.defenderOutcome,
                        },
                      ]
                        .filter(({ outcome }) => outcome)
                        .map(({ id, name, outcome }) => (
                          <div
                            key={id}
                            className="flex items-center gap-2 rounded-md border px-3 py-2"
                          >
                            <dt>{name}</dt>
                            <dd>
                              <BattleOutcomeLabel outcome={outcome} />
                            </dd>
                          </div>
                        ))}
                    </dl>
                  </section>
                )}
                <BattleReplayUpdates replay={replay} />
                {(replay.query.isPending ||
                  (replay.query.hasNextPage && !replay.query.isFetchNextPageError)) && (
                  <Loader explanation="Loading battle log" />
                )}
                {/* Wait for the replay read so recorded battles reuse its entries and private spars are rejected first. */}
                {!replay.query.isPending && (
                  <CombatHistory
                    defaultDark={isFullscreen}
                    key={battleId}
                    battleId={battleId}
                    entries={replay.query.isFetchNextPageError ? undefined : logEntries}
                    fallbackEntries={logEntries}
                  />
                )}
              </TabsContent>
            </ContentBox>
          </Tabs>
        </div>
      </div>
    </PortalContainerContext>
  );
}
