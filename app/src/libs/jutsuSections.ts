import type { StatType } from "@/drizzle/constants";
import { JUTSU_LEVEL_CAP } from "@/drizzle/constants";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import { compareByLoadoutOrder } from "@/libs/jutsu";
import { getJutsuTrainingGain } from "@/libs/jutsuDetails";
import { getJutsuEffectGroups, type JutsuEffectGroup } from "@/libs/jutsuDisplay";
import type { JutsuLocks } from "@/libs/jutsuRequirements";
import {
  compareTrainableJutsu,
  getPlannedJutsuLevel,
  getTrainingJutsuIds,
  isTrainableJutsu,
  type JutsuTrainingAccess,
  type WaitingJutsuLevel,
} from "@/libs/jutsuTraining";

/** The categories of the jutsu window in display order. */
export const JUTSU_CATEGORIES = [
  { id: "all", label: "All" },
  { id: "favorites", label: "Favorites" },
  { id: "bloodline", label: "Bloodline" },
  { id: "Ninjutsu", label: "Ninjutsu" },
  { id: "Genjutsu", label: "Genjutsu" },
  { id: "Taijutsu", label: "Taijutsu" },
  { id: "Bukijutsu", label: "Bukijutsu" },
] as const satisfies readonly { id: JutsuCategory; label: string }[];

