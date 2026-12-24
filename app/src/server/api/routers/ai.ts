import { nanoid } from "nanoid";
import { z } from "zod";
import { getAiWardrobeUpdate, getToggleAiProfileUserUpdate } from "@/deltas/ai";
import {
  AI_PROFILE_MAX_RULES,
  ItemSlots,
  NPC_AI_PROFILE_MAX_RULES,
  TRANSFORMATION_ACTION,
} from "@/drizzle/constants";
import type { AiTransformation } from "@/drizzle/schema";
import { resolveItemSprite } from "@/libs/characterSprites/appearance";
import {
  npcEquipmentLayer,
  resolveNpcBase,
  resolveNpcEquipment,
} from "@/libs/characterSprites/npcEquipment";
import { bossChainIssue, bossFormsFrom } from "@/libs/combat/bossFight";
import { editedReason, outdateProposalsFor } from "@/libs/contentReview/outdate";
import { cosmeticSlotsForItem } from "@/libs/item";
import { readCharacterModelIndex } from "@/libs/rendering/world3d/modelProfile";
import {
  deleteAiTransformation,
  executeRowsForToggleAiProfile,
  fetchAiLoadoutStateForToggleAiProfile,
  fetchAiProfileById,
  fetchAiProfileForUpdate,
  fetchAiRuleChoices,
  fetchUnlinkedAiProfileByUserId,
  findAiWardrobe,
  insertAiProfileForToggleAiProfile,
  listAiForBossFight,
  listAiTransformations,
  listAiWardrobeItems,
  listItemForUpdateAiProfile,
  listJutsuForUpdateAiProfile,
  listQuestForGetAiRelations,
  saveAiTransformation,
  saveAiWardrobeSlot,
  setUserAiProfile,
  updateAiProfileForUpdateAiProfile,
  updateUserDataForToggleAiProfile,
  upsertAiProfileForToggleAiProfile,
} from "@/queries/ai";
import { clearCosmeticSlot } from "@/queries/cosmetic";
import { fetchContentViewerRole, fetchUser } from "@/queries/profile";
import {
  fetchAnimationAiName,
  insertSpriteAnimationLog,
  touchAnimationAi,
} from "@/queries/spriteAnimation";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  publicProcedure,
  serverError,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { invalidateOverworldSectorPlacements } from "@/server/utils/caches/overworldSectorPlacements";
import {
  canChangeContent,
  canChangeDefaultAiProfile,
  canViewContentDefinition,
  getContentRole,
} from "@/utils/permissions";
import {
  countCustomRules,
  updateAiProfileSchema,
  updateAiTransformationSchema,
} from "@/validators/ai";
import { idSchema } from "@/validators/misc";
import { userDeltaResponseSchema } from "@/validators/userCache";

const wardrobeChoice = z
  .object({
    itemId: z.string().min(1).max(191),
    variantId: z.string().min(1).max(191).nullable(),
  })
  .nullable();

const wardrobeChoices = async (client: DrizzleClient, itemId?: string) => {
  const items = await listAiWardrobeItems(client, itemId);
  const choices = items.flatMap((item) => {
    const slots = cosmeticSlotsForItem(item);
    if (!slots.length) return [];
    return [null, ...item.variants].flatMap((variant) => {
      const visual = resolveItemSprite(item, variant);
      const source = variant?.characterProfile === visual.profile ? variant : item;
      if (visual.profile === "NONE" || !source.modelSource) return [];
      return [
        {
          modelSource: source.modelSource,
          slots,
          itemId: item.id,
          variantId: variant?.id ?? null,
          label: variant ? `${item.name} · ${variant.name}` : item.name,
          visual,
        },
      ];
    });
  });
  const baseline = choices.some((entry) => entry.modelSource === "baseline")
    ? await readCharacterModelIndex()
    : undefined;
  return choices.flatMap(({ modelSource, ...choice }) =>
    modelSource === "model" ||
    (baseline && Object.hasOwn(baseline.profiles, choice.visual.profile))
      ? [choice]
      : [],
  );
};

