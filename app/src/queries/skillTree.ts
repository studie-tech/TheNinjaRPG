/**
 * Database access for skill tree; authorization and transaction scopes stay in callers.
 */
import type { SQL } from "drizzle-orm";
import { and, asc, eq, gt, gte, inArray, ne, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { COST_SKILL_RESET, IMG_AVATAR_DEFAULT } from "@/drizzle/constants";
import type { SkillTree, UserData } from "@/drizzle/schema";
import {
  actionLog,
  item,
  jutsu,
  skillTree,
  skillTreeFolder,
  userData,
  userItem,
  userSkill,
} from "@/drizzle/schema";
import type { MasterySources } from "@/libs/mastery";
import { insertValuesWhere } from "@/queries/concurrency";
import type { DrizzleClient } from "@/server/db";
import { getNextUserSnapshotAt } from "@/utils/time";
import type { ZodSkillTreeType } from "@/validators/combat";

/** Load only the fields that determine the next reset price. */
export const findSkillResetUser = (client: DrizzleClient, userId: string) =>
  client.query.userData.findFirst({
    columns: { monthlySkillResets: true, staffAccount: true, federalStatus: true },
    where: eq(userData.userId, userId),
  });

/**
 * Fetch the user's skills
 * @param client - The database client
 * @param userId - The user ID
 * @returns The user's skills
 */
export const fetchUserSkills = async (client: DrizzleClient, userId: string) => {
  return await client.query.userSkill.findMany({
    where: eq(userSkill.userId, userId),
    with: { skill: { with: { folder: true } } },
  });
};

/**
 * Preload the bloodline, activated skills and equipped gear for mastery and activity bonuses.
 * Keep hidden equipped items: inventory visibility does not determine passive eligibility.
 * Availability fields let the shared eligibility helpers filter these sources in memory.
 * @param client - The database client
 * @param userId - The user ID
 */
export const fetchMasterySources = async (
  client: DrizzleClient,
  userId: string,
): Promise<Required<MasterySources>> => {
  const sources = await client.query.userData.findFirst({
    columns: { userId: true },
    where: eq(userData.userId, userId),
    with: {
      bloodline: { columns: { effects: true } },
      titles: true,
      userSkills: {
        columns: { id: true, skillId: true, activated: true },
        where: eq(userSkill.activated, true),
        with: { skill: { columns: { target: true, effects: true } } },
      },
      items: {
        columns: {
          id: true,
          equipped: true,
          durability: true,
          level: true,
          quantity: true,
          storedAtHome: true,
          isInAuction: true,
          craftingFinishedAt: true,
          fortification: true,
        },
        where: and(ne(userItem.equipped, "NONE"), gt(userItem.quantity, 0)),
        with: {
          item: {
            columns: {
              itemType: true,
              maxDurability: true,
              bloodlineId: true,
              canBeImbued: true,
              effects: true,
              requiredNinjutsuMastery: true,
              requiredGenjutsuMastery: true,
              requiredTaijutsuMastery: true,
              requiredBukijutsuMastery: true,
              requiredSkillId: true,
              requiredBloodlineMastery: true,
              requiredSageMastery: true,
            },
          },
          imbuements: {
            columns: { craftingFinishedAt: true },
            with: { item: { columns: { effects: true } } },
          },
        },
      },
    },
  });
  return {
    bloodline: sources?.bloodline ?? null,
    titles: sources?.titles ?? [],
    userSkills: sources?.userSkills ?? [],
    items: sources?.items ?? [],
  };
};

/** Resolve only the targets named by active restrictions, including folder visibility. */
export const listBlockedSkillTargets = (client: DrizzleClient, ids: string[]) =>
  client.query.skillTree.findMany({
    columns: { id: true, hidden: true, skillType: true },
    with: { folder: { columns: { hidden: true } } },
    where: inArray(skillTree.id, ids),
  });

/** Build the `skillTree` listing for `getAllNames`. */
export const listSkillTreeForGetAllNames = (client: Pick<DrizzleClient, "query">) =>
  client.query.skillTree.findMany({
    columns: { id: true, name: true, tier: true, skillType: true, hidden: true },
    with: { folder: { columns: { hidden: true } } },
    orderBy: (table, { asc }) => [asc(table.name)],
  });

/** Build the `skillTreeFolder` selection for `getAll`, using predicates on `hidden`. */
export const selectSkillTreeFolderForGetAll = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({ id: skillTreeFolder.id })
    .from(skillTreeFolder)
    .where(eq(skillTreeFolder.hidden, true));

/** Build the `skillTree` listing for `getAll`, using the configured predicates. */
export const listSkillTreeForGetAll = (
  client: Pick<DrizzleClient, "query">,
  baseFilters: SQL<unknown>[],
  limit: number,
  skip: number,
) =>
  client.query.skillTree.findMany({
    where: and(...baseFilters),
    orderBy: [skillTree.tier, skillTree.name],
    with: { folder: true },
    limit,
    offset: skip,
  });

/** Build the `skillTree` lookup, using predicates on `id`. */
export const findSkillWithFolderById = (
  client: Pick<DrizzleClient, "query">,
  skillId: string,
) =>
  client.query.skillTree.findFirst({
    where: eq(skillTree.id, skillId),
    with: { folder: true },
  });

/**
 * Require the reviewed skill revision outside the aggregate so a deleted skill
 * cannot pass as an empty set of active skills. The write checks the current
 * cost against points left after active skills and rejects restrictions in
 * either direction. MySQL materializes the aggregate so the write can read UserSkill.
 */
const affordsSkillGuard = (userId: string, skill: SkillRevision) => sql`EXISTS (
  SELECT 1 FROM ${userData}
  INNER JOIN ${skillTree} AS candidate ON candidate.id = ${skill.id}
  WHERE ${userData.userId} = ${userId}
    AND candidate.updatedAt = ${sql.param(skill.updatedAt, skillTree.updatedAt)}
    AND ${userData.skillPoints} >= candidate.costSkillPoints + (
      SELECT spent.total FROM (
        SELECT COALESCE(SUM(${skillTree.costSkillPoints}), 0) AS total
        FROM ${userSkill}
        INNER JOIN ${skillTree} ON ${skillTree.id} = ${userSkill.skillId}
        WHERE ${userSkill.userId} = ${userId} AND ${userSkill.activated} = true
        HAVING COUNT(CASE WHEN
          JSON_CONTAINS(candidate.restrictedSkillIds, JSON_QUOTE(${skillTree.id}))
          OR JSON_CONTAINS(${skillTree.restrictedSkillIds}, JSON_QUOTE(candidate.id))
          THEN 1 END) = 0
      ) AS spent
    )
)`;

/** Activate an owned skill while it is inactive and the user's unspent points cover it; check `rowsAffected`. */
export const updateUserSkillForPurchaseSkill = (
  client: Pick<DrizzleClient, "update">,
  existingUserSkill: { id: string; userId: string },
  skill: SkillRevision,
) =>
  client
    .update(userSkill)
    .set({ activated: true })
    .where(
      and(
        eq(userSkill.id, existingUserSkill.id),
        eq(userSkill.activated, false),
        affordsSkillGuard(existingUserSkill.userId, skill),
      ),
    );

/** Insert a purchased skill, activated, while the user's unspent points cover it; check `rowsAffected`. */
export const insertUserSkillForPurchaseSkill = (
  client: Pick<DrizzleClient, "execute">,
  row: { id: string; userId: string; skillId: string; purchasedAt: Date },
  skill: SkillRevision,
) =>
  insertValuesWhere(
    client,
    userSkill,
    { ...row, activated: true },
    affordsSkillGuard(row.userId, skill),
    { ignoreDuplicate: true },
  );

/** Build the `skillTree` insert for `create`. */
export const insertSkillTreeForCreate = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
) =>
  client.insert(skillTree).values({
    id,
    name: `New Skill - ${id}`,
    description: "New skill description",
    image: IMG_AVATAR_DEFAULT,
    effects: [],
    target: "SELF",
    tier: 1,
    requiredSkillIds: [],
    costSkillPoints: 1,
    hidden: true,
    skillType: "DEFAULT",
  });

