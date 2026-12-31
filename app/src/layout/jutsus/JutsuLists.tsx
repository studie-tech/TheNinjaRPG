"use client";

import type { Ref } from "react";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import type { useFavoriteJutsu } from "@/hooks/useFavoriteJutsu";
import type { JutsuListView } from "@/hooks/useJutsuListView";
import type { JutsuSections } from "@/hooks/useJutsuSections";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import type { LearnableJutsu } from "@/hooks/useLearnableJutsu";
import type { JutsuMenu } from "@/layout/jutsus/JutsuContextMenu";
import {
  JutsuEmptyList,
  JutsuListError,
  NoJutsuOwned,
} from "@/layout/jutsus/JutsuEmptyList";
import { JutsuLearnList } from "@/layout/jutsus/JutsuLearnList";
import { JutsuOwnedList } from "@/layout/jutsus/JutsuOwnedList";
import { JutsuTrainList } from "@/layout/jutsus/JutsuTrainList";
import Loader from "@/layout/Loader";
import { type JutsuLocks, NO_JUTSU_LOCKS } from "@/libs/jutsuRequirements";
import type { UserWithRelations } from "@/routers/profile";

/** The list of the open mode, or what stands in its place while there is nothing to list. */
export function JutsuLists({
  ref,
  view,
  queue,
  sections,
  hasEquippedMatch,
  isNothingOwned,
  isUpdating,
  readError,
  learnable,
  favorites,
  locks = NO_JUTSU_LOCKS,
  training,
  userData,
  lessonJutsuId,
  openId,
  onOpen,
  menuOf,
  onLearn,
  onClear,
}: {
  ref: Ref<HTMLElement>;
  view: JutsuListView;
  /** The training queue, where it scrolls with the jutsu to train. */
  queue: React.ReactNode;
  sections: JutsuSections;
  /** Owned jutsu pass the filters, though only equipped ones, which the bar shows. */
  hasEquippedMatch: boolean;
  isNothingOwned: boolean;
  /** Owned jutsu are being read for a changed filter. */
  isUpdating: boolean;
  readError: { onRetry: () => void; isRetrying: boolean } | null;
  learnable: LearnableJutsu;
  favorites: ReturnType<typeof useFavoriteJutsu>;
  locks: JutsuLocks | undefined;
  training: JutsuTraining;
  userData: NonNullable<UserWithRelations>;
  /** The jutsu a lesson asks for. */
  lessonJutsuId: string | undefined;
  openId: string | null;
  onOpen: (jutsuId: string) => void;
  /** The entries of a jutsu's right-click menu. */
  menuOf: (jutsu: Jutsu, userJutsu?: UserJutsuWithRelations) => JutsuMenu;
  /** Leads to the jutsu that can be learned; undefined where none can. */
  onLearn: (() => void) | undefined;
  onClear: () => void;
}) {
  const { mode, category, isNarrowed } = view;
  const favoriteJutsuIds = new Set(favorites.favoriteJutsuIds);
  const isFavoritesFailed =
    category === "favorites" && !favorites.favoriteJutsuIds && favorites.isError;
  const notice = readError ? (
    <JutsuListError message="Your jutsu could not be loaded." {...readError} />
  ) : mode === "learn" && learnable.isFailed ? (
    <JutsuListError
      message="The jutsu you can learn could not be loaded."
      onRetry={learnable.retry}
      isRetrying={learnable.isRetrying}
    />
  ) : isFavoritesFailed ? (
    <JutsuListError
      message="Your favorites could not be loaded."
      onRetry={() => void favorites.refetch()}
      isRetrying={favorites.isFetching}
    />
  ) : mode !== "learn" && isNothingOwned ? (
    <NoJutsuOwned onLearn={onLearn} />
  ) : sections.isReady ? null : (
    <JutsuEmptyList>
      <Loader explanation="Loading jutsu" />
    </JutsuEmptyList>
  );
  const shared = {
    ref,
    notice,
    favoriteJutsuIds,
    openId,
    onOpen,
    menuOf,
    onClear,
  };
  if (mode === "owned")
    return (
      <JutsuOwnedList
        {...shared}
        sections={sections.owned}
        isUpdating={isUpdating}
        serverNow={training.serverNow}
        locks={locks}
        isUnusableShown={view.isUnusableShown}
        onUnusableToggle={view.toggleUnusable}
        hasEquippedMatch={hasEquippedMatch}
      />
    );
  const trained = { ...shared, training, userData, isNarrowed, lessonJutsuId };
  return mode === "train" ? (
    <JutsuTrainList
      {...trained}
      lead={queue}
      sections={sections.train}
      isUpdating={isUpdating}
    />
  ) : (
    <JutsuLearnList {...trained} sections={sections.learn} learnable={learnable} />
  );
}
