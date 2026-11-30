"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import { SB_SFX, type SbSfx } from "@/drizzle/constants";
import { useSilentBladeRun } from "@/hooks/useSilentBladeRun";
import ContentBox from "@/layout/ContentBox";
import { useGameSettings } from "@/layout/GameSettings";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { QUEST_LOGBOOK_HREF, QuestChallengeRoute } from "@/layout/QuestChallenge";
import { SilentBladeChallenge } from "@/layout/SilentBladeChallenge";
import { LeaderboardButton, sbContractName } from "@/layout/SilentBladeHud";
import { SilentBladeLobby } from "@/layout/SilentBladeLobby";
import { SilentBladePlayfield } from "@/layout/SilentBladePlayfield";
import { resolveSpriteAppearance } from "@/libs/lpc/appearance";
import { findQuestChallenge } from "@/libs/quest/challenge";
import { sbElusiveBounty } from "@/libs/silentBlade/content";
import { sbElusiveTaken } from "@/libs/silentBlade/progress";
import { tdDailyDutyDone, tdDailyReward } from "@/libs/towerDefense/balance";
import { playPreloadedAudio, preloadAudioBuffers, savedSfxVolume } from "@/utils/audio";
import { getUtcDayKey, getUtcWeekKey, nextUtcDayAt } from "@/utils/time";
import { useUserDataSelector } from "@/utils/UserContext";
import type { SpriteAppearance } from "@/validators/lpc";

