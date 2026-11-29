"use client";

import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Crosshair,
  Crown,
  Dog,
  Flame,
  Footprints,
  Gem,
  Hand,
  Heart,
  Lock,
  type LucideIcon,
  Moon,
  Play,
  Shield,
  Skull,
  Star,
  Swords,
  Target,
  TreePine,
  Trophy,
  Wind,
  X,
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  SB_ICON_URLS,
  SB_KEYART_URL,
  SB_LOGO_URL,
  SB_REGION_IMAGE_URLS,
} from "@/drizzle/constants";
import Countdown from "@/layout/Countdown";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import { RewardChip } from "@/layout/MiniGameDailyDuty";
import { MiniGameGuestHero } from "@/layout/MiniGameGuestHero";
import { SbModifierChips, SbStars } from "@/layout/SilentBladeHud";
import {
  type SbVillageStanding,
  SilentBladeStandings,
} from "@/layout/SilentBladeStandings";
import { cn } from "@/libs/shadui";
import {
  SB_CONTRACTS,
  SB_ELUSIVE_STAR_SHARE,
  SB_GUARD_INFO,
  SB_GUARD_KINDS,
  SB_HEAT_LEVELS,
  SB_MODIFIER_INFO,
  SB_REGION_INFO,
  SB_REGIONS,
  SB_TRAINING,
  SB_TRAINING_INFO,
  SB_VILLAGE_POINTS,
  type SbGuardKind,
  type SbRegion,
  type SbTraining,
  sbHeatModifiers,
  sbTrainingCost,
} from "@/libs/silentBlade/content";
import { SB_LANDING_FAQ, SB_LANDING_STATS } from "@/libs/silentBlade/landing";
import {
  type SbLevelRef,
  sbDailyPlan,
  sbElusivePlan,
  sbLevelKey,
} from "@/libs/silentBlade/level";
import {
  type SbProgress,
  sbContractKey,
  sbContractOpen,
  sbHeatCleared,
  sbHeatKey,
  sbHeatOpen,
  sbNextContract,
  sbRegionOpen,
  sbTotalHeatStars,
  sbTotalStars,
} from "@/libs/silentBlade/progress";
import { nextUtcWeekAt } from "@/utils/time";

const TRAINING_ICONS: Record<SbTraining, LucideIcon> = {
  swiftness: Footprints,
  blend: Moon,
  vitality: Heart,
  smoke: Wind,
  reach: Hand,
  substitution: TreePine,
};

const GUARD_ICONS: Record<SbGuardKind, LucideIcon> = {
  watchman: Swords,
  sentry: Shield,
  hound: Dog,
  captain: Crown,
};

/**
 * Silent Blade between contracts: the day's shared contract, the week's elusive contract
 * and village standings, every region's contracts and heat levels with their stars, the
 * Shadow Den and the outlaws' ways, then the questions a new player asks. It renders in
 * the prerendered page, so search engines read the same text players do.
 */