/** Build the `skillTree` lookup for `update`, selecting only `name` and `id`, using predicates on `name`. */
export const findSkillTreeForUpdate = (
  client: Pick<DrizzleClient, "query">,
  input: { data: { name: string } },
) =>
  client.query.skillTree.findFirst({
    columns: { name: true, id: true },
    where: eq(skillTree.name, input.data.name),
  });

/** Build the `skillTreeFolder` lookup for `update`, selecting only `hidden`, using predicates on `id`. */
export const findSkillTreeFolderForUpdate = (
  client: Pick<DrizzleClient, "query">,
  requestedFolderId: string,
) =>
  client.query.skillTreeFolder.findFirst({
    where: eq(skillTreeFolder.id, requestedFolderId),
    columns: { hidden: true },
  });

/** Load the prerequisite graph once so an edit can validate every affected path. */
export const listSkillTreeForUpdate = (client: Pick<DrizzleClient, "query">) =>
  client.query.skillTree.findMany({
    columns: {
      id: true,
      updatedAt: true,
      tier: true,
      hidden: true,
      requiredSkillIds: true,
      restrictedSkillIds: true,
    },
    with: { folder: { columns: { hidden: true } } },
  });

type SkillRevision = Pick<SkillTree, "id" | "updatedAt">;

/** Any other edit can add a path through this skill. Materialize the counts so MySQL can read the update target. */
const skillGraphGuard = (graph: SkillRevision[]) => {
  if (!graph.length) return sql`false`;
  const matches = inArray(
    sql`(${skillTree.id}, ${skillTree.updatedAt})`,
    graph.map(
      ({ id, updatedAt }) => sql`(${id}, ${sql.param(updatedAt, skillTree.updatedAt)})`,
    ),
  );
  return sql`EXISTS (
    SELECT 1 FROM (
      SELECT COUNT(*) AS total, SUM(${matches}) AS matched FROM ${skillTree}
    ) AS revisions
    WHERE revisions.total = ${graph.length} AND revisions.matched = revisions.total
  )`;
};

