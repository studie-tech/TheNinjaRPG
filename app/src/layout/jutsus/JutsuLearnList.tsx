"use client";

import type { Ref } from "react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import type { LearnableJutsu } from "@/hooks/useLearnableJutsu";
import type { JutsuMenu } from "@/layout/jutsus/JutsuContextMenu";
import { JutsuEmptyList, NoJutsuMatches } from "@/layout/jutsus/JutsuEmptyList";
import { JutsuList } from "@/layout/jutsus/JutsuList";
import { JutsuTile } from "@/layout/jutsus/JutsuTile";
import { getTrainingNote } from "@/layout/jutsus/JutsuTrainList";
import Loader from "@/layout/Loader";
import type { JutsuSection } from "@/libs/jutsuSections";
import { getPlannedJutsuLevel } from "@/libs/jutsuTraining";
import { useInfinitePagination } from "@/libs/pagination";
import { calcJutsuTrainTime } from "@/libs/train";
import type { UserWithRelations } from "@/routers/profile";
import { formatMinutes } from "@/utils/time";

/**
 * The jutsu a player can learn, loaded page by page as the end of the list comes into view.
 * A page can hold nothing for this player, so the list only calls itself empty after the
 * last one.
 */
export function JutsuLearnList({
  ref,
  sections,
  notice,
  learnable,
  training,
  userData,
  favoriteJutsuIds,
  openId,
  onOpen,
  menuOf,
  isNarrowed,
  onClear,
  lessonJutsuId,
}: {
  ref: Ref<HTMLElement>;
  sections: JutsuSection<LearnRow>[];
  /** Stands in place of the list: a failed read, or that it is being read. */
  notice: React.ReactNode;
  learnable: LearnableJutsu;
  training: JutsuTraining;
  userData: NonNullable<UserWithRelations>;
  favoriteJutsuIds: ReadonlySet<string>;
  openId: string | null;
  onOpen: (jutsuId: string) => void;
  /** The entries of a jutsu's right-click menu. */
  menuOf: (jutsu: Jutsu, userJutsu?: UserJutsuWithRelations) => JutsuMenu;
  /** Category, name or filters leave jutsu out. */
  isNarrowed: boolean;
  onClear: () => void;
  /** The jutsu a lesson asks for. */
  lessonJutsuId: string | undefined;
}) {
  const now = new Date(training.serverNow);
  const { hasMore, isUpdating, isMoreFailed } = learnable;
  // The lesson's jutsu is there before the catalogue is.
  const isEmpty = !sections.some(({ key }) => key === "learn");
  return (
    <JutsuList
      ref={ref}
      sections={sections}
      isBesideDetails={!!openId}
      isUpdating={isUpdating}
      hasMore={hasMore && !isEmpty}
      renderTile={({ jutsuId, jutsu }) => {
        const next = getPlannedJutsuLevel(jutsuId, undefined, training.waiting);
        return (
          <JutsuTile
            jutsu={jutsu}
            trainTime={formatMinutes(calcJutsuTrainTime(jutsu, next, userData, now))}
            trainingNote={getTrainingNote(jutsuId, training)}
            isFavorite={favoriteJutsuIds.has(jutsuId)}
            isMarked={jutsuId === lessonJutsuId}
            isOpen={openId === jutsuId}
            onOpen={onOpen}
            menu={menuOf(jutsu)}
          />
        );
      }}
    >
      {notice ??
        (isMoreFailed ? (
          <div
            role="alert"
            className="text-muted-foreground text-scaled-13/18 flex items-center justify-center gap-[10px] py-[10px]"
          >
            More jutsu could not be loaded.
            <Button
              variant="outline"
              className="bg-card pointer-coarse:h-[44px]"
              disabled={learnable.isRetrying}
              onClick={learnable.retry}
            >
              Try again
            </Button>
          </div>
        ) : isUpdating || hasMore ? (
          <>
            {(isEmpty || learnable.isReadingMore) && (
              <Loader explanation={isEmpty ? "Loading jutsu" : "Loading more jutsu"} />
            )}
            {hasMore && !isUpdating && (
              <ListEnd key={learnable.key} readMore={learnable.readMore} />
            )}
          </>
        ) : isEmpty ? (
          isNarrowed ? (
            <NoJutsuMatches onClear={onClear} />
          ) : (
            <JutsuEmptyList>
              There is nothing left for you to learn. New ranks, masteries and elements
              open up more.
            </JutsuEmptyList>
          )
        ) : null)}
    </JutsuList>
  );
}

/** Asks for the next page whenever the end of the list is in view. */
function ListEnd({ readMore }: { readMore: LearnableJutsu["readMore"] }) {
  const [end, setEnd] = useState<HTMLElement | null>(null);
  useInfinitePagination({
    fetchNextPage: readMore,
    hasNextPage: true,
    lastElement: end,
  });
  return <div ref={setEnd} data-jutsu-list-end aria-hidden className="h-px" />;
}

/** A jutsu that is not owned, as the list and the lesson hold it. */
export type LearnRow = { jutsuId: string; jutsu: Jutsu };
