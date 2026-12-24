/**
 * Database access for ai; authorization and transaction scopes stay in callers.
 */
import { and, asc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  aiProfile,
  aiTransformation,
  gameAsset,
  item,
  itemVariant,
  jutsu,
  jutsuLoadout,
  quest,
  userCosmeticSlot,
  userData,
} from "@/drizzle/schema";
import { spriteUserRelations } from "@/queries/characterSprites";
import { cosmeticSlotRelation } from "@/queries/cosmetic";
import type { DrizzleClient } from "@/server/db";
import type { AiTransformationInput, updateAiProfileSchema } from "@/validators/ai";

/** Every boss link; the table holds a handful of rows, read whole so chains need one query. */
export const listAiTransformations = (client: Pick<DrizzleClient, "query">) =>
  client.query.aiTransformation.findMany();

/** Save or replace an AI's next form in one statement; staff edits are last-write-wins. */
export const saveAiTransformation = (
  client: DrizzleClient,
  userId: string,
  { nextAiId, announce, log, tier, color, glow }: AiTransformationInput,
) =>
  client
    .insert(aiTransformation)
    .values({ userId, nextAiId, announce, log, tier, color, glow })
    .onDuplicateKeyUpdate({ set: { nextAiId, announce, log, tier, color, glow } });

/** Stop an AI transforming, leaving any forms that lead into it. */
export const deleteAiTransformation = (client: DrizzleClient, userId: string) =>
  client.delete(aiTransformation).where(eq(aiTransformation.userId, userId));

/** A deleted AI leaves no link to or from it. */
export const deleteAiTransformationsFor = (client: DrizzleClient, userId: string) =>
  client
    .delete(aiTransformation)
    .where(
      or(eq(aiTransformation.userId, userId), eq(aiTransformation.nextAiId, userId)),
    );

/** What the boss editor shows for each form, including its readiness to fight. */
export const listAiForBossFight = (client: DrizzleClient, userIds: string[]) =>
  client.query.userData.findMany({
    where: and(inArray(userData.userId, userIds), eq(userData.isAi, true)),
    columns: { userId: true, username: true, avatar: true },
    with: {
      spriteAnimationBindings: { columns: { actionKey: true } },
      jutsus: { columns: { jutsuId: true } },
    },
  });

/**
 * Fetches an AI profile from the database using the provided client and profile ID.
 *
 * @param client - The DrizzleClient instance used to query the database.
 * @param id - The unique identifier of the AI profile to fetch.
 * @returns The AI profile object, including its associated rules, or undefined when no
 * profile has the given ID.
 */
export const fetchAiProfileById = async (client: DrizzleClient, id: string) => {
  const profile = await client.query.aiProfile.findFirst({
    where: eq(aiProfile.id, id),
  });
  return profile;
};

/** Owned action names, targeting across jutsu loadouts and current item tags. */
export const fetchAiRuleChoices = (client: DrizzleClient, userId: string) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    columns: { userId: true, role: true, playsAsPlayer: true },
    with: {
      jutsus: {
        columns: { jutsuId: true },
        with: {
          jutsu: { columns: ruleChoiceColumns },
        },
      },
      items: {
        columns: { itemId: true, equipped: true, quantity: true },
        with: { item: { columns: ruleChoiceColumns } },
      },
    },
  });

const ruleChoiceColumns = {
  hidden: true,
  name: true,
  target: true,
  range: true,
  method: true,
} as const;

/** Load the profile identity and owner classification for enforcing rule limits. */
export const fetchAiProfileForUpdate = (client: DrizzleClient, id: string) =>
  client.query.aiProfile.findFirst({
    where: eq(aiProfile.id, id),
    columns: { id: true, userId: true, jutsuLoadoutId: true },
    with: { user: { columns: { isAi: true } } },
  });

/** The AI profile of a staff AI, which belongs to no jutsu loadout, or undefined when none exists. */
export const fetchUnlinkedAiProfileByUserId = (client: DrizzleClient, userId: string) =>
  client.query.aiProfile.findFirst({
    where: and(eq(aiProfile.userId, userId), isNull(aiProfile.jutsuLoadoutId)),
  });

/** A player's active jutsu loadout, whether it fights with its own rules, and the rules pointer. */
export const fetchAiLoadoutStateForToggleAiProfile = (
  client: DrizzleClient,
  userId: string,
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    columns: { jutsuLoadout: true, aiProfileId: true },
    with: { loadout: { columns: { userId: true, customAi: true } } },
  });

/**
 * Build the no-op upsert giving one of the player's own jutsu loadouts its AI profile row, once.
 */