export const SilentBladeLobby = (props: {
  progress: SbProgress;
  /** Today's date as the daily contract names it, `YYYY-MM-DD` in UTC. */
  day: string;
  /** This week's Monday, which names the elusive contract and the standings. */
  week: string;
  /** Whether this week's one elusive attempt is spent. */
  elusiveTaken: boolean;
  /** The elusive bounty a signed-in player would earn; null for a guest. */
  bounty: { ryo: number; prestige: number; villageTokens: number } | null;
  standings: SbVillageStanding[] | undefined;
  previousStandings?: {
    winners: { villageId: string; name: string }[];
    members: number;
  } | null;
  isLoadingStandings?: boolean;
  villageId?: string | null;
  isGuest: boolean;
  /** The signed-in player's progress is still loading. */
  isLoading?: boolean;
  isStarting?: boolean;
  isTraining?: boolean;
  /** The daily Shadow Den report for a signed-in player; null for a guest. */
  daily: {
    reward: { ryo: number; prestige: number; villageTokens: number };
    done: boolean;
    hasVillage: boolean;
  } | null;
  onStart: (level: SbLevelRef) => void;
  onTrain: (id: SbTraining) => void;
}) => {
  const busy = !!props.isStarting || !!props.isLoading;
  // The card whose start button was pressed shows that its contract is being prepared.
  const [pressed, setPressed] = useState<StartCard | null>(null);
  const startFrom = (card: StartCard | null, level: SbLevelRef) => {
    setPressed(card);
    props.onStart(level);
  };
  const preparing = (card: StartCard) => !!props.isStarting && pressed === card;
  const next = sbNextContract(props.progress);
  const nextRef: SbLevelRef = { kind: "contract", ...next };
  const dailyRef: SbLevelRef = { kind: "daily", day: props.day };
  const elusive = props.week ? (
    <ElusiveCard
      week={props.week}
      progress={props.progress}
      taken={props.elusiveTaken}
      bounty={props.bounty}
      hasVillage={!!props.daily?.hasVillage}
      disabled={busy}
      isStarting={preparing("elusive")}
      onStart={() => startFrom("elusive", { kind: "elusive", week: props.week })}
    />
  ) : (
    // The week is read after hydration, so the prerendered page holds the open card's
    // height: its button sits below the text under about 430px of lobby (36rem), and
    // its rules take two lines instead of three from about 550px (46rem).
    <div
      aria-hidden
      className="bg-muted/60 h-[11.6rem] animate-pulse rounded-xl border-2 @[36rem]:h-[8.85rem] @[46rem]:h-[7.6rem]"
    />
  );
  return (
    <div className="@container space-y-5">
      {props.isGuest ? (
        <MiniGameGuestHero
          id="sb"
          name="Silent Blade"
          logo={{ src: SB_LOGO_URL, width: 480, height: 346 }}
          background={SB_KEYART_URL}
          title="Strike unseen"
          description="Slip into outlaw camps across Seichi, stay out of every guard's cone of sight, hide in the bushes and take down your marked targets from behind. One finger, a few seconds a contract, and a new camp to share every day."
          stats={[
            { value: `${SB_LANDING_STATS.contracts}`, label: "contracts" },
            { value: `${SB_LANDING_STATS.regions}`, label: "regions" },
            { value: `${SB_LANDING_STATS.techniques}`, label: "techniques" },
          ]}
          benefit={{
            title: "Daily Shadow Den report",
            description:
              "Signed-in infiltrators earn ryo, prestige and village tokens once a day for clearing the daily contract. Every contract is verified by the server.",
          }}
          disabled={busy}
          isStarting={props.isStarting}
          onPlay={() => props.onStart(nextRef)}
        />
      ) : (
        <>
          <DailyCard
            day={props.day}
            progress={props.progress}
            daily={props.daily}
            disabled={busy}
            isStarting={preparing("daily")}
            onStart={() => startFrom("daily", dailyRef)}
          />
          {elusive}
          <ContinueCard
            progress={props.progress}
            level={nextRef}
            disabled={busy}
            isStarting={preparing("next")}
            onStart={() => startFrom("next", nextRef)}
          />
        </>
      )}
      {props.isGuest && (
        <DailyCard
          day={props.day}
          progress={props.progress}
          daily={null}
          disabled={busy}
          isStarting={preparing("daily")}
          onStart={() => startFrom("daily", dailyRef)}
        />
      )}
      {props.isGuest && elusive}

      <section aria-labelledby="sb-villages" className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="sb-villages" className="text-xl font-bold">
            Village standings this week
          </h2>
          <Link
            href="/silentBlade/leaderboard"
            className="text-muted-foreground flex items-center gap-1 text-sm font-semibold hover:underline"
          >
            <Trophy className="h-4 w-4" />
            All leaderboards
          </Link>
        </div>
        <SilentBladeStandings
          standings={props.standings}
          isLoading={props.isLoadingStandings}
          villageId={props.villageId}
          previous={props.previousStandings}
          brief
        />
      </section>

      {/* Regions and their contracts: every tile starts its contract at once. */}
      <section aria-labelledby="sb-contracts" className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="sb-contracts" className="text-xl font-bold">
            Contracts across Seichi
          </h2>
          <span className="text-muted-foreground flex items-center gap-3 text-sm font-semibold">
            <span className="flex items-center gap-1" title="Contract stars">
              <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
              {sbTotalStars(props.progress)} / {SB_REGIONS.length * SB_CONTRACTS * 3}
            </span>
            <span className="flex items-center gap-1" title="Heat stars">
              <Flame className="h-4 w-4 fill-orange-400 text-orange-500" />
              {sbTotalHeatStars(props.progress)} /{" "}
              {SB_REGIONS.length * SB_HEAT_LEVELS * 3}
            </span>
          </span>
        </div>
        {/* One region per row on phones; two side by side from about 600px of content. */}
        <div className="grid grid-cols-1 gap-2 @[50rem]:grid-cols-2">
          {SB_REGIONS.map((region, index) => (
            <RegionCard
              wide={index === SB_REGIONS.length - 1 && SB_REGIONS.length % 2 === 1}
              key={region}
              region={region}
              index={index}
              progress={props.progress}
              disabled={busy}
              onStart={(level) => startFrom(null, level)}
            />
          ))}
        </div>
      </section>

      {/* Shadow Den */}
      <section aria-labelledby="sb-den" className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="sb-den" className="text-xl font-bold">
              Shadow Den
            </h2>
            <p className="text-muted-foreground text-sm">
              Stars and pouches earn marks. The Den teaches a technique for them; each
              lesson raises the price of the next.
            </p>
          </div>
          <span className="flex items-center gap-1.5 rounded-lg border border-violet-400/60 bg-violet-500/10 px-3 py-1.5 text-lg font-black tabular-nums">
            <Gem className="h-5 w-5 text-violet-500" />
            {props.isLoading ? "…" : props.progress.marks.toLocaleString()}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2 @[34rem]:grid-cols-2 @[56rem]:grid-cols-3">
          {SB_TRAINING.map((id) => (
            <TrainingCard
              key={id}
              id={id}
              busy={!!props.isTraining || !!props.isLoading}
              progress={props.progress}
              onTrain={() => props.onTrain(id)}
            />
          ))}
        </div>
      </section>

      {/* Field guide */}
      <section aria-labelledby="sb-guide" className="space-y-2">
        <h2 id="sb-guide" className="text-xl font-bold">
          Know the camp
        </h2>
        <div className="grid grid-cols-1 gap-2 @[34rem]:grid-cols-2">
          {SB_GUARD_KINDS.map((kind) => {
            const info = SB_GUARD_INFO[kind];
            const Icon = GUARD_ICONS[kind];
            return (
              <div
                key={kind}
                className="bg-card flex items-start gap-2 rounded-lg border p-2"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-500/10 text-red-600 dark:text-red-400">
                  <Icon className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-base leading-tight font-bold">{info.name}</h3>
                  <p className="text-muted-foreground text-sm">{GUIDE[kind]}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {props.isGuest && (
        <section aria-labelledby="sb-faq" className="space-y-2">
          <h2 id="sb-faq" className="text-xl font-bold">
            Frequently asked questions
          </h2>
          <div className="bg-card divide-y rounded-lg border">
            {SB_LANDING_FAQ.map((entry) => (
              <details key={entry.question} className="group px-4 py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-base font-semibold [&::-webkit-details-marker]:hidden">
                  {entry.question}
                  <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <p className="text-muted-foreground mt-2 text-sm">{entry.answer}</p>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

const GUIDE: Record<SbGuardKind, string> = {
  watchman:
    "Walks a patrol between stops and glances aside at each one. Wait for its back, then close in.",
  sentry:
    "Stands at its post and sweeps its gaze from side to side. Time your crossing between sweeps, or come from behind.",
  hound:
    "A short, wide nose for trouble that runs faster than you once it barks. Hounds are never targets; avoid them or take them quietly.",
  captain:
    "Leads the region's last contract. Keen-eyed and armoured in front: only a strike from behind brings a captain down.",
};

/**
 * The week's elusive contract: its camp and rules, the bounty, and one attempt. Taking it
 * asks first, since it cannot be played again until Monday.
 */
const ElusiveCard = (props: {
  week: string;
  progress: SbProgress;
  taken: boolean;
  bounty: { ryo: number; prestige: number; villageTokens: number } | null;
  hasVillage: boolean;
  disabled: boolean;
  isStarting: boolean;
  onStart: () => void;
}) => {
  const [confirming, setConfirming] = useState(false);
  const plan = sbElusivePlan(props.week);
  const info = SB_REGION_INFO[plan.region];
  const record =
    props.progress.contracts[sbLevelKey({ kind: "elusive", week: props.week })];
  const eliminated = !!record?.stars.includes("cleared");
  return (
    <section
      aria-labelledby="sb-elusive"
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-xl border-2 p-3",
        props.taken
          ? "border-border bg-muted/40"
          : "border-rose-500/70 bg-gradient-to-r from-rose-500/15 to-transparent",
      )}
    >
      <span
        className={cn(
          "hidden h-11 w-11 shrink-0 items-center justify-center rounded-full @[30rem]:flex",
          eliminated
            ? "bg-emerald-500/20 text-emerald-600"
            : "bg-rose-500/20 text-rose-600 dark:text-rose-400",
        )}
        aria-hidden
      >
        {eliminated ? (
          <CheckCircle2 className="h-6 w-6" />
        ) : (
          <Target className="h-6 w-6" />
        )}
      </span>
      <div className="min-w-[min(100%,18rem)] flex-1 space-y-1">
        <h2 id="sb-elusive" className="text-base leading-tight font-bold">
          Elusive contract · {info.name}
        </h2>
        <p className="text-muted-foreground text-sm">
          {eliminated
            ? `Target eliminated this week. ${props.progress.elusiveTally} elusive ${props.progress.elusiveTally === 1 ? "target" : "targets"} taken in all.`
            : props.taken
              ? "The target escaped this week."
              : `One attempt this week at the camp's captain, who flees the moment anyone raises the alarm. Stars pay ${SB_ELUSIVE_STAR_SHARE}× marks${props.bounty && props.hasVillage ? ` and score ${SB_VILLAGE_POINTS.elusive} each for your village` : ""}.`}{" "}
          New target in{" "}
          <Countdown targetDate={nextUtcWeekAt()} className="font-semibold" />.
        </p>
        {!props.taken && <SbModifierChips modifiers={plan.modifiers} />}
        {props.bounty && !props.taken && (
          <span className="flex flex-wrap gap-1.5 text-sm font-bold">
            <span className="rounded-md bg-rose-500/20 px-2 py-0.5 whitespace-nowrap">
              {props.bounty.ryo.toLocaleString()} ryo
            </span>
            <span className="rounded-md bg-rose-500/20 px-2 py-0.5 whitespace-nowrap">
              {props.bounty.prestige} prestige
            </span>
            {props.hasVillage && (
              <span className="rounded-md bg-rose-500/20 px-2 py-0.5 whitespace-nowrap">
                {props.bounty.villageTokens} village tokens
              </span>
            )}
          </span>
        )}
      </div>
      {record && <SbStars stars={record.stars} className="text-muted-foreground" />}
      {!props.taken &&
        (confirming ? (
          <div className="w-full space-y-1.5 rounded-lg border border-rose-500/50 bg-rose-500/10 p-2">
            <p className="text-sm font-semibold">
              No second try until Monday: one alarm and the captain is gone.
            </p>
            <span className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="destructive"
                disabled={props.disabled}
                onClick={props.onStart}
              >
                <Play className="mr-1.5 h-4 w-4" />
                {props.isStarting ? "Preparing..." : "Begin the hunt"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={props.disabled}
                onClick={() => setConfirming(false)}
              >
                <X className="mr-1.5 h-4 w-4" />
                Cancel
              </Button>
            </span>
          </div>
        ) : (
          <Button
            size="sm"
            disabled={props.disabled}
            onClick={() => setConfirming(true)}
          >
            <Target className="mr-1.5 h-4 w-4" />
            Hunt the target
          </Button>
        ))}
    </section>
  );
};

/** The furthest open contract, one press away. */
const ContinueCard = (props: {
  progress: SbProgress;
  level: SbLevelRef;
  disabled: boolean;
  isStarting: boolean;
  onStart: () => void;
}) => {
  const level = props.level;
  if (level.kind !== "contract") return null;
  const info = SB_REGION_INFO[level.region];
  const record = props.progress.contracts[sbLevelKey(level)];
  return (
    <section
      aria-label="Next contract"
      className="relative overflow-hidden rounded-xl border border-black/20 bg-black text-white shadow-lg"
    >
      {SB_REGION_IMAGE_URLS[level.region] && (
        <Image
          src={SB_REGION_IMAGE_URLS[level.region]}
          alt=""
          width={1024}
          height={683}
          priority
          className="absolute inset-0 h-full w-full object-cover opacity-70"
        />
      )}
      <span className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/60 to-black/20" />
      {/* The button sits beside the text from about 430px of card, else below it. */}
      <div className="@container relative">
        <div className="flex flex-col gap-3 p-4 @[36rem]:flex-row @[36rem]:items-center">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-semibold tracking-widest text-amber-300 uppercase">
              {record ? "Replay" : "Next contract"} · Contract {level.index + 1}
              {level.index === SB_CONTRACTS - 1 ? ", the captain" : ""}
            </p>
            <h2 className="text-2xl leading-tight font-black">{info.name}</h2>
            <p className="text-sm text-white/85">{info.summary}</p>
          </div>
          <Button
            size="lg"
            className="w-full @[36rem]:w-auto"
            disabled={props.disabled}
            onClick={props.onStart}
          >
            <Play className="mr-1.5 h-5 w-5" />
            {props.isStarting ? "Preparing..." : "Infiltrate"}
          </Button>
        </div>
      </div>
    </section>
  );
};

/**
 * The day's shared contract: where it is, the Shadow Den report it pays a signed-in
 * player once a day, your best today and the leaderboard.
 */
const DailyCard = (props: {
  day: string;
  progress: SbProgress;
  daily: {
    reward: { ryo: number; prestige: number; villageTokens: number };
    done: boolean;
    hasVillage: boolean;
  } | null;
  disabled: boolean;
  isStarting: boolean;
  onStart: () => void;
}) => {
  // The day is read after hydration; until then the card names no camp.
  const region = props.day ? SB_REGION_INFO[sbDailyPlan(props.day).region] : null;
  const record =
    props.progress.contracts[sbLevelKey({ kind: "daily", day: props.day })];
  const { daily } = props;
  const waiting = !!daily && !daily.done;
  return (
    <section
      aria-labelledby="sb-daily"
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-xl border-2 p-3",
        waiting
          ? "border-amber-500/70 bg-amber-500/10"
          : daily?.done
            ? "border-emerald-500/60 bg-emerald-500/10"
            : "border-sky-500/60 bg-sky-500/10",
      )}
    >
      <span
        className={cn(
          "hidden h-11 w-11 shrink-0 items-center justify-center rounded-full @[30rem]:flex",
          waiting
            ? "bg-amber-500/20 text-amber-600"
            : daily?.done
              ? "bg-emerald-500/20 text-emerald-600"
              : "bg-sky-500/20 text-sky-600 dark:text-sky-400",
        )}
        aria-hidden
      >
        {daily?.done ? (
          <CheckCircle2 className="h-6 w-6" />
        ) : (
          <CalendarDays className="h-6 w-6" />
        )}
      </span>
      <div className="min-w-[min(100%,18rem)] flex-1">
        <h2 id="sb-daily" className="text-base leading-tight font-bold">
          Daily contract{region ? ` · ${region.name}` : ""}
        </h2>
        <p className="text-muted-foreground text-sm">
          {!daily
            ? "The same camp for everyone today. Clear it, then compare your stars and time."
            : daily.done
              ? "Report delivered today. Replay to climb the leaderboard; a new camp opens at midnight UTC."
              : "Clear today's camp to deliver your Shadow Den report, then compare your stars and time."}
        </p>
        {waiting && (
          <span className="mt-1 flex flex-wrap gap-1.5 text-sm font-bold">
            <RewardChip>{daily.reward.ryo.toLocaleString()} ryo</RewardChip>
            <RewardChip>{daily.reward.prestige} prestige</RewardChip>
            {daily.hasVillage && (
              <RewardChip>{daily.reward.villageTokens} village tokens</RewardChip>
            )}
          </span>
        )}
      </div>
      {record && <SbStars stars={record.stars} className="text-muted-foreground" />}
      <Button size="sm" disabled={props.disabled} onClick={props.onStart}>
        <Play className="mr-1.5 h-4 w-4" />
        {props.isStarting
          ? "Preparing..."
          : record
            ? "Play again"
            : "Play today's contract"}
      </Button>
    </section>
  );
};

const RegionCard = (props: {
  /** The last of an odd number spans both columns. */
  wide?: boolean;
  region: SbRegion;
  index: number;
  progress: SbProgress;
  disabled: boolean;
  onStart: (level: SbLevelRef) => void;
}) => {
  const info = SB_REGION_INFO[props.region];
  const open = sbRegionOpen(props.progress, props.region);
  const previous = SB_REGIONS[props.index - 1];
  return (
    <div
      className={cn(
        "bg-card flex flex-col overflow-hidden rounded-xl border",
        props.wide && "@[50rem]:col-span-2",
      )}
    >
      {/* The painting fills what a locked region beside an open one leaves free. */}
      <div className="relative min-h-24 w-full flex-1 overflow-hidden">
        {SB_REGION_IMAGE_URLS[props.region] && (
          <Image
            src={SB_REGION_IMAGE_URLS[props.region]}
            alt=""
            width={480}
            height={320}
            className={cn(
              "absolute inset-0 h-full w-full object-cover",
              !open && "brightness-75 grayscale",
            )}
          />
        )}
        <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
        <span className="absolute right-2 bottom-1.5 left-2 text-white">
          <span className="block text-sm font-semibold text-white/80">
            Region {props.index + 1} · {info.band}
          </span>
          <span className="block text-lg leading-tight font-black">{info.name}</span>
        </span>
        <span
          className="absolute top-1.5 right-1.5 flex items-center gap-0.5 rounded-full bg-black/60 px-1.5 py-0.5 text-white"
          role="img"
          aria-label={`Danger ${props.index + 1} of ${SB_REGIONS.length}`}
          title={`Danger ${props.index + 1} of ${SB_REGIONS.length}`}
        >
          <span className="mr-0.5 text-xs font-bold tracking-wide uppercase">
            Danger
          </span>
          {SB_REGIONS.map((region, danger) => (
            <Skull
              key={region}
              className={cn(
                "h-3.5 w-3.5",
                danger <= props.index ? "text-red-400" : "text-white/25",
              )}
            />
          ))}
        </span>
      </div>
      <div className="space-y-1.5 p-2">
        {!open && previous && (
          <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
            <Lock className="h-4 w-4 shrink-0" />
            Opens when {SB_REGION_INFO[previous].captain} of{" "}
            {SB_REGION_INFO[previous].name} falls.
          </p>
        )}
        {/* Eight contracts in one row from about 360px of card, else two rows of four. */}
        {open && (
          <div className="grid grid-cols-4 gap-1 @[24rem]:grid-cols-8">
            {Array.from({ length: SB_CONTRACTS }, (_, index) => {
              const contractOpen = sbContractOpen(props.progress, props.region, index);
              const record =
                props.progress.contracts[sbContractKey(props.region, index)];
              const captain = index === SB_CONTRACTS - 1;
              return (
                <button
                  key={index}
                  type="button"
                  disabled={!contractOpen || props.disabled}
                  onClick={() =>
                    props.onStart({ kind: "contract", region: props.region, index })
                  }
                  title={
                    contractOpen
                      ? `Contract ${index + 1}${captain ? `: ${info.captain}` : ""}`
                      : "Clear the contract before it first"
                  }
                  className={cn(
                    "flex flex-col items-center justify-center gap-0.5 rounded-lg border-2 py-1 transition focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:outline-none",
                    record
                      ? "border-amber-500/60 bg-amber-500/10"
                      : contractOpen
                        ? "border-sky-500/70 bg-sky-500/10 hover:bg-sky-500/20"
                        : "border-border text-muted-foreground cursor-not-allowed opacity-60",
                    captain && "border-dashed",
                  )}
                >
                  <span className="flex items-center gap-0.5 text-base leading-none font-black">
                    {!contractOpen ? (
                      <Lock className="h-4 w-4" />
                    ) : captain ? (
                      <Crosshair className="h-4 w-4 text-red-500" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <SbStars
                    stars={record?.stars ?? []}
                    className="[&_svg]:h-2.5 [&_svg]:w-2.5"
                  />
                </button>
              );
            })}
          </div>
        )}
        {open && (
          <HeatTrack
            region={props.region}
            progress={props.progress}
            disabled={props.disabled}
            onStart={props.onStart}
          />
        )}
      </div>
    </div>
  );
};

/**
 * A region's heat levels once its captain falls: the captain's camp again, one more rule
 * at each level, with the rules the next open level plays under spelled out.
 */
const HeatTrack = (props: {
  region: SbRegion;
  progress: SbProgress;
  disabled: boolean;
  onStart: (level: SbLevelRef) => void;
}) => {
  const info = SB_REGION_INFO[props.region];
  if (!sbHeatOpen(props.progress, props.region, 1))
    return (
      <p className="text-muted-foreground flex items-start gap-1.5 border-t pt-1.5 text-sm">
        <Flame className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" />
        Heat opens when {info.captain} falls: the captain's camp again, one harsher rule
        at each level.
      </p>
    );
  const cleared = sbHeatCleared(props.progress, props.region);
  const next = cleared < SB_HEAT_LEVELS ? cleared + 1 : null;
  const added = next ? sbHeatModifiers(props.region, next).at(-1) : undefined;
  return (
    <div className="space-y-1 border-t pt-1.5">
      <div className="flex items-center gap-1.5">
        <span className="flex w-14 shrink-0 items-center gap-1 text-sm font-bold text-orange-600 dark:text-orange-400">
          <Flame className="h-4 w-4" />
          Heat
        </span>
        <div className="grid flex-1 grid-cols-5 gap-1">
          {Array.from({ length: SB_HEAT_LEVELS }, (_, index) => {
            const heat = index + 1;
            const heatOpen = sbHeatOpen(props.progress, props.region, heat);
            const record = props.progress.contracts[sbHeatKey(props.region, heat)];
            return (
              <button
                key={heat}
                type="button"
                disabled={!heatOpen || props.disabled}
                onClick={() =>
                  props.onStart({ kind: "heat", region: props.region, heat })
                }
                title={`Heat ${heat}: ${sbHeatModifiers(props.region, heat)
                  .map((modifier) => SB_MODIFIER_INFO[modifier].name)
                  .join(", ")}`}
                className={cn(
                  "flex items-center justify-center gap-1 rounded-lg border-2 py-0.5 transition focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:outline-none",
                  record
                    ? "border-orange-500/70 bg-orange-500/15"
                    : heatOpen
                      ? "border-sky-500/70 bg-sky-500/10 hover:bg-sky-500/20"
                      : "border-border text-muted-foreground cursor-not-allowed opacity-60",
                )}
              >
                <span className="text-base leading-none font-black">
                  {heatOpen ? heat : <Lock className="h-3.5 w-3.5" />}
                </span>
                <SbStars
                  stars={record?.stars ?? []}
                  className="hidden @[24rem]:flex [&_svg]:h-2.5 [&_svg]:w-2.5"
                />
              </button>
            );
          })}
        </div>
      </div>
      {next && added ? (
        <p className="text-sm">
          <span className="text-muted-foreground">Heat {next} adds </span>
          <span className="font-semibold">{SB_MODIFIER_INFO[added].name}</span>
          <span className="text-muted-foreground">
            {" · "}
            {SB_MODIFIER_INFO[added].summary}
            {next > 1
              ? ` On top of ${next - 1} earlier ${next === 2 ? "rule" : "rules"}.`
              : ""}
          </span>
        </p>
      ) : (
        <p className="text-muted-foreground text-sm">
          Every heat level of {info.name} is cleared. Replay them for faster times.
        </p>
      )}
    </div>
  );
};

const TrainingCard = (props: {
  id: SbTraining;
  busy: boolean;
  progress: SbProgress;
  onTrain: () => void;
}) => {
  const info = SB_TRAINING_INFO[props.id];
  const level = props.progress.training[props.id];
  const cost = sbTrainingCost(props.id, props.progress.training);
  const Icon = TRAINING_ICONS[props.id];
  const affordable = cost !== null && props.progress.marks >= cost;
  return (
    <div className="bg-card flex items-center gap-2 rounded-lg border p-2">
      {SB_ICON_URLS[props.id] ? (
        <Image
          src={SB_ICON_URLS[props.id]}
          alt=""
          width={96}
          height={96}
          className="h-12 w-12 shrink-0 rounded-lg border object-cover"
        />
      ) : (
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600">
          <Icon className="h-6 w-6" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base leading-tight font-bold">{info.name}</h3>
          <span
            className="flex shrink-0 items-center gap-0.5"
            role="img"
            aria-label={`Level ${level} of ${info.max}`}
          >
            <span className="text-muted-foreground mr-1 text-xs font-bold tabular-nums">
              Lv {level}/{info.max}
            </span>
            {Array.from({ length: info.max }, (_, index) => (
              <span
                key={index}
                className={cn(
                  "h-2 w-2 rounded-full border border-violet-500",
                  index < level && "bg-violet-500",
                )}
              />
            ))}
          </span>
        </div>
        <p className="text-muted-foreground text-sm leading-tight">
          {info.summary} {info.perLevel} per level.
        </p>
      </div>
      <Button
        size="sm"
        variant={affordable ? "default" : "outline"}
        disabled={cost === null || !affordable || props.busy}
        onClick={props.onTrain}
        className="shrink-0 tabular-nums"
      >
        {cost === null ? (
          "Mastered"
        ) : (
          <>
            <Gem className="mr-1 h-4 w-4" />
            {cost.toLocaleString()}
          </>
        )}
      </Button>
    </div>
  );
};

/** The lobby cards that start a contract from their own button. */
type StartCard = "daily" | "elusive" | "next";
