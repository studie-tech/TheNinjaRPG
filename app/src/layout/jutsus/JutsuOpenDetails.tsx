"use client";

import { X } from "lucide-react";
import type React from "react";
import { Button } from "@/components/ui/button";
import type { Jutsu, UserItemWithItem } from "@/drizzle/schema";
import type { JutsuLesson } from "@/hooks/useJutsuLesson";
import {
  type JutsuTrainingPlace,
  useJutsuTrainingOffer,
} from "@/hooks/useJutsuTrainingOffer";
import type { OpenedJutsu } from "@/hooks/useOpenedJutsu";
import { JUTSU_DETAILS_PANE, JutsuDetails } from "@/layout/jutsus/JutsuDetails";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
import { findJutsuRequirementFailure } from "@/libs/jutsuRequirements";
import type { JutsuTrainingAccess } from "@/libs/jutsuTraining";
import type { UserWithRelations } from "@/routers/profile";

/** The details with what training costs, whose chosen number of levels ends with them. */
export function JutsuOpenDetails({
  trainingAccess,
  access,
  lesson,
  ...details
}: Omit<
  React.ComponentProps<typeof JutsuDetails>,
  "offer" | "trainButtonId" | "closeButtonId"
> & {
  trainingAccess: JutsuTrainingPlace;
  access: JutsuTrainingAccess | undefined;
  lesson: JutsuLesson;
}) {
  const { jutsu, userJutsu, training, loadout } = details;
  const offer = useJutsuTrainingOffer({
    jutsu,
    userJutsu,
    training,
    access,
    lesson,
    trainingAccess,
    isBusy: loadout.isChanging,
  });
  return (
    <JutsuDetails
      {...details}
      offer={offer}
      // The lesson points at this button only for the jutsu it teaches.
      trainButtonId={
        lesson.isOn && jutsu.id === lesson.jutsuId
          ? "tutorial-traininggrounds-trainJutsu-proceed"
          : undefined
      }
      closeButtonId={getCloseButtonId(lesson, jutsu.id)}
    />
  );
}

/** In place of the details while the opened jutsu is read, or when it could not be. */
export function JutsuUnreadDetails({
  opened,
  lesson,
}: {
  opened: OpenedJutsu;
  lesson: JutsuLesson;
}) {
  return (
    <section
      aria-label="Jutsu details"
      data-jutsu-details
      className={JUTSU_DETAILS_PANE}
    >
      <div className="bg-muted/50 min-h-full p-[12px]">
        <Button
          id={getCloseButtonId(lesson, opened.openId)}
          variant="ghost"
          size="icon"
          aria-label="Close"
          onClick={opened.close}
          className="text-foreground -mt-[8px] -mr-[8px] ml-auto flex h-[36px] w-[36px] rounded-[10px] pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
        >
          <X className="h-[20px] w-[20px]" aria-hidden />
        </Button>
        {opened.isFailed ? (
          <QueryError
            message="This jutsu could not be loaded."
            layout="stacked"
            className="text-scaled-13/18 py-[30px] text-center"
            messageClassName="mb-[10px]"
            onRetry={opened.retry}
            isRetrying={opened.isRetrying}
          />
        ) : (
          <Loader explanation="Loading jutsu" />
        )}
      </div>
    </section>
  );
}

/** On phones the details of another jutsu cover the one the lesson teaches. */
const getCloseButtonId = (
  { isOn, jutsuId }: Pick<JutsuLesson, "isOn" | "jutsuId">,
  openId: string | null,
) => (isOn && openId !== jutsuId ? "tutorial-jutsu-close" : undefined);

/** Why the opened jutsu cannot be used now, also one that is in no list. */
export const getJutsuLock = (
  jutsu: Jutsu,
  userData: NonNullable<UserWithRelations>,
  userItems: UserItemWithItem[],
) =>
  findJutsuRequirementFailure(jutsu, userData, {
    userItems,
    // The profile also holds hidden activated skills, which still satisfy use gates.
    userSkills: userData.userSkills,
  });
