"use client";

import type React from "react";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { useFavoriteJutsu } from "@/hooks/useFavoriteJutsu";
import { useJutsuActions } from "@/hooks/useJutsuActions";
import { useJutsuLesson } from "@/hooks/useJutsuLesson";
import { type JutsuMode, useJutsuListView } from "@/hooks/useJutsuListView";
import { useJutsuTraining } from "@/hooks/useJutsuTraining";
import {
  isTrainingShown,
  type JutsuTrainingPlace,
} from "@/hooks/useJutsuTrainingOffer";
import { useLearnableJutsu } from "@/hooks/useLearnableJutsu";
import ContentBox from "@/layout/ContentBox";
import { getFilter, useFiltering } from "@/layout/JutsuFiltering";
import { JutsuWindow } from "@/layout/jutsus/JutsuWindow";
import { getJutsuTransferAllowance } from "@/libs/jutsu";
import { getJutsuLocks } from "@/libs/jutsuRequirements";
import { getEvolvedAncestorIds, getTrainingJutsuIds } from "@/libs/jutsuTraining";
import { effectiveMasteries } from "@/libs/mastery";
import type { UserWithRelations } from "@/routers/profile";

/**
 * The jutsu window with everything it reads, in a box of its own: the player's jutsu and
 * loadout, their training and what can be learned. The jutsu page opens it at the owned
 * ones; in the Training Grounds it is for training alone, without the loadout.
 */
export function JutsuWorkspace({
  userData,
  timeDiff,
  isTrainingOnly = false,
  trainingAccess,
  ...box
}: {
  userData: NonNullable<UserWithRelations>;
  timeDiff: number;
  /** Leaves out the loadout and the list of owned jutsu it is chosen from. */
  isTrainingOnly?: boolean;
  /** Whether training can be started where the player stands. */
  trainingAccess: JutsuTrainingPlace;
} & Pick<React.ComponentProps<typeof ContentBox>, "defaultBackHref" | "initialBreak">) {
  const [titlePlace, setTitlePlace] = useState<HTMLElement | null>(null);
  const filter = useFiltering();

  // Names are matched while typing. Without another filter both reads are the same one.
  const { name: _search, ...listInput } = getFilter(filter);
  const owned = api.jutsu.getUserJutsus.useQuery({});
  const listed = api.jutsu.getUserJutsus.useQuery(listInput, {
    placeholderData: (previousData) => previousData,
  });
  const items = api.item.getUserItems.useQuery();
  const { data: loadouts, isError: isLoadoutsError } = api.jutsu.getLoadouts.useQuery();
  const { data: userReskins } = api.jutsu.getUserReskins.useQuery();
  const transfers = api.jutsu.getRecentTransfers.useQuery();
  const favorites = useFavoriteJutsu();
  const userJutsus = owned.data;
  const actions = useJutsuActions(userJutsus);

  // Worn gear counts toward weapons and masteries, so nothing is locked before it is read.
  // Skills come from the profile, whose hidden activated ones still satisfy use gates.
  const isKnown = !!userJutsus && !items.isPending;
  const userItems = isKnown ? (items.data ?? []) : undefined;
  const locks = isKnown
    ? getJutsuLocks(
        userJutsus.map((row) => row.jutsu),
        userData,
        items.data,
        userData.userSkills,
      )
    : undefined;
  const access = isKnown
    ? {
        userData,
        masteries: effectiveMasteries({ ...userData, items: items.data ?? [] }),
        ownedJutsuIds: new Set(userJutsus.map((row) => row.jutsuId)),
        evolvedAncestorIds: getEvolvedAncestorIds(userJutsus),
      }
    : undefined;

  const lesson = useJutsuLesson(userJutsus, access);
  const view = useJutsuListView(
    filter,
    lesson.isLearning ? "learn" : isTrainingOnly ? "train" : "owned",
    isTrainingOnly
      ? TRAINING_MODES
      : isTrainingShown(trainingAccess, lesson)
        ? ALL_MODES
        : OWNED_MODES,
  );
  const training = useJutsuTraining({
    userData,
    timeDiff,
    userJutsus,
    ownedAt: owned.dataUpdatedAt,
    onLessonDone: lesson.complete,
  });
  const arePrioritiesKnown =
    !!userJutsus &&
    training.status !== "pending" &&
    (!!favorites.favoriteJutsuIds || favorites.isError);
  const learnable = useLearnableJutsu({
    view,
    userData,
    userItems,
    priorities: arePrioritiesKnown
      ? {
          // The list to learn leaves out owned ones.
          favoriteIds: (favorites.favoriteJutsuIds ?? []).filter(
            (id) => !userJutsus.some((row) => row.jutsuId === id),
          ),
          trainingIds: [
            ...getTrainingJutsuIds(userJutsus, training.waiting, training.serverNow),
          ],
        }
      : undefined,
  });

  // Reading the loadouts creates and selects a player's first one, which the profile learns
  // of with the next change.
  const loadoutId = userData.jutsuLoadout ?? loadouts?.[0]?.id;
  const jutsuIds =
    loadouts?.find((row) => row.id === loadoutId)?.jutsuIds ??
    userData.loadout?.jutsuIds;
  const unread = [owned, listed].filter((query) => query.isError && !query.data);

  return (
    <ContentBox
      title="Jutsu"
      {...box}
      padding={false}
      noBorder
      contentClassName="bg-transparent shadow-none"
      headerStartContent={
        // The narrowest frame leaves 317px of a 390px phone, some 95px of them for the title.
        // The loadout menu takes what the running training leaves.
        <div
          ref={setTitlePlace}
          className="flex w-[min(340px,57vw)] items-center justify-end gap-[6px] py-[4px] empty:hidden"
        />
      }
    >
      <JutsuWindow
        view={view}
        hasLoadout={!isTrainingOnly}
        userData={userData}
        userItems={userItems}
        userJutsus={userJutsus}
        listedJutsus={listed.data}
        isUpdatingList={listed.isPlaceholderData}
        readError={
          unread.length > 0
            ? {
                onRetry: () => {
                  for (const query of unread) void query.refetch();
                },
                isRetrying: unread.some((query) => query.isFetching),
              }
            : null
        }
        learnable={learnable}
        locks={locks}
        access={access}
        loadout={loadoutId && jutsuIds ? { loadoutId, jutsuIds } : undefined}
        isLoadoutUnavailable={isLoadoutsError && !jutsuIds}
        titlePlace={titlePlace}
        favorites={favorites}
        actions={actions}
        training={training}
        trainingAccess={trainingAccess}
        lesson={lesson}
        reskinnedJutsuIds={userReskins?.map((reskin) => reskin.jutsuId) ?? []}
        transferHistory={{
          allowance:
            transfers.data &&
            getJutsuTransferAllowance(transfers.data, userData.federalStatus),
          isError: transfers.isError && !transfers.data,
          isRetrying: transfers.isFetching,
          retry: () => void transfers.refetch(),
        }}
      />
    </ContentBox>
  );
}

const OWNED_MODES: JutsuMode[] = ["owned"];
const TRAINING_MODES: JutsuMode[] = ["train", "learn"];
const ALL_MODES: JutsuMode[] = [...OWNED_MODES, ...TRAINING_MODES];