/** Save only while the edited skill and any graph used for a link or tier change still match. */
export const updateSkillTreeForUpdate = (
  client: Pick<DrizzleClient, "update">,
  data: ZodSkillTreeType & Pick<SkillTree, "folderId" | "restrictedSkillIds">,
  skill: SkillRevision,
  graph: SkillRevision[] | undefined,
) =>
  client
    .update(skillTree)
    .set({ ...data, updatedAt: getNextUserSnapshotAt(skill.updatedAt) })
    .where(
      and(
        eq(skillTree.id, skill.id),
        eq(skillTree.updatedAt, skill.updatedAt),
        graph && skillGraphGuard(graph),
      ),
    );

/** Build the `skillTree` lookup for `delete`, with its folder's visibility, using predicates on `id`. */
export const findSkillTreeForDelete = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.skillTree.findFirst({
    where: eq(skillTree.id, input.id),
    with: { folder: { columns: { hidden: true } } },
  });

/** Build the `userSkill` listing for `delete`, selecting one `id` to test for any owner. */
export const listUserSkillForDelete = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.userSkill.findMany({
    columns: { id: true },
    where: eq(userSkill.skillId, input.id),
    limit: 1,
  });

const referencesSkill = (id: string) =>
  sql`JSON_CONTAINS(${skillTree.requiredSkillIds}, ${JSON.stringify(id)})
    OR JSON_CONTAINS(${skillTree.restrictedSkillIds}, ${JSON.stringify(id)})`;

/** A single prerequisite or restriction reference is enough to prevent deletion. */
export const listSkillTreeForDelete = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.skillTree.findMany({
    where: referencesSkill(input.id),
    columns: { id: true },
    limit: 1,
  });

/** Build the `item` listing for `delete`, selecting only `id`, using predicates on `requiredSkillId`. */
export const listItemForDelete = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.item.findMany({
    columns: { id: true },
    where: eq(item.requiredSkillId, input.id),
    limit: 1,
  });

/** Build the `jutsu` listing for `delete`, selecting only `id`, using predicates on `requiredSkillId`. */
export const listJutsuForDelete = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.jutsu.findMany({
    columns: { id: true },
    where: eq(jutsu.requiredSkillId, input.id),
    limit: 1,
  });

