import type { ContentType } from "@/drizzle/constants";
import {
  ARRIVAL_PUP_AI_ID,
  BLACKSTEEL_CHAPTERS,
  BLACKSTEEL_COURIER_AI_ID,
  BLACKSTEEL_DEBRIEF_QUEST_ID,
  BLACKSTEEL_DOUBLE_AI_ID,
  BLACKSTEEL_LEAD_QUEST_IDS,
  BLACKSTEEL_PROCTOR_AI_ID,
  BLUE_BLADE_EYES_BLOODLINE_ID,
  CHUNIN_EXAM_QUEST_ID,
  CREATOR_TRIAL_FIRST_FORM,
  CS_SFX,
  HEAVENLY_SONATA_BLOODLINE_ID,
  HOME_FURNITURE_STARTERS,
  ID_ANIMATION_HEAL,
  ID_ANIMATION_HIT,
  ID_ANIMATION_SMOKE,
  ID_SFX_CLEANSE,
  ID_SFX_CLEAR,
  ID_SFX_HEAL,
  ID_SFX_HIT,
  ID_SFX_MOVE,
  ID_SFX_SMOKE,
  ID_SFX_TRANSFORMATION_BURST,
  ID_SFX_TRANSFORMATION_SURGE,
  JONIN_EXAM_QUEST_ID,
  ONBOARDING_DAILY_QUEST_IDS,
  SAGE_MODE_ACTIVATION_JUTSU_ID,
  SB_SFX,
  SILENT_BLOOM_QUEST_ID,
  TD_SFX,
  TERR_BOT_ID,
  TRAINING_ARENA_DUMMY_ID,
  TUTORIAL_ARENA_DUMMY_ID,
  TUTORIAL_GENIN_EXAM_QUEST_ID,
  TUTORIAL_ITEM_ID,
  TUTORIAL_JUTSU_ID,
  TUTORIAL_STARTER_QUEST_ID,
  VILLAGE_PROTECTOR_AI_ID,
} from "@/drizzle/constants";
import { sharedNpcPortraits } from "@/libs/characterSprites/sharedNpcPortraits";
import { KESSEN_RESERVED_ITEM_IDS } from "@/libs/kessen/reservedContent";
import { npcPortraitOutfits } from "@/libs/rendering/world3d/actorAppearance";

/**
 * Content referenced by game code, grouped by the table that owns the ID. Add code
 * dependencies here using their source constants; cue maps include every cue automatically.
 * Staff may edit these definitions, but deleting them requires removing the code dependency.
 */
export const RESERVED_CONTENT_IDS: Readonly<
  Record<ReservedContentType, readonly string[]>
> = {
  activityStreak: [],
  ai: [
    TUTORIAL_ARENA_DUMMY_ID,
    TRAINING_ARENA_DUMMY_ID,
    VILLAGE_PROTECTOR_AI_ID,
    CREATOR_TRIAL_FIRST_FORM,
    TERR_BOT_ID,
    BLACKSTEEL_PROCTOR_AI_ID,
    BLACKSTEEL_DOUBLE_AI_ID,
    BLACKSTEEL_COURIER_AI_ID,
    ARRIVAL_PUP_AI_ID,
    ...sharedNpcPortraits.map(({ userId }) => userId),
  ],
  asset: [
    ...new Set([
      ID_ANIMATION_SMOKE,
      ID_ANIMATION_HIT,
      ID_ANIMATION_HEAL,
      ID_SFX_SMOKE,
      ID_SFX_HIT,
      ID_SFX_HEAL,
      ID_SFX_MOVE,
      ID_SFX_CLEANSE,
      ID_SFX_CLEAR,
      ID_SFX_TRANSFORMATION_SURGE,
      ID_SFX_TRANSFORMATION_BURST,
      ...Object.values(TD_SFX),
      ...Object.values(CS_SFX),
      ...Object.values(SB_SFX),
      // Character creation and masked identities select these character designs by ID.
      "body",
      "head-hard",
      "head-soft",
      "head-sharp",
      "hair-short",
      "hair-long",
      "beard-long",
      "beard-full",
      "beard-stubble",
      "shirt",
      "pants",
      "sandals",
      "hood",
      "mask",
      "glasses",
      "piercing",
      "bandana",
      "tattoo",
      "scar",
      // Story encounters and the opening of the Academy Trials.
      "tactical-cuirass",
      "leather",
      "leggings",
      "boots",
      "gloves",
      "armarmour",
      "belt",
      // Fixed Tower Defense and Silent Blade outfits also use these designs directly.
      "shuriken",
      "shirt-sleeveless",
      "chainmail",
      "helmet",
      "hair-braid",
      "bow",
      "club",
      "wide-hat",
      "saber",
      "spear",
      "crossbow",
      "scimitar",
      "whip",
      "rapier",
      // Portraits can render a design directly, without a matching item row.
      ...[...npcPortraitOutfits, ...sharedNpcPortraits].flatMap(({ appearance }) =>
        appearance.layers.map((layer) => layer.profile),
      ),
      ...sharedNpcPortraits.map(({ profile }) => profile),
    ]),
  ],
  badge: [],
  bloodline: [HEAVENLY_SONATA_BLOODLINE_ID, BLUE_BLADE_EYES_BLOODLINE_ID],
  bloodline_reskin: [],
  guide: [],
  hunting: [],
  item: [
    TUTORIAL_ITEM_ID,
    ...HOME_FURNITURE_STARTERS.map(({ itemId }) => itemId),
    ...KESSEN_RESERVED_ITEM_IDS,
    ...sharedNpcPortraits.map(({ itemId }) => itemId),
  ],
  item_variant: [],
  jutsu: [TUTORIAL_JUTSU_ID, SAGE_MODE_ACTIVATION_JUTSU_ID],
  jutsu_reskin: [],
  mapAsset: [],
  mapTerrain: [],
  quest: [
    TUTORIAL_STARTER_QUEST_ID,
    TUTORIAL_GENIN_EXAM_QUEST_ID,
    ...BLACKSTEEL_CHAPTERS.map(({ questId }) => questId),
    ...BLACKSTEEL_LEAD_QUEST_IDS,
    BLACKSTEEL_DEBRIEF_QUEST_ID,
    CHUNIN_EXAM_QUEST_ID,
    JONIN_EXAM_QUEST_ID,
    SILENT_BLOOM_QUEST_ID,
    ...ONBOARDING_DAILY_QUEST_IDS,
  ],
  rewardPackage: [],
  rewardNode: [],
  sageMode: [],
  skillTree: [],
  skillTreeFolder: [],
  splash: [],
  title: [],
  user: [TERR_BOT_ID],
};