/** Render the Silent Blade screen independently of its route adapter. */
export function SilentBladeScreen() {
  const {
    data: user,
    isSignedIn,
    isClerkLoaded,
    status,
    timeDiff,
  } = useUserDataSelector((profile) => ({
    userId: profile.userId,
    level: profile.level,
    villageId: profile.villageId,
    silentBladeDutyAt: profile.silentBladeDutyAt,
    silentBladeElusiveAt: profile.silentBladeElusiveAt,
    gender: profile.gender,
    spriteBodyStyle: profile.spriteBodyStyle,
    attributes: profile.attributes,
    items: profile.items,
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
  const run = useSilentBladeRun(user?.userId);
  const { data: assets } = api.misc.getAllGameAssetNames.useQuery({
    ids: Object.values(SB_SFX),
  });
  const { sfxOn, setSfxEnabled } = useGameSettings(user);
  const sounds = useMemo(() => {
    const urls = new Map<SbSfx, string>();
    for (const [cue, id] of Object.entries(SB_SFX) as [SbSfx, string][]) {
      const url = assets?.find((asset) => asset.id === id)?.url;
      if (url) urls.set(cue, url);
    }
    return urls;
  }, [assets]);
  useEffect(() => {
    if (sfxOn && sounds.size > 0) void preloadAudioBuffers([...sounds.values()]);
  }, [sfxOn, sounds]);
  const playSound = (cue: SbSfx, volume: number) => {
    const url = sounds.get(cue);
    if (sfxOn && url) void playPreloadedAudio(url, savedSfxVolume() * volume);
  };
  const appearance = useMemo(
    () =>
      user
        ? resolveSpriteAppearance({
            gender: user.gender,
            spriteBodyStyle: user.spriteBodyStyle,
            attributes: user.attributes,
            items: user.items,
          })
        : GUEST_APPEARANCE,
    [user],
  );
  // One server-adjusted clock reading names the daily and elusive contracts and decides
  // what is still open today, so they always agree. It is read after hydration, so the
  // prerendered page and the browser agree, and again at UTC midnight and whenever the
  // tab becomes visible, since a background tab's timer can fire late.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const current = new Date(Date.now() - timeDiff);
      setNow(current);
      timer = setTimeout(refresh, nextUtcDayAt(current).getTime() - current.getTime());
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [timeDiff]);
  const day = now ? getUtcDayKey(now) : null;
  const week = now ? getUtcWeekKey(now) : null;
  const { data: standings, isPending: isLoadingStandings } =
    api.silentBlade.getVillageStandings.useQuery(
      { week: week ?? "2000-01-03" },
      { enabled: !!week && run.phase === "lobby" },
    );

  // A signed-in player's contracts are signed and claimed, so their lobby waits for the
  // profile; visitors who look signed out get the guest lobby at once, which is also what
  // the prerendered page holds.
  if (isSignedIn && (!isClerkLoaded || (!user && status === "pending")))
    return <Loader explanation="Loading your infiltrator..." />;

  if (run.phase === "lobby") {
    const lobby = (
      <ContentBox
        title="Silent Blade"
        subtitle={
          user
            ? "Infiltrate outlaw camps for your village"
            : "Free to play in your browser"
        }
        defaultBackHref="/minigames"
        topRightContent={<LeaderboardButton size="sm" variant="default" />}
      >
        <SilentBladeLobby
          progress={run.progress}
          day={day ?? ""}
          week={week ?? ""}
          elusiveTaken={
            user
              ? sbElusiveTaken(user.silentBladeElusiveAt, now ?? new Date(0))
              : run.progress.elusiveWeek === week
          }
          bounty={user ? sbElusiveBounty(user.level) : null}
          standings={standings?.villages}
          previousStandings={standings?.previous}
          isLoadingStandings={!!week && isLoadingStandings}
          villageId={user?.villageId}
          isGuest={!user}
          isLoading={run.isLoadingProgress}
          isStarting={run.isStarting}
          isTraining={run.isTraining}
          daily={
            user
              ? {
                  reward: tdDailyReward(user.level),
                  done: tdDailyDutyDone(user.silentBladeDutyAt, now ?? new Date(0)),
                  hasVillage: !!user.villageId,
                }
              : null
          }
          onStart={(level) => void run.start(level)}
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
            ? findQuestChallenge(user, request, "win_silent_blade")
            : null;
          return user ? (
            <ContentBox
              title="Silent Infiltration"
              subtitle="Take down the camp's marked outlaws"
              defaultBackHref={QUEST_LOGBOOK_HREF}
            >
              <SilentBladeChallenge
                challenge={challenge}
                isStarting={run.isStarting}
                onStart={() => {
                  if (!challenge) return;
                  void run.start(
                    {
                      kind: "contract",
                      region: challenge.objective.region,
                      index: challenge.objective.contract - 1,
                    },
                    request,
                  );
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
    <ContentBox
      title={run.hud?.challenge ? "Silent Infiltration" : "Silent Blade"}
      subtitle={run.hud ? sbContractName(run.hud.config.level) : "Infiltrating"}
      defaultBackHref="/minigames"
      onBack={run.leave}
      padding={false}
    >
      <SilentBladePlayfield
        run={run}
        Arena={SilentBladeArena}
        appearance={appearance}
        sfxOn={!!sfxOn}
        onSound={setSfxEnabled}
        playSound={playSound}
        onContract={(level) => void run.start(level)}
        resultsFooter={
          user ? undefined : (
            <p className="text-muted-foreground text-sm text-balance">
              <Link href="/signup" className="font-semibold underline">
                Create a free account
              </Link>{" "}
              to keep your marks on every device and earn the daily Shadow Den report.
            </p>
          )
        }
      />
    </ContentBox>
  );
}

/** A guest's infiltrator: an original dark hooded outfit, no village marks. */
const GUEST_APPEARANCE: SpriteAppearance = {
  version: 1,
  body: "male",
  layers: [
    { profile: "body", color: "light" },
    { profile: "head-hard", color: "light", eyes: "brown" },
    { profile: "shirt", color: "black" },
    { profile: "pants", color: "black" },
    { profile: "tabi", color: "black" },
    { profile: "hooded-cloak", color: "black" },
    { profile: "scarf", color: "red" },
    { profile: "dagger", color: "silver", slot: "HAND" },
  ],
};

// Load the renderer only once a contract starts
const SilentBladeArena = dynamic(
  () => import("@/layout/SilentBlade").then((module) => module.SilentBladeArena),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center">
        <Loader explanation="Scouting the camp..." />
      </div>
    ),
  },
);