export const upsertAiProfileForToggleAiProfile = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  userId: string,
  loadoutId: string,
) =>
  client.execute(sql`
    INSERT INTO ${aiProfile} (id, userId, jutsuLoadoutId, rules, includeDefaultRules)
    SELECT ${id}, ${jutsuLoadout.userId}, ${jutsuLoadout.id}, JSON_ARRAY(), true
    FROM ${jutsuLoadout}
    WHERE ${jutsuLoadout.id} = ${loadoutId} AND ${jutsuLoadout.userId} = ${userId}
    ON DUPLICATE KEY UPDATE \`AiProfile\`.\`id\` = \`AiProfile\`.\`id\`
  `);

/**
 * Build the update switching the player's active jutsu loadout between its own AI rules and the
 * Default ones, and pointing the profile at them, in one statement guarded on that loadout.
 */
export const executeRowsForToggleAiProfile = (
  client: Pick<DrizzleClient, "execute">,
  userId: string,
  loadoutId: string,
  custom: boolean,
) =>
  client.execute(
    custom
      ? sql`
    UPDATE ${userData}
    JOIN ${jutsuLoadout} ON ${jutsuLoadout.id} = ${userData.jutsuLoadout}
      AND ${jutsuLoadout.userId} = ${userData.userId}
    JOIN ${aiProfile} ON ${aiProfile.jutsuLoadoutId} = ${jutsuLoadout.id}
      AND ${aiProfile.userId} = ${userData.userId}
    SET ${jutsuLoadout.customAi} = true, ${userData.aiProfileId} = ${aiProfile.id}
    WHERE ${userData.userId} = ${userId} AND ${userData.jutsuLoadout} = ${loadoutId}
  `
      : sql`
    UPDATE ${userData}
    JOIN ${jutsuLoadout} ON ${jutsuLoadout.id} = ${userData.jutsuLoadout}
      AND ${jutsuLoadout.userId} = ${userData.userId}
    SET ${jutsuLoadout.customAi} = false, ${userData.aiProfileId} = NULL
    WHERE ${userData.userId} = ${userId} AND ${userData.jutsuLoadout} = ${loadoutId}
  `,
  );

/** Build the `jutsu` listing for `updateAiProfile`, using predicates on `id`. */
export const listJutsuForUpdateAiProfile = (
  client: Pick<DrizzleClient, "query">,
  input: { rules: import("@/validators/ai").AiRuleType[] },
) =>
  client.query.jutsu.findMany({
    where: inArray(
      jutsu.id,
      input.rules
        .filter((r) => "jutsuId" in r.action)
        .map((r) => (r.action as { jutsuId: string }).jutsuId),
    ),
  });

/** Build the `item` listing for `updateAiProfile`, using predicates on `id`. */
export const listItemForUpdateAiProfile = (
  client: Pick<DrizzleClient, "query">,
  input: { rules: import("@/validators/ai").AiRuleType[] },
) =>
  client.query.item.findMany({
    where: inArray(
      item.id,
      input.rules
        .filter((r) => "itemId" in r.action)
        .map((r) => (r.action as { itemId: string }).itemId),
    ),
  });

/**
 * Build the `aiProfile` update for `updateAiProfile`, setting `rules` and
 * `includeDefaultRules`, using predicates on `id`.
 */
export const updateAiProfileForUpdateAiProfile = (
  client: Pick<DrizzleClient, "update">,
  input: z.infer<typeof updateAiProfileSchema>,
) =>
  client
    .update(aiProfile)
    .set({ rules: input.rules, includeDefaultRules: input.includeDefaultRules })
    .where(eq(aiProfile.id, input.id));

/** Build the `userData` update for `toggleAiProfile`, setting `aiProfileId`, using predicates on `userId`. */
export const updateUserDataForToggleAiProfile = (
  client: Pick<DrizzleClient, "update">,
  target: { userId: string },
) =>
  client
    .update(userData)
    .set({ aiProfileId: null })
    .where(eq(userData.userId, target.userId));

/** Build an AI profile assignment for one user. */
export const setUserAiProfile = (
  client: Pick<DrizzleClient, "update">,
  profileId: string,
  userId: string,
) =>
  client
    .update(userData)
    .set({ aiProfileId: profileId })
    .where(eq(userData.userId, userId));

/** Build the `aiProfile` insert for `toggleAiProfile`. */
export const insertAiProfileForToggleAiProfile = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
  target: { userId: string },
) => client.insert(aiProfile).values({ id, userId: target.userId, rules: [] });

