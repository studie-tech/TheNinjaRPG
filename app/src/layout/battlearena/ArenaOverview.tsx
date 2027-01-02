"use client";

import { ChevronRight, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  IMG_ARENA_MODE_ARENA,
  IMG_ARENA_MODE_PYRAMID,
  IMG_ARENA_MODE_RANKED,
  IMG_ARENA_MODE_SPARRING,
  IMG_ARENA_MODE_TRAINING,
  IMG_MISSION_PVP,
  RANKED_LEGEND_LP_REQUIREMENT,
} from "@/drizzle/constants";
import { useAutoCombatSetting } from "@/hooks/combat";
import { useLoadoutNames } from "@/hooks/useLoadoutNames";
import { BattleSetupControls } from "@/layout/battlearena/BattleSetupPanel";
import Image from "@/layout/Image";
import { type ArenaMode, rankedProgress, sparExamProgress } from "@/libs/battleArena";
import { cn } from "@/libs/shadui";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Every arena mode as a card with its current status and a way in. */
export function ArenaOverview({ onOpen }: ArenaOverviewProps) {
  const { data: userData, canReadAccount } = useRequiredUserDataSelector((u) => ({
    dailyArenaFights: u.dailyArenaFights,
    tutorialOn: u.tutorialOn,
    tutorialStep: u.tutorialStep,
    level: u.level,
    rankedLp: u.rankedLp,
    userId: u.userId,
    userQuests: u.userQuests,
    questData: u.questData,
  }));
  const [isSetupOpen, setIsSetupOpen] = useState(false);
  const [isAutoCombat] = useAutoCombatSetting();
  const loadoutNames = useLoadoutNames();
  // Reads that do not depend on the settled profile start beside getUser.
  const { data: opponents, isError: opponentsError } =
    api.profile.getAllAiNames.useQuery(
      { arenaOnly: true },
      { enabled: canReadAccount },
    );
  const { data: challenges, isError: challengesError } =
    api.sparring.getUserChallenges.useQuery(undefined, {
      staleTime: 5000,
      enabled: canReadAccount,
    });
  const { data: towers, isError: towersError } = api.quests.specificQuests.useQuery(
    { level: userData?.level ?? 0, questType: "battlepyramid" },
    { enabled: !!userData },
  );
  const { data: season, isError: seasonError } = api.pvpRank.getCurrentSeason.useQuery(
    undefined,
    {
      enabled: canReadAccount,
    },
  );
  const { data: topPlayersLP } = api.pvpRank.getCurrentTopPlayers.useQuery(undefined, {
    enabled: !!userData && userData.rankedLp >= RANKED_LEGEND_LP_REQUIREMENT,
    staleTime: 300_000,
  });
  const { data: quick, isError: quickError } = api.quickPvp.status.useQuery(undefined, {
    enabled: canReadAccount,
    staleTime: 15000,
  });
  const { data: queueCount } = api.pvpRank.getRankedQueueCount.useQuery(undefined, {
    enabled: canReadAccount,
  });
  const { data: activeTrial, isError: trialError } = api.trial.getActive.useQuery(
    undefined,
    { enabled: canReadAccount },
  );

  if (!userData) return null;

  const level = userData.level;
  const bestMatch = opponents?.reduce<(typeof opponents)[number] | undefined>(
    (best, ai) =>
      !best || Math.abs(ai.level - level) < Math.abs(best.level - level) ? ai : best,
    undefined,
  );
  const waiting =
    challenges?.filter(
      (c) => c.receiverId === userData.userId && c.status === "PENDING",
    ).length ?? 0;
  const exam = sparExamProgress(userData);
  const climbing = userData.userQuests?.find(
    (uq) => !uq.endAt && uq.quest?.questType === "battlepyramid",
  );
  const ranked = rankedProgress(userData.rankedLp, topPlayersLP);
  const setupSummary = [
    loadoutNames.jutsu && `Jutsu: ${loadoutNames.jutsu}`,
    loadoutNames.item && `Items: ${loadoutNames.item}`,
    isTutorialActive(userData)
      ? `Tutorial fights: manual · Other fights: auto ${isAutoCombat ? "on" : "off"}`
      : `Auto combat ${isAutoCombat ? "on" : "off"}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const cards: OverviewCard[] = [
    {
      mode: "Arena",
      title: "Arena",
      image: IMG_ARENA_MODE_ARENA,
      description: "Fight creatures picked for your level.",
      status: opponents
        ? bestMatch
          ? `Best match: ${bestMatch.username} · Lv ${bestMatch.level}`
          : "No opponents listed"
        : opponentsError
          ? null
          : undefined,
      statusMuted: !bestMatch,
      detail: `Fights today: ${userData.dailyArenaFights}`,
      action: "Choose opponent",
      wide: true,
    },
    {
      mode: "Trials",
      title: "Trials",
      image: activeTrial?.trial.image ?? IMG_ARENA_MODE_PYRAMID,
      description:
        "Defeat scaling bosses through level 10 and compete on the final boss speed leaderboard.",
      status:
        activeTrial === undefined
          ? trialError
            ? null
            : undefined
          : activeTrial
            ? `Active: ${activeTrial.trial.name}`
            : "No active Trial · Browse Trial History",
      statusMuted: !activeTrial,
      detail: activeTrial
        ? `${activeTrial.progress.clearedLevels.length} / ${activeTrial.trial.bosses.length * 10} stages cleared`
        : null,
      action: "Enter Trials",
    },
    {
      mode: "Sparring",
      title: "Sparring",
      image: IMG_ARENA_MODE_SPARRING,
      description: "Challenge other ninja. Wins count for exams and badges.",
      status: challenges
        ? waiting > 0
          ? `${waiting} ${waiting === 1 ? "challenge" : "challenges"} waiting`
          : "No challenges waiting"
        : challengesError
          ? null
          : undefined,
      statusMuted: waiting === 0,
      detail: exam
        ? `${exam.questName}: ${exam.done} / ${exam.target} spars won`
        : null,
      action: "Find opponents",
    },
    {
      mode: "Battle Pyramid",
      title: "Battle Pyramid",
      image: IMG_ARENA_MODE_PYRAMID,
      description: "Climb a tower floor by floor, one tower at a time.",
      status: climbing
        ? `Climbing ${climbing.quest.name}`
        : towers
          ? `${towers.length} ${towers.length === 1 ? "tower" : "towers"} open to you`
          : towersError
            ? null
            : undefined,
      statusMuted: !climbing && towers?.length === 0,
      detail: null,
      action: "See towers",
    },
    {
      mode: "PVP Rank",
      title: "Ranked PvP",
      image: IMG_ARENA_MODE_RANKED,
      description: "Equal stats and a ranked loadout. Climb the divisions.",
      status:
        season === undefined
          ? seasonError
            ? null
            : undefined
          : !season
            ? "No season running"
            : season.paused
              ? "Season paused"
              : userData.rankedLp === 0
                ? "Not entered this season"
                : `${ranked.division} · ${userData.rankedLp} LP · ${queueCount ?? 0} in queue`,
      statusMuted: !season || season.paused || userData.rankedLp === 0,
      detail: null,
      action: "Open ranked",
    },
    {
      mode: "Quick PvP",
      title: "Quick PvP",
      image: IMG_MISSION_PVP,
      description:
        "Use your own loadout at capped stats. Open-world PvP rewards and risks apply.",
      status: quick
        ? quick.enabled
          ? `${quick.count} in queue`
          : "Queue closed"
        : quickError
          ? null
          : undefined,
      statusMuted: !quick?.enabled,
      detail: "Chunin and above",
      action: "Open Quick PvP",
    },
    {
      mode: "Training",
      title: "Training dummy",
      image: IMG_ARENA_MODE_TRAINING,
      description: "Set the dummy's stats and test your jutsu with no risk.",
      status: "Practice, no rewards",
      detail: null,
      action: "Set up dummy",
      wide: true,
      quiet: true,
    },
  ];

  return (
    <div className="@container flex flex-col gap-3 p-3">
      <div className="grid gap-3 @min-[600px]:grid-cols-2">
        {cards.map((card) => (
          <ModeCard key={card.mode} card={card} onOpen={onOpen} />
        ))}
      </div>
      <div className="bg-muted/50 flex items-center gap-3 rounded-xl border px-3 py-2 text-sm">
        <b className="shrink-0 @max-[600px]:sr-only">Your setup</b>
        <span className="text-muted-foreground min-w-0 flex-1">{setupSummary}</span>
        <Button variant="outline" className="h-11" onClick={() => setIsSetupOpen(true)}>
          <SlidersHorizontal className="mr-2 h-4 w-4" aria-hidden /> Change
        </Button>
      </div>
      <Sheet open={isSetupOpen} onOpenChange={setIsSetupOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[85dvh] rounded-t-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
          // Strict containment would ignore the content's height; keep it content-sized.
          style={{ contain: "layout paint" }}
        >
          <SheetTitle className="mb-3">Your setup</SheetTitle>
          <div className="flex flex-col gap-3">
            <BattleSetupControls autoCombat />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function ModeCard({
  card,
  onOpen,
}: {
  card: OverviewCard;
  onOpen: (mode: ArenaMode) => void;
}) {
  return (
    <article
      className={cn(
        // On phones the card is one compact row and its button covers the whole card.
        "bg-card relative flex items-center gap-3 rounded-xl border p-3 @min-[600px]:items-stretch",
        card.wide ? "@min-[600px]:col-span-2" : "",
        "flex-row @min-[600px]:flex-col",
        card.wide && "@min-[600px]:flex-row",
      )}
    >
      <div
        aria-hidden
        className={cn(
          "bg-muted relative shrink-0 overflow-hidden rounded-lg",
          "h-14 w-14 @min-[600px]:h-20 @min-[600px]:w-full",
          card.wide && "@min-[600px]:h-auto @min-[600px]:w-56",
        )}
      >
        <Image
          src={card.image}
          alt=""
          width={512}
          height={342}
          className="absolute inset-0 h-full w-full object-cover"
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 @min-[600px]:gap-1">
        <h2 className="text-base font-bold @min-[600px]:text-lg">{card.title}</h2>
        <p className="text-muted-foreground @min-[600px]:text-foreground text-xs @min-[600px]:text-sm">
          {card.description}
        </p>
        {card.status === undefined ? (
          // Holds the line its read fills, so the cards below stay put under a finger.
          <p aria-hidden className={cn(STATUS_CLASS, "text-transparent select-none")}>
            <span className="bg-foreground/15 animate-pulse rounded-md motion-reduce:animate-none">
              Loading status
            </span>
          </p>
        ) : (
          <p
            className={cn(
              STATUS_CLASS,
              card.quiet || card.statusMuted || card.status === null
                ? "text-muted-foreground"
                : "text-primary",
            )}
          >
            {card.status ?? "Status unavailable"}
          </p>
        )}
        {card.detail && <p className="text-muted-foreground text-xs">{card.detail}</p>}
        <span className="flex-1" />
        <Button
          id={`tutorial-battlearena-mode-${card.mode.replace(" ", "-")}`}
          variant={card.quiet ? "outline" : "default"}
          className="mt-2 h-11 @max-[600px]:absolute @max-[600px]:inset-0 @max-[600px]:z-10 @max-[600px]:mt-0 @max-[600px]:h-auto @max-[600px]:rounded-xl @max-[600px]:border-0 @max-[600px]:bg-transparent @max-[600px]:text-transparent @max-[600px]:shadow-none @max-[600px]:hover:bg-black/5"
          onClick={() => onOpen(card.mode)}
        >
          {card.action}
        </Button>
      </div>
      <ChevronRight
        aria-hidden
        className="text-muted-foreground h-5 w-5 shrink-0 @min-[600px]:hidden"
      />
    </article>
  );
}

const STATUS_CLASS = "text-xs font-semibold @min-[600px]:text-sm";

type OverviewCard = {
  mode: ArenaMode;
  title: string;
  image: string;
  description: string;
  /** Undefined while the read behind it loads; null when that read fails. */
  status: string | null | undefined;
  /** Mutes empty or inactive status text without dimming the card's action button. */
  statusMuted?: boolean;
  detail: string | null;
  action: string;
  wide?: boolean;
  quiet?: boolean;
};

interface ArenaOverviewProps {
  onOpen: (mode: ArenaMode) => void;
}
