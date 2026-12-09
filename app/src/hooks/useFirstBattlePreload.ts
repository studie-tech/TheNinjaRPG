import { useEffect } from "react";
import { api } from "@/app/_trpc/client";
import { BLACKSTEEL_DOUBLE_AI_ID } from "@/drizzle/constants";
import { useCombatEntry } from "@/hooks/combatEntry";
import { useTutorialStep } from "@/hooks/tutorial";
import { shouldPreloadFirstBattle } from "@/libs/combat/preload";
import { useUserDataSelector } from "@/utils/UserContext";

/** Warm the first fight once its lesson's map art has settled, using the already-loaded cast. */
export const useFirstBattlePreload = (isLessonShown: boolean) => {
  const utils = api.useUtils();
  const { currentStep } = useTutorialStep();
  const { data: user } = useUserDataSelector((current) => ({
    status: current.status,
    battleId: current.battleId,
  }));
  const { prepareCombatEntry } = useCombatEntry();
  const isWanted =
    isLessonShown &&
    shouldPreloadFirstBattle({
      step: currentStep,
      status: user?.status,
      battleId: user?.battleId,
    });
  useEffect(() => {
    if (isWanted)
      prepareCombatEntry(
        utils.travel.getStoryCast.getData()?.[BLACKSTEEL_DOUBLE_AI_ID],
      );
  }, [isWanted, prepareCombatEntry, utils]);
};
