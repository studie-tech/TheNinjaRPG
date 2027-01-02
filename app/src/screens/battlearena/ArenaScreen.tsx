"use client";

import { useEffect } from "react";
import { api } from "@/app/_trpc/client";
import { TUTORIAL_ARENA_DUMMY_ID } from "@/drizzle/constants";
import { useLocalStorage } from "@/hooks/localstorage";
import { useNavigationRouter } from "@/hooks/navigation";
import { useTutorialStep } from "@/hooks/tutorial";
import { useArenaView } from "@/hooks/useArenaView";
import BanInfo from "@/layout/BanInfo";
import { ArenaMode } from "@/layout/battlearena/ArenaMode";
import { ArenaModeShell } from "@/layout/battlearena/ArenaModeShell";
import { ArenaOverview } from "@/layout/battlearena/ArenaOverview";
import { PyramidMode } from "@/layout/battlearena/PyramidMode";
import { QuickPvpMode } from "@/layout/battlearena/QuickPvpMode";
import { RankedMode } from "@/layout/battlearena/RankedMode";
import { SparringMode } from "@/layout/battlearena/SparringMode";
import { TrainingMode } from "@/layout/battlearena/TrainingMode";
import { TrialsMode } from "@/layout/battlearena/TrialsMode";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import { SystemIntroBanner } from "@/layout/SystemIntroBanner";
import { useRequireInVillage, useUserInfo } from "@/utils/UserContext";
import type { StatSchemaType } from "@/validators/combat";

/** The battle arena: an overview of its modes, or the mode named in the URL hash. */
export function ArenaScreen() {
  const router = useNavigationRouter();
  const { mode, openMode, openOverview } = useArenaView();
  const [aiId, setAiId] = useLocalStorage<string | undefined>(
    "arenaAI4",
    TUTORIAL_ARENA_DUMMY_ID,
  );
  const [statDistribution, setStatDistribution] = useLocalStorage<
    StatSchemaType | undefined
  >("statDistribution", undefined);

  // Ensure user is in village
  const { userData, access } = useRequireInVillage("/battlearena");

  // Every arena view shows the season and pending challenges. Neither depends on the
  // settled profile, so on a hard load they start beside getUser rather than after the
  // guards below; the views observe the same cached queries.
  const { canReadAccount } = useUserInfo();
  api.sparring.getUserChallenges.useQuery(undefined, {
    staleTime: 5000,
    enabled: canReadAccount,
  });
  api.pvpRank.getCurrentSeason.useQuery(undefined, { enabled: canReadAccount });

  // The tutorial's arena step fights the Academy Dummy in the Arena mode
  const { currentStep } = useTutorialStep();
  const isTutorialArena = currentStep?.advanceOn === "arenaStart";
  useEffect(() => {
    if (isTutorialArena && aiId !== TUTORIAL_ARENA_DUMMY_ID) {
      setAiId(TUTORIAL_ARENA_DUMMY_ID);
    }
  }, [isTutorialArena, aiId]);

  // Guards
  if (!access) return <Loader explanation="Accessing Battle Arena" />;
  if (!userData) return <Loader explanation="Loading user" />;
  if (userData.isBanned) return <BanInfo />;

  const view = mode;

  return (
    <ContentBox
      title="Battle Arena"
      subtitle={view ? MODE_SUBTITLES[view] : "Pick how you want to fight"}
      defaultBackHref="/village"
      onBack={view ? openOverview : () => router.push("/village")}
      padding={false}
    >
      <SystemIntroBanner system="battlepyramid" className="m-3" />
      {view === null ? (
        <ArenaOverview onOpen={openMode} />
      ) : (
        <ArenaModeShell mode={view} onSelect={openMode}>
          {view === "Arena" && (
            <ArenaMode
              aiId={isTutorialArena ? TUTORIAL_ARENA_DUMMY_ID : aiId}
              setAiId={setAiId}
            />
          )}
          {view === "Sparring" && <SparringMode />}
          {view === "Training" && (
            <TrainingMode
              statDistribution={statDistribution}
              setStatDistribution={setStatDistribution}
            />
          )}
          {view === "Quick PvP" && <QuickPvpMode />}
          {view === "PVP Rank" && <RankedMode />}
          {view === "Battle Pyramid" && <PyramidMode />}
          {view === "Trials" && <TrialsMode />}
        </ArenaModeShell>
      )}
    </ContentBox>
  );
}

const MODE_SUBTITLES = {
  Arena: "Fight creatures picked for your level",
  Trials: "Climb scaling boss gauntlets and race the final boss leaderboard",
  Sparring: "Spar with ninja from any village, with no consequences",
  Training: "An unbeatable dummy that self-destructs. Practice with no risk",
  "Quick PvP": "Capped stats, your current loadout and open-world rewards",
  "PVP Rank": "Equal stats, ranked loadout, climb the divisions",
  "Battle Pyramid": "Climb a tower floor by floor, one tower at a time",
} as const;
