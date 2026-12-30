import { includeTrainingAchievements } from "@/libs/quest/projection";
import { masteryTrainingEndsAt } from "@/libs/train";
import {
  findProfileUserWithDefinitions,
  findUserDataForQueryUpdatedUser,
  type ProfileReads,
} from "@/queries/profile";
import type { DrizzleClient } from "@/server/db";
import { fetchAchievementCatalogue } from "@/server/utils/caches/achievementCatalogue";
import { itemDefinitions } from "@/server/utils/caches/itemDefinitions";
import { questDefinitions } from "@/server/utils/caches/questDefinitions";
import { structureDefinitions } from "@/server/utils/caches/structureDefinitions";

/**
 * Load the profile snapshot with complete quest, item and village structure definitions.
 *
 * The snapshot query reads only each definition's content hash and live columns; the
 * definitions come from `createDefinitionCache`, so the result keeps the shape of a full
 * join.
 */
export const fetchProfileUser = async (
  client: DrizzleClient,
  userId: string,
): Promise<ProfileUser | undefined> => {
  const read = await readProfileUser(client, userId, {});
  if (!read) return undefined;
  const {
    questBootstrap: _bootstrap,
    rolledBloodlineIds: _rolled,
    alertCounts: _alerts,
    hasIsolatedPyramid: _isolated,
    ...user
  } = read;
  return user;
};

/** Load an action actor with the profile snapshot, without running hydration or settlement reads. */
export const fetchActionUser = async (client: DrizzleClient, userId: string) => {
  const user = await fetchProfileUser(client, userId);
  if (!user) throw new Error("User not found");
  // Only an automatic wake can settle a timed queue from this sparse snapshot.
  if (
    user.status === "ASLEEP" &&
    user.autoWakeUp &&
    !user.battleId &&
    [masteryTrainingEndsAt(user), masteryTrainingEndsAt(user, "ELEMENT")].some(
      (end) => end && end.getTime() <= Date.now(),
    )
  ) {
    includeTrainingAchievements(user, await fetchAchievementCatalogue(client));
  }
  return user;
};

/**
 * `fetchProfileUser` with the per-user reads of the profile refresh's opening wave in the
 * same statement: the tier/exam bootstrap candidates, the rolled bloodline ids that
 * `bloodline_collection` objectives count, and the requested opt-in reads.
 */
export const fetchProgressionProfileUser = async (
  client: DrizzleClient,
  userId: string,
  reads: Omit<ProfileReads, "progression"> = {},
) => {
  const read = await readProfileUser(client, userId, { ...reads, progression: true });
  if (!read) return undefined;
  const {
    questBootstrap,
    rolledBloodlineIds,
    alertCounts,
    hasIsolatedPyramid,
    ...user
  } = read;
  return {
    user,
    questBootstrap: questBootstrap ?? [],
    rolledBloodlineIds: rolledBloodlineIds ?? [],
    alertCounts,
    hasIsolatedPyramid: Number(hasIsolatedPyramid) === 1,
  };
};

/** The hydrated snapshot; the opt-in columns are null unless requested. */
const readProfileUser = async (
  client: DrizzleClient,
  userId: string,
  reads: ProfileReads,
): Promise<ProfileRead | undefined> => {
  const user = await findUserDataForQueryUpdatedUser(client, userId, reads);
  if (!user) return undefined;
  // Snapshots read without a relation (partial clients) leave it as read.
  const items = user.items ?? [];
  const structures = user.village?.structures ?? [];
  const [quests, hydratedItems, hydratedStructures] = await Promise.all([
    questDefinitions.hydrate(
      client,
      (user.userQuests ?? []).map((entry) => entry.quest),
    ),
    itemDefinitions.hydrate(
      client,
      items.flatMap((entry) => [
        entry.item,
        ...(entry.imbuements ?? []).map((imbuement) => imbuement.item),
      ]),
    ),
    structureDefinitions.hydrate(client, structures),
  ]);
  // One joined retry keeps definitions and live state in the same snapshot, even if
  // staff keep editing while this request reads a cold definition.
  if (!quests || !hydratedItems || !hydratedStructures)
    return findProfileUserWithDefinitions(client, userId, reads);
  return {
    ...user,
    ...(user.userQuests && {
      userQuests: user.userQuests.map((entry) => ({
        ...entry,
        quest: quests(entry.quest),
      })),
    }),
    ...(user.items && {
      items: user.items.map((entry) => ({
        ...entry,
        item: hydratedItems(entry.item),
        ...(entry.imbuements && {
          imbuements: entry.imbuements.map((imbuement) => ({
            ...imbuement,
            item: hydratedItems(imbuement.item),
          })),
        }),
      })),
    }),
    ...(user.village?.structures && {
      village: {
        ...user.village,
        structures: user.village.structures.map(hydratedStructures),
      },
    }),
  } as ProfileRead;
};

/** The profile snapshot with complete definitions, shaped as the joined read. */
type ProfileRead = NonNullable<
  Awaited<ReturnType<typeof findProfileUserWithDefinitions>>
>;

/** The profile snapshot without the opt-in reads. */
type ProfileUser = Omit<
  ProfileRead,
  "questBootstrap" | "rolledBloodlineIds" | "alertCounts" | "hasIsolatedPyramid"
>;