/** Whether a jutsu passes the category, what-it-does and name filters together. */
export const matchesJutsuListFilter = (
  jutsu: Jutsu,
  { category, group, search }: JutsuListFilter,
  { favoriteJutsuIds }: JutsuListMarks,
) => {
  if (group && !getJutsuEffectGroups(jutsu).includes(group)) return false;
  if (!jutsu.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
  switch (category) {
    case "all":
      return true;
    case "favorites":
      return favoriteJutsuIds.has(jutsu.id);
    case "bloodline":
      return jutsu.jutsuType === "BLOODLINE";
    default:
      return jutsu.statClassification === category;
  }
};

/**
 * Owned jutsu by where they are listed, each in the given order: equipped ones, then those
 * that cannot be used now, then bloodline jutsu and the rest.
 */
export const categorizeJutsus = <T extends OwnedJutsu>(
  userJutsus: readonly T[],
  locks: JutsuLocks,
): Record<OwnedJutsuCategory, T[]> => {
  const result: Record<OwnedJutsuCategory, T[]> = {
    equipped: [],
    bloodline: [],
    general: [],
    unavailable: [],
  };
  const categoryOf = ({ equipped, jutsuId, jutsu }: T): OwnedJutsuCategory => {
    if (equipped) return "equipped";
    if (locks.has(jutsuId)) return "unavailable";
    return jutsu.jutsuType === "BLOODLINE" ? "bloodline" : "general";
  };
  for (const userJutsu of userJutsus) result[categoryOf(userJutsu)].push(userJutsu);
  return result;
};

/**
 * The sections of the owned jutsu. Equipped ones stand in the action bar, so only a search
 * by name lists them, in the order of the bar.
 */
export const getOwnedJutsuSections = <T extends OwnedJutsu>({
  userJutsus,
  shownJutsuIds,
  filter,
  locks,
  ...marks
}: JutsuListMarks & {
  userJutsus: readonly T[];
  /** The bar's order; see getShownJutsuOrder. */
  shownJutsuIds: string[];
  filter: JutsuListFilter;
  /** The jutsu that cannot be used now; see getJutsuLocks. */
  locks: JutsuLocks;
}): JutsuSection<T>[] => {
  const { equipped, ...others } = categorizeJutsus(
    userJutsus.filter(({ jutsu }) => matchesJutsuListFilter(jutsu, filter, marks)),
    locks,
  );
  return filledSections([
    {
      key: "equipped",
      title: "Equipped",
      rows: filter.search.trim()
        ? equipped.sort(compareByLoadoutOrder(shownJutsuIds))
        : [],
    },
    { key: "bloodline", title: "Bloodline", rows: others.bloodline },
    { key: "general", title: "General", rows: others.general },
    { key: "unavailable", title: "Cannot use now", rows: others.unavailable },
  ]);
};

/**
 * The section of owned jutsu that is folded away until the player unfolds it. Alone it is
 * what a search or filter was after, so then there is none.
 */
export const getFoldedSectionKey = (
  sections: readonly Pick<JutsuSection<unknown>, "key">[],
) => (sections.length > 1 ? ("unavailable" as const) : undefined);

/** Whether training makes a jutsu stronger: `up`, or `same` also where only a drawback grows. */
export const getJutsuTrainingSign = (jutsu: Jutsu): JutsuTrainingSign =>
  getJutsuTrainingGain(jutsu) === "better" ? "up" : "same";

/**
 * The owned jutsu that can still be trained: the loadout in the order of the bar, then those
 * that training improves, then those it does not, both with favorites first and
 * running and waiting training next. A jutsu whose waiting levels reach the Training Grounds
 * cap has nothing left to train.
 */
export const getTrainJutsuSections = <
  T extends OwnedJutsu & Pick<UserJutsuWithRelations, "level" | "finishTraining">,
>({
  userJutsus,
  shownJutsuIds,
  waiting,
  serverNow,
  userData,
  masteries,
  evolvedAncestorIds,
  filter,
  ...marks
}: JutsuListMarks &
  Omit<JutsuTrainingAccess, "ownedJutsuIds"> & {
    userJutsus: readonly T[];
    /** The bar's order; see getShownJutsuOrder. */
    shownJutsuIds: string[];
    waiting: readonly WaitingJutsuLevel[];
    /** The server's clock in epoch ms. */
    serverNow: number;
    filter: JutsuListFilter;
  }): JutsuSection<T>[] => {
  const access = {
    userData,
    masteries,
    evolvedAncestorIds,
    ownedJutsuIds: new Set(userJutsus.map(({ jutsuId }) => jutsuId)),
  };
  const compare = compareTrainableJutsu(
    marks.favoriteJutsuIds,
    getTrainingJutsuIds(userJutsus, waiting, serverNow),
  );
  const trainable = userJutsus
    .filter(
      ({ jutsuId, level, jutsu }) =>
        getPlannedJutsuLevel(jutsuId, level, waiting) < JUTSU_LEVEL_CAP &&
        isTrainableJutsu(jutsu, access) &&
        matchesJutsuListFilter(jutsu, filter, marks),
    )
    .sort((a, b) =>
      compare({ id: a.jutsuId, level: a.level }, { id: b.jutsuId, level: b.level }),
    );
  const others = trainable.filter(({ equipped }) => !equipped);
  return filledSections([
    {
      key: "loadout",
      title: "In your loadout",
      rows: trainable
        .filter(({ equipped }) => equipped)
        .sort(compareByLoadoutOrder(shownJutsuIds)),
    },
    {
      key: "stronger",
      title: "Gets stronger",
      sign: "up",
      rows: others.filter(({ jutsu }) => getJutsuTrainingSign(jutsu) === "up"),
    },
    {
      key: "same",
      title: "Stays the same",
      sign: "same",
      note: "training does not make them stronger",
      rows: others.filter(({ jutsu }) => getJutsuTrainingSign(jutsu) === "same"),
    },
  ]);
};

/**
 * The jutsu a player can learn, from the pages of the catalogue loaded so far: favorites
 * first, then those waiting in the queue, then in the catalogue's order. The catalogue
 * holds owned ones as well, which are left out here.
 */
export const getLearnJutsuSections = <T extends Jutsu>({
  jutsus,
  waiting,
  userData,
  masteries,
  ownedJutsuIds,
  evolvedAncestorIds,
  filter,
  ...marks
}: JutsuListMarks &
  JutsuTrainingAccess & {
    jutsus: readonly T[];
    waiting: readonly WaitingJutsuLevel[];
    filter: JutsuListFilter;
  }): JutsuSection<T>[] => {
  const access = { userData, masteries, ownedJutsuIds, evolvedAncestorIds };
  const compare = compareTrainableJutsu(
    marks.favoriteJutsuIds,
    new Set(waiting.map(({ jutsuId }) => jutsuId)),
  );
  const rows = uniqueJutsus(jutsus)
    .filter(
      (jutsu) =>
        !ownedJutsuIds.has(jutsu.id) &&
        isTrainableJutsu(jutsu, access) &&
        matchesJutsuListFilter(jutsu, filter, marks),
    )
    .sort((a, b) => compare({ id: a.id, level: 0 }, { id: b.id, level: 0 }));
  return filledSections([{ key: "learn", title: "To learn", rows }]);
};

/** The lesson's jutsu above all others, whatever the filters leave of the list. */
export const pinLessonJutsu = <T extends { jutsuId: string }>(
  sections: JutsuSection<T>[],
  row: T,
): JutsuSection<T>[] => [
  { key: "lesson", title: "Your first jutsu", rows: [row] },
  ...filledSections(
    sections.map((section) => ({
      ...section,
      rows: section.rows.filter(({ jutsuId }) => jutsuId !== row.jutsuId),
    })),
  ),
];

/** Each jutsu once, where it came first. */
export const uniqueJutsus = <T extends { id: string }>(jutsus: readonly T[]): T[] => {
  const seen = new Set<string>();
  return jutsus.filter(({ id }) => !seen.has(id) && seen.add(id));
};

const filledSections = <T>(sections: JutsuSection<T>[]) =>
  sections.filter(({ rows }) => rows.length > 0);

export type JutsuCategory =
  | "all"
  | "favorites"
  | "bloodline"
  | Exclude<StatType, "None">;

export type JutsuListFilter = {
  category: JutsuCategory;
  /** What the jutsu has to do; null for anything. */
  group: JutsuEffectGroup | null;
  /** Part of the name; "" for any. */
  search: string;
};

/** A heading of the list with its jutsu; never empty. */
export type JutsuSection<T> = {
  key: JutsuSectionKey;
  title: string;
  /** What training does for all of its jutsu. */
  sign?: JutsuTrainingSign;
  /** Said after the count. */
  note?: string;
  rows: T[];
};

export type JutsuTrainingSign = "up" | "same";

type JutsuSectionKey =
  | OwnedJutsuCategory
  | "loadout"
  | "stronger"
  | "same"
  | "learn"
  | "lesson";

type OwnedJutsuCategory = "equipped" | "bloodline" | "general" | "unavailable";

/** What marks single jutsu of a list, by jutsu id. */
type JutsuListMarks = { favoriteJutsuIds: ReadonlySet<string> };

type OwnedJutsu = Pick<UserJutsuWithRelations, "jutsuId" | "equipped" | "jutsu">;
