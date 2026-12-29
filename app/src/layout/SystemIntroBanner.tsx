"use client";

import { Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  PET_FEED_COOLDOWN_HOURS,
  SENSEI_GENIN_TRAIN_EXP_BOOST_PERC,
  SENSEI_JUTSU_TRAINING_BOOST_PERC,
  TD_DAILY_WAVES,
} from "@/drizzle/constants";
import { useMarkIntroSeen, useSystemIntro } from "@/hooks/useStoryGuidance";
import { CS_DAILY_SECONDS } from "@/libs/chakraStorm/content";
import { cn } from "@/libs/shadui";
import type { StorySystemId } from "@/libs/storyGuidance";

/**
 * One-time introduction at the top of a system's page, shown the first time a player
 * who has it unlocked opens the page. Opening the page counts as seeing it (the "New"
 * badge clears), while the banner itself stays until dismissed or the player leaves.
 */
export const SystemIntroBanner: React.FC<{
  system: StorySystemId;
  className?: string;
}> = ({ system, className }) => {
  const { isLoaded, isUnlocked, isUnseen } = useSystemIntro(system);
  const markSeen = useMarkIntroSeen();
  // Latched on the first loaded render, so recording the intro doesn't hide it at once.
  const [isShown, setIsShown] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    if (!isLoaded || isShown !== undefined) return;
    const show = isUnlocked && isUnseen;
    setIsShown(show);
    if (show) markSeen(system);
  }, [isLoaded, isUnlocked, isUnseen, isShown, markSeen, system]);
  const intro = SYSTEM_INTROS[system];
  if (!isShown) return null;
  return (
    <Alert
      role="status"
      className={cn(
        "relative mb-3 border-amber-500/60 bg-amber-500/10 pr-12",
        className,
      )}
    >
      <Sparkles aria-hidden="true" className="text-amber-500" />
      <AlertTitle>{intro.title}</AlertTitle>
      <AlertDescription>
        <p>{intro.body}</p>
      </AlertDescription>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Dismiss introduction"
        className="absolute top-1.5 right-1.5 h-9 w-9"
        onClick={() => setIsShown(false)}
      >
        <X className="h-5 w-5" />
      </Button>
    </Alert>
  );
};

/** What each system is for, in one or two plain sentences. */
const SYSTEM_INTROS: Record<StorySystemId, { title: string; body: string }> = {
  missionhall: {
    title: "The Mission Hall",
    body: "Errands are quick jobs around the village; missions send you out for ryo and experience. Each card shows its reward before you accept, and you can take one at a time.",
  },
  bank: {
    title: "Your bank account",
    body: "Ryo you carry can be stolen when you are defeated. Deposit it here to keep it safe; the bank also pays a little interest every day.",
  },
  towerDefense: {
    title: "Guard Hall duty",
    body: `Clear ${TD_DAILY_WAVES} waves in one regular Shuriken Siege run to earn your daily duty reward. Short runs can earn scrolls without paying duty.`,
  },
  sensei: {
    title: "Find a sensei",
    body: `A Jonin sensei gives you ${SENSEI_GENIN_TRAIN_EXP_BOOST_PERC}% more experience from stat training and ${SENSEI_JUTSU_TRAINING_BOOST_PERC}% faster jutsu training. Send a request from the training grounds.`,
  },
  blackmarket: {
    title: "The Black Market",
    body: "Buy special items and trade with other players here. Your primary element awakens automatically at Genin; optional element re-rolls are in your profile settings.",
  },
  clan: {
    title: "Clans and factions",
    body: "Clans and Syndicate factions fight together. Requests → Send Request sends an application to the leader. In The Cold Trail, you can choose Go solo in your logbook and keep any pending request open.",
  },
  occupation: {
    title: "Jobs",
    body: "Choose Gathering, Hunter or Crafting under Occupation. Check the wait before switching jobs. You keep your experience. Tasks offers daily work and Supply Request lets you trade spare items.",
  },
  auction: {
    title: "The Auction House",
    body: "Players buy and sell items here. Bid on what you need, or list items you no longer use.",
  },
  chakraStorm: {
    title: "The Scout Post",
    body: `Choose Begin scouting in any unlocked region. Each UTC day, your first verified regular run of at least ${CS_DAILY_SECONDS / 60} minutes earns the daily report when it ends. Quest challenges don’t count.`,
  },
  kitchen: {
    title: "Your kitchen",
    body: "Open Kitchen to cook with crops you grow or buy. A meal shares the queue with crafting. When it finishes you can eat it or feed it to a companion.",
  },
  pets: {
    title: "Caring for your companion",
    body: `In Profile → Pet → Care, each companion can eat one finished meal every ${PET_FEED_COOLDOWN_HOURS} hours. Spend the experience in Training.`,
  },
  battlepyramid: {
    title: "Battle Pyramids",
    body: "A pyramid is a climb of floors with a boss at the top. A loss sends you to the hospital, but your progress per floor is kept. Bring a quest team to make it easier.",
  },
};