/** Explain a reserved definition's deletion rejection using the normal mutation response. */
export const reservedContentDeletionError = (
  type: ReservedContentType,
  id: string,
): string | null =>
  isReservedContent(type, id)
    ? "Cannot delete reserved content: game code depends on this ID. Remove its code references and reservation before deleting it."
    : null;

/** Shared portraits and their clones lose the whole outfit without this chest design. */
export const reservedNpcGarmentError = (
  itemId: string,
  slot: string,
  profile: string | null,
  variantId?: string,
): string | null => {
  const portrait = sharedNpcPortraits.find((entry) => entry.itemId === itemId);
  if (!portrait) return null;
  if (
    variantId !== undefined &&
    (!portrait.variantId ||
      collator.compare(portrait.variantId, variantId.trimEnd()) !== 0)
  )
    return null;
  return slot === "CHEST" && profile === portrait.profile
    ? null
    : `This garment identifies an NPC. Keep the CHEST slot and the ${portrait.profile} design.`;
};

/**
 * Explain why a reserved quest's placement change is rejected: a story chapter whose
 * type, visibility or prerequisite changes can strand every player on it. Callers gate
 * whether privileged staff may bypass this check.
 */
export const reservedQuestPlacementError = (
  id: string,
  previous: QuestPlacement,
  next: QuestPlacement,
): string | null => {
  if (!isReservedContent("quest", id)) return null;
  const changed = [
    previous.questType !== next.questType && "type",
    previous.hidden !== next.hidden && "visibility",
    // Omitted prerequisiteQuestId leaves the stored column unchanged on partial updates.
    next.prerequisiteQuestId !== undefined &&
      (previous.prerequisiteQuestId || null) !== (next.prerequisiteQuestId || null) &&
      "prerequisite",
  ].filter(Boolean);
  return changed.length > 0
    ? `Cannot change the ${changed.join(", ")} of a reserved quest: game code depends on it (for example the story chapters). Create a new quest instead, or ask a content admin.`
    : null;
};

/** Protect required AI and system identities at every character or account deletion entry. */
export const reservedCharacterDeletionError = (userId: string): string | null =>
  reservedContentDeletionError("ai", userId) ??
  reservedContentDeletionError("user", userId);

/** Whether game code depends on a definition of this type and ID. */
const isReservedContent = (type: ReservedContentType, id: string) =>
  // Compare conservatively across case, accents and trailing spaces so aliases cannot
  // bypass reservations on case-insensitive database lookups or shared character deletion.
  RESERVED_CONTENT_IDS[type].some(
    (reservedId) => collator.compare(reservedId, id.trimEnd()) === 0,
  );

const collator = new Intl.Collator("en", { sensitivity: "base" });

/** The quest fields that decide whether and when players can reach a quest. */
type QuestPlacement = {
  questType: string;
  hidden: boolean;
  prerequisiteQuestId?: string | null;
};

type ReservedContentType =
  | ContentType
  | "hunting"
  | "item_variant"
  | "rewardPackage"
  | "rewardNode"
  | "skillTreeFolder";