export const aiRouter = createTRPCRouter({
  /** Load targeting details for the signed-in player when they open the rule editor. */
  getRuleChoices: protectedProcedure.query(async ({ ctx }) => {
    const choices = await fetchAiRuleChoices(ctx.drizzle, ctx.userId);
    if (!choices) return null;
    const role = getContentRole(choices);
    // An owned copy may outlive its definition.
    return {
      userId: choices.userId,
      jutsus: choices.jutsus.flatMap(({ jutsu, ...entry }) => {
        if (!jutsu || !canViewContentDefinition(jutsu, role)) return [];
        const { hidden, ...choice } = jutsu;
        return [{ ...entry, jutsu: choice }];
      }),
      items: choices.items.flatMap(({ item, ...entry }) => {
        if (!item || !canViewContentDefinition(item, role)) return [];
        const { hidden, ...choice } = item;
        return [{ ...entry, item: choice }];
      }),
    };
  }),
  getAiProfile: protectedProcedure
    .meta({ mcp: { description: "Get AI profile by ID" } })
    .input(idSchema)
    .query(async ({ ctx, input }) => {
      // Query
      const [user, profile] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchAiProfileById(ctx.drizzle, input.id),
      ]);
      // Guard
      if (!profile) {
        throw serverError("NOT_FOUND", "Profile not found");
      }
      // Players read the rules of each of their own jutsu loadouts, not only the active one.
      if (
        !canChangeContent(user.role) &&
        profile.id !== "Default" &&
        profile.userId !== user.userId
      ) {
        throw serverError("UNAUTHORIZED", "Unauthorized");
      }
      // Return
      return profile;
    }),
  updateAiProfile: protectedProcedure
    .input(updateAiProfileSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, profile] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchAiProfileForUpdate(ctx.drizzle, input.id),
      ]);
      // Guard
      if (!profile) return errorResponse("Profile not found");
      if (!canChangeContent(user.role) && user.userId !== profile.userId) {
        return errorResponse("Unauthorized");
      }
      if (profile.id === "Default" && !canChangeDefaultAiProfile(user.role)) {
        return errorResponse("Default profile only modifiable by content admin");
      }
      // A jutsu loadout's rules end with the backup rules, which do not count toward the limit.
      if (profile.jutsuLoadoutId) {
        if (countCustomRules(input.rules) > AI_PROFILE_MAX_RULES) {
          return errorResponse(
            `Maximum of ${AI_PROFILE_MAX_RULES} custom rules allowed`,
          );
        }
      } else {
        const maxRules =
          profile.id !== "Default" && profile.user?.isAi
            ? NPC_AI_PROFILE_MAX_RULES
            : AI_PROFILE_MAX_RULES;
        if (input.rules.length > maxRules) {
          return errorResponse(`Maximum of ${maxRules} rules allowed`);
        }
      }
      // Update
      await updateAiProfileForUpdateAiProfile(ctx.drizzle, input);
      return { success: true, message: "AI rules saved" };
    }),
  /**
   * Switch between custom and Default AI rules. A player's rules belong to their active jutsu
   * loadout; a staff AI has a single profile.
   */
  toggleAiProfile: protectedProcedure
    // Without `custom`, the current choice flips.
    .input(z.object({ aiId: z.string(), custom: z.boolean().optional() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, target] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUser(ctx.drizzle, input.aiId),
      ]);
      // Guard
      if (!canChangeContent(user.role) && user.userId !== target.userId) {
        return errorResponse("Unauthorized");
      }
      const custom = input.custom ?? !target.aiProfileId;
      if (target.isAi) {
        const profile = await fetchUnlinkedAiProfileByUserId(
          ctx.drizzle,
          target.userId,
        );
        if (!custom) {
          await updateUserDataForToggleAiProfile(ctx.drizzle, target);
        } else if (profile) {
          await setUserAiProfile(ctx.drizzle, profile.id, target.userId);
        } else {
          const id = nanoid();
          await Promise.all([
            insertAiProfileForToggleAiProfile(ctx.drizzle, id, target),
            setUserAiProfile(ctx.drizzle, id, target.userId),
          ]);
        }
        return { success: true, message: "AiProfile updated" };
      }
      const loadoutId = target.jutsuLoadout;
      if (!loadoutId) return errorResponse("Choose a jutsu loadout above first");
      // Update
      if (custom) {
        await upsertAiProfileForToggleAiProfile(
          ctx.drizzle,
          nanoid(),
          target.userId,
          loadoutId,
        );
      }
      await executeRowsForToggleAiProfile(
        ctx.drizzle,
        target.userId,
        loadoutId,
        custom,
      );
      // The write is guarded on the active loadout; read back what the player now fights with.
      const state = await fetchAiLoadoutStateForToggleAiProfile(
        ctx.drizzle,
        target.userId,
      );
      if (
        state?.jutsuLoadout !== loadoutId ||
        state.loadout?.userId !== target.userId ||
        state.loadout.customAi !== custom
      ) {
        return errorResponse("Your jutsu loadout changed. Please try again.");
      }
      return {
        success: true,
        message: custom ? "Custom AI rules enabled" : "Default AI rules enabled",
        ...(target.userId === ctx.userId
          ? getToggleAiProfileUserUpdate(loadoutId, state.aiProfileId)
          : {}),
      };
    }),
  /** One boss fight as staff see it: this AI's link and every form with its readiness. */
  getBossFight: protectedProcedure
    .meta({
      mcp: { description: "Get an AI's boss transformation and its chain of forms" },
    })
    .input(z.object({ aiId: z.string() }))
    .query(async ({ ctx, input }) => {
      const [user, links] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        listAiTransformations(ctx.drizzle),
      ]);
      if (!canChangeContent(user.role)) {
        throw serverError("UNAUTHORIZED", "Unauthorized");
      }
      const first = bossChainStart(input.aiId, links);
      const chain = bossFormsFrom(first, links);
      const ais = await listAiForBossFight(
        ctx.drizzle,
        chain.map((form) => form.aiId),
      );
      return {
        transformation: links.find((link) => link.userId === input.aiId) ?? null,
        forms: chain.flatMap(({ aiId, arrival }) => {
          const ai = ais.find((row) => row.userId === aiId);
          if (!ai) return [];
          const actions = ai.spriteAnimationBindings.map((row) => row.actionKey);
          return [
            {
              userId: ai.userId,
              username: ai.username,
              avatar: ai.avatar,
              announce: arrival?.announce,
              hasIdle: actions.includes("idle"),
              hasArrivalClip: actions.includes(TRANSFORMATION_ACTION),
              jutsuCount: ai.jutsus.length,
            },
          ];
        }),
      };
    }),
  /** Only explicitly fitted slots on a registered humanoid accept visual overrides. */
  getWardrobe: protectedProcedure.input(idSchema).query(async ({ ctx, input }) => {
    const [user, ai] = await Promise.all([
      fetchUser(ctx.drizzle, ctx.userId),
      findAiWardrobe(ctx.drizzle, input.id),
    ]);
    if (user.isBanned || !canChangeContent(user.role))
      throw serverError("UNAUTHORIZED", "Content editor access required");
    if (!ai) return null;
    const source = resolveNpcBase(ai);
    if (!source) return null;
    const { base, outfit } = source;
    const defaults = resolveNpcEquipment({ ...ai, cosmeticSlots: [] }) ?? base;
    const slots = ItemSlots.flatMap((slot) => {
      const layer = npcEquipmentLayer(defaults, slot);
      if (!layer || slot === "NONE" || (!outfit && slot === "CHEST")) return [];
      const current = ai.cosmeticSlots.find((x) => x.slot === slot);
      return [
        {
          slot,
          layer,
          saved: current
            ? { itemId: current.itemId, variantId: current.variantId }
            : null,
        },
      ];
    });
    if (!slots.length) return null;
    // Only confirmed editors of a fitted character need the equipment catalogue.
    const choices = await wardrobeChoices(ctx.drizzle);
    return {
      id: ai.userId,
      appearance: resolveNpcEquipment(ai) ?? base,
      slots,
      choices: choices.filter((x) => slots.some((s) => x.slots.includes(s.slot))),
    };
  }),
  saveWardrobe: protectedProcedure
    .input(
      z.object({
        id: idSchema.shape.id,
        slot: z.enum(ItemSlots),
        choice: wardrobeChoice,
        expected: wardrobeChoice,
      }),
    )
    .output(
      baseServerResponse.extend({
        wardrobeUpdate: z.custom<ReturnType<typeof getAiWardrobeUpdate>>().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { id, slot, choice, expected } = input;
      const [user, ai, choices] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findAiWardrobe(ctx.drizzle, id),
        choice ? wardrobeChoices(ctx.drizzle, choice.itemId) : [],
      ]);
      if (user.isBanned || !canChangeContent(user.role))
        return errorResponse("Content editor access required");
      if (!ai) return errorResponse("AI not found");
      const source = resolveNpcBase(ai);
      const original = source && npcEquipmentLayer(source.base, slot);
      if (!original || (!source.outfit && slot === "CHEST") || slot === "NONE")
        return errorResponse("This AI has no fitted equipment in that slot.");
      const saved = ai.cosmeticSlots.find((x) => x.slot === slot);
      if (
        saved?.itemId !== expected?.itemId ||
        saved?.variantId !== expected?.variantId
      )
        return errorResponse(
          "The outfit changed. Check the current selection before saving.",
        );
      const next = choices.find(
        (x) =>
          x.itemId === choice?.itemId &&
          x.variantId === choice.variantId &&
          x.slots.includes(slot),
      );
      if (choice && !next)
        return errorResponse("Choose an appearance that fits this slot.");
      if (choice?.itemId === saved?.itemId && choice?.variantId === saved?.variantId)
        return errorResponse("Choose a different appearance.");
      // Like other reversible appearance edits, simultaneous saves to one slot are last-write-wins.
      if (choice) {
        const result = await saveAiWardrobeSlot(ctx.drizzle, {
          userId: id,
          slot,
          ...choice,
        });
        if (!result.rowsAffected)
          return errorResponse(
            "The outfit changed. Refresh the wardrobe and try again.",
          );
      } else await clearCosmeticSlot(ctx.drizzle, id, slot);
      await Promise.all([
        touchAnimationAi(ctx.drizzle, id),
        insertSpriteAnimationLog(ctx.drizzle, {
          id: nanoid(),
          userId: ctx.userId,
          tableName: "ai",
          relatedId: id,
          relatedMsg: `Wardrobe · ${ai.username}`,
          changes: [`${slot} · ${next?.label ?? "Default outfit"}`],
        }),
        invalidateOverworldSectorPlacements(),
      ]);
      await outdateProposalsFor(
        ctx.drizzle,
        "AI",
        [id],
        editedReason("AI", ai.username, user.username),
      );
      const defaults = !choice && resolveNpcEquipment({ ...ai, cosmeticSlots: [] });
      const layer = defaults
        ? (npcEquipmentLayer(defaults, slot) ?? original)
        : original;
      return {
        success: true,
        message: "Outfit saved",
        wardrobeUpdate: getAiWardrobeUpdate(slot, layer, next),
      };
    }),
  /** Save or clear what an AI becomes when it falls, keeping every chain finite. */
  updateTransformation: protectedProcedure
    .meta({
      mcp: { description: "Set or clear the form an AI transforms into when defeated" },
    })
    .input(updateAiTransformationSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const { aiId, transformation } = input;
      const [user, ai, next, links] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchAnimationAiName(ctx.drizzle, aiId),
        transformation
          ? fetchAnimationAiName(ctx.drizzle, transformation.nextAiId)
          : undefined,
        listAiTransformations(ctx.drizzle),
      ]);
      if (user.isBanned || !canChangeContent(user.role))
        return errorResponse("Content editor access required");
      if (!ai) return errorResponse("AI not found");
      if (transformation && !next) return errorResponse("The next form must be an AI");
      const issue =
        transformation &&
        bossChainIssue({ userId: aiId, nextAiId: transformation.nextAiId }, links);
      if (issue) return errorResponse(issue);
      await Promise.all([
        transformation
          ? saveAiTransformation(ctx.drizzle, aiId, transformation)
          : deleteAiTransformation(ctx.drizzle, aiId),
        touchAnimationAi(ctx.drizzle, aiId),
        insertSpriteAnimationLog(ctx.drizzle, {
          id: nanoid(),
          userId: ctx.userId,
          tableName: "ai",
          relatedId: aiId,
          relatedMsg: `Boss transformation: ${ai.username}`,
          changes: [next ? `Transforms into ${next.username}` : "No longer transforms"],
        }),
      ]);
      await outdateProposalsFor(
        ctx.drizzle,
        "AI",
        [aiId],
        editedReason("AI", ai.username, user.username),
      );
      return { success: true, message: "Boss transformation saved" };
    }),
  /** Quests referencing an AI; unreleased quests are listed for content editors only. */
  getAiRelations: publicProcedure
    .meta({ mcp: { description: "Get quests referencing an AI" } })
    .input(z.object({ aiId: z.string() }))
    .query(async ({ ctx, input }) => {
      const [results, role] = await Promise.all([
        getAiRelations(ctx.drizzle, input.aiId),
        fetchContentViewerRole(ctx.drizzle, ctx.userId),
      ]);
      return {
        questsUsingAi: results.questsUsingAi.filter((entry) =>
          canViewContentDefinition(entry, role),
        ),
      };
    }),
});

/**
 * Find quests referencing an AI in objectives (opponentAIs/allyAIs/attackers)
 */
export const getAiRelations = async (client: DrizzleClient, aiId: string) => {
  const questsUsingAi = await listQuestForGetAiRelations(client, aiId);

  return { questsUsingAi };
};
export type AiRelations = Awaited<ReturnType<typeof getAiRelations>>;

/** The earliest form leading into `aiId`, so any form's page shows the whole boss. */
const bossChainStart = (aiId: string, links: AiTransformation[]) => {
  const seen = new Set([aiId]);
  let first = aiId;
  let previous = links.find((link) => link.nextAiId === first);
  while (previous && !seen.has(previous.userId)) {
    first = previous.userId;
    seen.add(first);
    previous = links.find((link) => link.nextAiId === first);
  }
  return first;
};
