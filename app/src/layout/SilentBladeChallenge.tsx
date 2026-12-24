"use client";

import {
  CheckCircle2,
  Crosshair,
  EyeOff,
  Map as MapIcon,
  Play,
  ScrollText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SB_REGION_IMAGE_URLS } from "@/drizzle/constants";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import { Reward } from "@/layout/Objective";
import { PageArt } from "@/layout/PageArt";
import {
  ChallengeElsewhere,
  ChallengeGone,
  ChallengeNotice,
  QUEST_LOGBOOK_HREF,
} from "@/layout/QuestChallenge";
import { TowerDefenseStat } from "@/layout/TowerDefenseLobby";
import type { findQuestChallenge } from "@/libs/quest/challenge";
import { SB_REGION_INFO } from "@/libs/silentBlade/content";
import { sbLevel } from "@/libs/silentBlade/level";
import { parseHtml } from "@/utils/parse";
import { hasReward } from "@/validators/rewards";

/**
 * The briefing of a quest's Silent Infiltration challenge, shown in full only at the
 * objective's position: the camp, its targets, whether it must stay unseen, and the
 * start. Elsewhere it only points the way there.
 */
export const SilentBladeChallenge = (props: {
  challenge: FoundChallenge | null;
  isStarting: boolean;
  onStart: () => void;
}) => {
  const { challenge } = props;
  if (!challenge) return <ChallengeGone noun="contract" />;
  const { objective, quest } = challenge;
  const isHere = challenge.atLocation || objective.hideLocation;
  if (!challenge.done && !isHere)
    return (
      <ChallengeElsewhere
        questName={quest.name}
        objective={objective}
        purpose="take the contract there"
      />
    );
  const region = SB_REGION_INFO[objective.region];
  const level = sbLevel({
    kind: "contract",
    region: objective.region,
    index: objective.contract - 1,
  });
  const targets = level.guards.filter((guard) => guard.target).length;
  return (
    <div className="@container space-y-4 p-3">
      <div className="flex flex-col gap-3 @lg:flex-row">
        <PageArt>
          <Image
            src={SB_REGION_IMAGE_URLS[objective.region]}
            alt={region.name}
            width={320}
            height={180}
            className="aspect-video w-full rounded-lg object-cover @lg:w-64"
          />
        </PageArt>
        <div className="flex-1">
          <p className="text-muted-foreground text-sm">Quest: {quest.name}</p>
          {objective.description && (
            <div className="mt-1">{parseHtml(objective.description)}</div>
          )}
          <Reward info={objective} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm @lg:grid-cols-3">
        {/* The region's name is the longest value, so it takes a row of its own on phones. */}
        <div className="col-span-2 @lg:col-span-1">
          <TowerDefenseStat
            icon={<MapIcon className="h-5 w-5 text-sky-500" />}
            label="Camp"
            value={`${region.name} ${objective.contract}`}
          />
        </div>
        <TowerDefenseStat
          icon={<Crosshair className="h-5 w-5 text-red-500" />}
          label="Targets"
          value={`${targets}`}
        />
        <TowerDefenseStat
          icon={<EyeOff className="h-5 w-5 text-emerald-500" />}
          label="Unseen"
          value={objective.ghost ? "Required" : "Optional"}
        />
      </div>
      <p className="text-muted-foreground text-sm">
        You win once every marked target is down
        {objective.ghost ? " without anyone raising the alarm" : ""}. Your Shadow Den
        techniques count as in any contract; this one earns no marks and does not count
        for records or the daily report.
      </p>
      {challenge.done ? (
        <ChallengeNotice
          tone="success"
          icon={<CheckCircle2 className="h-5 w-5 text-green-500" />}
        >
          {hasReward(objective)
            ? "The contract is done. Collect the objective's reward in your logbook."
            : "The contract is done. Continue the quest in your logbook."}
        </ChallengeNotice>
      ) : (
        !challenge.available && (
          <ChallengeNotice icon={<ScrollText className="h-5 w-5 text-amber-500" />}>
            Finish the earlier objectives of {quest.name} first.
          </ChallengeNotice>
        )
      )}
      <div className="flex flex-col gap-2 @md:flex-row @md:justify-end">
        {challenge.done ? (
          <Button asChild size="lg">
            <Link href={QUEST_LOGBOOK_HREF}>
              <ScrollText className="mr-2 h-5 w-5" />
              Open logbook
            </Link>
          </Button>
        ) : (
          <Button
            size="lg"
            className="w-full @md:w-auto"
            disabled={props.isStarting || !challenge.available}
            onClick={props.onStart}
          >
            <Play className="mr-2 h-5 w-5" />
            {props.isStarting ? "Preparing..." : "Infiltrate the camp"}
          </Button>
        )}
      </div>
    </div>
  );
};

type FoundChallenge = NonNullable<
  ReturnType<typeof findQuestChallenge<"win_silent_blade">>
>;