/** Delete the checked revision only if no purchase or skill link appeared after the initial checks. */
export const deleteSkillTreeForDelete = (
  client: Pick<DrizzleClient, "delete">,
  skill: SkillRevision,
) =>
  client.delete(skillTree).where(
    and(
      eq(skillTree.id, skill.id),
      eq(skillTree.updatedAt, skill.updatedAt),
      sql`NOT EXISTS (SELECT 1 FROM ${userSkill} WHERE ${userSkill.skillId} = ${skill.id})`,
      sql`NOT EXISTS (
        SELECT 1 FROM (
          SELECT id FROM ${skillTree} WHERE ${referencesSkill(skill.id)} LIMIT 1
        ) AS dependents
      )`,
    ),
  );

/** Build the `actionLog` insert for `update`. */
export const insertActionLogForUpdate = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  diff: string[],
  entry: { id: string; name: string; image: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "skillTree",
    changes: diff,
    relatedId: entry.id,
    relatedMsg: `Update: ${entry.name}`,
    relatedImage: entry.image,
  });

/** Build the `actionLog` insert for `delete`. */
export const insertActionLogForDelete = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  entry: { id: string; name: string; image: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "skillTree",
    changes: [`Deleted: ${entry.name}`],
    relatedId: entry.id,
    relatedMsg: `Delete: ${entry.name}`,
    relatedImage: entry.image,
  });

/** Claim the shared reset allowance only while there is still an active skill to refund. */
export const updateUserDataForResetSkillPoints = (
  client: Pick<DrizzleClient, "update">,
  user: Pick<
    UserData,
    "userId" | "updatedAt" | "monthlySkillResets" | "staffAccount" | "federalStatus"
  >,
  isFreeReset: boolean,
  monthlySkillResets: UserData["monthlySkillResets"],
) => {
  const cost = isFreeReset ? 0 : COST_SKILL_RESET;
  return client
    .update(userData)
    .set({
      updatedAt: getNextUserSnapshotAt(user.updatedAt),
      reputationPoints: sql`${userData.reputationPoints} - ${cost}`,
      monthlySkillResets,
    })
    .where(
      and(
        eq(userData.userId, user.userId),
        eq(userData.staffAccount, user.staffAccount),
        eq(userData.federalStatus, user.federalStatus),
        sql`${userData.monthlySkillResets} = CAST(${JSON.stringify(user.monthlySkillResets)} AS JSON)`,
        gte(userData.reputationPoints, cost),
        sql`EXISTS (
          SELECT 1 FROM ${userSkill}
          WHERE ${userSkill.userId} = ${user.userId} AND ${userSkill.activated} = true
        )`,
      ),
    );
};

/** Build deletion of all skills belonging to one user. */
export const deleteUserSkills = (
  client: Pick<DrizzleClient, "delete">,
  userId: string,
) => client.delete(userSkill).where(eq(userSkill.userId, userId));

/** Build the `actionLog` insert for `resetSkillPoints`. */
export const insertActionLogForResetSkillPoints = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  user: { avatarLight: null | string },
  resetActionLogDetails: {
    changes: string[];
    relatedMsg: string;
    relatedValue: number;
  },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "skillReset",
    relatedId: null,
    relatedImage: user.avatarLight,
    ...resetActionLogDetails,
  });

/** Build the `userSkill` selection for `resetAllUsersSkillPoints`. */
export const selectUserSkillForResetAllUsersSkillPoints = (
  client: Pick<DrizzleClient, "select">,
  BATCH_SIZE: 500,
) => client.select({ id: userSkill.id }).from(userSkill).limit(BATCH_SIZE);

/** Build the `userSkill` deletion for `resetAllUsersSkillPoints`, using predicates on `id`. */
export const deleteUserSkillForResetAllUsersSkillPoints = (
  client: Pick<DrizzleClient, "delete">,
  ids: string[],
) => client.delete(userSkill).where(inArray(userSkill.id, ids));

/** Build the `actionLog` insert for `resetAllUsersSkillPoints`. */
export const insertActionLogForResetAllUsersSkillPoints = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  user: { username: string; avatarLight: null | string },
  totalDeleted: number,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "userSkill",
    changes: [`Partial mass reset of users' skill trees`],
    relatedId: null,
    relatedMsg: `Partial skill tree reset by ${user.username} (${totalDeleted} entries cleared, some remained)`,
    relatedImage: user.avatarLight,
  });

