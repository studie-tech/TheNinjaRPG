"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { CS_SFX } from "@/drizzle/constants";
import { useChakraStormRun } from "@/hooks/useChakraStormRun";
import { useMinigameSounds } from "@/hooks/useMinigameSounds";
import { ChakraStormChallenge } from "@/layout/ChakraStormChallenge";
import { LeaderboardButton } from "@/layout/ChakraStormHud";
import { ChakraStormLobby } from "@/layout/ChakraStormLobby";
import { ChakraStormPlayfield } from "@/layout/ChakraStormPlayfield";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import { MinigameRun } from "@/layout/MinigameRun";
import { QUEST_LOGBOOK_HREF, QuestChallengeRoute } from "@/layout/QuestChallenge";
import { SystemIntroBanner } from "@/layout/SystemIntroBanner";
import { CS_STAGE_INFO, CS_STAGES, type CsStage } from "@/libs/chakraStorm/content";
import { csStageUnlocked } from "@/libs/chakraStorm/progress";
import {
  pickSpriteUser,
  resolveSpriteAppearance,
} from "@/libs/characterSprites/appearance";
import { dailyDutyReward } from "@/libs/dailyDutyExperience";
import { findQuestChallenge } from "@/libs/quest/challenge";
import { tdDailyDutyDone } from "@/libs/towerDefense/balance";
import { useUserDataSelector } from "@/utils/UserContext";

/** Render the chakraStorm screen independently of its route adapter. */
export function ChakraStormScreen() {
  const {
    data: user,
    isSignedIn,
    isClerkLoaded,
    status,
    timeDiff,
  } = useUserDataSelector((profile) => ({
    userId: profile.userId,
    level: profile.level,
    rank: profile.rank,
    villageId: profile.villageId,
    chakraStormDutyAt: profile.chakraStormDutyAt,
    ...pickSpriteUser(profile),
    musicOn: profile.musicOn,
    buttonSfxOn: profile.buttonSfxOn,
    sfxOn: profile.sfxOn,
    bloodlineId: profile.bloodlineId,
    isOutlaw: profile.isOutlaw,
    status: profile.status,
    userQuests: profile.userQuests,
    questData: profile.questData,
    sector: profile.sector,
    longitude: profile.longitude,
    latitude: profile.latitude,
  }));
  const run = useChakraStormRun(user?.userId);
  const { sfxOn, setSfxEnabled, playSound } = useMinigameSounds(CS_SFX, user);
  const appearance = useMemo(
    () => resolveSpriteAppearance(user ?? { gender: "Male" }),
    [user],
  );

  // The furthest open stage is chosen once the device's progress has loaded.
  const [stage, setStage] = useState<CsStage>("horizon");
  const chosen = useRef(false);
  const { progress } = run;
  useEffect(() => {
    if (
      chosen.current ||
      (progress.intel === 0 && Object.keys(progress.stages).length === 0)
    )
      return;
    chosen.current = true;
    // The furthest scouting region; Undercover is open to all and chosen on purpose.
    const open = CS_STAGES.filter(
      (id) => !CS_STAGE_INFO[id].endless && csStageUnlocked(progress, id),
    );
    setStage(open.at(-1) ?? "horizon");
  }, [progress]);

  // A signed-in player's runs are signed and claimed, so their lobby waits for the
  // profile; visitors who look signed out get the guest lobby at once, which is also what
  // the prerendered page holds.
  if (isSignedIn && (!isClerkLoaded || (!user && status === "pending")))
    return <Loader explanation="Loading your scout..." />;

  if (run.phase === "lobby") {
    const lobby = (
      <ContentBox
        title="Chakra Storm"
        subtitle={
          user ? "Scout Seichi for your village" : "Free to play in your browser"
        }
        defaultBackHref="/minigames"
        topRightContent={<LeaderboardButton size="sm" variant="default" />}
      >
        <SystemIntroBanner system="chakraStorm" />
        <ChakraStormLobby
          progress={progress}
          stage={stage}
          isGuest={!user}
          isLoading={run.isLoadingProgress}
          isStarting={run.isStarting}
          isTraining={run.isTraining}
          daily={
            user
              ? {
                  reward: dailyDutyReward(user.rank, user.level),
                  done: tdDailyDutyDone(
                    user.chakraStormDutyAt,
                    new Date(Date.now() - timeDiff),
                  ),
                  hasVillage: !!user.villageId,
                }
              : null
          }
          onStage={setStage}
          onStart={() => {
            playSound("dash", 0.4);
            void run.start(stage);
          }}
          onTrain={(id) =>
            void run.train(id).then((bought) => {
              if (bought) playSound("seal", 0.45);
            })
          }
        />
      </ContentBox>
    );
    // A quest challenge is opened from the logbook by its query; the prerendered page,
    // guests and visitors without one see the lobby.
    return (
      <QuestChallengeRoute
        lobby={lobby}
        render={(request) => {
          const challenge = user
            ? findQuestChallenge(user, request, "win_chakra_storm")
            : null;
          return user ? (
            <ContentBox
              title="Survive the Storm"
              subtitle="Hold out in the storm until the time is up"
              defaultBackHref={QUEST_LOGBOOK_HREF}
            >
              <ChakraStormChallenge
                challenge={challenge}
                isStarting={run.isStarting}
                onStart={() => {
                  if (!challenge) return;
                  playSound("dash", 0.4);
                  void run.start(challenge.objective.stage, request);
                }}
              />
            </ContentBox>
          ) : (
            lobby
          );
        }}
      />
    );
  }

  return (
    <MinigameRun
      title={run.hud?.config.challenge ? "Survive the Storm" : "Chakra Storm"}
      subtitle={run.hud ? CS_STAGE_INFO[run.hud.config.stage].name : "Scouting"}
      onBack={run.leave}
    >
      <ChakraStormPlayfield
        run={run}
        Arena={ChakraStormArena}
        appearance={appearance}
        sfxOn={!!sfxOn}
        onSound={setSfxEnabled}
        playSound={playSound}
        onScout={(next) => {
          setStage(next);
          void run.start(next);
        }}
      />
    </MinigameRun>
  );
}

// Load the renderer only once a run starts
const ChakraStormArena = dynamic(
  () => import("@/layout/ChakraStorm").then((module) => module.ChakraStormArena),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center">
        <Loader explanation="Loading battlefield..." />
      </div>
    ),
  },
);
