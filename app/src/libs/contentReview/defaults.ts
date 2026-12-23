import {
  DEFAULT_ITEM_DESCRIPTION,
  type GameAssetType,
  IMG_AVATAR_DEFAULT,
  type ItemType,
} from "@/drizzle/constants";
import type {
  badge,
  bloodline,
  gameAsset,
  item,
  jutsu,
  quest,
  title,
  userData,
} from "@/drizzle/schema";
import { MEAL_ITEM_DEFAULTS } from "@/validators/cooking";
import { CARD_ITEM_DEFAULTS, DEFAULT_CARD_DATA } from "@/validators/itemCard";
import {
  DEFAULT_FURNITURE_DATA,
  FURNITURE_ITEM_DEFAULTS,
} from "@/validators/itemFurniture";
import { ObjectiveReward } from "@/validators/rewards";

/** Initial Jutsu values shared by creation and the unsaved suggestion form. */
export const newJutsuValues = (id: string): typeof jutsu.$inferInsert => ({
  id,
  name: `New Jutsu - ${id}`,
  description: "New jutsu description",
  battleDescription: "%user uses %jutsu on %target",
  effects: [],
  range: 1,
  requiredRank: "STUDENT",
  requiredLevel: 1,
  target: "OTHER_USER",
  jutsuType: "AI",
  statClassification: "None",
  elementClassification: "None",
  image: IMG_AVATAR_DEFAULT,
});

/** Initial Item values shared by creation and the unsaved suggestion form. */
export const newItemValues = (
  id: string,
  input: { type: ItemType },
): typeof item.$inferInsert => ({
  id: id,
  name: `New Item - ${id}`,
  image: IMG_AVATAR_DEFAULT,
  description: DEFAULT_ITEM_DESCRIPTION,
  itemType: input.type,
  rarity: "COMMON",
  slot: "ITEM",
  target: "CHARACTER",
  effects: [],
  hidden: true,
  ...(input.type === "MEAL"
    ? { ...MEAL_ITEM_DEFAULTS, inShop: false, canBeTraded: true }
    : {}),
  ...(input.type === "FURNITURE"
    ? {
        ...FURNITURE_ITEM_DEFAULTS,
        furnitureData: { ...DEFAULT_FURNITURE_DATA },
        inShop: false,
        cost: 0,
        repsCost: 0,
        seichiSilverCost: 0,
      }
    : {}),
  ...(input.type === "CARD"
    ? {
        ...CARD_ITEM_DEFAULTS,
        cardData: { ...DEFAULT_CARD_DATA },
        inShop: false,
        cost: 0,
        repsCost: 0,
        seichiSilverCost: 0,
        canBeTraded: false,
      }
    : {}),
});

/** Initial Bloodline values shared by creation and the unsaved suggestion form. */
export const newBloodlineValues = (id: string): typeof bloodline.$inferInsert => ({
  id: id,
  name: `New Bloodline - ${id}`,
  image: IMG_AVATAR_DEFAULT,
  description: "New bloodline description",
  effects: [],
  rank: "D",
  statClassification: "None",
  hidden: true,
});

/** Initial Quest values shared by creation and the unsaved suggestion form. */
export const newQuestValues = (id: string): typeof quest.$inferInsert => ({
  id: id,
  name: `New Quest - ${id}`,
  image: IMG_AVATAR_DEFAULT,
  description: "",
  questType: "mission",
  medicalRank: "NONE",
  huntingRank: "NONE",
  gatheringRank: "NONE",
  hidden: true,
  prerequisiteQuestId: "",
  content: {
    sceneBackground: "",
    sceneCharacters: [],
    objectives: [],
    reward: ObjectiveReward.parse({}),
  },
});

/** Initial UserData values shared by creation and the unsaved suggestion form. */
export const newUserDataValues = (id: string): typeof userData.$inferInsert => ({
  userId: id,
  username: `New AI - ${id}`,
  gender: "Unknown",
  avatar: IMG_AVATAR_DEFAULT,
  avatarLight: IMG_AVATAR_DEFAULT,
  villageId: null,
  approvedTos: true,
  sector: 0,
  level: 100,
  isAi: true,
});

/** Initial GameAsset values shared by creation and the unsaved suggestion form. */
export const newGameAssetValues = (
  id: string,
  ctx: { userId: string },
  input?: { name: string; type: GameAssetType; folder?: string },
): typeof gameAsset.$inferInsert => ({
  id: id,
  name: input?.name ?? "Placeholder",
  type: input?.type ?? "STATIC",
  folder: input?.folder ?? "",
  image: IMG_AVATAR_DEFAULT,
  url: input?.type === "CHARACTER" ? "" : IMG_AVATAR_DEFAULT,
  ...(input?.type === "CHARACTER" ? { licenseDetails: "" } : {}),
  createdByUserId: ctx.userId,
});

/** Initial Badge values shared by creation and the unsaved suggestion form. */
export const newBadgeValues = (id: string): typeof badge.$inferInsert => ({
  id: id,
  name: `New Badge - ${id}`,
  image: IMG_AVATAR_DEFAULT,
  description: "",
});

/** Initial Title values shared by creation and the unsaved suggestion form. */
export const newTitleValues = (id: string): typeof title.$inferInsert => ({
  id,
  name: `New Title - ${id}`,
});