/** Build the `actionLog` insert for `resetAllUsersSkillPoints`. */
export const insertActionLogForResetAllUsersSkillPoints2 = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  user: { username: string; avatarLight: null | string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "userSkill",
    changes: [`Mass reset all users' skill trees`],
    relatedId: null,
    relatedMsg: `Mass skill tree reset by ${user.username}`,
    relatedImage: user.avatarLight,
  });

/** Build the `skillTreeFolder` listing for `getAllFolders`. */
export const listSkillTreeFolderForGetAllFolders = (
  client: Pick<DrizzleClient, "query">,
) =>
  client.query.skillTreeFolder.findMany({
    orderBy: [asc(skillTreeFolder.order), asc(skillTreeFolder.name)],
  });

/** Build the `skillTree` listing for `getFolderStats`. */
export const listSkillTreeForGetFolderStats = (client: Pick<DrizzleClient, "query">) =>
  client.query.skillTree.findMany({
    columns: { id: true, folderId: true, hidden: true, skillType: true },
    with: { folder: true },
  });

/** Build the `skillTreeFolder` insert for `createFolder`. */
export const insertSkillTreeFolderForCreateFolder = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
  input: SkillTreeFolderInput,
) =>
  client.insert(skillTreeFolder).values({
    id,
    name: input.name,
    image: input.image || "",
    description: input.description || null,
    hidden: input.hidden || false,
    order: input.order || 0,
  });

/** Build the `skillTreeFolder` lookup for `updateFolder`, using predicates on `id`. */
export const findSkillTreeFolderForUpdateFolder = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.skillTreeFolder.findFirst({
    where: eq(skillTreeFolder.id, input.id),
  });

/**
 * Update a folder while its visibility is still the `hidden` value the caller checked,
 * so a save cannot revert a concurrent hide; check `rowsAffected`.
 */
export const updateSkillTreeFolderForUpdateFolder = (
  client: Pick<DrizzleClient, "update">,
  input: {
    data: SkillTreeFolderInput;
    id: string;
  },
  folder: { hidden: boolean },
) =>
  client
    .update(skillTreeFolder)
    .set({
      name: input.data.name,
      image: input.data.image || "",
      description: input.data.description || null,
      hidden: input.data.hidden || false,
      order: input.data.order || 0,
      updatedAt: new Date(),
    })
    .where(
      and(eq(skillTreeFolder.id, input.id), eq(skillTreeFolder.hidden, folder.hidden)),
    );

/** Build the `skillTreeFolder` lookup for `deleteFolder`, selecting `id` and `hidden`, using predicates on `id`. */
export const findSkillTreeFolderForDeleteFolder = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.skillTreeFolder.findFirst({
    where: eq(skillTreeFolder.id, input.id),
    columns: { id: true, hidden: true },
  });

/** Build the `skillTree` listing for `deleteFolder`, selecting only `id`, using predicates on `folderId`. */
export const listSkillTreeForDeleteFolder = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.skillTree.findMany({
    where: eq(skillTree.folderId, input.id),
    columns: { id: true },
  });

/** Build the `skillTreeFolder` deletion for `deleteFolder`, using predicates on `id`. */
export const deleteSkillTreeFolderForDeleteFolder = (
  client: Pick<DrizzleClient, "delete">,
  input: { id: string },
) => client.delete(skillTreeFolder).where(eq(skillTreeFolder.id, input.id));

/** Build the `skillTreeFolder` update for `reorderFolders`, setting `order` and `updatedAt`, using predicates on `id`. */
export const updateSkillTreeFolderForReorderFolders = (
  client: Pick<DrizzleClient, "update">,
  order: number,
  id: string,
) =>
  client
    .update(skillTreeFolder)
    .set({ order, updatedAt: new Date() })
    .where(eq(skillTreeFolder.id, id));

/** Build the `skillTree` lookup, selecting only `id`, using predicates on `id`. */
export const findRequiredSkillTreeEntry = (
  client: Pick<DrizzleClient, "query">,
  input: { data: { requiredSkillId: string } },
) =>
  client.query.skillTree.findFirst({
    columns: { id: true },
    where: eq(skillTree.id, input.data.requiredSkillId),
  });

/** Editable folder fields shared by the create and update statements. */
type SkillTreeFolderInput = {
  name: string;
  image?: string | undefined;
  description?: string | undefined;
  hidden?: boolean | undefined;
  order?: number | undefined;
};
