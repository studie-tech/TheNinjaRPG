import { useMemo } from "react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuLesson } from "@/hooks/useJutsuLesson";
import type { JutsuMode } from "@/hooks/useJutsuListView";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import type { LearnableJutsu } from "@/hooks/useLearnableJutsu";
import type { LearnRow } from "@/layout/jutsus/JutsuLearnList";
import type { JutsuLocks } from "@/libs/jutsuRequirements";
import {
  getLearnJutsuSections,
  getOwnedJutsuSections,
  getTrainJutsuSections,
  type JutsuListFilter,
  type JutsuSection,
  pinLessonJutsu,
} from "@/libs/jutsuSections";
import type { JutsuTrainingAccess } from "@/libs/jutsuTraining";

/**
 * The sections of the list that is shown; `isReady` is false until everything that decides
 * them is read. The lesson's jutsu stands above them whatever the filters say.
 */
export const useJutsuSections = ({
  mode,
  userJutsus,
  rows,
  learnable: { jutsus },
  shownJutsuIds,
  training: { status, waiting, serverNow },
  access,
  locks,
  favoriteJutsuIds,
  filter: { category, search, isNarrowed },
  lesson: { pinned },
}: {
  mode: JutsuMode;
  /** Every owned jutsu. */
  userJutsus: UserJutsuWithRelations[] | undefined;
  /** Those that pass the server's filters and may be seen. */
  rows: UserJutsuWithRelations[] | undefined;
  learnable: Pick<LearnableJutsu, "jutsus">;
  /** The bar's order. */
  shownJutsuIds: string[];
  training: Pick<JutsuTraining, "status" | "waiting" | "serverNow">;
  access: JutsuTrainingAccess | undefined;
  locks: JutsuLocks | undefined;
  favoriteJutsuIds: string[] | undefined;
  filter: JutsuListFilter;
  lesson: Pick<JutsuLesson, "pinned">;
}): JutsuSections => {
  const sections = useMemo((): Omit<JutsuSections, "count"> => {
    const none = { owned: [], train: [], learn: [], isReady: false };
    const owned = pinned && userJutsus?.find((row) => row.jutsuId === pinned.id);
    const isKnown =
      !!rows &&
      !!locks &&
      !!access &&
      // Favorites are not guessed while they are being read.
      (category !== "favorites" || !!favoriteJutsuIds) &&
      (mode === "owned" || status !== "pending");
    const filter = { category, search, isNarrowed };
    const favorites = new Set(favoriteJutsuIds);
    if (mode === "learn") {
      const learn: JutsuSection<LearnRow>[] =
        isKnown && jutsus
          ? getLearnJutsuSections({
              ...access,
              jutsus,
              waiting,
              filter,
              favoriteJutsuIds: favorites,
            }).map((section) => ({
              ...section,
              rows: section.rows.map((jutsu) => ({ jutsuId: jutsu.id, jutsu })),
            }))
          : [];
      return {
        ...none,
        learn:
          pinned && userJutsus && !owned
            ? pinLessonJutsu(learn, { jutsuId: pinned.id, jutsu: pinned })
            : learn,
        isReady: isKnown && !!jutsus,
      };
    }
    if (!isKnown) return none;
    const marks = { filter, shownJutsuIds, favoriteJutsuIds: favorites };
    if (mode === "owned")
      return {
        ...none,
        owned: getOwnedJutsuSections({ ...marks, locks, userJutsus: rows }),
        isReady: true,
      };
    const train = getTrainJutsuSections({
      ...marks,
      ...access,
      userJutsus: rows,
      waiting,
      serverNow,
    });
    return {
      ...none,
      train: owned ? pinLessonJutsu(train, owned) : train,
      isReady: true,
    };
  }, [
    mode,
    userJutsus,
    rows,
    jutsus,
    shownJutsuIds,
    status,
    waiting,
    serverNow,
    access,
    locks,
    favoriteJutsuIds,
    category,
    search,
    isNarrowed,
    pinned,
  ]);
  const count = [...sections.owned, ...sections.train, ...sections.learn].reduce(
    (sum, section) => sum + section.rows.length,
    0,
  );
  return { ...sections, count };
};

/** The sections of each list, empty for those not shown. */
export type JutsuSections = {
  owned: JutsuSection<UserJutsuWithRelations>[];
  train: JutsuSection<UserJutsuWithRelations>[];
  learn: JutsuSection<LearnRow>[];
  isReady: boolean;
  /** How many jutsu are listed. */
  count: number;
};
