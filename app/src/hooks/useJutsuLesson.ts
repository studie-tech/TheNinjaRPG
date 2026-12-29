import { api } from "@/app/_trpc/client";
import { JUTSU_LEVEL_CAP, TUTORIAL_JUTSU_ID } from "@/drizzle/constants";
import { useTutorialStep } from "@/hooks/tutorial";
import { canTrainJutsu } from "@/libs/jutsuRequirements";
import type { JutsuTrainingAccess } from "@/libs/jutsuTraining";
import { isTutorialJutsuPickStep } from "@/libs/tutorial";

/** The lesson in which a player learns their first jutsu, as the jutsu window follows it. */
export const useJutsuLesson = (
  userJutsus: readonly { jutsuId: string; level: number }[] | undefined,
  access: JutsuTrainingAccess | undefined,
) => {
  const { currentStep, completeTutorialAction } = useTutorialStep();
  const isOn = isTutorialJutsuPickStep(currentStep);
  const { data } = api.jutsu.get.useQuery({ id: TUTORIAL_JUTSU_ID }, { enabled: isOn });
  const jutsu = (isOn && data) || undefined;
  const owned = userJutsus?.find((row) => row.jutsuId === TUTORIAL_JUTSU_ID);
  const isTrainable =
    !!jutsu &&
    !!access &&
    (owned?.level ?? 0) < JUTSU_LEVEL_CAP &&
    canTrainJutsu(jutsu, access.userData, access.masteries);
  return {
    isOn,
    /** The jutsu it teaches is still to be learned, so the lesson begins at To learn. */
    isLearning: isOn && !!userJutsus && !owned,
    jutsuId: TUTORIAL_JUTSU_ID,
    name: jutsu?.name ?? "the highlighted jutsu",
    /** Stands first in its list; undefined when it cannot be trained. */
    pinned: isTrainable ? jutsu : undefined,
    complete: () => void completeTutorialAction("trainJutsu"),
  };
};

export type JutsuLesson = ReturnType<typeof useJutsuLesson>;