/** Build the `quest` listing for `getAiRelations`, selecting `id`, `name` and `hidden`, using predicates on `content`. */
export const listQuestForGetAiRelations = (
  client: Pick<DrizzleClient, "query">,
  aiId: string,
) =>
  client.query.quest.findMany({
    columns: { id: true, name: true, hidden: true },
    where: sql`(
      JSON_SEARCH(${quest.content}, 'one', ${aiId}, NULL, '$.objectives[*].opponentAIs[*].ids[*]') IS NOT NULL
      OR JSON_SEARCH(${quest.content}, 'one', ${aiId}, NULL, '$.objectives[*].allyAIs[*].ids[*]') IS NOT NULL
      OR JSON_SEARCH(${quest.content}, 'one', ${aiId}, NULL, '$.objectives[*].attackers[*].ids[*]') IS NOT NULL
    )`,
  });

/** Build the `userData` listing, selecting only `userId`, using predicates on `userId` and `isAi`. */
export const listAiUserIds = (client: Pick<DrizzleClient, "query">, aiIds: string[]) =>
  client.query.userData.findMany({
    where: and(inArray(userData.userId, aiIds), eq(userData.isAi, true)),
    columns: { userId: true },
  });

/** Match the wardrobe preview to the actor's current combat and sector equipment. */
export const findAiWardrobe = (client: DrizzleClient, aiId: string) =>
  client.query.userData.findFirst({
    where: and(eq(userData.userId, aiId), eq(userData.isAi, true)),
    columns: {
      userId: true,
      isAi: true,
      avatar: true,
      avatarLight: true,
      spriteWardrobe: true,
      username: true,
    },
    with: { items: spriteUserRelations.items, cosmeticSlots: cosmeticSlotRelation },
  });

const visualColumns = {
  id: true,
  name: true,
  characterProfile: true,
  characterColor: true,
  characterMaterialColors: true,
} as const;

// Read the directory status in the same statement for both items and variants.
// The outer characterProfile belongs to the item or variant, never GameAsset.
const wardrobeModel = (table: {
  characterProfile: typeof item.characterProfile | typeof itemVariant.characterProfile;
}) => ({
  modelSource: sql<"model" | "baseline" | null>`(
    SELECT IF(JSON_UNQUOTE(JSON_EXTRACT(design.characterManifest, '$.format')) = 'model', 'model', 'baseline')
    FROM ${gameAsset} design
    WHERE design.id = BINARY ${table.characterProfile} AND design.type = 'CHARACTER'
    AND (design.characterManifest IS NOT NULL OR design.characterConfig IS NOT NULL)
  )`.as("modelSource"),
});

/** Hidden costume definitions are available to staff alongside ordinary equipment. */
export const listAiWardrobeItems = (client: DrizzleClient, itemId?: string) =>
  client.query.item.findMany({
    where: and(ne(item.slot, "NONE"), itemId ? eq(item.id, itemId) : undefined),
    columns: { ...visualColumns, slot: true, itemType: true },
    extras: wardrobeModel,
    with: { variants: { columns: visualColumns, extras: wardrobeModel } },
    orderBy: asc(item.name),
  });

/** A clone needs every inventory row, including those outside the portrait's fitted slots. */
export const findAiForClone = (client: DrizzleClient, userId: string) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    with: {
      items: {
        columns: {
          ...spriteUserRelations.items.columns,
          itemId: true,
          activeVariantId: true,
          isInAuction: true,
          storedAtHome: true,
          craftingFinishedAt: true,
        },
        with: spriteUserRelations.items.with,
      },
      cosmeticSlots: cosmeticSlotRelation,
    },
  });

export type WardrobeSlot = typeof userCosmeticSlot.$inferInsert;

/** Clones inherit the parent design if a dye disappears. Saves require the exact choice. */
const selectWardrobeSlot = (
  { userId, slot, itemId, variantId = null }: WardrobeSlot,
  mode: "save" | "clone",
) => {
  const join = mode === "save" && variantId !== null ? sql`INNER JOIN` : sql`LEFT JOIN`;
  return sql`
      SELECT ${userId}, ${slot}, ${item.id}, ${itemVariant.id}
      FROM ${item}
      ${join} ${itemVariant}
        ON ${itemVariant.id} = ${variantId} AND ${itemVariant.itemId} = ${item.id}
      WHERE ${item.id} = ${itemId}`;
};

/** Insert or replace the visual in a single fitted slot. */
export const saveAiWardrobeSlot = (client: DrizzleClient, slot: WardrobeSlot) =>
  client
    .insert(userCosmeticSlot)
    .select(selectWardrobeSlot(slot, "save"))
    .onDuplicateKeyUpdate({
      set: { itemId: slot.itemId, variantId: slot.variantId ?? null },
    });

/** Give a cloned humanoid its own editable copy of the visual slots. */
export const copyAiWardrobe = (client: DrizzleClient, slots: WardrobeSlot[]) =>
  client.insert(userCosmeticSlot).select(
    sql.join(
      slots.map((slot) => selectWardrobeSlot(slot, "clone")),
      sql` UNION ALL `,
    ),
  );
