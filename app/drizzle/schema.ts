import type { ModelMessage } from "ai";
import type { InferInsertModel, InferSelectModel } from "drizzle-orm";
import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  customType,
  date,
  datetime,
  double,
  float,
  index,
  int,
  json,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  smallint,
  text,
  tinyint,
  unique,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import * as consts from "@/drizzle/constants";
import type { BattleReplayRecord } from "@/libs/combat/replay";
import type {
  ActionEffect,
  BattleUserState,
  ExtraState,
  GroundEffect,
  UserEffect,
} from "@/libs/combat/types";
import type { Fortification, FortifyResult } from "@/libs/fortify";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import type { VillageDutyPatrol } from "@/libs/villageDuty";
import type { AiRuleType } from "@/validators/ai";
import type { BloodrightChange } from "@/validators/bloodright";
import type { CharacterManifestReference } from "@/validators/characterManifest";
import type {
  CharacterColor,
  CharacterEquipmentProfile,
  CharacterMaterialColors,
} from "@/validators/characterSprites";
import type { ZodAllTags } from "@/validators/combat";
import type { ChallengeMatch } from "@/validators/comments";
import type { CoordinateTargeting } from "@/validators/coordinateTargeting";
import type { DashboardContentGroup } from "@/validators/dashboard";
import type {
  DungeonContent,
  DungeonRewardReceipt,
  DungeonRunState,
} from "@/validators/dungeon";
import type { ForumCapability, ForumPolicy } from "@/validators/forum";
import type { GuideFaqItem } from "@/validators/guide";
import type { HomeRoomStyle } from "@/validators/home";
import type {
  HuntingHabitatContent,
  HuntingReceipt,
  HuntingSessionContent,
} from "@/validators/hunting";
import type { CardData, KessenFaction } from "@/validators/itemCard";
import type { FurnitureData, FurnitureVariantData } from "@/validators/itemFurniture";
import type { KessenGauntletConfiguration } from "@/validators/kessenGauntlet";
import type { MethodSize } from "@/validators/methodSize";
import type { QuestContentType, QuestTrackerType } from "@/validators/objectives";
import type { ZodPetSpeciesEffect } from "@/validators/petSpecies";
import type { PetTask } from "@/validators/petTasks";
import type { StoreContents } from "@/validators/points";
import type {
  RankedLoadoutSchema,
  RankedSeasonDivisionReward,
} from "@/validators/pvpRank";
import type { AdditionalContext } from "@/validators/reports";
import type {
  ResourceSiloEntryType,
  ResourceSiloProgress,
} from "@/validators/resourceSilos";
import type { ObjectiveRewardType, PendingRewardChoice } from "@/validators/rewards";
import type { SpriteWardrobe } from "@/validators/spriteWardrobe";
import type { TitleEffect } from "@/validators/title";
import type { EventTournamentState } from "@/validators/tournament";
import type { CraftingQueueMaterial } from "@/validators/train";
import type { TrialBossEntry } from "@/validators/trial";
import type {
  ObjectiveWarState,
  WarMissionAttempt,
  WarRules,
  WarSettlement,
} from "@/validators/war";
import type { CharacterConfig } from "../src/validators/characterAsset";

/** Per-category jutsu caps; NULL means unlimited in that mode. */
export const jutsuEquipLimit = mysqlTable("JutsuEquipLimit", {
  category: varchar("category", { length: 191 }).primaryKey().notNull(),
  unrankedMaxEquipped: int("unrankedMaxEquipped"),
  rankedMaxEquipped: int("rankedMaxEquipped"),
});

/** Shared cooldown duration per combat tag; battles retain their own snapshot. */
export const combatSharedCooldown = mysqlTable("CombatSharedCooldown", {
  tag: varchar("tag", { length: 191 }).primaryKey().notNull(),
  rounds: int("rounds").notNull(),
});

/** Editable habitats and their creature contracts; accepted sessions retain their own terms. */
export const huntingHabitat = mysqlTable("HuntingHabitat", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  content: json("content").$type<HuntingHabitatContent>().notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 }).notNull(),
});
/** Personal location, preparation timer and accepted terms, independent of contract allowances. */
export const huntingSession = mysqlTable(
  "HuntingSession",
  {
    userId: varchar("userId", { length: 191 }).primaryKey().notNull(),
    id: varchar("id", { length: 191 }).notNull(),
    habitatId: varchar("habitatId", { length: 191 }).notNull(),
    contractId: varchar("contractId", { length: 191 }).notNull(),
    // NULL permits finishing legacy sessions without recoverable accepted terms.
    content: json("content").$type<HuntingSessionContent>(),
    sector: smallint("sector").notNull(),
    readyAt: datetime("readyAt", { mode: "date", fsp: 3 }),
    battleId: varchar("battleId", { length: 191 }),
    version: int("version").default(0).notNull(),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 }).notNull(),
    lastResult: json("lastResult").$type<HuntingReceipt>(),
  },
  (t) => ({ habitat: index("HuntingSession_habitat_idx").on(t.habitatId) }),
);
/** Partial allowances survive finishing, changing contracts and changing occupations. */
export const huntingProgress = mysqlTable(
  "HuntingProgress",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    contractId: varchar("contractId", { length: 191 }).notNull(),
    used: int("used").default(0).notNull(),
    cooldownUntil: datetime("cooldownUntil", { mode: "date", fsp: 3 }),
    version: int("version").default(0).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.contractId] }),
    contract: index("HuntingProgress_contract_idx").on(t.contractId),
  }),
);
/** Battle-keyed receipts commit with allowance consumption and material delivery. */
export const huntingReceipt = mysqlTable(
  "HuntingReceipt",
  {
    battleId: varchar("battleId", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    contractId: varchar("contractId", { length: 191 }).notNull(),
    result: json("result").$type<HuntingReceipt>().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (t) => ({ user: index("HuntingReceipt_user_idx").on(t.userId) }),
);

/** Staff-authored definitions; each lobby captures its own immutable content snapshot. */
export const dungeon = mysqlTable("Dungeon", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  content: json("content").$type<DungeonContent>().notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 }).notNull(),
});
/** Shared party progress guarded by version CAS; battleId ties settlement to the active floor. */
export const dungeonRun = mysqlTable(
  "DungeonRun",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    dungeonId: varchar("dungeonId", { length: 191 }).notNull(),
    leaderId: varchar("leaderId", { length: 191 }).notNull(),
    content: json("content").$type<DungeonContent>().notNull(),
    state: json("state").$type<DungeonRunState>().notNull(),
    status: mysqlEnum("status", [
      "LOBBY",
      "STARTING",
      "FIGHTING",
      "BETWEEN",
      "PAUSED",
      "COMPLETED",
      "ENDED",
    ]).notNull(),
    version: int("version").default(0).notNull(),
    battleId: varchar("battleId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }),
  },
  (table) => ({ status: index("DungeonRun_status_idx").on(table.status) }),
);
/** Exclusive active-party reservations and durable, per-member completion receipts. */
export const dungeonMember = mysqlTable(
  "DungeonMember",
  {
    runId: varchar("runId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    // NULL releases the player for another run while retaining their completion receipt.
    activeUserId: varchar("activeUserId", { length: 191 }),
    reward: json("reward").$type<DungeonRewardReceipt>(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.runId, table.userId] }),
    active: uniqueIndex("DungeonMember_active_idx").on(table.activeUserId),
    user: index("DungeonMember_user_idx").on(table.userId),
  }),
);
/** Persisted run snapshot used by versioned transitions, start recovery and expiration. */
export type DungeonRun = InferSelectModel<typeof dungeonRun>;

export const vector = customType<{
  data: ArrayBuffer;
  config: { length: number };
  configRequired: true;
  driverData: Uint8Array | number[];
}>({
  dataType(config) {
    return `VECTOR(${config.length})`;
  },
  fromDriver(value) {
    // mysql2 decodes VECTOR into floats; PlanetScale returns binary bytes.
    if (Array.isArray(value)) return new Float32Array(value).buffer;
    return value.buffer.slice(
      value.byteOffset,
      value.byteOffset + value.byteLength,
    ) as ArrayBuffer;
  },
  toDriver(value) {
    return Buffer.from(value);
  },
});

/** Binary bytes up to 16 MB; mysql2 decodes them to a Buffer, PlanetScale to a Uint8Array. */
export const mediumBlob = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType() {
    return "MEDIUMBLOB";
  },
  toDriver(value) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  },
});

export const gameAsset = mysqlTable(
  "GameAsset",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    type: mysqlEnum("type", consts.GameAssetTypes).notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    url: varchar("url", { length: 191 }).notNull(),
    frames: tinyint("frames").default(1).notNull(),
    speed: tinyint("speed").default(1).notNull(),
    hidden: boolean("hidden").default(true).notNull(),
    folder: varchar("folder", { length: 191 }).default("").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    licenseDetails: text("licenseDetails").default("TNR").notNull(),
    createdByUserId: varchar("createdByUserId", { length: 191 }),
    onInitialBattleField: boolean("onInitialBattleField").default(false).notNull(),
    characterConfig: json("characterConfig")
      .$type<CharacterConfig | null>()
      .default(null),
    characterManifest: json(
      "characterManifest",
    ).$type<CharacterManifestReference | null>(),
  },
  (table) => {
    return {
      type: index("GameAsset_type_idx").on(table.type),
    };
  },
);
export type GameAsset = InferSelectModel<typeof gameAsset>;

/** Reusable, immutable character animation sheets; assignments can change independently. */
export const spriteAnimation = mysqlTable("SpriteAnimation", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  name: varchar("name", { length: 191 }).notNull(),
  url: varchar("url", { length: 2048 }).notNull(),
  /** Raw 128-pixel-per-cell sheet; `url` serves 256. Sheets without one use CDN resizing. */
  smallUrl: varchar("smallUrl", { length: 2048 }),
  columns: smallint("columns").notNull(),
  rows: smallint("rows").notNull(),
  frameCount: smallint("frameCount").notNull(),
  fps: float("fps").notNull(),
  facing: mysqlEnum("facing", consts.AvatarFacings).notNull(),
  createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
  createdByUserId: varchar("createdByUserId", { length: 191 }).notNull(),
});
/** Stored library entry, including staff attribution and rendering metadata. */
export type SpriteAnimation = InferSelectModel<typeof spriteAnimation>;

/** One replaceable override per AI/action; clearing it leaves the shared sheet intact. */
export const aiSpriteAnimation = mysqlTable(
  "AiSpriteAnimation",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    actionKey: varchar("actionKey", { length: 191 }).notNull(),
    animationId: varchar("animationId", { length: 191 }).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.actionKey] }),
    animation: index("AiSpriteAnimation_animation_idx").on(table.animationId),
  }),
);
/** Resolve shared sheets at battle initiation rather than fetching them during actions. */
export const aiSpriteAnimationRelations = relations(aiSpriteAnimation, ({ one }) => ({
  user: one(userData, {
    fields: [aiSpriteAnimation.userId],
    references: [userData.userId],
  }),
  animation: one(spriteAnimation, {
    fields: [aiSpriteAnimation.animationId],
    references: [spriteAnimation.id],
  }),
}));

/** When this AI falls it rises again as `nextAiId`; the rest stages that arrival. */
export const aiTransformation = mysqlTable(
  "AiTransformation",
  {
    userId: varchar("userId", { length: 191 }).primaryKey().notNull(),
    nextAiId: varchar("nextAiId", { length: 191 }).notNull(),
    announce: varchar("announce", { length: 32 }).notNull(),
    log: varchar("log", { length: 200 }).notNull(),
    tier: tinyint("tier").notNull(),
    color: int("color").notNull(),
    glow: int("glow").notNull(),
  },
  (table) => ({
    nextAiIdIdx: index("AiTransformation_nextAiId_idx").on(table.nextAiId),
  }),
);
export type AiTransformation = InferSelectModel<typeof aiTransformation>;

/** Staff requests to gameasset.dev; a reviewed result becomes one `SpriteAnimation`. */
export const spriteGeneration = mysqlTable(
  "SpriteGeneration",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    prompt: varchar("prompt", { length: 2000 }).notNull(),
    motion: mysqlEnum("motion", consts.SpriteGenerationMotions).notNull(),
    frames: smallint("frames").notNull(),
    facing: mysqlEnum("facing", consts.AvatarFacings).notNull(),
    sourceUrl: varchar("sourceUrl", { length: 2048 }).notNull(),
    remoteImageId: varchar("remoteImageId", { length: 191 }).notNull(),
    remoteAssetId: varchar("remoteAssetId", { length: 191 }).notNull(),
    /** Set together when the sprite is meant for one AI action. */
    aiUserId: varchar("aiUserId", { length: 191 }),
    actionKey: varchar("actionKey", { length: 191 }),
    status: mysqlEnum("status", consts.SpriteGenerationStatuses)
      .default("QUEUED")
      .notNull(),
    stage: varchar("stage", { length: 191 }),
    error: varchar("error", { length: 500 }),
    /** Finished sheets on our own CDN, stored at the same sizes as `SpriteAnimation`. */
    url: varchar("url", { length: 2048 }),
    smallUrl: varchar("smallUrl", { length: 2048 }),
    columns: smallint("columns"),
    rows: smallint("rows"),
    frameCount: smallint("frameCount"),
    fps: float("fps"),
    animationId: varchar("animationId", { length: 191 }),
    createdByUserId: varchar("createdByUserId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    remoteAsset: uniqueIndex("SpriteGeneration_remoteAssetId_key").on(
      table.remoteAssetId,
    ),
    status: index("SpriteGeneration_status_idx").on(table.status),
    createdAt: index("SpriteGeneration_createdAt_idx").on(table.createdAt),
  }),
);
/** Stored sprite request, including its review state and remote identifiers. */
export type SpriteGeneration = InferSelectModel<typeof spriteGeneration>;
export const spriteGenerationRelations = relations(spriteGeneration, ({ one }) => ({
  createdBy: one(userData, {
    fields: [spriteGeneration.createdByUserId],
    references: [userData.userId],
  }),
}));

export const gameAssetTag = mysqlTable(
  "GameAssetTag",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    assetId: varchar("assetId", { length: 191 }).notNull(),
    tagId: varchar("tagId", { length: 191 }).notNull(),
  },
  (table) => {
    return {
      assetIdTagKey: uniqueIndex("GameAssetTag_assetId_tag_key").on(
        table.assetId,
        table.tagId,
      ),
    };
  },
);

export const contentTag = mysqlTable(
  "ContentTag",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
  },
  (table) => {
    return {
      nameKey: uniqueIndex("ContentTag_name_key").on(table.name),
    };
  },
);

export const contentBackup = mysqlTable(
  "ContentBackup",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    type: mysqlEnum("type", ["bloodline", "jutsu", "item", "ai"]).notNull(),
    sqlText: mediumtext("sqlText").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      typeIdx: index("ContentBackup_type_idx").on(table.type),
      createdAtIdx: index("ContentBackup_createdAt_idx").on(table.createdAt),
    };
  },
);
export type ContentBackup = InferSelectModel<typeof contentBackup>;

export const aiProfile = mysqlTable(
  "AiProfile",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    /** The player's jutsu loadout these rules belong to; staff AI profiles have none. */
    jutsuLoadoutId: varchar("jutsuLoadoutId", { length: 191 }),
    rules: json("rules").$type<AiRuleType[]>().notNull(),
    includeDefaultRules: boolean("includeDefaultRules").default(true).notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("AiProfile_userId_idx").on(table.userId),
      jutsuLoadoutIdKey: uniqueIndex("AiProfile_jutsuLoadoutId_key").on(
        table.jutsuLoadoutId,
      ),
    };
  },
);

export type AiProfile = InferSelectModel<typeof aiProfile>;

export const aiProfileRelations = relations(aiProfile, ({ one }) => ({
  user: one(userData, {
    fields: [aiProfile.userId],
    references: [userData.userId],
  }),
  jutsuLoadout: one(jutsuLoadout, {
    fields: [aiProfile.jutsuLoadoutId],
    references: [jutsuLoadout.id],
  }),
}));

export const overworldAiPlacement = mysqlTable(
  "OverworldAiPlacement",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    aiTemplateUserId: varchar("aiTemplateUserId", { length: 191 }).notNull(),
    interactionType: mysqlEnum(
      "interactionType",
      consts.OverworldInteractionTypes,
    ).notNull(),
    isActive: boolean("isActive").default(true).notNull(),
    sectorType: mysqlEnum("sectorType", consts.OverworldSectorTypes)
      .default("specific")
      .notNull(),
    locationType: mysqlEnum("locationType", consts.OverworldLocationTypes)
      .default("specific")
      .notNull(),
    sectorList: json("sectorList").$type<number[]>().notNull(),
    sector: smallint("sector", { unsigned: true }).default(0).notNull(),
    longitude: tinyint("longitude").default(0).notNull(),
    latitude: tinyint("latitude").default(0).notNull(),
    positionVersion: int("positionVersion").default(0).notNull(),
    /** Hexes the AI roams around its tile; 0 keeps it in place. */
    wanderRadius: tinyint("wanderRadius", { unsigned: true })
      .default(consts.OVERWORLD_DEFAULT_WANDER_RADIUS)
      .notNull(),
    /**
     * Copies across the map; copies beyond the first derive their tile from the placement.
     * A biome placement puts this many groups in each of its sectors instead.
     */
    spawnCount: smallint("spawnCount", { unsigned: true }).default(1).notNull(),
    /** Each copy appears as a group of this many members, a herd when more than one. */
    groupMin: tinyint("groupMin", { unsigned: true }).default(1).notNull(),
    groupMax: tinyint("groupMax", { unsigned: true }).default(1).notNull(),
    /** Globe regions random and biome sectors are drawn from; empty allows every land region. */
    habitats: json("habitats")
      .$type<consts.OverworldHabitat[]>()
      .default(sql`(JSON_ARRAY())`)
      .notNull(),
    /** Keeps spawning and roaming on wilderness tiles, away from villages and roads. */
    wildOnly: boolean("wildOnly").default(false).notNull(),
    /** Percent of the default NPC height the AI is drawn at on the map. */
    mapScale: smallint("mapScale", { unsigned: true }).default(100).notNull(),
  },
  (table) => {
    return {
      aiTemplateIdx: index("OverworldAiPlacement_aiTemplateUserId_idx").on(
        table.aiTemplateUserId,
      ),
      activeSectorIdx: index("OverworldAiPlacement_isActive_sector_idx").on(
        table.isActive,
        table.sector,
      ),
    };
  },
);
export type OverworldAiPlacement = InferSelectModel<typeof overworldAiPlacement>;

export const overworldAiPlacementQuest = mysqlTable(
  "OverworldAiPlacementQuest",
  {
    placementId: varchar("placementId", { length: 191 }).notNull(),
    questId: varchar("questId", { length: 191 }).notNull(),
    chance: smallint("chance", { unsigned: true }).default(0).notNull(),
  },
  (table) => {
    return {
      placementQuestKey: primaryKey(table.placementId, table.questId),
      questIdx: index("OverworldAiPlacementQuest_questId_idx").on(table.questId),
    };
  },
);
export type OverworldAiPlacementQuest = InferSelectModel<
  typeof overworldAiPlacementQuest
>;

export const overworldAiPlacementRelations = relations(
  overworldAiPlacement,
  ({ one, many }) => ({
    aiTemplate: one(userData, {
      fields: [overworldAiPlacement.aiTemplateUserId],
      references: [userData.userId],
    }),
    questPool: many(overworldAiPlacementQuest),
  }),
);

export const overworldAiPlacementQuestRelations = relations(
  overworldAiPlacementQuest,
  ({ one }) => ({
    placement: one(overworldAiPlacement, {
      fields: [overworldAiPlacementQuest.placementId],
      references: [overworldAiPlacement.id],
    }),
    quest: one(quest, {
      fields: [overworldAiPlacementQuest.questId],
      references: [quest.id],
    }),
  }),
);

export const anbuSquad = mysqlTable(
  "AnbuSquad",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    leaderId: varchar("leaderId", { length: 191 }),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    memberCount: int("memberCount").default(0).notNull(),
    pvpActivity: int("pvpActivity").default(0).notNull(),
    kageOrderId: varchar("kageOrderId", { length: 191 }).notNull(),
    points: int("points").default(0).notNull(),
    espionageLevel: int("espionageLevel").default(0).notNull(),
    stealthLevel: int("stealthLevel").default(0).notNull(),
    leaderOrderId: varchar("leaderOrderId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      nameKey: uniqueIndex("AnbuSquad_name_key").on(table.name),
      leaderIdIdx: index("AnbuSquad_leaderId_idx").on(table.leaderId),
      villageIdIdx: index("AnbuSquad_villageId_idx").on(table.villageId),
    };
  },
);
export type AnbuSquad = InferSelectModel<typeof anbuSquad>;

export const anbuSquadRelations = relations(anbuSquad, ({ one, many }) => ({
  leader: one(userData, {
    fields: [anbuSquad.leaderId],
    references: [userData.userId],
  }),
  members: many(userData),
  kageOrder: one(userNindo, {
    fields: [anbuSquad.kageOrderId],
    references: [userNindo.userId],
  }),
  leaderOrder: one(userNindo, {
    fields: [anbuSquad.leaderOrderId],
    references: [userNindo.userId],
  }),
}));

export const battle = mysqlTable(
  "Battle",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    roundStartAt: datetime("roundStartAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    background: mysqlEnum("background", consts.COMBAT_BIOMES).notNull(),
    width: int("width").default(13).notNull(),
    height: int("height").default(9).notNull(),
    battleType: mysqlEnum("battleType", consts.BattleTypes).notNull(),
    usersState: json("usersState").$type<BattleUserState[]>().notNull(),
    usersEffects: json("usersEffects").$type<UserEffect[]>().notNull(),
    groundEffects: json("groundEffects").$type<GroundEffect[]>().notNull(),
    extraState: json("extraState").$type<ExtraState>().notNull(),
    /** Gzipped JSON of the read-only extraState catalogs; null when extraState holds them. */
    catalogs: mediumBlob("catalogs"),
    rewardScaling: double("rewardScaling").default(1).notNull(),
    version: int("version").default(1).notNull(),
    round: int("round").default(1).notNull(),
    forceKeepPools: boolean("forceKeepPools").default(false).notNull(),
    activeUserId: varchar("activeUserId", { length: 191 }),
  },
  (table) => {
    return {
      idVersionKey: uniqueIndex("Battle_id_version_key").on(table.id, table.version),
      updatedAtIdx: index("Battle_updatedAt_idx").on(table.updatedAt),
      battleTypeCreatedAt: index("Battle_battleType_createdAt_idx").on(
        table.battleType,
        table.createdAt,
      ),
    };
  },
);
/** A loaded battle; `fetchBattle` folds the stored catalogs back into extraState. */
export type Battle = Omit<InferSelectModel<typeof battle>, "catalogs">;

export const battleAction = mysqlTable(
  "BattleAction",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    battleId: varchar("battleId", { length: 191 }).notNull(),
    battleVersion: int("battleVersion").notNull(),
    battleRound: int("battleRound").default(0).notNull(),
    actionId: varchar("actionId", { length: 191 }).default("unknown").notNull(),
    userId: varchar("userId", { length: 191 }).default("unknown").notNull(),
    description: text("description").notNull(),
    appliedEffects: json("appliedEffects").$type<ActionEffect[]>().notNull(),
    replay: json("replay").$type<BattleReplayRecord>(),
  },
  (table) => {
    return {
      round: uniqueIndex("BattleAction_round_key").on(
        table.battleId,
        table.battleVersion,
        table.battleRound,
      ),
      createdAtIdx: index("BattleAction_createdAt_idx").on(table.createdAt),
      battleIdRoundVersionIdx: index(
        "BattleAction_battleId_battleRound_battleVersion_idx",
      ).on(table.battleId, table.battleRound, table.battleVersion),
      updatedAtBattleIdIdx: index("BattleAction_updatedAt_battleId_idx").on(
        table.updatedAt,
        table.battleId,
      ),
    };
  },
);
export type BattleAction = InferSelectModel<typeof battleAction>;
/** Public log payload; saved replay data is fetched separately. */
export type BattleLogEntry = Omit<BattleAction, "replay">;

export const battleActionRelations = relations(battleAction, ({ one }) => ({
  battle: one(battle, {
    fields: [battleAction.battleId, battleAction.battleVersion],
    references: [battle.id, battle.version],
  }),
  historyEntry: one(battleHistory, {
    fields: [battleAction.battleId],
    references: [battleHistory.battleId],
  }),
}));

export const battleHistory = mysqlTable(
  "BattleHistory",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    battleId: varchar("battleId", { length: 191 }).notNull(),
    battleType: mysqlEnum("battleType", consts.BattleTypes),
    attackedId: varchar("attackedId", { length: 191 }).notNull(),
    defenderId: varchar("defenderId", { length: 191 }).notNull(),
    privateWarCamp: boolean("privateWarCamp").default(false).notNull(),
    // How the battle ended for each side, recorded as that fighter is settled.
    attackerOutcome: mysqlEnum("attackerOutcome", consts.BattleOutcomes),
    defenderOutcome: mysqlEnum("defenderOutcome", consts.BattleOutcomes),
  },
  (table) => {
    return {
      createdAtIdx: index("BattleHistory_createdAt_idx").on(table.createdAt),
      battleIdIdx: index("BattleHistory_battleId_idx").on(table.battleId),
      battleTypeIdx: index("BattleHistory_battleType_idx").on(table.battleType),
      battleWinnerIdx: index("BattleHistory_attackedId_idx").on(table.attackedId),
      battleLoserIdx: index("BattleHistory_defenderId_idx").on(table.defenderId),
    };
  },
);

export const battleHistoryRelations = relations(battleHistory, ({ one, many }) => ({
  battle: one(battle, {
    fields: [battleHistory.battleId],
    references: [battle.id],
  }),
  actions: many(battleAction),
  attacker: one(userData, {
    fields: [battleHistory.attackedId],
    references: [userData.userId],
    relationName: "attacker",
  }),
  defender: one(userData, {
    fields: [battleHistory.defenderId],
    references: [userData.userId],
  }),
}));

export const emailReminder = mysqlTable(
  "EmailReminder",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }),
    callName: varchar("callName", { length: 191 }),
    email: varchar("email", { length: 191 }).notNull(),
    latestRejoinRequest: datetime("latestRejoinRequest", { mode: "date", fsp: 3 }),
    lastActivity: datetime("lastActivity", { mode: "date", fsp: 3 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    secret: varchar("secret", { length: 191 }).notNull(),
    disabled: boolean("disabled").default(false).notNull(),
    validated: boolean("validated").default(true).notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("EmailReminder_userId_idx").on(table.userId),
      secretIdx: index("EmailReminder_secret_idx").on(table.secret),
    };
  },
);

export const userBlackList = mysqlTable(
  "UserBlackList",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    creatorUserId: varchar("creatorUserId", { length: 191 }).notNull(),
    targetUserId: varchar("targetUserId", { length: 191 }).notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      creatorUserIdIdx: index("BlackList_creatorUserId_idx").on(table.creatorUserId),
      targetUserIdIdx: index("BlackList_targetUserId_idx").on(table.targetUserId),
    };
  },
);

export const userBlackListRelations = relations(userBlackList, ({ one }) => ({
  creator: one(userData, {
    fields: [userBlackList.creatorUserId],
    references: [userData.userId],
    relationName: "creatorBlacklist",
  }),
  target: one(userData, {
    fields: [userBlackList.targetUserId],
    references: [userData.userId],
  }),
}));

export const bloodline = mysqlTable(
  "Bloodline",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    statClassification: mysqlEnum("statClassification", consts.StatTypes),
    description: text("description").notNull(),
    effects: json("effects").$type<ZodAllTags[]>().notNull(),
    regenIncrease: int("regenIncrease").default(0).notNull(),
    villageId: varchar("villageId", { length: 191 }).default(sql`NULL`),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    rank: mysqlEnum("rank", consts.LetterRanks).notNull(),
    hidden: boolean("hidden").default(false).notNull(),
    difficulty: mysqlEnum("difficulty", consts.BloodlineDifficultyRatings),
    traits: varchar("traits", { length: 256 }),
  },
  (table) => {
    return {
      nameKey: uniqueIndex("Bloodline_name_key").on(table.name),
      imageKey: index("Bloodline_image_key").on(table.image),
      villageIdx: index("Bloodline_village_idx").on(table.villageId),
      rankIdx: index("Bloodline_rank_idx").on(table.rank),
      difficultyIdx: index("Bloodline_difficulty_idx").on(table.difficulty),
    };
  },
);
export type Bloodline = InferSelectModel<typeof bloodline>;
export type BloodlineRank = Bloodline["rank"];

// Bloodline reskins are curated by staff and can be assigned to users
export const bloodlineReskin = mysqlTable(
  "BloodlineReskin",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    bloodlineId: varchar("bloodlineId", { length: 191 }).notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    description: text("description").notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    createdBy: varchar("createdBy", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      createdByIdx: index("BloodlineReskin_createdBy_idx").on(table.createdBy),
      bloodlineNameKey: uniqueIndex("BloodlineReskin_bloodlineId_name_key").on(
        table.bloodlineId,
        table.name,
      ),
    };
  },
);
export type BloodlineReskin = InferSelectModel<typeof bloodlineReskin>;

export const bloodlineRelations = relations(bloodline, ({ one, many }) => ({
  users: many(userData),
  bloodrightOptions: many(bloodrightOption),
  village: one(village, {
    fields: [bloodline.villageId],
    references: [village.id],
  }),
  reskins: many(bloodlineReskin),
}));

export const bloodlineReskinRelations = relations(bloodlineReskin, ({ one }) => ({
  bloodline: one(bloodline, {
    fields: [bloodlineReskin.bloodlineId],
    references: [bloodline.id],
  }),
  creator: one(userData, {
    fields: [bloodlineReskin.createdBy],
    references: [userData.userId],
  }),
}));

export const skillTreeFolder = mysqlTable(
  "SkillTreeFolder",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    image: varchar("image", { length: 512 }).default("").notNull(),
    description: text("description"),
    hidden: boolean("hidden").default(false).notNull(),
    order: int("order").default(0).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => [
    index("SkillTreeFolder_name_idx").on(table.name),
    index("SkillTreeFolder_order_idx").on(table.order),
    index("SkillTreeFolder_hidden_idx").on(table.hidden),
  ],
);
export type SkillTreeFolder = InferSelectModel<typeof skillTreeFolder>;

export const skillTreeFolderRelations = relations(skillTreeFolder, ({ many }) => ({
  skills: many(skillTree),
}));

export const skillTree = mysqlTable(
  "SkillTree",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    description: text("description").notNull(),
    effects: json("effects").$type<ZodAllTags[]>().notNull(),
    target: mysqlEnum("target", consts.SkillTreeTargets).default("SELF").notNull(),
    tier: tinyint("tier").default(1).notNull(),
    requiredSkillIds: json("requiredSkillIds").$type<string[]>().default([]).notNull(),
    restrictedSkillIds: json("restrictedSkillIds")
      .$type<string[]>()
      .default([])
      .notNull(),
    costSkillPoints: int("costSkillPoints").default(1).notNull(),
    hidden: boolean("hidden").default(false).notNull(),
    skillType: mysqlEnum("skillType", consts.SkillTreeEntryTypes)
      .default("DEFAULT")
      .notNull(),
    folderId: varchar("folderId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      nameKey: uniqueIndex("SkillTree_name_key").on(table.name),
      tierIdx: index("SkillTree_tier_idx").on(table.tier),
      hiddenIdx: index("SkillTree_hidden_idx").on(table.hidden),
      skillTypeIdx: index("SkillTree_skillType_idx").on(table.skillType),
      folderIdIdx: index("SkillTree_folderId_idx").on(table.folderId),
    };
  },
);
export type SkillTree = InferSelectModel<typeof skillTree>;

export const skillTreeRelations = relations(skillTree, ({ one, many }) => ({
  userSkills: many(userSkill),
  folder: one(skillTreeFolder, {
    fields: [skillTree.folderId],
    references: [skillTreeFolder.id],
  }),
}));

/** Purchasable changes to numeric fields on one bloodline jutsu's tags. */
export const bloodrightOption = mysqlTable(
  "BloodrightOption",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    bloodlineId: varchar("bloodlineId", { length: 191 }).notNull(),
    jutsuId: varchar("jutsuId", { length: 191 }).notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    description: text("description").notNull(),
    seichiSilverCost: int("seichiSilverCost").default(0).notNull(),
    hidden: boolean("hidden").default(true).notNull(),
    changes: json("changes").$type<BloodrightChange[]>().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => [
    index("BloodrightOption_bloodlineId_idx").on(table.bloodlineId),
    index("BloodrightOption_jutsuId_idx").on(table.jutsuId),
  ],
);
export type BloodrightOption = InferSelectModel<typeof bloodrightOption>;
export const bloodrightOptionRelations = relations(bloodrightOption, ({ one }) => ({
  bloodline: one(bloodline, {
    fields: [bloodrightOption.bloodlineId],
    references: [bloodline.id],
  }),
  jutsu: one(jutsu, { fields: [bloodrightOption.jutsuId], references: [jutsu.id] }),
}));

export const userSkill = mysqlTable(
  "UserSkill",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    skillId: varchar("skillId", { length: 191 }).notNull(),
    purchasedAt: datetime("purchasedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    activated: boolean("activated").default(true).notNull(),
  },
  (table) => {
    return {
      userSkillKey: uniqueIndex("UserSkill_userId_skillId_key").on(
        table.userId,
        table.skillId,
      ),
      skillIdIdx: index("UserSkill_skillId_idx").on(table.skillId),
    };
  },
);
export type UserSkill = InferSelectModel<typeof userSkill>;

export const userSkillRelations = relations(userSkill, ({ one }) => ({
  user: one(userData, {
    fields: [userSkill.userId],
    references: [userData.userId],
  }),
  skill: one(skillTree, {
    fields: [userSkill.skillId],
    references: [skillTree.id],
  }),
}));

export const bloodlineRolls = mysqlTable(
  "BloodlineRolls",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    bloodlineId: varchar("bloodlineId", { length: 191 }),
    used: smallint("used").default(0).notNull(),
    pityRolls: tinyint("pityRolls").default(0).notNull(),
    type: mysqlEnum("type", consts.BLOODLINE_ROLL_TYPES).default("NATURAL").notNull(),
    goal: mysqlEnum("rank", consts.LetterRanks),
    // Stored generated column: userId when type is NATURAL, NULL otherwise.
    // MySQL allows multiple NULLs in UNIQUE indexes, so ITEM/PITY rows are unaffected.
    naturalRollDedupeKey: varchar("naturalRollDedupeKey", {
      length: 191,
    }).generatedAlwaysAs(
      sql`CASE WHEN \`type\` = 'NATURAL' THEN \`userId\` ELSE NULL END`,
      { mode: "stored" },
    ),
  },
  (table) => {
    return {
      userIdKey: index("BloodlineRolls_userId_idx").on(table.userId),
      bloodlineIdIdx: index("BloodlineRolls_bloodlineId_idx").on(table.bloodlineId),
      naturalRollPerUserKey: uniqueIndex("BloodlineRolls_natural_roll_per_user_key").on(
        table.naturalRollDedupeKey,
      ),
    };
  },
);
export type BloodlineRolls = InferSelectModel<typeof bloodlineRolls>;

export const bloodlineRollsRelations = relations(bloodlineRolls, ({ one }) => ({
  bloodline: one(bloodline, {
    fields: [bloodlineRolls.bloodlineId],
    references: [bloodline.id],
  }),
}));

// Sage Mode - similar to bloodline but requires manual activation in combat
export const sageMode = mysqlTable(
  "SageMode",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    description: text("description").notNull(),
    // Optional per-mode combat-log line shown when the player activates (`%user` templated).
    // Nullable: blank/null falls back to SAGE_MODE_DEFAULT_ACTIVATION_MESSAGE at action build.
    battleDescription: text("battleDescription"),
    // Effects while sage mode is active
    effects: json("effects").$type<ZodAllTags[]>().default([]).notNull(),
    // Effects applied after sage mode expires (debuffs/exhaustion)
    afterEffects: json("afterEffects").$type<ZodAllTags[]>().default([]).notNull(),
    // Effects that apply ADDITIONALLY at sage level 2 (empty = level 2 is just the
    // base `effects` scaled by powerPerLevel).
    level2Effects: json("level2Effects").$type<ZodAllTags[]>().default([]).notNull(),
    // Duration configuration
    activationRounds: tinyint("activationRounds").default(5).notNull(),
    afterEffectRounds: tinyint("afterEffectRounds").default(3).notNull(),
    // Activation costs
    chakraCostPerc: tinyint("chakraCostPerc").default(20).notNull(),
    staminaCostPerc: tinyint("staminaCostPerc").default(20).notNull(),
    actionCostPerc: tinyint("actionCostPerc")
      .default(consts.SAGE_MODE_DEFAULT_ACTION_COST_PERC)
      .notNull(),
    // Roll-pool gate only (1 = rollable). Combat level 2 is requiredSageMastery.
    level: tinyint("level").default(1).notNull(),
    // Mastery-experience threshold that unlocks level2Effects (0 = no Tier 2).
    requiredSageMastery: int("requiredSageMastery").default(0).notNull(),
    // General settings
    hidden: boolean("hidden").default(false).notNull(),
    villageId: varchar("villageId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    nameKey: uniqueIndex("SageMode_name_key").on(table.name),
    levelIdx: index("SageMode_level_idx").on(table.level),
    villageIdx: index("SageMode_villageId_idx").on(table.villageId),
    hiddenIdx: index("SageMode_hidden_idx").on(table.hidden),
  }),
);
export type SageMode = InferSelectModel<typeof sageMode>;

export const sageModeRelations = relations(sageMode, ({ one, many }) => ({
  users: many(userData),
  village: one(village, {
    fields: [sageMode.villageId],
    references: [village.id],
  }),
}));

// Sage Mode rolls — tracks ITEM/QUEST acquisition history for reward-gating deduplication
export const sageModeRolls = mysqlTable(
  "SageModeRolls",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    sageModeId: varchar("sageModeId", { length: 191 }),
    type: mysqlEnum("type", consts.SAGE_MODE_ROLL_TYPES).notNull(),
  },
  (table) => ({
    userIdIdx: index("SageModeRolls_userId_idx").on(table.userId),
    sageModeIdIdx: index("SageModeRolls_sageModeId_idx").on(table.sageModeId),
  }),
);
export type SageModeRolls = InferSelectModel<typeof sageModeRolls>;

export const sageModeRollsRelations = relations(sageModeRolls, ({ one }) => ({
  sageMode: one(sageMode, {
    fields: [sageModeRolls.sageModeId],
    references: [sageMode.id],
  }),
}));

export const captcha = mysqlTable(
  "Captcha",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    value: varchar("captcha", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3) + INTERVAL 1 DAY )`)
      .notNull(),
    success: boolean("success").default(false).notNull(),
    used: boolean("used").default(false).notNull(),
  },
  (table) => {
    return {
      userId: index("Captcha_userId_key").on(table.userId),
      usedIdx: index("Captcha_used_idx").on(table.used),
    };
  },
);

export const clan = mysqlTable(
  "Clan",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    founderId: varchar("founderId", { length: 191 }).notNull(),
    leaderId: varchar("leaderId", { length: 191 }).notNull(),
    coLeader1: varchar("coLeader1", { length: 191 }),
    coLeader2: varchar("coLeader2", { length: 191 }),
    coLeader3: varchar("coLeader3", { length: 191 }),
    assassin1: varchar("assassin1", { length: 191 }),
    assassin2: varchar("assassin2", { length: 191 }),
    assassin3: varchar("assassin3", { length: 191 }),
    assassin4: varchar("assassin4", { length: 191 }),
    assassin5: varchar("assassin5", { length: 191 }),
    assassin6: varchar("assassin6", { length: 191 }),
    assassin7: varchar("assassin7", { length: 191 }),
    assassin8: varchar("assassin8", { length: 191 }),
    assassin9: varchar("assassin9", { length: 191 }),
    assassin10: varchar("assassin10", { length: 191 }),
    leaderOrderId: varchar("leaderOrderId", { length: 191 }).notNull(),
    trainingBoost: double("trainingBoost").default(0).notNull(),
    ryoBoost: double("ryoBoost").default(0).notNull(),
    regenBoost: double("regenBoost").default(0).notNull(),
    missionRewardBoost: double("missionRewardBoost").default(0).notNull(),
    craftingTimeBoost: double("craftingTimeBoost").default(0).notNull(),
    craftingExpBoost: double("craftingExpBoost").default(0).notNull(),
    hunterExpBoost: double("hunterExpBoost").default(0).notNull(),
    territoryWarBoostUntil: datetime("territoryWarBoostUntil", {
      mode: "date",
      fsp: 3,
    }),
    gathererExpBoost: double("gathererExpBoost").default(0).notNull(),
    elderNomineeId: varchar("elderNomineeId", { length: 191 }),
    elderCutoffMonth: tinyint("elderCutoffMonth"),
    elderCutoffYear: smallint("elderCutoffYear"),
    elderCutoffRank: tinyint("elderCutoffRank"),
    activityPoints: int("activityPoints").default(0).notNull(),
    points: int("points").default(0).notNull(),
    bank: bigint("bank", { mode: "number" }).default(0).notNull(),
    pvpActivity: int("pvpActivity").default(0).notNull(),
    repTreasury: int("repTreasury").default(0).notNull(),
    hasHideout: boolean("hasHideout").default(false).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      nameKey: uniqueIndex("Clan_name_key").on(table.name),
      villageIdx: index("Clan_village_idx").on(table.villageId),
    };
  },
);
export type Clan = InferSelectModel<typeof clan>;

export const clanRelations = relations(clan, ({ one, many }) => ({
  members: many(userData),
  village: one(village, {
    fields: [clan.villageId],
    references: [village.id],
  }),
  leader: one(userData, {
    fields: [clan.leaderId],
    references: [userData.userId],
  }),
  founder: one(userData, {
    fields: [clan.founderId],
    references: [userData.userId],
  }),
  leaderOrder: one(userNindo, {
    fields: [clan.leaderOrderId],
    references: [userNindo.userId],
  }),
  elderNominee: one(userData, {
    fields: [clan.elderNomineeId],
    references: [userData.userId],
  }),
}));

export const mpvpBattleQueue = mysqlTable(
  "MpvpBattleQueue",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    winnerId: varchar("winnerId", { length: 191 }),
    territoryWarId: varchar("territoryWarId", { length: 191 }),
    battleId: varchar("battleId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    battleType: mysqlEnum("battleType", consts.MPVP_BATTLE_TYPES)
      .default("CLAN_BATTLE")
      .notNull(),
    // Primary entity identifiers - used for both clan and shrine battles
    // For clan battles: attackerEntityId = challenger clan, defenderEntityId = defender clan
    // For shrine battles: attackerEntityId = attacker village, defenderEntityId = defender village
    attackerEntityId: varchar("attackerEntityId", { length: 191 }).notNull(),
    defenderEntityId: varchar("defenderEntityId", { length: 191 }).notNull(),
    sector: smallint("sector"),
    raidMaxPlayers: tinyint("raidMaxPlayers")
      .default(consts.DEFAULT_PARTY_PLAYERS)
      .notNull(),
    raidClaimedAt: datetime("raidClaimedAt", { mode: "date", fsp: 3 }),
  },
  (table) => {
    return {
      battleIdIdx: index("MpvpBattleQueue_battleId_idx").on(table.battleId),
      winnerIdIdx: index("MpvpBattleQueue_winnerId_idx").on(table.winnerId),
      battleTypeIdx: index("MpvpBattleQueue_battleType_idx").on(table.battleType),
      territoryWarIdx: index("MpvpBattleQueue_territoryWar_idx").on(
        table.territoryWarId,
      ),
      sectorIdx: index("MpvpBattleQueue_sector_idx").on(table.sector),
      attackerEntityIdIdx: index("MpvpBattleQueue_attackerEntityId_idx").on(
        table.attackerEntityId,
      ),
      defenderEntityIdIdx: index("MpvpBattleQueue_defenderEntityId_idx").on(
        table.defenderEntityId,
      ),
    };
  },
);

export const mpvpBattleQueueRelations = relations(mpvpBattleQueue, ({ one, many }) => ({
  battle: one(battle, {
    fields: [mpvpBattleQueue.battleId],
    references: [battle.id],
  }),
  winner: one(clan, {
    fields: [mpvpBattleQueue.winnerId],
    references: [clan.id],
  }),
  queue: many(mpvpBattleUser),
}));

export const mpvpBattleUser = mysqlTable(
  "MpvpBattleUser",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    clanBattleId: varchar("clanBattleId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    // Side field for both shrine and clan battles
    side: mysqlEnum("side", consts.MPVP_BATTLE_SIDES).notNull(),
    // Slot number (0-based) for capacity enforcement per side
    slot: tinyint("slot").notNull(),
  },
  (table) => {
    return {
      sideIdx: index("MpvpBattleUser_side_idx").on(table.side),
      // Unique constraint to prevent race conditions on slot allocation
      sideSlotKey: uniqueIndex("MpvpBattleUser_clanBattleId_side_slot_key").on(
        table.clanBattleId,
        table.side,
        table.slot,
      ),
      // Unique constraint to prevent user being in multiple battles at once
      userKey: uniqueIndex("MpvpBattleUser_userId_key").on(table.userId),
    };
  },
);

export const mpvpBattleUserRelations = relations(mpvpBattleUser, ({ one }) => ({
  clanBattle: one(mpvpBattleQueue, {
    fields: [mpvpBattleUser.clanBattleId],
    references: [mpvpBattleQueue.id],
  }),
  user: one(userData, {
    fields: [mpvpBattleUser.userId],
    references: [userData.userId],
  }),
}));

export const tournament = mysqlTable(
  "Tournament",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    description: text("description").notNull(),
    round: tinyint("round").default(1).notNull(),
    type: mysqlEnum("type", consts.TournamentTypes).notNull(),
    eventData: json("eventData").$type<EventTournamentState>(),
    version: int("version").default(0).notNull(),
    rewards: json("rewards").$type<ObjectiveRewardType>().notNull(),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3) + INTERVAL 1 DAY )`)
      .notNull(),
    roundStartedAt: datetime("roundStartedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3) + INTERVAL 1 DAY )`)
      .notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    status: mysqlEnum("status", consts.TournamentStates).default("OPEN").notNull(),
  },
  (table) => {
    return {
      nameKey: uniqueIndex("Tournament_name_key").on(table.name),
      // Every signed-in tab polls event notices; open events are a small range of this index.
      typeStatusIdx: index("Tournament_type_status_idx").on(table.type, table.status),
    };
  },
);

// A receipt and its quest-style grants commit in one transaction.
export const tournamentRewardClaim = mysqlTable(
  "TournamentRewardClaim",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    tournamentId: varchar("tournamentId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    tournamentIdx: index("TournamentRewardClaim_tournamentId_idx").on(
      table.tournamentId,
    ),
  }),
);

export const tournamentRelations = relations(tournament, ({ many }) => ({
  matches: many(tournamentMatch),
}));

export const tournamentMatch = mysqlTable(
  "TournamentMatch",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    tournamentId: varchar("tournamentId", { length: 191 }).notNull(),
    round: int("round").notNull(),
    match: int("match").notNull(),
    state: mysqlEnum("state", consts.TournamentMatchStates)
      .default("WAITING")
      .notNull(),
    winnerId: varchar("winnerId", { length: 191 }),
    battleId: varchar("battleId", { length: 191 }),
    userId1: varchar("userId1", { length: 191 }).notNull(),
    userId2: varchar("userId2", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (table) => {
    return {
      tournamentIdIdx: index("TournamentMatch_tournamentId_idx").on(table.tournamentId),
      battleIdIdx: index("TournamentMatch_battleId_idx").on(table.battleId),
      userId1Idx: index("TournamentMatch_userId1_idx").on(table.userId1),
      userId2Idx: index("TournamentMatch_userId2_idx").on(table.userId2),
      winnerIdIdx: index("TournamentMatch_winnerId_idx").on(table.winnerId),
    };
  },
);
export type TournamentMatch = InferSelectModel<typeof tournamentMatch>;

export const tournamentMatchRelations = relations(tournamentMatch, ({ one }) => ({
  tournament: one(tournament, {
    fields: [tournamentMatch.tournamentId],
    references: [tournament.id],
  }),
  user1: one(userData, {
    fields: [tournamentMatch.userId1],
    references: [userData.userId],
  }),
  user2: one(userData, {
    fields: [tournamentMatch.userId2],
    references: [userData.userId],
  }),
  winner: one(userData, {
    fields: [tournamentMatch.winnerId],
    references: [userData.userId],
  }),
}));

export const tournamentRecord = mysqlTable(
  "TournamentRecord",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    description: text("description").notNull(),
    round: tinyint("round").default(1).notNull(),
    type: mysqlEnum("type", consts.TournamentTypes).notNull(),
    rewards: json("rewards").$type<ObjectiveRewardType>().notNull(),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3) + INTERVAL 1 DAY )`)
      .notNull(),
    winnerId: varchar("winnerId", { length: 191 }),
  },
  (table) => {
    return {
      nameKey: uniqueIndex("HistoricalTournament_name_key").on(table.name),
    };
  },
);

export const conversation = mysqlTable(
  "Conversation",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    title: varchar("title", { length: 191 }),
    createdById: varchar("createdById", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    isLocked: boolean("isLocked").default(false).notNull(),
    isPublic: boolean("isPublic").default(true).notNull(),
    isStaffAvailable: boolean("isStaffAvailable").default(false).notNull(),
    isEnabled: boolean("isEnabled").default(true).notNull(),
  },
  (table) => {
    return {
      titleKey: index("Conversation_title_key").on(table.title),
      createdByIdIdx: index("Conversation_createdById_idx").on(table.createdById),
    };
  },
);
export type Conversation = InferSelectModel<typeof conversation>;

export const conversationRelations = relations(conversation, ({ many }) => ({
  users: many(user2conversation),
  comments: many(conversationComment),
}));

export const user2conversation = mysqlTable(
  "UsersInConversation",
  {
    conversationId: varchar("conversationId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    assignedAt: datetime("assignedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    lastReadAt: datetime("lastReadAt", { mode: "date", fsp: 3 }),
  },
  (table) => {
    return {
      userIdIdx: index("UsersInConversation_userId_idx").on(table.userId),
      usersInConversationConversationIdUserId: primaryKey(
        table.conversationId,
        table.userId,
      ),
    };
  },
);
export type User2Conversation = InferSelectModel<typeof user2conversation>;

export const user2conversationRelations = relations(user2conversation, ({ one }) => ({
  userData: one(userData, {
    fields: [user2conversation.userId],
    references: [userData.userId],
  }),
  conversation: one(conversation, {
    fields: [user2conversation.conversationId],
    references: [conversation.id],
  }),
}));

export const conversationComment = mysqlTable(
  "ConversationComment",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    content: text("content").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    authorId: varchar("authorId", { length: 191 }).notNull(),
    conversationId: varchar("conversationId", { length: 191 }),
    reactions: json("reactions")
      .$type<Record<string, string[]>>()
      .notNull()
      .default({}),
    isPinned: boolean("isPinned").default(false).notNull(),
    isReported: boolean("isReported").default(false).notNull(),
    isStaffOnly: boolean("isStaffOnly").default(false).notNull(),
    /** Offers reporting guidance when authored text raises suspected staff misconduct. */
    staffConcern: boolean("staffConcern").default(false).notNull(),
    /** Set on the server's announcement that a challenge sent from here started a match. */
    challengeMatch: json("challengeMatch").$type<ChallengeMatch>(),
  },
  (table) => {
    return {
      userIdIdx: index("ConversationComment_userId_idx").on(table.userId),
      createdAtIdx: index("ConversationComment_createdAt_idx").on(table.createdAt),
      // Serves newest-first conversation pages and covers the private-sender DISTINCT.
      conversationIdCreatedAtUserIdIdx: index(
        "ConversationComment_conversationId_createdAt_userId_idx",
      ).on(table.conversationId, table.createdAt, table.userId),
    };
  },
);
export type ConversationComment = InferSelectModel<typeof conversationComment>;

export const conversationCommentRelations = relations(
  conversationComment,
  ({ one }) => ({
    user: one(userData, {
      fields: [conversationComment.userId],
      references: [userData.userId],
    }),
    conversation: one(conversation, {
      fields: [conversationComment.conversationId],
      references: [conversation.id],
    }),
  }),
);

export const damageSimulation = mysqlTable(
  "DamageCalculation",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    state: json("state").notNull(),
    active: tinyint("active").default(1).notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("DamageCalculation_userId_idx").on(table.userId),
      createdAtIdx: index("DamageCalculation_createdAt_idx").on(table.createdAt),
    };
  },
);
export type DamageSimulation = InferSelectModel<typeof damageSimulation>;

/** Forum structure uses stable identifiers; display names never encode hierarchy. */
export const forumSection = mysqlTable("ForumSection", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  name: varchar("name", { length: 191 }).notNull(),
  summary: text("summary").notNull(),
  position: int("position").default(0).notNull(),
  archived: boolean("archived").default(false).notNull(),
  policy: json("policy").$type<ForumPolicy>().default({}).notNull(),
});
/** A stable hierarchy node with inherited policy overrides and cached visible-topic/post totals. */
export const forumBoard = mysqlTable(
  "ForumBoard",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    summary: text("summary").notNull(),
    sectionId: varchar("sectionId", { length: 191 }).notNull(),
    parentId: varchar("parentId", { length: 191 }),
    position: int("position").default(0).notNull(),
    archived: boolean("archived").default(false).notNull(),
    rules: text("rules").default("").notNull(),
    policy: json("policy").$type<ForumPolicy>().default({}).notNull(),
    slowModeSeconds: int("slowModeSeconds").default(0).notNull(),
    requireApproval: boolean("requireApproval").default(false).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    nPosts: int("nPosts").default(0).notNull(),
    nThreads: int("nThreads").default(0).notNull(),
  },
  (t) => ({
    nameKey: uniqueIndex("ForumBoard_name_key").on(t.name),
    sectionIdx: index("ForumBoard_sectionId_idx").on(t.sectionId),
  }),
);
export const forumBoardRelations = relations(forumBoard, ({ one }) => ({
  section: one(forumSection, {
    fields: [forumBoard.sectionId],
    references: [forumSection.id],
  }),
}));

/** Keep authorship and moderation state separate from displayed identity; removal preserves recoverable content. */
export const forumPost = mysqlTable(
  "ForumPost",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    content: text("content").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    editedAt: datetime("editedAt", { mode: "date", fsp: 3 }),
    deletedAt: datetime("deletedAt", { mode: "date", fsp: 3 }),
    removedBy: varchar("removedBy", { length: 191 }),
    removalReason: text("removalReason"),
    isLocked: boolean("isLocked").default(false).notNull(),
    isApproved: boolean("isApproved").default(true).notNull(),
    /** Retain original opening identity while approval and visibility are deferred. */
    publicationIntent: json("publicationIntent").$type<{
      threadId: string;
      opening: boolean;
    }>(),
    userId: varchar("userId", { length: 191 }).notNull(),
    threadId: varchar("threadId", { length: 191 }).notNull(),
    authorId: varchar("authorId", { length: 191 }).notNull(),
    isReported: boolean("isReported").default(false).notNull(),
  },
  (t) => ({
    userIdIdx: index("ForumPost_userId_idx").on(t.userId),
    threadIdIdx: index("ForumPost_threadId_idx").on(t.threadId, t.createdAt, t.id),
  }),
);
export const forumPostRelations = relations(forumPost, ({ one, many }) => ({
  user: one(userData, { fields: [forumPost.userId], references: [userData.userId] }),
  thread: one(forumThread, {
    fields: [forumPost.threadId],
    references: [forumThread.id],
  }),
  reactions: many(forumReaction),
}));
/** Store topic metadata and activity derived from visible posts; metadata edits do not advance activity. */
export const forumThread = mysqlTable(
  "ForumThread",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    title: varchar("title", { length: 191 }).notNull(),
    image: varchar("image", { length: 512 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    deletedAt: datetime("deletedAt", { mode: "date", fsp: 3 }),
    boardId: varchar("boardId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    nPosts: int("nPosts").default(0).notNull(),
    isPinned: boolean("isPinned").default(false).notNull(),
    isLocked: boolean("isLocked").default(false).notNull(),
    isApproved: boolean("isApproved").default(true).notNull(),
    kind: mysqlEnum("kind", ["DISCUSSION", "QUESTION", "ANNOUNCEMENT"])
      .default("DISCUSSION")
      .notNull(),
    tags: json("tags").$type<string[]>().default([]).notNull(),
    acceptedPostId: varchar("acceptedPostId", { length: 191 }),
    lastPostId: varchar("lastPostId", { length: 191 }),
    pollId: varchar("pollId", { length: 191 }),
    summary: text("summary"),
    summaryUpdatedAt: datetime("summaryUpdatedAt", { mode: "date", fsp: 3 }),
  },
  (t) => ({
    boardIdIdx: index("ForumThread_boardId_idx").on(t.boardId, t.updatedAt, t.id),
    userIdIdx: index("ForumThread_userId_idx").on(t.userId),
  }),
);
export const forumThreadRelations = relations(forumThread, ({ one, many }) => ({
  user: one(userData, { fields: [forumThread.userId], references: [userData.userId] }),
  board: one(forumBoard, {
    fields: [forumThread.boardId],
    references: [forumBoard.id],
  }),
  posts: many(forumPost),
  readPositions: many(forumRead),
}));
/** One grant/deny set per account and scope; global recovery and purge are evaluated separately. */
export const forumGrant = mysqlTable(
  "ForumGrant",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    scope: mysqlEnum("scope", ["GLOBAL", "SECTION", "BOARD"]).notNull(),
    scopeId: varchar("scopeId", { length: 191 }).notNull(),
    permissions: json("permissions").$type<ForumCapability[]>().notNull(),
    denies: json("denies").$type<ForumCapability[]>().notNull(),
  },
  (t) => ({
    userScopeKey: uniqueIndex("ForumGrant_user_scope_key").on(
      t.userId,
      t.scope,
      t.scopeId,
    ),
  }),
);
/** Forum-only posting restriction; a null board applies globally without banning the game account. */
export const forumRestriction = mysqlTable(
  "ForumRestriction",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    boardId: varchar("boardId", { length: 191 }),
    reason: text("reason").notNull(),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (t) => ({ userIdx: index("ForumRestriction_userId_idx").on(t.userId) }),
);
/** Account-owned resume cursor ordered by post creation time and stable ID, not the visit timestamp. */
export const forumRead = mysqlTable(
  "ForumRead",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    threadId: varchar("threadId", { length: 191 }).notNull(),
    readAt: datetime("readAt", { mode: "date", fsp: 3 }).notNull(),
    postId: varchar("postId", { length: 191 }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.threadId] }),
    threadReadIdx: index("ForumRead_thread_read_idx").on(t.threadId, t.readAt),
  }),
);
export const forumReadRelations = relations(forumRead, ({ one }) => ({
  thread: one(forumThread, {
    fields: [forumRead.threadId],
    references: [forumThread.id],
  }),
}));
/** Account-owned board/topic subscription; push delivery is an optional preference. */
export const forumWatch = mysqlTable(
  "ForumWatch",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    scope: mysqlEnum("scope", ["BOARD", "THREAD"]).notNull(),
    scopeId: varchar("scopeId", { length: 191 }).notNull(),
    push: boolean("push").default(false).notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.userId, t.scope, t.scopeId] }) }),
);
/** One notification per account/post; moves retain its read state and resolve current destination access. */
export const forumAlert = mysqlTable(
  "ForumAlert",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    threadId: varchar("threadId", { length: 191 }).notNull(),
    postId: varchar("postId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    readAt: datetime("readAt", { mode: "date", fsp: 3 }),
  },
  (t) => ({
    userPostKey: uniqueIndex("ForumAlert_user_post_key").on(t.userId, t.postId),
    userIdx: index("ForumAlert_user_created_idx").on(t.userId, t.createdAt),
    postIdx: index("ForumAlert_postId_idx").on(t.postId),
    threadIdx: index("ForumAlert_threadId_idx").on(t.threadId),
  }),
);
/** Independent reaction choices keyed by account, post and reaction; toggles need no read-modify-write. */
export const forumReaction = mysqlTable(
  "ForumReaction",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    postId: varchar("postId", { length: 191 }).notNull(),
    reaction: varchar("reaction", { length: 32 }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.postId, t.reaction] }),
    postIdx: index("ForumReaction_postId_idx").on(t.postId),
  }),
);
/** Preserve the replaced post content with its editing actor and reason in the same commit as the edit. */
export const forumRevision = mysqlTable(
  "ForumRevision",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    postId: varchar("postId", { length: 191 }).notNull(),
    actorId: varchar("actorId", { length: 191 }).notNull(),
    content: text("content").notNull(),
    reason: text("reason").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (t) => ({ postIdx: index("ForumRevision_postId_idx").on(t.postId) }),
);
/** Append moderation/access evidence independently of content lifetime, including after permanent purge. */
export const forumAudit = mysqlTable(
  "ForumAudit",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    actorId: varchar("actorId", { length: 191 }).notNull(),
    boardId: varchar("boardId", { length: 191 }),
    action: varchar("action", { length: 64 }).notNull(),
    targetId: varchar("targetId", { length: 191 }).notNull(),
    reason: text("reason").notNull(),
    before: json("before").$type<unknown>(),
    after: json("after").$type<unknown>(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (t) => ({
    boardIdx: index("ForumAudit_board_created_idx").on(t.boardId, t.createdAt),
    targetIdx: index("ForumAudit_target_idx").on(t.targetId),
  }),
);

export const historicalAvatar = mysqlTable(
  "HistoricalAvatar",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    avatar: varchar("avatar", { length: 191 }),
    avatarLight: varchar("avatarLight", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    replicateId: varchar("replicateId", { length: 191 }),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    status: varchar("status", { length: 191 }).default("started").notNull(),
    done: boolean("done").default(false).notNull(),
  },
  (table) => {
    return {
      replicateIdKey: uniqueIndex("HistoricalAvatar_replicateId_key").on(
        table.replicateId,
      ),
      avatarKey: uniqueIndex("HistoricalAvatar_avatar_key").on(table.avatar),
      doneIdx: index("HistoricalAvatar_done_idx").on(table.done),
      statusIdx: index("HistoricalAvatar_status_idx").on(table.status),
      userIdIdx: index("HistoricalAvatar_userId_idx").on(table.userId),
    };
  },
);

export const historicalSoundEffect = mysqlTable(
  "HistoricalSoundEffect",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    url: varchar("url", { length: 191 }),
    relationId: varchar("relationId", { length: 191 }),
    userId: varchar("userId", { length: 191 }).notNull(),
    replicateId: varchar("replicateId", { length: 191 }),
    secondsTotal: int("secondsTotal").default(0).notNull(),
    prompt: text("prompt"),
    negativePrompt: text("negativePrompt"),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    status: varchar("status", { length: 191 }).default("started").notNull(),
    done: boolean("done").default(false).notNull(),
  },
  (table) => {
    return {
      replicateIdIdx: index("HistoricalSoundEffect_replicateId_idx").on(
        table.replicateId,
      ),
      relationIdx: index("HistoricalSoundEffect_relationId_idx").on(table.relationId),
      userIdIdx: index("HistoricalSoundEffect_userId_idx").on(table.userId),
      doneIdx: index("HistoricalSoundEffect_done_idx").on(table.done),
      statusIdx: index("HistoricalSoundEffect_status_idx").on(table.status),
    };
  },
);

export const item = mysqlTable(
  "Item",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    description: text("description").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    expireFromStoreAt: date("expireFromStoreAt", { mode: "string" }),
    effects: json("effects").$type<ZodAllTags[]>().notNull(),
    itemType: mysqlEnum("itemType", consts.ItemTypes).notNull(),
    furnitureData: json("furnitureData").$type<FurnitureData>(),
    cardData: json("cardData").$type<CardData>(),
    rarity: mysqlEnum("rarity", consts.ItemRarities).notNull(),
    slot: mysqlEnum("slot", consts.ItemSlotTypes).notNull(),
    cooldown: int("cooldown").default(0).notNull(),
    weaponType: mysqlEnum("weaponType", consts.WeaponTypes).default("NONE").notNull(),
    target: mysqlEnum("target", consts.AttackTargets).notNull(),
    method: mysqlEnum("method", consts.AttackMethods).default("SINGLE").notNull(),
    coordinateTargeting: json("coordinateTargeting").$type<CoordinateTargeting>(),
    methodSize: json("methodSize").$type<MethodSize>(),
    cost: int("cost").default(1).notNull(),
    repsCost: int("reputationCost").default(0).notNull(),
    seichiSilverCost: int("seichiSilverCost").default(0).notNull(),
    stackSize: int("stackSize").default(1).notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    destroyOnUse: boolean("destroyOnUse").default(false).notNull(),
    characterProfile: varchar("characterProfile", {
      length: 32,
    }).$type<CharacterEquipmentProfile>(),
    characterColor: varchar("characterColor", { length: 32 }).$type<CharacterColor>(),
    characterMaterialColors: json(
      "characterMaterialColors",
    ).$type<CharacterMaterialColors>(),
    range: int("range").default(0).notNull(),
    chakraCost: double("chakraCost").default(0).notNull(),
    staminaCost: double("staminaCost").default(0).notNull(),
    healthCost: double("healthCost").default(0).notNull(),
    staminaCostReducePerLvl: double("staminaCostReducePerLvl").default(0).notNull(),
    chakraCostReducePerLvl: double("chakraCostReducePerLvl").default(0).notNull(),
    healthCostReducePerLvl: double("healthCostReducePerLvl").default(0).notNull(),
    actionCostPerc: double("actionCostPerc").default(60).notNull(),
    battleDescription: text("battleDescription").default(sql`('')`).notNull(),
    canStack: boolean("canStack").default(false).notNull(),
    maxImbueNumber: int("maxImbueNumber").default(1).notNull(),
    maxDurability: smallint("maxDurability", { unsigned: true })
      .default(consts.DURABILITY_MAX_DEFAULT)
      .notNull(),
    inShop: boolean("inShop").default(true).notNull(),
    trackHistory: boolean("trackHistory").default(false).notNull(),
    isEventItem: boolean("isEventItem").default(false).notNull(),
    hidden: boolean("hidden").default(false).notNull(),
    maxEquips: int("maxEquips").default(1).notNull(),
    preventBattleUsage: boolean("preventBattleUsage").default(false).notNull(),
    requiredLevel: int("requiredLevel").default(1).notNull(),
    xpToLevel: int("xpToLevel").default(consts.ITEM_XP_TO_LEVEL).notNull(),
    // Evolution fields (shared pattern with jutsu — see libs/evolution.ts)
    parentItemId: varchar("parentItemId", { length: 191 }),
    // Mastery gates, checked against the UserData mastery stats of the same name. Note
    // that SageMode.requiredSageMastery is unrelated: it gates level-2 sage effects on
    // UserData.sageMasteryExperience.
    requiredNinjutsuMastery: int("requiredNinjutsuMastery"),
    requiredGenjutsuMastery: int("requiredGenjutsuMastery"),
    requiredTaijutsuMastery: int("requiredTaijutsuMastery"),
    requiredBukijutsuMastery: int("requiredBukijutsuMastery"),
    requiredSkillId: varchar("requiredSkillId", { length: 191 }),
    requiredBloodlineMastery: int("requiredBloodlineMastery"),
    requiredSageMastery: int("requiredSageMastery"),
    // General stat gates, checked only when evolving into this item
    requiredStrength: int("requiredStrength"),
    requiredSpeed: int("requiredSpeed"),
    requiredIntelligence: int("requiredIntelligence"),
    requiredWillpower: int("requiredWillpower"),
    requiresRecipe: boolean("requiresRecipe").default(false).notNull(),
    canBeCrafted: boolean("canBeCrafted").default(false).notNull(),
    canBeImbued: boolean("canBeImbued").default(false).notNull(),
    canBeEnhanced: boolean("canBeEnhanced").default(false).notNull(),
    canBeHunted: boolean("canBeHunted").default(false).notNull(),
    canBeGathered: boolean("canBeGathered").default(false).notNull(),
    canBeTraded: boolean("canBeTraded").default(false).notNull(),
    /** Village Warehouses can store it, and its owning village can select it for production. */
    warehouseItem: boolean("warehouseItem").default(false).notNull(),
    /** Village (or the Syndicate) whose Warehouse can produce this item. */
    villageId: varchar("villageId", { length: 191 }),
    auctionMinPrice: int("auctionMinPrice", { unsigned: true }),
    auctionMaxPrice: int("auctionMaxPrice", { unsigned: true }),
    purchaseLimit: int("purchaseLimit", { unsigned: true }),
    purchaseLimitPeriod: mysqlEnum(
      "purchaseLimitPeriod",
      consts.ItemPurchaseLimitPeriods,
    )
      .default("NONE")
      .notNull(),
    isFarmSeed: boolean("isFarmSeed").default(false).notNull(),
    farmGrowTimeSeconds: int("farmGrowTimeSeconds").default(0).notNull(),
    farmYieldItemId: varchar("farmYieldItemId", { length: 191 }),
    farmMinLevel: int("farmMinLevel").default(1).notNull(),
    farmPlantExperience: int("farmPlantExperience").default(0).notNull(),
    farmHarvestExperience: int("farmHarvestExperience").default(0).notNull(),
    farmSellValue: int("farmSellValue").default(0).notNull(),
    farmExtractSeedItemId: varchar("farmExtractSeedItemId", { length: 191 }),
    farmExtractSeedCount: int("farmExtractSeedCount").default(0).notNull(),
    isFarmFertilizer: boolean("isFarmFertilizer").default(false).notNull(),
    farmTimeReductionSeconds: int("farmTimeReductionSeconds").default(0).notNull(),
    farmFertilizerExperience: int("farmFertilizerExperience").default(0).notNull(),
    cookingMinLevel: int("cookingMinLevel").default(1).notNull(),
    cookingTimeSeconds: int("cookingTimeSeconds").default(60).notNull(),
    cookingOutputQuantity: int("cookingOutputQuantity").default(1).notNull(),
    cookingExperience: int("cookingExperience").default(0).notNull(),
    mealDurationSeconds: int("mealDurationSeconds").default(60).notNull(),
    craftingExperience: int("craftingExperience").default(0).notNull(),
    craftingOutputQuantity: int("craftingOutputQuantity").default(1).notNull(),
    crystalTargetTypes: mysqlEnum("crystalTargetTypes", consts.ItemTypes),
    bloodlineId: varchar("bloodlineId", { length: 191 }),
    battleUsageType: mysqlEnum("battleUsageType", consts.BattleUsageTypes)
      .default("BOTH")
      .notNull(),
  },
  (table) => {
    return {
      nameKey: uniqueIndex("Item_name_key").on(table.name),
      itemRarityIdx: index("Item_rarity_idx").on(table.rarity),
      itemTypeIdx: index("Item_itemType_idx").on(table.itemType),
      slotIdx: index("Item_slot_idx").on(table.slot),
      methodIdx: index("Item_method_idx").on(table.method),
      target: index("Item_target_idx").on(table.target),
      isEventItemIdx: index("Item_isEventItem_idx").on(table.isEventItem),
      onlyInShopIdx: index("Item_onlyInShop_idx").on(table.inShop),
      costIdx: index("Item_cost_idx").on(table.cost),
      repsCostIdx: index("Item_repsCost_idx").on(table.repsCost),
      requiredLevelIdx: index("Item_requiredLevel_idx").on(table.requiredLevel),
      bloodlineIdIdx: index("Item_bloodlineId_idx").on(table.bloodlineId),
      warehouseVillageIdx: index("Item_warehouseItem_villageId_idx").on(
        table.warehouseItem,
        table.villageId,
      ),
      requiredSkillIdIdx: index("Item_requiredSkillId_idx").on(table.requiredSkillId),
      parentItemIdHiddenIdx: index("Item_parentItemId_hidden_idx").on(
        table.parentItemId,
        table.hidden,
      ),
    };
  },
);
export type Item = InferSelectModel<typeof item>;

export const itemPurchaseCounter = mysqlTable(
  "ItemPurchaseCounter",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    /** The item, or the shared key of items with one joint limit (`itemPurchaseLimitKey`). */
    itemId: varchar("itemId", { length: 191 }).notNull(),
    period: mysqlEnum("period", consts.ItemPurchaseLimitPeriods).notNull(),
    periodStart: datetime("periodStart", { mode: "date", fsp: 3 }).notNull(),
    quantity: int("quantity", { unsigned: true }).default(0).notNull(),
  },
  (table) => ({
    periodKey: uniqueIndex("ItemPurchaseCounter_user_item_period_key").on(
      table.userId,
      table.itemId,
      table.period,
      table.periodStart,
    ),
  }),
);
export type ItemPurchaseCounter = InferSelectModel<typeof itemPurchaseCounter>;
export type ItemType = Item["itemType"];
export type ItemSlotType = Item["slot"];
export type ItemRarity = Item["rarity"];

export const itemRelations = relations(item, ({ one, many }) => ({
  craftingRequirements: many(craftingRequirement, {
    relationName: "craftItems",
  }),
  requiredBloodline: one(bloodline, {
    fields: [item.bloodlineId],
    references: [bloodline.id],
  }),
  parentItem: one(item, {
    fields: [item.parentItemId],
    references: [item.id],
    relationName: "itemEvolutions",
  }),
  evolutions: many(item, { relationName: "itemEvolutions" }),
  variants: many(itemVariant),
  farmYieldItem: one(item, {
    fields: [item.farmYieldItemId],
    references: [item.id],
    relationName: "farmYield",
  }),
  farmCollectionLogs: many(farmCollectionLog),
}));

export const itemVariant = mysqlTable(
  "ItemVariant",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    itemId: varchar("itemId", { length: 191 }).notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    image: varchar("image", { length: 512 }).notNull(),
    requiredItemId: varchar("requiredItemId", { length: 191 }),
    costType: mysqlEnum("costType", consts.VARIANT_COST_TYPES).notNull(),
    characterProfile: varchar("characterProfile", {
      length: 32,
    }).$type<CharacterEquipmentProfile>(),
    characterColor: varchar("characterColor", { length: 32 }).$type<CharacterColor>(),
    characterMaterialColors: json(
      "characterMaterialColors",
    ).$type<CharacterMaterialColors>(),
    cost: int("cost").default(0).notNull(),
    order: smallint("order", { unsigned: true }).default(1).notNull(),
    description: text("description"),
    battleDescription: text("battleDescription"),
    furnitureData: json("furnitureData").$type<FurnitureVariantData>(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      itemOrderUniq: uniqueIndex("ItemVariant_itemId_order_key").on(
        table.itemId,
        table.order,
      ),
    };
  },
);
export type ItemVariant = InferSelectModel<typeof itemVariant>;

export const itemVariantRelations = relations(itemVariant, ({ one }) => ({
  item: one(item, {
    fields: [itemVariant.itemId],
    references: [item.id],
  }),
}));

export const userCraftingRecipe = mysqlTable(
  "UserCraftingRecipe",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    itemId: varchar("itemId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.itemId] }),
    itemIdx: index("UserCraftingRecipe_itemId_idx").on(t.itemId),
  }),
);

export const userItemVariant = mysqlTable(
  "UserItemVariant",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    variantId: varchar("variantId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userVariantUniq: uniqueIndex("UserItemVariant_userId_variantId_key").on(
        table.userId,
        table.variantId,
      ),
      variantIdIdx: index("UserItemVariant_variantId_idx").on(table.variantId),
    };
  },
);
export type UserItemVariant = InferSelectModel<typeof userItemVariant>;

export const userItemVariantRelations = relations(userItemVariant, ({ one }) => ({
  user: one(userData, {
    fields: [userItemVariant.userId],
    references: [userData.userId],
  }),
  variant: one(itemVariant, {
    fields: [userItemVariant.variantId],
    references: [itemVariant.id],
  }),
}));

export const userCosmetic = mysqlTable(
  "UserCosmetic",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    itemId: varchar("itemId", { length: 191 }).notNull(),
  },
  (table) => [
    uniqueIndex("UserCosmetic_user_item_key").on(table.userId, table.itemId),
    index("UserCosmetic_item_idx").on(table.itemId),
  ],
);

export const userCosmeticSlot = mysqlTable(
  "UserCosmeticSlot",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    slot: mysqlEnum("slot", consts.ItemSlots).notNull(),
    itemId: varchar("itemId", { length: 191 }).notNull(),
    variantId: varchar("variantId", { length: 191 }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.slot] }),
    index("UserCosmeticSlot_item_idx").on(table.itemId),
    index("UserCosmeticSlot_variant_idx").on(table.variantId),
  ],
);

export const userCosmeticRelations = relations(userCosmetic, ({ one }) => ({
  user: one(userData, { fields: [userCosmetic.userId], references: [userData.userId] }),
  item: one(item, { fields: [userCosmetic.itemId], references: [item.id] }),
}));
export const userCosmeticSlotRelations = relations(userCosmeticSlot, ({ one }) => ({
  user: one(userData, {
    fields: [userCosmeticSlot.userId],
    references: [userData.userId],
  }),
  item: one(item, { fields: [userCosmeticSlot.itemId], references: [item.id] }),
  variant: one(itemVariant, {
    fields: [userCosmeticSlot.variantId],
    references: [itemVariant.id],
  }),
}));

export const craftingRequirement = mysqlTable(
  "CraftingRequirement",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    craftItemId: varchar("craftItemId", { length: 191 }).notNull(),
    requirementItemId: varchar("requirementItemId", { length: 191 }).notNull(),
    quantity: int("quantity").default(1).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      craftItemIdIdx: index("CraftingRequirement_craftItemId_idx").on(
        table.craftItemId,
      ),
      requirementItemIdIdx: index("CraftingRequirement_requirementItemId_idx").on(
        table.requirementItemId,
      ),
    };
  },
);
export type CraftingRequirement = InferSelectModel<typeof craftingRequirement>;

export const craftingRequirementRelations = relations(
  craftingRequirement,
  ({ one }) => ({
    craftItem: one(item, {
      fields: [craftingRequirement.craftItemId],
      references: [item.id],
      relationName: "craftItems",
    }),
    requirementItem: one(item, {
      fields: [craftingRequirement.requirementItemId],
      references: [item.id],
      relationName: "requirementItems",
    }),
  }),
);

export const jutsu = mysqlTable(
  "Jutsu",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    description: text("description").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    extraBaseCost: smallint("extraBaseCost", { unsigned: true }).default(0).notNull(),
    effects: json("effects").$type<ZodAllTags[]>().notNull(),
    target: mysqlEnum("target", consts.AttackTargets).notNull(),
    range: int("range").notNull(),
    cooldown: int("cooldown").default(0).notNull(),
    bloodlineId: varchar("bloodlineId", { length: 191 }),
    requiredLevel: int("requiredLevel").default(1).notNull(),
    requiredRank: mysqlEnum("requiredRank", consts.UserRanks).notNull(),
    jutsuType: mysqlEnum("jutsuType", consts.JutsuTypes).notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    jutsuWeapon: mysqlEnum("jutsuWeapon", consts.WeaponTypes).default("NONE").notNull(),
    statClassification: mysqlEnum("statClassification", consts.StatTypes),
    elementClassification: mysqlEnum(
      "elementClassification",
      consts.ElementNames,
    ).default("None"),
    battleDescription: text("battleDescription").notNull(),
    jutsuRank: mysqlEnum("jutsuRank", consts.LetterRanks).default("D").notNull(),
    actionCostPerc: double("actionCostPerc").default(80).notNull(),
    staminaCost: double("staminaCost").default(0.05).notNull(),
    chakraCost: double("chakraCost").default(0.05).notNull(),
    staminaCostReducePerLvl: double("staminaCostReducePerLvl").default(0).notNull(),
    chakraCostReducePerLvl: double("chakraCostReducePerLvl").default(0).notNull(),
    healthCostReducePerLvl: double("healthCostReducePerLvl").default(0).notNull(),
    healthCost: double("healthCost").default(0).notNull(),
    villageId: varchar("villageId", { length: 191 }),
    /** Null allows any companion species; a value restricts PETS jutsu to that species. */
    requiredPetSpeciesId: varchar("requiredPetSpeciesId", { length: 191 }),
    method: mysqlEnum("method", consts.AttackMethods).default("SINGLE").notNull(),
    coordinateTargeting: json("coordinateTargeting").$type<CoordinateTargeting>(),
    methodSize: json("methodSize").$type<MethodSize>(),
    hidden: boolean("hidden").default(false).notNull(),
    injectableInBattle: boolean("injectableInBattle").default(false).notNull(),
    battleUsageType: mysqlEnum("battleUsageType", consts.BattleUsageTypes)
      .default("BOTH")
      .notNull(),
    // Mechanics source for a staff-created H-rank variant, separate from evolution
    // and player-owned JutsuReskin cosmetics. Null means no mechanics inheritance.
    reskinParentJutsuId: varchar("reskinParentJutsuId", { length: 191 }),
    // Optional BloodlineReskin grouping; its bloodline must match the source jutsu.
    bloodlineReskinId: varchar("bloodlineReskinId", { length: 191 }),
    // Evolution fields
    parentJutsuId: varchar("parentJutsuId", { length: 191 }),
    // Mastery gates, checked against the UserData mastery stats of the same name. Note
    // that SageMode.requiredSageMastery is unrelated: it gates level-2 sage effects on
    // UserData.sageMasteryExperience.
    requiredNinjutsuMastery: int("requiredNinjutsuMastery"),
    requiredGenjutsuMastery: int("requiredGenjutsuMastery"),
    requiredTaijutsuMastery: int("requiredTaijutsuMastery"),
    requiredBukijutsuMastery: int("requiredBukijutsuMastery"),
    requiredBloodlineMastery: int("requiredBloodlineMastery"),
    requiredSageMastery: int("requiredSageMastery"),
    // General stat gates, checked only when evolving into this jutsu
    requiredStrength: int("requiredStrength"),
    requiredSpeed: int("requiredSpeed"),
    requiredIntelligence: int("requiredIntelligence"),
    requiredWillpower: int("requiredWillpower"),
    requiredSkillId: varchar("requiredSkillId", { length: 191 }),
    requiredBloodlineItemId: varchar("requiredBloodlineItemId", { length: 191 }),
  },
  (table) => {
    return {
      nameKey: uniqueIndex("Jutsu_name_key").on(table.name),
      imageKey: index("Jutsu_image_key").on(table.image),
      bloodlineIdIdx: index("Jutsu_bloodlineId_idx").on(table.bloodlineId),
      requiredSkillIdIdx: index("Jutsu_requiredSkillId_idx").on(table.requiredSkillId),
      villageIdIdx: index("Jutsu_villageId_idx").on(table.villageId),
      injectableIdx: index("Jutsu_injectable_idx").on(table.injectableInBattle),
      reskinParentIdx: index("Jutsu_reskinParentJutsuId_idx").on(
        table.reskinParentJutsuId,
      ),
      bloodlineReskinIdx: index("Jutsu_bloodlineReskinId_idx").on(
        table.bloodlineReskinId,
      ),
      parentJutsuIdHiddenIdx: index("Jutsu_parentJutsuId_hidden_idx").on(
        table.parentJutsuId,
        table.hidden,
      ),
      requiredBloodlineItemIdIdx: index("Jutsu_requiredBloodlineItemId_idx").on(
        table.requiredBloodlineItemId,
      ),
    };
  },
);

export const jutsuRelations = relations(jutsu, ({ one, many }) => ({
  bloodline: one(bloodline, {
    fields: [jutsu.bloodlineId],
    references: [bloodline.id],
  }),
  requiredBloodlineItem: one(item, {
    fields: [jutsu.requiredBloodlineItemId],
    references: [item.id],
  }),
  reskins: many(jutsuReskin, { relationName: "jutsuReskins" }),
  parentJutsu: one(jutsu, {
    fields: [jutsu.parentJutsuId],
    references: [jutsu.id],
    relationName: "jutsuEvolutions",
  }),
  evolutions: many(jutsu, { relationName: "jutsuEvolutions" }),
}));

export type Jutsu = InferSelectModel<typeof jutsu>;
export type JutsuRank = Jutsu["jutsuRank"];

export const jutsuReskin = mysqlTable(
  "JutsuReskin",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    jutsuId: varchar("jutsuId", { length: 191 }).notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    description: text("description").notNull(),
    battleDescription: text("battleDescription").notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      jutsuIdIdx: index("JutsuReskin_jutsuId_idx").on(table.jutsuId),
      userIdJutsuIdKey: uniqueIndex("JutsuReskin_userId_jutsuId_key").on(
        table.userId,
        table.jutsuId,
      ),
    };
  },
);

export const jutsuReskinRelations = relations(jutsuReskin, ({ one }) => ({
  user: one(userData, {
    fields: [jutsuReskin.userId],
    references: [userData.userId],
  }),
  jutsu: one(jutsu, {
    fields: [jutsuReskin.jutsuId],
    references: [jutsu.id],
    relationName: "jutsuReskins",
  }),
}));

export type JutsuReskin = InferSelectModel<typeof jutsuReskin>;

export const jutsuLoadout = mysqlTable(
  "JutsuLoadout",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    jutsuIds: json("content").$type<string[]>().notNull(),
    /** Battle keys for this loadout's jutsu and the basic actions. */
    hotkeys: json("hotkeys").$type<Record<string, string>>().default({}).notNull(),
    name: varchar("name", { length: consts.LOADOUT_NAME_MAX_LENGTH })
      .default("")
      .notNull(),
    /** Fight with this loadout's own AI rules (its `AiProfile`) instead of the Default ones. */
    customAi: boolean("customAi").default(false).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("JutsuLoadout_userId_idx").on(table.userId),
    };
  },
);
export type JutsuLoadout = InferSelectModel<typeof jutsuLoadout>;

export const jutsuLoadoutRelations = relations(jutsuLoadout, ({ one }) => ({
  aiProfile: one(aiProfile, {
    fields: [jutsuLoadout.id],
    references: [aiProfile.jutsuLoadoutId],
  }),
}));

export const itemLoadout = mysqlTable(
  "ItemLoadout",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    itemData: json("itemData")
      .$type<Array<{ userItemId?: string; itemId: string; slot: ItemSlot }>>()
      .notNull(),
    /** Battle keys for this loadout's items. */
    hotkeys: json("hotkeys").$type<Record<string, string>>().default({}).notNull(),
    name: varchar("name", { length: consts.LOADOUT_NAME_MAX_LENGTH })
      .default("")
      .notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("ItemLoadout_userId_idx").on(table.userId),
    };
  },
);
export type ItemLoadout = InferSelectModel<typeof itemLoadout>;

export const rankedLoadout = mysqlTable(
  "RankedLoadout",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    loadout: json("loadout").$type<RankedLoadoutSchema>().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("RankedLoadout_userId_idx").on(table.userId),
    };
  },
);
export type RankedLoadout = InferSelectModel<typeof rankedLoadout>;

export const rankedLoadoutRelations = relations(rankedLoadout, ({ one }) => ({
  user: one(userData, {
    fields: [rankedLoadout.userId],
    references: [userData.userId],
  }),
}));

export const rankedSeason = mysqlTable("RankedSeason", {
  id: varchar("id", { length: 191 }).notNull().primaryKey(),
  name: varchar("name", { length: 191 }).notNull(),
  description: text("description").notNull(),
  startDate: datetime("startDate", { mode: "date", fsp: 3 }).notNull(),
  endDate: datetime("endDate", { mode: "date", fsp: 3 }).notNull(),
  rewards: json("rewards").$type<RankedSeasonDivisionReward[]>().notNull(),
  ended: boolean("ended").default(false).notNull(),
  paused: boolean("paused").default(false).notNull(),
  createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
});
export type RankedSeason = InferSelectModel<typeof rankedSeason>;

export const rankedUserRewards = mysqlTable("RankedUserRewards", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  userId: varchar("userId", { length: 191 }).notNull(),
  seasonId: varchar("seasonId", { length: 191 }).notNull(),
  division: mysqlEnum("division", consts.RANKED_RANKS).notNull(),
  claimed: boolean("claimed").default(false).notNull(),
  claimedAt: datetime("claimedAt", { mode: "date", fsp: 3 }),
  createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
});
export type RankedUserRewards = InferSelectModel<typeof rankedUserRewards>;

export const quickPvpQueue = mysqlTable(
  "QuickPvpQueue",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    hasClaimed: boolean("hasClaimed").default(false).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    userIdIdx: index("QuickPvpQueue_userId_idx").on(table.userId),
    createdAtIdx: index("QuickPvpQueue_createdAt_idx").on(table.createdAt),
  }),
);

export const rankedPvpQueue = mysqlTable(
  "RankedPvpQueue",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    rankedLp: int("rankedLp").notNull(),
    // Existing rows already own their queue status; new joins publish false until claimed.
    hasClaimed: boolean("hasClaimed").default(true).notNull(),
    queueStartTime: datetime("queueStartTime", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("RankedPvpQueue_userId_idx").on(table.userId),
      rankedLpIdx: index("RankedPvpQueue_rankedLp_idx").on(table.rankedLp),
      createdAtIdx: index("RankedPvpQueue_createdAt_idx").on(table.createdAt),
    };
  },
);

export const rankedPvpQueueRelations = relations(rankedPvpQueue, ({ one }) => ({
  user: one(userData, {
    fields: [rankedPvpQueue.userId],
    references: [userData.userId],
  }),
}));

export const recruitmentRewards = mysqlTable(
  "RecruitmentRewards",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    type: mysqlEnum("type", consts.RECRUITMENT_REWARDS).notNull(),
    recruitedUserId: varchar("recruitedUserId", { length: 191 }).notNull(),
    amount: int("amount").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("RecruitmentRewards_userId_idx").on(table.userId),
      recruitedUserIdIdx: index("RecruitmentRewards_recruitedUserId_idx").on(
        table.recruitedUserId,
      ),
      typeIdx: index("RecruitmentRewards_type_idx").on(table.type),
    };
  },
);
export type RecruitmentRewards = InferSelectModel<typeof recruitmentRewards>;

export const recruitmentRewardsRelations = relations(recruitmentRewards, ({ one }) => ({
  user: one(userData, {
    fields: [recruitmentRewards.userId],
    references: [userData.userId],
  }),
  recruitedUser: one(userData, {
    fields: [recruitmentRewards.recruitedUserId],
    references: [userData.userId],
  }),
}));

/**
 * One row per recruited account: who recruited it and whether it is eligible for rank
 * milestone rewards. Eligibility is decided once, at signup (or by the backfill for referrals
 * that predate the check), and is internal: players only ever see eligible / ineligible.
 */
export const recruitReferral = mysqlTable(
  "RecruitReferral",
  {
    recruitUserId: varchar("recruitUserId", { length: 191 }).primaryKey().notNull(),
    recruiterId: varchar("recruiterId", { length: 191 }).notNull(),
    isEligible: boolean("isEligible").notNull(),
    eligibilityReason: mysqlEnum(
      "eligibilityReason",
      consts.RECRUIT_ELIGIBILITY_REASONS,
    ).notNull(),
    eligibilityCheckedAt: datetime("eligibilityCheckedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      recruiterIdIdx: index("RecruitReferral_recruiterId_idx").on(table.recruiterId),
    };
  },
);
export type RecruitReferral = InferSelectModel<typeof recruitReferral>;

/**
 * Ledger of rank milestones a recruit has reached, one row per (recruit, rank). The unique key
 * is what makes each milestone pay at most once, so rows are kept when either account is
 * deleted: a recreated character must not be able to earn the same milestone again.
 */
export const recruitRankMilestone = mysqlTable(
  "RecruitRankMilestone",
  {
    id: int("id").primaryKey().autoincrement().notNull(),
    recruitUserId: varchar("recruitUserId", { length: 191 }).notNull(),
    recruiterId: varchar("recruiterId", { length: 191 }).notNull(),
    rank: mysqlEnum("rank", consts.RECRUIT_MILESTONE_RANKS).notNull(),
    status: mysqlEnum("status", consts.RECRUIT_MILESTONE_STATUSES).notNull(),
    reputationAwarded: int("reputationAwarded").default(0).notNull(),
    reachedAt: datetime("reachedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      recruitRankKey: uniqueIndex("RecruitRankMilestone_recruitUserId_rank_key").on(
        table.recruitUserId,
        table.rank,
      ),
      recruiterIdIdx: index("RecruitRankMilestone_recruiterId_idx").on(
        table.recruiterId,
      ),
    };
  },
);
export type RecruitRankMilestone = InferSelectModel<typeof recruitRankMilestone>;

/**
 * Global announcement feed. `userId` is the author; each recipient's
 * `UserData.unreadNotificationIds` records their pending deliveries. A unique
 * `warId` keeps each war-end announcement to one row. Per-player push delivery is separate.
 */
export const notification = mysqlTable(
  "Notification",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    warId: varchar("warId", { length: 191 }),
    invitationWarId: varchar("invitationWarId", { length: 191 }),
    territoryWarId: varchar("territoryWarId", { length: 191 }),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }),
    content: text("content").notNull(),
  },
  (table) => {
    return {
      createdAtIdx: index("Notification_createdAt_idx").on(table.createdAt),
      warIdUnique: uniqueIndex("Notification_warId_key").on(table.warId),
    };
  },
);

export const notificationRelations = relations(notification, ({ one }) => ({
  user: one(userData, {
    fields: [notification.userId],
    references: [userData.userId],
  }),
}));

/** Server-authored checkout terms; Stripe metadata contains only this durable id. */
export const stripeCheckout = mysqlTable(
  "StripeCheckout",
  {
    closedAt: datetime("closedAt", { mode: "date", fsp: 3 }),
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    sessionId: varchar("sessionId", { length: 191 }).unique(),
    createdById: varchar("createdById", { length: 191 }).notNull(),
    affectedUserId: varchar("affectedUserId", { length: 191 }).notNull(),
    reputationPoints: int("reputationPoints").default(0).notNull(),
    amountCents: int("amountCents").notNull(),
    federalStatus: mysqlEnum("federalStatus", consts.FederalStatuses)
      .default("NONE")
      .notNull(),
    priceId: varchar("priceId", { length: 191 }),
    subscriptionId: varchar("subscriptionId", { length: 191 }).unique(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    buyerIdx: index("StripeCheckout_createdById_idx").on(table.createdById),
    recipientIdx: index("StripeCheckout_affectedUserId_idx").on(table.affectedUserId),
  }),
);

/** A payment intent or paid invoice has one receipt and one atomic delivery marker. */
export const stripePayment = mysqlTable(
  "StripePayment",
  {
    reviewRequired: boolean("reviewRequired").default(false).notNull(),
    federalStatusOverride: mysqlEnum("federalStatusOverride", consts.FederalStatuses),
    isSandbox: boolean("isSandbox").default(false).notNull(),
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    checkoutId: varchar("checkoutId", { length: 191 }).notNull(),
    createdById: varchar("createdById", { length: 191 }).notNull(),
    affectedUserId: varchar("affectedUserId", { length: 191 }).notNull(),
    amountCents: int("amountCents").notNull(),
    reputationPoints: int("reputationPoints").default(0).notNull(),
    federalStatus: mysqlEnum("federalStatus", consts.FederalStatuses)
      .default("NONE")
      .notNull(),
    purchasedAt: datetime("purchasedAt", { mode: "date", fsp: 3 }).notNull(),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }),
    grantedAt: datetime("grantedAt", { mode: "date", fsp: 3 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    buyerIdx: index("StripePayment_createdById_idx").on(table.createdById),
    recipientIdx: index("StripePayment_affectedUserId_idx").on(table.affectedUserId),
    checkoutIdx: index("StripePayment_checkoutId_idx").on(table.checkoutId),
  }),
);

export const paypalSubscription = mysqlTable(
  "PaypalSubscription",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    createdById: varchar("createdById", { length: 191 }).notNull(),
    affectedUserId: varchar("affectedUserId", { length: 191 }).notNull(),
    status: varchar("status", { length: 191 }).notNull(),
    federalStatus: mysqlEnum("federalStatus", consts.FederalStatuses).notNull(),
    orderId: varchar("orderId", { length: 191 }),
    subscriptionId: varchar("subscriptionId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      subscriptionIdKey: uniqueIndex("PaypalSubscription_subscriptionId_key").on(
        table.subscriptionId,
      ),
      orderIdKey: uniqueIndex("PaypalSubscription_orderId_key").on(table.orderId),
      createdByIdIdx: index("PaypalSubscription_createdById_idx").on(table.createdById),
      affectedUserIdIdx: index("PaypalSubscription_affectedUserId_idx").on(
        table.affectedUserId,
      ),
    };
  },
);

export const paypalSubscriptionRelations = relations(paypalSubscription, ({ one }) => ({
  affectedUser: one(userData, {
    fields: [paypalSubscription.affectedUserId],
    references: [userData.userId],
  }),
  createdBy: one(userData, {
    fields: [paypalSubscription.createdById],
    references: [userData.userId],
  }),
}));

export const paypalTransaction = mysqlTable(
  "PaypalTransaction",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    createdById: varchar("createdById", { length: 191 }),
    affectedUserId: varchar("affectedUserId", { length: 191 }),
    transactionId: varchar("transactionId", { length: 191 }).notNull(),
    transactionUpdatedDate: varchar("transactionUpdatedDate", {
      length: 191,
    }).notNull(),
    orderId: varchar("orderId", { length: 191 }),
    invoiceId: varchar("invoiceId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    amount: double("amount").notNull(),
    type: mysqlEnum("type", consts.TRANSACTION_TYPES).default("REP_PURCHASE").notNull(),
    reputationPoints: int("reputationPoints").default(0).notNull(),
    currency: varchar("currency", { length: 191 }).default("USD").notNull(),
    status: varchar("status", { length: 191 }).notNull(),
    rawData: json("rawData").notNull(),
  },
  (table) => {
    return {
      orderIdKey: uniqueIndex("PaypalTransaction_orderId_key").on(table.orderId),
      createdByIdIdx: index("PaypalTransaction_createdById_idx").on(table.createdById),
      transactionIdIdx: index("PaypalTransaction_transactionId_idx").on(
        table.transactionId,
      ),
      invoiceIdIdx: index("PaypalTransaction_invoiceId_idx").on(table.invoiceId),
      affectedUserIdIdx: index("PaypalTransaction_affectedUserId_idx").on(
        table.affectedUserId,
      ),
      reputationPointsIdx: index("PaypalTransaction_reputationPoints_idx").on(
        table.reputationPoints,
      ),
      typeIdx: index("PaypalTransaction_type_idx").on(table.type),
      amountIdx: index("PaypalTransaction_amount_idx").on(table.amount),
    };
  },
);

export const paypalTransactionRelations = relations(paypalTransaction, ({ one }) => ({
  affectedUser: one(userData, {
    fields: [paypalTransaction.affectedUserId],
    references: [userData.userId],
  }),
  createdBy: one(userData, {
    fields: [paypalTransaction.createdById],
    references: [userData.userId],
  }),
}));

export const paypalWebhookMessage = mysqlTable("PaypalWebhookMessage", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
  eventType: varchar("eventType", { length: 191 }).notNull(),
  rawData: json("rawData").notNull(),
  handled: boolean("handled").default(false).notNull(),
});

export const ryoTrade = mysqlTable(
  "RyoTrade",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    creatorUserId: varchar("creatorUserId", { length: 191 }).notNull(),
    repsForSale: int("repsForSale").notNull(),
    requestedRyo: bigint("requestedRyo", { mode: "number" }).notNull(),
    ryoPerRep: double("ryoPerRep").notNull(),
    purchaserUserId: varchar("purchaserUserId", { length: 191 }),
    allowedPurchaserId: varchar("allowedPurchaserId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      creatorUserIdIdx: index("RyoTrade_creatorUserId_idx").on(table.creatorUserId),
    };
  },
);

export const ryoTradeRelations = relations(ryoTrade, ({ one }) => ({
  creator: one(userData, {
    fields: [ryoTrade.creatorUserId],
    references: [userData.userId],
  }),
}));

export const reportLog = mysqlTable(
  "ReportLog",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    targetUserId: varchar("targetUserId", { length: 191 }),
    staffUserId: varchar("staffUserId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    action: varchar("action", { length: 191 }).notNull(),
  },
  (table) => {
    return {
      targetUserIdIdx: index("ReportLog_targetUserId_idx").on(table.targetUserId),
      staffUserIdIdx: index("ReportLog_staffUserId_idx").on(table.staffUserId),
    };
  },
);

export const actionLog = mysqlTable(
  "ActionLog",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    tableName: varchar("tableName", { length: 191 }),
    changes: json("changes").notNull(),
    relatedId: varchar("relatedId", { length: 191 }),
    relatedMsg: varchar("relatedText", { length: 191 }),
    relatedImage: varchar("relatedImage", { length: 191 }),
    relatedValue: double("relatedValue").default(0).notNull(),
  },
  (table) => {
    return {
      // Its (userId, tableName) prefix serves per-user log reads; relatedText and
      // createdAt narrow message lookups such as jutsu transfers and bloodline swaps.
      userIdTableNameRelatedTextCreatedAtIdx: index(
        "ActionLog_userId_tableName_relatedText_createdAt_idx",
      ).on(table.userId, table.tableName, table.relatedMsg, table.createdAt),
      relatedIdIdx: index("ActionLog_relatedId_idx").on(table.relatedId),
      tableNameIdx: index("ActionLog_tableName_idx").on(table.tableName),
      createdAtIdx: index("ActionLog_createdAt_idx").on(table.createdAt),
    };
  },
);
export type ActionLog = InferSelectModel<typeof actionLog>;

export const actionLogRelations = relations(actionLog, ({ one }) => ({
  user: one(userData, {
    fields: [actionLog.userId],
    references: [userData.userId],
  }),
}));

export const logBattleLengths = mysqlTable(
  "LogTimeDurations",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    battleType: mysqlEnum("battleType", consts.BattleTypes).notNull(),
    winnerLevel: int("winnerLevel").notNull(),
    loserLevel: int("loserLevel").notNull(),
    rounds: int("rounds").notNull(),
    count: int("count").notNull(),
  },
  (table) => {
    return {
      uniqueEntryIdx: unique("uniqueEntry").on(
        table.battleType,
        table.winnerLevel,
        table.loserLevel,
        table.rounds,
      ),
    };
  },
);

export const logQueueLengths = mysqlTable(
  "LogQueueLengths",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    rankedRank: mysqlEnum("rankedRank", consts.RANKED_RANKS).notNull(),
    ceiledMinutes: int("ceiledMinutes").notNull(),
    count: int("count").notNull(),
  },
  (table) => {
    return {
      uniqueEntryIdx: unique("uniqueEntry").on(table.rankedRank, table.ceiledMinutes),
    };
  },
);

export const logRankedPicks = mysqlTable(
  "LogRankedPicks",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    type: mysqlEnum("type", ["jutsu", "item", "consumable"]).notNull(),
    contentId: varchar("contentId", { length: 191 }).notNull(),
    battleType: mysqlEnum("battleType", consts.BattleTypes).notNull(),
    count: int("count").notNull().default(1),
  },
  (table) => {
    return {
      uniqueContentIdIdx: unique("uniqueContentId").on(
        table.type,
        table.contentId,
        table.battleType,
      ),
    };
  },
);

export const trainingLog = mysqlTable(
  "TrainingLog",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    amount: double("amount").notNull(),
    stat: mysqlEnum("stat", [...consts.UserStatNames, ...consts.BasicElementName]),
    speed: mysqlEnum("speed", consts.TrainingSpeeds),
    trainingFinishedAt: datetime("trainingFinishedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("TrainingLog_userId_idx").on(table.userId),
      speedIdx: index("TrainingLog_speed_idx").on(table.speed),
      statIdx: index("TrainingLog_stat_idx").on(table.stat),
      finishdAtIdx: index("TrainingLog_trainingFinishedAt_idx").on(
        table.trainingFinishedAt,
      ),
    };
  },
);

export const userAttribute = mysqlTable(
  "UserAttribute",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    attribute: varchar("attribute", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
  },
  (table) => {
    return {
      attributeUserIdKey: uniqueIndex("UserAttribute_attribute_userId_key").on(
        table.attribute,
        table.userId,
      ),
      userIdIdx: index("UserAttribute_userId_idx").on(table.userId),
    };
  },
);

export const userAttributeRelations = relations(userAttribute, ({ one }) => ({
  user: one(userData, {
    fields: [userAttribute.userId],
    references: [userData.userId],
  }),
}));

export const userAssociation = mysqlTable(
  "UserAssociation",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userOne: varchar("userOne", { length: 191 }).notNull(),
    userTwo: varchar("userTwo", { length: 191 }).notNull(),
    associationType: mysqlEnum("associationType", consts.UserAssociations)
      .default("MARRIAGE")
      .notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      UserOneUserTwoTypeIdKey: uniqueIndex("UserOne_UserTwo_UserAssociation_key").on(
        table.userOne,
        table.userTwo,
        table.associationType,
      ),
      userTwoIdx: index("UserAttribute_userTwo_idx").on(table.userTwo),
    };
  },
);

export type Association = InferSelectModel<typeof userAssociation>;

export const userAssociationRelations = relations(userAssociation, ({ one }) => ({
  userOne: one(userData, {
    fields: [userAssociation.userOne],
    references: [userData.userId],
  }),
  userTwo: one(userData, {
    fields: [userAssociation.userTwo],
    references: [userData.userId],
  }),
}));

export const userData = mysqlTable(
  "UserData",
  {
    userId: varchar("userId", { length: 191 }).primaryKey().notNull(),
    recruiterId: varchar("recruiterId", { length: 191 }),
    anbuId: varchar("anbuId", { length: 191 }),
    clanId: varchar("clanId", { length: 191 }),
    jutsuLoadout: varchar("jutsuLoadout", { length: 191 }),
    itemLoadout: varchar("itemLoadout", { length: 191 }),
    rankedLoadout: varchar("rankedLoadout", { length: 191 }),
    nRecruited: int("nRecruited").default(0).notNull(),
    lastIp: varchar("lastIp", { length: 191 }),
    username: varchar("username", { length: 191 }).notNull(),
    gender: varchar("gender", { length: 191 }).notNull(),
    spriteWardrobe: json("spriteWardrobe").$type<SpriteWardrobe>(),
    curHealth: int("curHealth", { unsigned: true }).default(100).notNull(),
    maxHealth: int("maxHealth", { unsigned: true }).default(100).notNull(),
    curChakra: int("curChakra", { unsigned: true }).default(100).notNull(),
    maxChakra: int("maxChakra", { unsigned: true }).default(100).notNull(),
    curEnergy: double("curEnergy").default(100).notNull(),
    maxEnergy: double("maxEnergy").default(100).notNull(),
    curStamina: int("curStamina", { unsigned: true }).default(100).notNull(),
    maxStamina: int("maxStamina", { unsigned: true }).default(100).notNull(),
    regeneration: tinyint("regeneration").default(60).notNull(),
    money: bigint("money", { mode: "number" }).default(1000).notNull(),
    bank: bigint("bank", { mode: "number" }).default(1000).notNull(),
    resourceSiloProgress: json("resourceSiloProgress").$type<ResourceSiloProgress>(),
    /** An unconsumed choice from a death in the War-Torn Sector. */
    warTornRespawn: boolean("warTornRespawn").default(false).notNull(),
    experience: int("experience").default(0).notNull(),
    earnedExperience: int("earnedExperience").default(2000).notNull(),
    // The active companion's unused XP is parked on its pet row when another becomes active.
    petExperience: double("petExperience").default(0).notNull(),
    // Lifetime adoptions keep releasing a companion from renewing the free first adoption.
    petAcquisitions: int("petAcquisitions", { unsigned: true }).default(0).notNull(),
    /** Sanctuary species claimed this UTC day remain consumed after their pets are released. */
    petDailyClaims: json("petDailyClaims").$type<{
      dayKey: string;
      speciesIds: string[];
    }>(),
    activePetId: varchar("activePetId", { length: 191 }),
    petSlots: tinyint("petSlots", { unsigned: true }).default(1).notNull(),
    /** One attempt-bound profession delegation; the companion returns when results are collected. */
    petTask: json("petTask").$type<PetTask>(),
    rank: mysqlEnum("rank", consts.UserRanks).default("STUDENT").notNull(),
    isElder: boolean("isElder").default(false).notNull(),
    isOutlaw: boolean("isOutlaw").default(false).notNull(),
    level: int("level").default(1).notNull(),
    villageId: varchar("villageId", { length: 191 }),
    bloodlineReskinId: varchar("bloodlineReskinId", { length: 191 }),
    sageModeId: varchar("sageModeId", { length: 191 }),
    sageMasteryExperience: int("sageMasteryExperience").default(0).notNull(),
    status: mysqlEnum("status", consts.UserStatuses).default("AWAKE").notNull(),
    strength: double("strength").default(10).notNull(),
    intelligence: double("intelligence").default(10).notNull(),
    willpower: double("willpower").default(10).notNull(),
    speed: double("speed").default(10).notNull(),
    offence: double("offence").default(10).notNull(),
    defence: double("defence").default(10).notNull(),
    elementalMastery: json("elementalMastery")
      .$type<Partial<Record<consts.BasicElement, number>>>()
      .default({})
      .notNull(),
    activeTrainedElement: mysqlEnum("activeTrainedElement", consts.BasicElementName),
    /** Earned discipline ranks; absent entries are NONE and temporary modifiers never change them. */
    masteryRanks: json("masteryRanks")
      .$type<Partial<Record<consts.MasteryName, consts.MasteryRank>>>()
      .default({})
      .notNull(),
    ninjutsuMastery: double("ninjutsuMastery").default(10).notNull(),
    genjutsuMastery: double("genjutsuMastery").default(10).notNull(),
    taijutsuMastery: double("taijutsuMastery").default(10).notNull(),
    bukijutsuMastery: double("bukijutsuMastery").default(10).notNull(),
    bloodlineMastery: double("bloodlineMastery").default(10).notNull(),
    sageMastery: double("sageMastery").default(10).notNull(),
    statsMultiplier: double("statsMultiplier").default(1).notNull(),
    poolsMultiplier: double("poolsMultiplier").default(1).notNull(),
    /** Authored AI fallback attack; combat uses the equipped jutsu's normal rules. */
    basicAttackJutsuId: varchar("basicAttackJutsuId", { length: 191 }),
    primaryElement: mysqlEnum("primaryElement", consts.ElementNames),
    secondaryElement: mysqlEnum("secondaryElement", consts.ElementNames),
    reputationPoints: float("reputationPoints")
      .default(consts.STARTING_REPUTATION_POINTS)
      .notNull(),
    reputationPointsTotal: float("reputationPointsTotal")
      .default(consts.STARTING_REPUTATION_POINTS)
      .notNull(),
    pvpSilverDay: varchar("pvpSilverDay", { length: 10 }),
    dailyPvpSilver: int("dailyPvpSilver").default(0).notNull(),
    seichiSilver: int("seichiSilver").default(0).notNull(),
    bloodright: json("bloodright")
      .$type<{ optionId: string; cost: number }[]>()
      .default([])
      .notNull(),
    bloodrightSpent: int("bloodrightSpent").default(0).notNull(),
    // Drizzle orders SET by declaration: refund Silver and clear Bloodright before replacing the bloodline.
    bloodlineId: varchar("bloodlineId", { length: 191 }),
    monthlySkillResets: json("monthlySkillResets")
      .$type<{ month: string; count: number }>()
      .default({ month: "", count: 0 })
      .notNull(),
    villagePrestige: float("villagePrestige").default(0).notNull(),
    federalStatus: mysqlEnum("federalStatus", consts.FederalStatuses)
      .default("NONE")
      .notNull(),
    // Set by the first Diamond bloodline swap: the bloodline to restore (null for none)
    // when Diamond support ends. `diamondBloodlineActive` tells a remembered "none" apart.
    diamondBloodlineActive: boolean("diamondBloodlineActive").default(false).notNull(),
    preDiamondBloodlineId: varchar("preDiamondBloodlineId", { length: 191 }),
    tavernUsernameColor: mysqlEnum("tavernUsernameColor", consts.TavernColorPresets)
      .default("DEFAULT")
      .notNull(),
    tavernTitleColor: mysqlEnum("tavernTitleColor", consts.TavernColorPresets)
      .default("DEFAULT")
      .notNull(),
    approvedTos: boolean("approvedTos").default(false).notNull(),
    avatar: varchar("avatar", { length: 191 }),
    avatarLight: varchar("avatarLight", { length: 191 }),
    battleFootprintRadius: tinyint("battleFootprintRadius", { unsigned: true })
      .notNull()
      .default(0),
    avatarFacing: mysqlEnum("avatarFacing", consts.AvatarFacings)
      .default("left")
      .notNull(),
    sector: smallint("sector", { unsigned: true }).default(0).notNull(),
    longitude: smallint("longitude", { unsigned: true }).default(10).notNull(),
    latitude: smallint("latitude", { unsigned: true }).default(7).notNull(),
    location: varchar("location", { length: 191 }).default(""),
    villageDutyVillageId: varchar("villageDutyVillageId", { length: 191 }),
    villageDutyStartedAt: datetime("villageDutyStartedAt", { mode: "date", fsp: 3 }),
    lastKageKickAt: datetime("lastKageKickAt", { mode: "date", fsp: 3 }),
    villageRejoinBans: json("villageRejoinBans").$type<Record<string, string>>(),
    villageKickReason: varchar("villageKickReason", { length: 1000 }),
    villagePenaltyExempt: boolean("villagePenaltyExempt").default(false).notNull(),
    villagePenaltyWaivers: tinyint("villagePenaltyWaivers", { unsigned: true })
      .default(0)
      .notNull(),
    joinedVillageAt: datetime("joinedVillageAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3) - INTERVAL 7 DAY)`)
      .notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    // Last recorded visit from the player's own session; background jobs never set it.
    lastActiveAt: datetime("lastActiveAt", { mode: "date", fsp: 3 }),
    questFinishAt: datetime("questFinishAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    deletionAt: datetime("deletionAt", { mode: "date", fsp: 3 }),
    travelFinishAt: datetime("travelFinishAt", { mode: "date", fsp: 3 }),
    isBanned: boolean("isBanned").default(false).notNull(),
    isSilenced: boolean("isSilenced").default(false).notNull(),
    isWarned: boolean("isWarned").default(false).notNull(),
    isTradeBanned: boolean("isTradeBanned").default(false).notNull(),
    role: mysqlEnum("role", consts.UserRoles).default("USER").notNull(),
    battleId: varchar("battleId", { length: 191 }),
    isAi: boolean("isAi").default(false).notNull(),
    isSummon: boolean("isSummon").default(false).notNull(),
    isEvent: boolean("isEvent").default(false).notNull(),
    /** AI templates eligible for timed camp encounters; independent of Event and shrine flags. */
    isWarCamp: boolean("isWarCamp").default(false).notNull(),
    /** AI templates eligible as persistent Cypher Hunt bosses; independent of Event and camp flags. */
    isCypherBoss: boolean("isCypherBoss").default(false).notNull(),
    /** AI templates drawn at random as caravan bandits, caravan guards and marker guards. */
    isCaravanAi: boolean("isCaravanAi").default(false).notNull(),
    isGauntlet: boolean("isGauntlet").default(false).notNull(),
    /** AI templates immune to enemy-targeted skill tree effects in combat. */
    isSkillTreeImmune: boolean("isSkillTreeImmune").default(false).notNull(),
    /** AI templates immune to the puppet combat tag. */
    preventPuppet: boolean("preventPuppet").default(false).notNull(),
    /** One concurrent war attempt, separate from the character's ordinary quest run. */
    warMission: json("warMission").$type<WarMissionAttempt>(),
    inShrines: boolean("inShrines").default(false).notNull(),
    inArena: boolean("inArena").default(false).notNull(),
    inboxNews: int("inboxNews").default(0).notNull(),
    regenAt: datetime("regenAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    immunityUntil: datetime("immunityUntil", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    robImmunityUntil: datetime("robImmunityUntil", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    bracketImmunityLiftedUntil: datetime("bracketImmunityLiftedUntil", {
      mode: "date",
      fsp: 3,
    })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    // Drizzle emits SET in schema order: restore the lift before clearing its pause.
    bracketImmunityPausedAt: datetime("bracketImmunityPausedAt", {
      mode: "date",
      fsp: 3,
    }),
    warParticipantUntil: datetime("warParticipantUntil", {
      mode: "date",
      fsp: 3,
    })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    trainingSpeed: mysqlEnum("trainingSpeed", consts.TrainingSpeeds)
      .default("15min")
      .notNull(),
    /** Last consumed ENERGY `UserQueue.position`; rows at or below it are dead. */
    energyQueueHead: int("energyQueueHead", { unsigned: true }).default(0).notNull(),
    /** Last enqueued ENERGY position: live ENERGY rows exist while tail > head. */
    energyQueueTail: int("energyQueueTail", { unsigned: true }).default(0).notNull(),
    /** Last consumed MASTERY `UserQueue.position`; rows at or below it are dead. */
    masteryQueueHead: int("masteryQueueHead", { unsigned: true }).default(0).notNull(),
    /** Last consumed ELEMENT `UserQueue.position`; rows at or below it are dead. */
    elementalQueueHead: int("elementalQueueHead", { unsigned: true })
      .default(0)
      .notNull(),
    elementalTrainingStartedAt: datetime("elementalTrainingStartedAt", {
      mode: "date",
      fsp: 3,
    }),
    currentlyTrainingElement: mysqlEnum(
      "currentlyTrainingElement",
      consts.BasicElementName,
    ),
    elementalTrainingSpeed: mysqlEnum("elementalTrainingSpeed", consts.TrainingSpeeds)
      .default("15min")
      .notNull(),
    masteryTrainingStartedAt: datetime("masteryTrainingStartedAt", {
      mode: "date",
      fsp: 3,
    }),
    currentlyTrainingMastery: mysqlEnum(
      "currentlyTrainingMastery",
      consts.MasteryNames,
    ),
    unreadNotifications: smallint("unreadNotifications").default(0).notNull(),
    unreadNotificationIds: json("unreadNotificationIds")
      .$type<number[]>()
      .default(sql`(JSON_ARRAY())`)
      .notNull(),
    // Recruit rank milestone rewards received since the player last loaded their profile
    unreadRecruitRewards: smallint("unreadRecruitRewards").default(0).notNull(),
    unreadNews: smallint("unreadNews").default(0).notNull(),
    questData: json("questData").$type<QuestTrackerType[]>(),
    questPartyId: varchar("questPartyId", { length: 191 }),
    activeNpcQuestId: varchar("activeNpcQuestId", { length: 191 }),
    senseiId: varchar("senseiId", { length: 191 }),
    medicalExperience: int("medicalExperience").default(0).notNull(),
    craftingExperience: int("craftingExperience").default(0).notNull(),
    serviceCraftUntil: datetime("serviceCraftUntil", { mode: "date", fsp: 3 }),
    huntingExperience: int("huntingExperience").default(0).notNull(),
    gatheringExperience: int("gatheringExperience").default(0).notNull(),
    farmingExperience: int("farmingExperience").default(0).notNull(),
    cookingExperience: int("cookingExperience").default(0).notNull(),
    farmCurrency: int("farmCurrency").default(0).notNull(),
    farmPlotsPurchased: smallint("farmPlotsPurchased", { unsigned: true })
      .default(0)
      .notNull(),
    farmExtractorsOwned: smallint("farmExtractorsOwned", { unsigned: true })
      .default(0)
      .notNull(),
    // Settings
    preferredGeneral1: mysqlEnum("preferredGeneral1", consts.GeneralTypes),
    preferredGeneral2: mysqlEnum("preferredGeneral2", consts.GeneralTypes),
    preferredDamageElement: mysqlEnum(
      "preferredDamageElement",
      consts.BasicElementName,
    ),
    showBattleDescription: boolean("showBattleDescription").default(true).notNull(),
    defaultAutoCombat: boolean("defaultAutoCombat").default(true).notNull(),
    defaultPvpAutoCombat: boolean("defaultPvpAutoCombat").default(false).notNull(),
    hideWarCommanderBattles: boolean("hideWarCommanderBattles")
      .default(false)
      .notNull(),
    showPvpRecord: boolean("showPvpRecord").default(false).notNull(),
    // Statistics
    pvpFights: int("pvpFights").default(0).notNull(),
    pveFights: int("pveFights").default(0).notNull(),
    pvpStreak: smallint("pvpStreak", { unsigned: true }).default(0).notNull(),
    pvpWins: int("pvpWins").default(0).notNull(),
    pvpLosses: int("pvpLosses").default(0).notNull(),
    pvpExperience: float("pvpExperience").default(0).notNull(),
    pvpExperienceDecayAt: datetime("pvpExperienceDecayAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    /** Start of the UTC day whose daily counters and prestige increment were last applied. */
    dailyCountersResetAt: datetime("dailyCountersResetAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    /** Start of the UTC day whose tavern message decay was last applied. */
    tavernDecayAt: datetime("tavernDecayAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    weeklyPvpKills: int("weeklyPvpKills", { unsigned: true }).default(0).notNull(),
    weeklyPvpKillsAt: datetime("weeklyPvpKillsAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    errands: smallint("errands", { unsigned: true }).default(0).notNull(),
    missionsD: smallint("missionsD", { unsigned: true }).default(0).notNull(),
    missionsC: smallint("missionsC", { unsigned: true }).default(0).notNull(),
    missionsB: smallint("missionsB", { unsigned: true }).default(0).notNull(),
    missionsA: smallint("missionsA", { unsigned: true }).default(0).notNull(),
    missionsS: smallint("missionsS", { unsigned: true }).default(0).notNull(),
    missionsH: smallint("missionsH", { unsigned: true }).default(0).notNull(),
    crimesD: smallint("crimesD", { unsigned: true }).default(0).notNull(),
    crimesC: smallint("crimesC", { unsigned: true }).default(0).notNull(),
    crimesB: smallint("crimesB", { unsigned: true }).default(0).notNull(),
    crimesA: smallint("crimesA", { unsigned: true }).default(0).notNull(),
    crimesS: smallint("crimesS", { unsigned: true }).default(0).notNull(),
    crimesH: smallint("crimesH", { unsigned: true }).default(0).notNull(),
    dailyArenaFights: smallint("dailyArenaFights", { unsigned: true })
      .default(0)
      .notNull(),
    dailySageActivations: smallint("dailySageActivations", { unsigned: true })
      .default(0)
      .notNull(),
    dailyMissions: smallint("dailyMissions", { unsigned: true }).default(0).notNull(),
    dailyErrands: smallint("dailyErrands", { unsigned: true }).default(0).notNull(),
    dailyMedicalMissions: smallint("dailyMedicalMissions", { unsigned: true })
      .default(0)
      .notNull(),
    dailyPvpMissions: smallint("dailyPvpMissions", { unsigned: true })
      .default(0)
      .notNull(),
    dailyWarMissions: smallint("dailyWarMissions", { unsigned: true })
      .default(0)
      .notNull(),
    dailyTrainings: smallint("dailyTrainings", { unsigned: true }).default(0).notNull(),
    dailyOverworldQuestRolls: smallint("dailyOverworldQuestRolls", { unsigned: true })
      .default(0)
      .notNull(),
    movedTooFastCount: int("movedTooFastCount").default(0).notNull(),
    extraItemSlots: smallint("extraItemSlots", { unsigned: true }).default(0).notNull(),
    extraJutsuSlots: tinyint("extraJutsuSlots", { unsigned: true })
      .default(0)
      .notNull(),
    extraReskinSlots: tinyint("extraReskinSlots").default(2).notNull(),
    npcTitle: varchar("npcTitle", { length: 191 }).default("").notNull(),
    activeTitleId: varchar("activeTitleId", { length: 191 }),
    marriageSlots: int("marriageSlots", { unsigned: true }).default(1).notNull(),
    aiProfileId: varchar("aiProfileId", { length: 191 }),
    effects: json("effects").$type<ZodAllTags[]>().default([]).notNull(),
    aiCalls: int("openaiCalls").default(0).notNull(),
    tavernMessages: int("tavernMessages").default(0).notNull(),
    dashboardContentPriority: json("dashboardContentPriority")
      .$type<DashboardContentGroup[]>()
      .default([])
      .notNull(),
    autoWakeUp: boolean("autoWakeUp").default(true).notNull(),
    // Staff who play as a regular player meet only released content; see `getContentRole`.
    playsAsPlayer: boolean("playsAsPlayer").default(false).notNull(),
    rememberProfileTab: boolean("rememberProfileTab").default(false).notNull(),
    musicOn: boolean("musicOn").default(true).notNull(),
    sfxOn: boolean("sfxOn").default(true).notNull(),
    buttonSfxOn: boolean("buttonSfxOn").default(true).notNull(),
    iframesMuted: boolean("iframesMuted").default(false).notNull(),
    chatMuted: boolean("chatMuted").default(false).notNull(),
    mutedConversationIds: json("mutedConversationIds")
      .$type<string[]>()
      .default([])
      .notNull(),
    // Taverns notify only on pings until the player unmutes them here.
    unmutedTavernIds: json("unmutedTavernIds").$type<string[]>().default([]).notNull(),
    tutorialStep: tinyint("tutorialStep", { unsigned: true }).default(0).notNull(),
    tutorialOn: boolean("tutorialOn").default(true).notNull(),
    /** How much the story dock points at the next chapter and at new systems. */
    guidanceLevel: mysqlEnum("guidanceLevel", consts.GuidanceLevels)
      .default("FULL")
      .notNull(),
    /** Systems whose one-time introduction the player has already seen. */
    seenIntros: json("seenIntros").$type<string[]>().default([]).notNull(),
    /** Ticked at character creation; starts guidance at hints and offers Express Trials. */
    playedBefore: boolean("playedBefore").default(false).notNull(),
    homeType: mysqlEnum("homeType", consts.HomeTypes).default("NONE").notNull(),
    homeFurnitureRevision: int("homeFurnitureRevision", { unsigned: true })
      .default(0)
      .notNull(),
    staffAccount: boolean("staffAccount").default(false).notNull(),
    rankedLp: int("rankedLp").default(0).notNull(),
    rankedBattles: int("rankedBattles").default(0).notNull(),
    rankedWins: int("rankedWins").default(0).notNull(),
    rankedStreak: int("rankedStreak").default(0).notNull(),
    skillPoints: int("skillPoints").default(0).notNull(),
    towerDefensePoints: int("towerDefensePoints").default(0).notNull(),
    towerDefenseBestWave: int("towerDefenseBestWave").default(0).notNull(),
    /** Nonce of the latest signed tower defense run; only that run can be claimed. */
    towerDefenseActiveRun: varchar("towerDefenseActiveRun", { length: 21 }),
    /** The game and existing run ID whose open page holds attack protection. */
    minigameRunId: varchar("minigameRunId", { length: 255 }),
    /** Protection expires without a fresh report from the game page. */
    minigameProtectionUntil: datetime("minigameProtectionUntil", {
      mode: "date",
      fsp: 3,
    }),
    /**
     * When the daily Guard Hall duty last paid out. The payout is guarded on this falling
     * before the current UTC day, independent of the daily counter reset.
     */
    towerDefenseDutyAt: datetime("towerDefenseDutyAt", { mode: "date", fsp: 3 }),
    /**
     * When the daily Chakra Storm scouting report last paid out, guarded like the Guard
     * Hall duty on falling before the current UTC day.
     */
    chakraStormDutyAt: datetime("chakraStormDutyAt", { mode: "date", fsp: 3 }),
    /**
     * When the daily Silent Blade contract last paid its Shadow Den report, guarded like
     * the Guard Hall duty on falling before the current UTC day.
     */
    silentBladeDutyAt: datetime("silentBladeDutyAt", { mode: "date", fsp: 3 }),
    /** When the player last took the week's elusive Silent Blade contract. */
    silentBladeElusiveAt: datetime("silentBladeElusiveAt", { mode: "date", fsp: 3 }),
    occupation: mysqlEnum("occupation", consts.OCCUPATIONS),
    occupationSignupAt: datetime("occupationSignupAt", { mode: "date", fsp: 3 }),
    /** Last paid supply request; shared across professions and guarded by the UTC reset. */
    supplyRequestAt: datetime("supplyRequestAt", { mode: "date", fsp: 3 }),
    /** A dated submission predating the counter counts as one request. */
    supplyRequestCount: tinyint("supplyRequestCount", { unsigned: true })
      .default(1)
      .notNull(),
    /** First eligible target shown for each occupation, retained through rank changes. */
    professionTaskTargets: json("professionTaskTargets").$type<
      Partial<Record<consts.OccupationType, { day: string; itemId: string }>>
    >(),
    professionTaskAt: datetime("professionTaskAt", { mode: "date", fsp: 3 }),
    /** Outlaws opt into the Bandit profession alongside their occupation. */
    isBandit: boolean("isBandit").default(false).notNull(),
    banditExperience: int("banditExperience").default(0).notNull(),
    // Stealth & Sensory stats
    stealth: double("stealth").default(consts.STEALTH_SENSORY_DEFAULT).notNull(),
    sensory: double("sensory").default(consts.STEALTH_SENSORY_DEFAULT).notNull(),
    stealthActive: boolean("stealthActive").default(false).notNull(),
    stealthActivatedAt: datetime("stealthActivatedAt", { mode: "date", fsp: 3 }),
    stealthCooldownAt: datetime("stealthCooldownAt", { mode: "date", fsp: 3 }),
    lastSensoryAt: datetime("lastSensoryAt", { mode: "date", fsp: 3 }),
    // Covert training (timer-based like jutsu training)
    covertTrainingType: mysqlEnum("covertTrainingType", consts.CovertTrainingTypes),
    covertTrainingStartedAt: datetime("covertTrainingStartedAt", {
      mode: "date",
      fsp: 3,
    }),
    covertTrainingMinutes: smallint("covertTrainingMinutes", { unsigned: true }),
  },
  (table) => {
    return {
      // Descending, so the newest-first user list scans it forward, and with the
      // username and IP that its substring searches filter in the index before
      // loading any row (MySQL pushes conditions into forward scans only).
      isAiUpdatedAtIdx: index("UserData_isAi_updatedAt_idx").on(
        table.isAi,
        sql`${table.updatedAt} desc`,
        table.username,
        table.lastIp,
      ),
      // Composite index for the frequently-used public users leaderboard query
      // Covers: WHERE isAi = ? ORDER BY rankedLp DESC, experience DESC LIMIT ?
      isAiRankedLpExperienceIdx: index("UserData_isAi_rankedLp_experience_idx").on(
        table.isAi,
        table.rankedLp,
        table.experience,
      ),
      // Strongest and Weakest leaderboard tabs: ORDER BY level, experience (either direction)
      isAiLevelExperienceIdx: index("UserData_isAi_level_experience_idx").on(
        table.isAi,
        table.level,
        table.experience,
      ),
      isEventIdx: index("UserData_isEvent_idx").on(table.isEvent),
      inArenaIdx: index("UserData_inArena_idx").on(table.inArena),
      inShrinesIdx: index("UserData_inShrines_idx").on(table.inShrines),
      isSummonIdx: index("UserData_isSummon_idx").on(table.isSummon),
      diamondBloodlineActiveIdx: index("UserData_diamondBloodlineActive_idx").on(
        table.diamondBloodlineActive,
      ),
      rankIdx: index("UserData_rank_idx").on(table.rank),
      isElderIdx: index("UserData_isElder_idx").on(table.isElder),
      roleIdx: index("UserData_role_idx").on(table.role),
      clanIdIdx: index("UserData_clanId_idx").on(table.clanId),
      anbuIdIdx: index("UserData_anbuId_idx").on(table.anbuId),
      questPartyIdIdx: index("UserData_questPartyId_idx").on(table.questPartyId),
      jutsuLoadoutIdx: index("UserData_jutsuLoadout_idx").on(table.jutsuLoadout),
      rankedLoadoutIdx: index("UserData_rankedLoadout_idx").on(table.rankedLoadout),
      rankedLpIdx: index("UserData_rankedLp_idx").on(table.rankedLp),
      experienceIdx: index("UserData_experience_idx").on(table.experience),
      levelIdx: index("UserData_level_idx").on(table.level),
      usernameKey: uniqueIndex("UserData_username_key").on(table.username),
      // Search eligibility stays on the narrow username index before result limits apply.
      usernameSearchIdx: index("UserData_username_approvedTos_isAi_idx").on(
        table.username,
        table.approvedTos,
        table.isAi,
      ),
      // PvP average (covering) and the PvP leaderboard tab: ORDER BY pvpExperience, experience
      pvpExperienceAverageIdx: index("UserData_pvpExperienceAverage_idx").on(
        table.isAi,
        table.pvpExperience,
        table.experience,
      ),
      bloodlineIdIdx: index("UserData_bloodlineId_idx").on(table.bloodlineId),
      bloodlineReskinIdIdx: index("UserData_bloodlineReskinId_idx").on(
        table.bloodlineReskinId,
      ),
      sageModeIdIdx: index("UserData_sageModeId_idx").on(table.sageModeId),
      villageIdIdx: index("UserData_villageId_idx").on(table.villageId),
      villageDutyIdx: index("UserData_villageDutyVillageId_idx").on(
        table.villageDutyVillageId,
      ),
      // World War settlement spans all villages. Only live participation timers need locks.
      warParticipantUntilIdx: index("UserData_warParticipantUntil_idx").on(
        table.warParticipantUntil,
      ),
      battleIdIdx: index("UserData_battleId_idx").on(table.battleId),
      statusIdx: index("UserData_status_idx").on(table.status),
      sectorUpdatedAtIdx: index("UserData_sector_updatedAt_idx").on(
        table.sector,
        table.updatedAt,
      ),
      sectorStealthActiveIdx: index("UserData_sector_stealthActive_idx").on(
        table.sector,
        table.stealthActive,
      ),
      senseiIdx: index("UserData_senseiId_idx").on(table.senseiId),
      recruiterIdIdx: index("UserData_recruiterId_idx").on(table.recruiterId),
      latitudeIdx: index("UserData_latitude_idx").on(table.latitude),
      longitudeIdx: index("UserData_longitude_idx").on(table.longitude),
      createdAtIdx: index("UserData_createdAt_idx").on(table.createdAt),
      lastIpIdx: index("UserData_lastIp_idx").on(table.lastIp),
    };
  },
);
export type UserData = InferSelectModel<typeof userData>;
export type UserRank = UserData["rank"];
export type UserStatus = UserData["status"];
export type FederalStatus = UserData["federalStatus"];

/** Authored species identities remain available to owned pets after retirement. */
export const petSpecies = mysqlTable(
  "PetSpecies",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    description: varchar("description", { length: 1000 }).notNull(),
    /** Species-wide look and style added to every companion portrait prompt. */
    artDirection: varchar("artDirection", { length: 1000 }),
    /** Per-rank evolution concepts (index = rank - 1); blank entries use the built-in milestone. */
    rankConcepts: json("rankConcepts").$type<string[]>().default([]).notNull(),
    rarity: mysqlEnum("rarity", consts.PetRarities).default("COMMON").notNull(),
    role: mysqlEnum("role", consts.PetRoles).default("ASSAULT").notNull(),
    preferredDamageElement: mysqlEnum(
      "preferredDamageElement",
      consts.BasicElementName,
    ),
    /** Acquisition settings affect new companions; owned rolls and odds stay saved. */
    potentialMode: mysqlEnum("potentialMode", consts.PetPotentialModes)
      .default("FIXED")
      .notNull(),
    potentialValue: tinyint("potentialValue", { unsigned: true }).default(1).notNull(),
    potentialMin: tinyint("potentialMin", { unsigned: true }).default(1).notNull(),
    potentialMax: tinyint("potentialMax", { unsigned: true }).default(5).notNull(),
    /** Relative weights indexed by potential value minus one, within the enabled range. */
    potentialWeights: json("potentialWeights")
      .$type<number[]>()
      .default([70, 50, 20, 10, 2])
      .notNull(),
    defaultJutsuIds: json("defaultJutsuIds").$type<string[]>().default([]).notNull(),
    aiRules: json("aiRules").$type<AiRuleType[]>().default([]).notNull(),
    includeDefaultRules: boolean("includeDefaultRules").default(true).notNull(),
    effects: json("effects").$type<ZodPetSpeciesEffect[]>().default([]).notNull(),
    isActive: boolean("isActive").default(true).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({ nameKey: uniqueIndex("PetSpecies_name_key").on(table.name) }),
);
export type PetSpecies = InferSelectModel<typeof petSpecies>;
export type PetSpeciesInsert = InferInsertModel<typeof petSpecies>;

/**
 * Owner-bound progression, appearance and battle configuration for each companion.
 * storedExperience holds only inactive XP; active XP lives on UserData. Species
 * IDs and cosmetic indices preserve identity; revision guards concurrent mutations.
 */
export const userPet = mysqlTable(
  "UserPet",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    name: varchar("name", { length: 40 }).notNull(),
    speciesId: varchar("speciesId", { length: 191 }).notNull(),
    paletteIndex: tinyint("paletteIndex", { unsigned: true }).notNull(),
    characteristicIndex: tinyint("characteristicIndex", { unsigned: true }).notNull(),
    auraIndex: tinyint("auraIndex", { unsigned: true }).notNull(),
    // NULL for companions adopted before gender existed; their art keeps the unsexed prompt.
    gender: mysqlEnum("gender", consts.PetGenders),
    rank: tinyint("rank", { unsigned: true }).default(1).notNull(),
    experience: double("experience").default(0).notNull(),
    storedExperience: double("storedExperience").default(0).notNull(),
    /** Resolved once at acquisition; species edits cannot reroll an owned companion. */
    potentialValue: tinyint("potentialValue", { unsigned: true }).default(1).notNull(),
    /** Revealing activates the saved cap modifier; hidden rolls use baseline caps. */
    potentialRevealed: boolean("potentialRevealed").default(true).notNull(),
    /** Acquisition-time probability snapshot, unaffected by later species edits. */
    potentialChances: json("potentialChances").$type<number[]>().default([]).notNull(),
    lastFedAt: datetime("lastFedAt", { mode: "date", fsp: 3 }),
    jutsuIds: json("jutsuIds").$type<string[]>().default([]).notNull(),
    skillIds: json("skillIds").$type<string[]>().default([]).notNull(),
    offence: double("offence").default(consts.PET_BASE_STAT).notNull(),
    defence: double("defence").default(consts.PET_BASE_STAT).notNull(),
    strength: double("strength").default(consts.PET_BASE_STAT).notNull(),
    speed: double("speed").default(consts.PET_BASE_STAT).notNull(),
    intelligence: double("intelligence").default(consts.PET_BASE_STAT).notNull(),
    willpower: double("willpower").default(consts.PET_BASE_STAT).notNull(),
    avatar: varchar("avatar", { length: 191 }),
    avatarFacing: mysqlEnum("avatarFacing", consts.AvatarFacings)
      .default("left")
      .notNull(),
    battleEnabled: boolean("battleEnabled").default(true).notNull(),
    spawnPosition: mysqlEnum("spawnPosition", consts.PetSpawnPositions)
      .default("BEHIND")
      .notNull(),
    aiRules: json("aiRules").$type<AiRuleType[]>().default([]).notNull(),
    includeDefaultRules: boolean("includeDefaultRules").default(true).notNull(),
    generationStatus: mysqlEnum("generationStatus", consts.PetGenerationStatuses)
      .default("PENDING")
      .notNull(),
    generationToken: varchar("generationToken", { length: 191 }),
    generationStartedAt: datetime("generationStartedAt", { mode: "date", fsp: 3 }),
    generationAttempts: tinyint("generationAttempts", { unsigned: true })
      .default(0)
      .notNull(),
    // Evolution keeps the previous accepted image until artRank catches up to rank.
    artRank: tinyint("artRank", { unsigned: true }).default(0).notNull(),
    /** The Sanctuary pup the player rescued in the Academy Trials, adopted as this companion. */
    isSanctuaryPup: boolean("isSanctuaryPup").default(false).notNull(),
    revision: int("revision", { unsigned: true }).default(0).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({ userIdIdx: index("UserPet_userId_idx").on(table.userId) }),
);
export type UserPet = InferSelectModel<typeof userPet>;
export type UserPetInsert = InferInsertModel<typeof userPet>;
export const userPetRelations = relations(userPet, ({ one }) => ({
  user: one(userData, { fields: [userPet.userId], references: [userData.userId] }),
  species: one(petSpecies, {
    fields: [userPet.speciesId],
    references: [petSpecies.id],
  }),
}));

export const userDataRelations = relations(userData, ({ one, many }) => ({
  serviceRequests: many(craftingServiceRequest, { relationName: "serviceCrafter" }),
  outgoingServiceRequests: many(craftingServiceRequest, {
    relationName: "serviceRequester",
  }),
  attributes: many(userAttribute),
  spriteAnimationBindings: many(aiSpriteAnimation),
  home: one(userHome, { fields: [userData.userId], references: [userHome.userId] }),
  questParty: one(questParty, {
    fields: [userData.questPartyId],
    references: [questParty.id],
  }),
  pets: many(userPet),
  queue: many(userQueue),
  ips: many(historicalIp),
  bloodline: one(bloodline, {
    fields: [userData.bloodlineId],
    references: [bloodline.id],
  }),
  activeReskin: one(bloodlineReskin, {
    fields: [userData.bloodlineReskinId],
    references: [bloodlineReskin.id],
  }),
  sageMode: one(sageMode, {
    fields: [userData.sageModeId],
    references: [sageMode.id],
  }),
  village: one(village, {
    fields: [userData.villageId],
    references: [village.id],
  }),
  nindo: one(userNindo, {
    fields: [userData.userId],
    references: [userNindo.userId],
  }),
  userQuests: many(questHistory, { relationName: "userQuests" }),
  completedQuests: many(questHistory, { relationName: "completedQuests" }),
  conversations: many(user2conversation),
  cosmetics: many(userCosmetic),
  cosmeticSlots: many(userCosmeticSlot),
  items: many(userItem),
  farmPlots: many(farmPlot),
  farmCollectionLogs: many(farmCollectionLog),
  jutsus: many(userJutsu),
  badges: many(userBadge),
  titles: many(userTitle),
  activeTitle: one(title, { fields: [userData.activeTitleId], references: [title.id] }),
  recruitedUsers: many(userData, { relationName: "recruiter" }),
  recruiter: one(userData, {
    fields: [userData.recruiterId],
    references: [userData.userId],
    relationName: "recruiter",
  }),
  students: many(userData, { relationName: "sensei" }),
  sensei: one(userData, {
    fields: [userData.senseiId],
    references: [userData.userId],
    relationName: "sensei",
  }),
  anbuSquad: one(anbuSquad, {
    fields: [userData.anbuId],
    references: [anbuSquad.id],
  }),
  clan: one(clan, {
    fields: [userData.clanId],
    references: [clan.id],
  }),
  loadout: one(jutsuLoadout, {
    fields: [userData.jutsuLoadout],
    references: [jutsuLoadout.id],
  }),
  creatorBlacklist: many(userBlackList, { relationName: "creatorBlacklist" }),
  mpvpBattles: many(mpvpBattleUser),
  associations: many(userAssociation),
  aiProfile: one(aiProfile, {
    fields: [userData.aiProfileId],
    references: [aiProfile.id],
  }),
  promotions: many(linkPromotion, { relationName: "userPromotions" }),
  votes: one(userVote, {
    fields: [userData.userId],
    references: [userVote.userId],
  }),
  dailyBankInterest: one(dailyBankInterest, {
    fields: [userData.userId],
    references: [dailyBankInterest.userId],
  }),
  rankedLoadout: one(rankedLoadout, {
    fields: [userData.userId],
    references: [rankedLoadout.userId],
  }),
  rankedQueue: one(rankedPvpQueue, {
    fields: [userData.userId],
    references: [rankedPvpQueue.userId],
  }),
  bounties: many(bounty, { relationName: "bounties" }),
  bountySignups: many(bountySignup),
  userSkills: many(userSkill),
  battleHistory: many(battleHistory, { relationName: "attacker" }),
  streakProgress: many(userStreakProgress),
  raidParticipations: many(raidParticipation),
  raidBuffs: many(userRaidBuff),
  cookingJobs: many(userCookingJob),
}));

export const userActivityEvent = mysqlTable(
  "UserActivityEvent",
  {
    id: int("id").primaryKey().autoincrement().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    streak: int("streak").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    createdAtIdx: index("UserActivityEvent_createdAt_idx").on(table.createdAt),
  }),
);

export const historicalIp = mysqlTable(
  "HistoricalIp",
  {
    id: int("id").primaryKey().autoincrement().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    ip: varchar("ip", { length: 191 }).notNull(),
    // hashIp(ip): joins accounts to the pseudonymous VisitorLog and AbEvent rows
    ipHash: varchar("ipHash", { length: 64 }),
    usedAt: datetime("usedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIpKey: uniqueIndex("HistoricalIp_userId_ip_key").on(table.userId, table.ip),
      userIpIdx: index("HistoricalIp_userIp_idx").on(table.ip),
      ipHashIdx: index("HistoricalIp_ipHash_idx").on(table.ipHash),
      usedAtIdx: index("HistoricalIp_usedAt_idx").on(table.usedAt),
    };
  },
);

export const historicalIpRelations = relations(historicalIp, ({ one }) => ({
  user: one(userData, {
    fields: [historicalIp.userId],
    references: [userData.userId],
  }),
}));

export const userReview = mysqlTable(
  "UserReview",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    authorUserId: varchar("authorUserId", { length: 191 }).notNull(),
    targetUserId: varchar("targetUserId", { length: 191 }).notNull(),
    positive: boolean("positive").default(true).notNull(),
    review: text("review").notNull(),
    authorIp: varchar("authorIp", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      authorTargetCreatedAtIdx: index("UserReview_authorTargetCreatedAt_idx").on(
        table.authorUserId,
        table.targetUserId,
        table.createdAt,
      ),
      targetUserIdIdx: index("UserReview_targetUserId_idx").on(table.targetUserId),
    };
  },
);

export const userNindo = mysqlTable(
  "UserNindo",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    content: text("content").notNull(),
  },
  (table) => {
    return { userIdIdx: index("UserNindo_userId_idx").on(table.userId) };
  },
);
export type UserNindo = InferSelectModel<typeof userNindo>;

/** One record per tracked movement or roll. Choice offers and grants share a reference. */
export const itemHistory = mysqlTable(
  "ItemHistory",
  {
    id: varchar("id", { length: 21 }).primaryKey().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    itemId: varchar("itemId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    otherUserId: varchar("otherUserId", { length: 191 }),
    questId: varchar("questId", { length: 191 }),
    referenceId: varchar("referenceId", { length: 191 }),
    kind: mysqlEnum("kind", consts.ITEM_HISTORY_KINDS).notNull(),
    quantity: int("quantity").notNull(),
    chance: double("chance"),
    roll: double("roll"),
    detail: varchar("detail", { length: 255 }),
  },
  (table) => [
    index("ItemHistory_item_time").on(table.itemId, table.createdAt, table.id),
    index("ItemHistory_user_time").on(table.userId, table.createdAt, table.id),
    index("ItemHistory_other_time").on(table.otherUserId, table.createdAt, table.id),
    index("ItemHistory_quest_time").on(table.questId, table.createdAt, table.id),
    index("ItemHistory_time").on(table.createdAt),
  ],
);
export type ItemHistory = InferInsertModel<typeof itemHistory>;

export const userItem = mysqlTable(
  "UserItem",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    /** When the stack last took in items given to its owner; splits and moves keep it. */
    receivedAt: datetime("receivedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    itemId: varchar("itemId", { length: 191 }).notNull(),
    quantity: int("quantity").default(1).notNull(),
    level: int("level").default(1).notNull(),
    experience: int("experience").default(0).notNull(),
    equipped: mysqlEnum("equipped", consts.ItemSlots).default("NONE").notNull(),
    durability: smallint("durability", { unsigned: true })
      .default(consts.DURABILITY_MAX_DEFAULT)
      .notNull(),
    storedAtHome: boolean("storedAtHome").default(false).notNull(),
    // Placement belongs to this owned copy and follows home upgrades; null coordinates mean unplaced.
    homeX: double("homeX"),
    homeY: double("homeY"),
    homeRotation: tinyint("homeRotation", { unsigned: true }).default(0).notNull(),
    homeRoom: mysqlEnum("homeRoom", consts.HOME_ROOM_IDS).default("main").notNull(),
    craftingFinishedAt: datetime("craftingFinishedAt", { mode: "date", fsp: 3 }),
    isInAuction: boolean("isInAuction").default(false).notNull(),
    activeVariantId: varchar("activeVariantId", { length: 191 }),
    fortification: json("fortification").$type<NonNullable<Fortification>>(),
    dropChancePerc: smallint("dropChancePerc", { unsigned: true }).default(0).notNull(),
    // Favorites list first, and ticking stacks by rarity leaves them out.
    isFavorite: boolean("isFavorite").default(false).notNull(),
  },
  (table) => {
    return {
      itemIdIdx: index("UserItem_itemId_idx").on(table.itemId),
      quantityIdx: index("UserItem_quantity_idx").on(table.quantity),
      equippedIdx: index("UserItem_equipped_idx").on(table.equipped),
      // Composite index for fetchUpdatedUser query: WHERE userId = ? AND equipped != 'NONE'
      userIdEquippedIdx: index("UserItem_userId_equipped_idx").on(
        table.userId,
        table.equipped,
      ),
      activeVariantIdIdx: index("UserItem_activeVariantId_idx").on(
        table.activeVariantId,
      ),
    };
  },
);
export type UserItem = InferSelectModel<typeof userItem>;
export type ItemSlot = UserItem["equipped"];
export type UserItemWithItem = UserItem & { item: Item };
export type UserItemWithRelations = UserItem & {
  item: Item & { variants?: ItemVariant[] };
  activeVariant?: ItemVariant | null;
  imbuements: (UserItemImbuement & { item: Item })[];
};
export type UserItemWithVariants = UserItem & {
  item: Item & { variants: ItemVariant[] };
  imbuements: (UserItemImbuement & { item: Item })[];
};

export const userItemRelations = relations(userItem, ({ one, many }) => ({
  activeVariant: one(itemVariant, {
    fields: [userItem.activeVariantId],
    references: [itemVariant.id],
  }),
  item: one(item, {
    fields: [userItem.itemId],
    references: [item.id],
  }),
  user: one(userData, {
    fields: [userItem.userId],
    references: [userData.userId],
  }),
  imbuements: many(userItemImbuement),
}));

export const userItemImbuement = mysqlTable(
  "UserItemImbuement",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userItemId: varchar("userItemId", { length: 191 }).notNull(),
    imbuementItemId: varchar("imbuementItemId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    craftingFinishedAt: datetime("craftingFinishedAt", {
      mode: "date",
      fsp: 3,
    }).notNull(),
  },
  (table) => {
    return {
      imbuementItemIdIdx: index("UserItemImbuement_imbuementItemId_idx").on(
        table.imbuementItemId,
      ),
      userItemImbuementKey: uniqueIndex("UserItemImbuement_userItem_imbuement_key").on(
        table.userItemId,
        table.imbuementItemId,
      ),
    };
  },
);
export type UserItemImbuement = InferSelectModel<typeof userItemImbuement>;

export const userItemImbuementRelations = relations(userItemImbuement, ({ one }) => ({
  userItem: one(userItem, {
    fields: [userItemImbuement.userItemId],
    references: [userItem.id],
  }),
  item: one(item, {
    fields: [userItemImbuement.imbuementItemId],
    references: [item.id],
  }),
}));

// Fixed-term offers escrow ryo or an inventory stack until acceptance or cancellation.
export const auctionOffer = mysqlTable(
  "AuctionOffer",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    ownerId: varchar("ownerId", { length: 191 }).notNull(),
    accepterId: varchar("accepterId", { length: 191 }),
    offerType: mysqlEnum("offerType", consts.AUCTION_OFFER_TYPES).notNull(),
    requestedItemId: varchar("requestedItemId", { length: 191 }).notNull(),
    requestedQuantity: int("requestedQuantity", { unsigned: true }).notNull(),
    offeredUserItemId: varchar("offeredUserItemId", { length: 191 }),
    /** The offered item, kept for history once the stack changes hands or joins another. */
    offeredItemId: varchar("offeredItemId", { length: 191 }),
    offeredQuantity: int("offeredQuantity", { unsigned: true }),
    ryo: int("ryo", { unsigned: true }).default(0).notNull(),
    status: mysqlEnum("status", consts.AUCTION_LISTING_STATES)
      .default("ACTIVE")
      .notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    ownerIdIdx: index("AuctionOffer_ownerId_idx").on(table.ownerId),
    statusTypeCreatedIdx: index("AuctionOffer_status_offerType_createdAt_idx").on(
      table.status,
      table.offerType,
      table.createdAt,
    ),
    requestedItemIdIdx: index("AuctionOffer_requestedItemId_idx").on(
      table.requestedItemId,
    ),
    offeredUserItemIdIdx: index("AuctionOffer_offeredUserItemId_idx").on(
      table.offeredUserItemId,
    ),
  }),
);

export const auctionOfferRelations = relations(auctionOffer, ({ one }) => ({
  owner: one(userData, {
    fields: [auctionOffer.ownerId],
    references: [userData.userId],
  }),
  requestedItem: one(item, {
    fields: [auctionOffer.requestedItemId],
    references: [item.id],
  }),
  offeredUserItem: one(userItem, {
    fields: [auctionOffer.offeredUserItemId],
    references: [userItem.id],
  }),
  offeredItem: one(item, {
    fields: [auctionOffer.offeredItemId],
    references: [item.id],
  }),
}));

// Auction House System Tables
export const auctionListing = mysqlTable(
  "AuctionListing",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    sellerId: varchar("sellerId", { length: 191 }).notNull(),
    buyerId: varchar("buyerId", { length: 191 }),
    userItemId: varchar("userItemId", { length: 191 }).notNull(),
    /**
     * The listed item and quantity, kept for history once the stack changes hands or joins
     * another. Every listing sets them; the defaults let a build without them still insert.
     */
    itemId: varchar("itemId", { length: 191 }).default("").notNull(),
    quantity: int("quantity", { unsigned: true }).default(0).notNull(),
    listingType: mysqlEnum("listingType", consts.AUCTION_LISTING_TYPES).notNull(),
    targetUserId: varchar("targetUserId", { length: 191 }),
    startingPrice: double("startingPrice").notNull(),
    buyoutPrice: double("buyoutPrice"),
    currentPrice: double("currentPrice").notNull(),
    currencyType: mysqlEnum("currencyType", consts.TRADEABLE_CURRENCY_TYPES)
      .default("MONEY")
      .notNull(),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }).notNull(),
    status: mysqlEnum("status", consts.AUCTION_LISTING_STATES)
      .default("ACTIVE")
      .notNull(),
    /** Open auctions only; direct listings store defaults (1–100). */
    bidderMinLevel: int("bidderMinLevel")
      .default(consts.AUCTION_BIDDER_LEVEL_MIN)
      .notNull(),
    bidderMaxLevel: int("bidderMaxLevel")
      .default(consts.AUCTION_BIDDER_LEVEL_MAX)
      .notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      sellerIdIdx: index("AuctionListing_sellerId_idx").on(table.sellerId),
      buyerIdIdx: index("AuctionListing_buyerId_idx").on(table.buyerId),
      userItemIdIdx: index("AuctionListing_userItemId_idx").on(table.userItemId),
      targetUserIdIdx: index("AuctionListing_targetUserId_idx").on(table.targetUserId),
      expiresAtIdx: index("AuctionListing_expiresAt_idx").on(table.expiresAt),
      /** Supports browse + USER bidder-level visibility (status, type, min/max band). */
      statusListingBidderLevelsIdx: index(
        "AuctionListing_status_listingType_bidderLevels_idx",
      ).on(table.status, table.listingType, table.bidderMinLevel, table.bidderMaxLevel),
    };
  },
);
export type AuctionListing = InferSelectModel<typeof auctionListing>;

export const auctionListingRelations = relations(auctionListing, ({ one, many }) => ({
  seller: one(userData, {
    fields: [auctionListing.sellerId],
    references: [userData.userId],
  }),
  buyer: one(userData, {
    fields: [auctionListing.buyerId],
    references: [userData.userId],
  }),
  targetUser: one(userData, {
    fields: [auctionListing.targetUserId],
    references: [userData.userId],
  }),
  userItem: one(userItem, {
    fields: [auctionListing.userItemId],
    references: [userItem.id],
  }),
  item: one(item, {
    fields: [auctionListing.itemId],
    references: [item.id],
  }),
  bids: many(auctionBid),
}));

export const auctionBid = mysqlTable(
  "AuctionBid",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    auctionId: varchar("auctionId", { length: 191 }).notNull(),
    bidderId: varchar("bidderId", { length: 191 }).notNull(),
    amount: double("amount").notNull(),
    status: mysqlEnum("status", consts.AUCTION_BID_STATES).default("ACTIVE").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      auctionIdIdx: index("AuctionBid_auctionId_idx").on(table.auctionId),
      bidderIdIdx: index("AuctionBid_bidderId_idx").on(table.bidderId),
      amountIdx: index("AuctionBid_amount_idx").on(table.amount),
    };
  },
);
export type AuctionBid = InferSelectModel<typeof auctionBid>;

export const auctionBidRelations = relations(auctionBid, ({ one }) => ({
  auction: one(auctionListing, {
    fields: [auctionBid.auctionId],
    references: [auctionListing.id],
  }),
  bidder: one(userData, {
    fields: [auctionBid.bidderId],
    references: [userData.userId],
  }),
}));

export const userJutsu = mysqlTable(
  "UserJutsu",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    jutsuId: varchar("jutsuId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    level: int("level").default(1).notNull(),
    experience: int("experience").default(0).notNull(),
    equipped: boolean("equipped").default(false).notNull(),
    // Preserve the level's actual interval across bonus expiry and later equip writes.
    trainingStartedAt: datetime("trainingStartedAt", { mode: "date", fsp: 3 }),
    finishTraining: datetime("finishTraining", { mode: "date", fsp: 3 }),
    reskinId: varchar("reskinId", { length: 191 }),
  },
  (table) => {
    return {
      userIdJutsuIdKey: uniqueIndex("UserJutsu_userId_jutsuId_key").on(
        table.userId,
        table.jutsuId,
      ),
      jutsuIdIdx: index("UserJutsu_jutsuId_idx").on(table.jutsuId),
      equippedIdx: index("Jutsu_equipped_idx").on(table.equipped),
      // Composite index for equip-cap guards: WHERE userId = ? AND equipped = true
      userIdEquippedIdx: index("UserJutsu_userId_equipped_idx").on(
        table.userId,
        table.equipped,
      ),
      reskinIdIdx: index("UserJutsu_reskinId_idx").on(table.reskinId),
    };
  },
);
export type UserJutsu = InferSelectModel<typeof userJutsu>;
export type UserJutsuWithRelations = UserJutsu & {
  jutsu: Jutsu;
  activeReskin: JutsuReskin | null;
};

/**
 * Every queue a player can fill, one row per waiting entry. `position` orders the entries
 * of one kind (FIFO) and is unique per user and kind.
 * - JUTSU: `jutsuId`, `reservedRyo` paid on enqueue. Becomes `UserJutsu` training when it
 *   starts; the row is deleted at that moment.
 * - CRAFT: `itemId`, `quantity` and the `materials` taken on enqueue (kept so a
 *   cancellation can return them). Output, experience and quest progress are granted when
 *   it starts; the row is deleted at that moment.
 * - MASTERY / ELEMENT: `stat` (discipline / element) and `speed`, started when the session ahead of it ends. Its
 *   timing is derived from the active session, so `startsAt`/`finishesAt` stay null.
 * - ENERGY: `stat` (combat stat) and `energy`, spent as soon as enough Energy recovers.
 *   Energy-triggered, so `startsAt`/`finishesAt` stay null.
 * MASTERY, ELEMENT and ENERGY rows are settled in memory from the loaded user. They are consumed
 * by advancing `UserData.masteryQueueHead` / `elementalQueueHead` / `energyQueueHead` in the same write as the
 * gains, so a settlement can never apply twice. Rows at or below the head are dead; the
 * next edit of that queue replaces all its rows and removes them.
 */
export const userQueue = mysqlTable(
  "UserQueue",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    kind: mysqlEnum("kind", consts.QueueKinds).notNull(),
    position: int("position", { unsigned: true }).notNull(),
    /** JUTSU */
    jutsuId: varchar("jutsuId", { length: 191 }),
    /** CRAFT */
    itemId: varchar("itemId", { length: 191 }),
    /** MASTERY: a mastery name; ELEMENT: an element; ENERGY: a combat stat name */
    stat: varchar("stat", { length: 64 }),
    /** MASTERY, ELEMENT: session interval */
    speed: mysqlEnum("speed", consts.TrainingSpeeds),
    /** ENERGY: Energy to spend */
    energy: double("energy"),
    /** JUTSU: ryo paid on enqueue */
    reservedRyo: int("reservedRyo", { unsigned: true }),
    /** CRAFT: items produced */
    quantity: int("quantity", { unsigned: true }),
    /** CRAFT: batches reserved when the job was queued */
    craftBatches: int("craftBatches", { unsigned: true }),
    /** CRAFT: material stacks taken on enqueue */
    materials: json("materials").$type<CraftingQueueMaterial[]>(),
    /** JUTSU, CRAFT: job length snapshotted on enqueue */
    durationSeconds: int("durationSeconds", { unsigned: true }),
    /** JUTSU, CRAFT: scheduled start, backdated to the predecessor's finish */
    startsAt: datetime("startsAt", { mode: "date", fsp: 3 }),
    finishesAt: datetime("finishesAt", { mode: "date", fsp: 3 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    userKindPositionKey: uniqueIndex("UserQueue_userId_kind_position_key").on(
      table.userId,
      table.kind,
      table.position,
    ),
  }),
);
export type UserQueue = InferSelectModel<typeof userQueue>;

export const userQueueRelations = relations(userQueue, ({ one }) => ({
  user: one(userData, {
    fields: [userQueue.userId],
    references: [userData.userId],
  }),
  jutsu: one(jutsu, {
    fields: [userQueue.jutsuId],
    references: [jutsu.id],
  }),
  item: one(item, {
    fields: [userQueue.itemId],
    references: [item.id],
  }),
}));

export const userJutsuRelations = relations(userJutsu, ({ one }) => ({
  jutsu: one(jutsu, {
    fields: [userJutsu.jutsuId],
    references: [jutsu.id],
  }),
  user: one(userData, {
    fields: [userJutsu.userId],
    references: [userData.userId],
  }),
  activeReskin: one(jutsuReskin, {
    fields: [userJutsu.reskinId],
    references: [jutsuReskin.id],
  }),
}));

export const userReport = mysqlTable(
  "UserReport",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    reporterUserId: varchar("reporterUserId", { length: 191 }),
    reportedUserId: varchar("reportedUserId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    system: varchar("system", { length: 191 }).notNull(),
    infraction: json("infraction").notNull(),
    reason: text("reason").notNull(),
    banEnd: datetime("banEnd", { mode: "date", fsp: 3 }),
    adminResolved: boolean("adminResolved").default(false).notNull(),
    status: mysqlEnum("status", consts.BanStates).default("UNVIEWED").notNull(),
    aiInterpretation: text("aiInterpretation").notNull(),
    predictedStatus: mysqlEnum("predictedStatus", consts.BanStates),
    predictedAt: datetime("predictedAt", { mode: "date", fsp: 3 }),
    predictionModel: varchar("predictionModel", { length: 191 }),
    promptVersion: varchar("promptVersion", { length: 191 }),
    additionalContext: json("additionalContext")
      .$type<AdditionalContext[]>()
      .notNull()
      .default([]),
    needsAiSummary: boolean("needsAiSummary").generatedAlwaysAs(
      sql`\`aiInterpretation\` = '' AND JSON_LENGTH(\`additionalContext\`) > 0 AND \`system\` <> 'user_profile'`,
      { mode: "stored" },
    ),
    // SHA-256 of the summary that UserReportEmbedding holds a vector for. Keeping it on
    // the report lets needsEmbedding follow every summary or status write in place.
    embeddedTextHash: varchar("embeddedTextHash", { length: 64 }),
    needsEmbedding: boolean("needsEmbedding").generatedAlwaysAs(
      sql`\`aiInterpretation\` <> '' AND JSON_LENGTH(\`additionalContext\`) > 0 AND \`system\` <> 'user_profile' AND \`status\` <> 'UNVIEWED' AND NOT (\`embeddedTextHash\` <=> SHA2(\`aiInterpretation\`, 256))`,
      { mode: "stored" },
    ),
  },
  (table) => {
    return {
      reporterUserIdIdx: index("UserReport_reporterUserId_idx").on(
        table.reporterUserId,
      ),
      reportedUserIdIdx: index("UserReport_reportedUserId_idx").on(
        table.reportedUserId,
      ),
      statusIdx: index("UserReport_status_idx").on(table.status),
      createdAtIdx: index("UserReport_createdAt_idx").on(table.createdAt),
      needsAiSummaryCreatedAtIdx: index("UserReport_needsAiSummary_createdAt_idx").on(
        table.needsAiSummary,
        table.createdAt,
      ),
      needsEmbeddingCreatedAtIdx: index("UserReport_needsEmbedding_createdAt_idx").on(
        table.needsEmbedding,
        table.createdAt,
      ),
    };
  },
);
export type UserReport = InferSelectModel<typeof userReport>;
export type ReportAction = UserReport["status"];

// Keep vectors out of ordinary report reads and API responses. The report's
// embeddedTextHash and this row's model identify stale embeddings.
export const userReportEmbedding = mysqlTable(
  "UserReportEmbedding",
  {
    reportId: varchar("reportId", { length: 191 }).primaryKey().notNull(),
    model: varchar("model", { length: 191 }).notNull(),
    embedding: vector("embedding", {
      length: consts.REPORT_EMBEDDING_DIMENSIONS,
    }).notNull(),
  },
  (table) => {
    return {
      modelIdx: index("UserReportEmbedding_model_idx").on(table.model),
    };
  },
);

export const userReportRelations = relations(userReport, ({ one }) => ({
  reportedUser: one(userData, {
    fields: [userReport.reportedUserId],
    references: [userData.userId],
  }),
  reporterUser: one(userData, {
    fields: [userReport.reporterUserId],
    references: [userData.userId],
  }),
}));

export const userReportComment = mysqlTable(
  "UserReportComment",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    content: text("content").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    reportId: varchar("reportId", { length: 191 }).notNull(),
    decision: mysqlEnum("decision", consts.BanStates),
    isReported: boolean("isReported").default(false).notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("UserReportComment_userId_idx").on(table.userId),
      reportIdIdx: index("UserReportComment_reportId_idx").on(table.reportId),
    };
  },
);
export type UserReportComment = InferSelectModel<typeof userReportComment>;

export const userReportCommentRelations = relations(userReportComment, ({ one }) => ({
  user: one(userData, {
    fields: [userReportComment.userId],
    references: [userData.userId],
  }),
}));

// Metadata for every scan, including gate clears and failures. Raw content stays
// in the existing report/audit snapshots; this ledger is retained for 90 days.
export const moderationScan = mysqlTable(
  "ModerationScan",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    relationId: varchar("relationId", { length: 191 }).notNull(),
    relationType: mysqlEnum("relationType", consts.AutomoderationCategories).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    completedAt: datetime("completedAt", { mode: "date", fsp: 3 }),
    outcome: mysqlEnum("outcome", [
      "CHECKING",
      "GATE_CLEAR",
      "DECISION_CLEAR",
      "REPORTED",
      "ERROR",
    ])
      .default("CHECKING")
      .notNull(),
    flagged: boolean("flagged"),
    categoryScores: json("categoryScores").$type<Record<string, number>>(),
    reportId: varchar("reportId", { length: 191 }),
    gateModel: varchar("gateModel", { length: 191 }).notNull(),
    decisionModel: varchar("decisionModel", { length: 191 }).notNull(),
    promptVersion: varchar("promptVersion", { length: 191 }).notNull(),
    errorStage: mysqlEnum("errorStage", ["gate", "decision", "report"]),
  },
  (table) => ({
    createdAtIdx: index("ModerationScan_createdAt_idx").on(table.createdAt),
    userIdIdx: index("ModerationScan_userId_idx").on(table.userId),
  }),
);

export const automatedModeration = mysqlTable(
  "AutomatedModeration",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    content: text("content").notNull(),
    relationType: mysqlEnum("relationType", consts.AutomoderationCategories).notNull(),
    // Categories
    sexual: boolean("sexual").default(false).notNull(),
    sexual_minors: boolean("sexual_minors").default(false).notNull(),
    harassment: boolean("harassment").default(false).notNull(),
    harassment_threatening: boolean("harassment_threatening").default(false).notNull(),
    hate: boolean("hate").default(false).notNull(),
    hate_threatening: boolean("hate_threatening").default(false).notNull(),
    illicit: boolean("illicit").default(false).notNull(),
    illicit_violent: boolean("illicit_violent").default(false).notNull(),
    self_harm: boolean("self_harm").default(false).notNull(),
    self_harm_intent: boolean("self_harm_intent").default(false).notNull(),
    self_harm_instructions: boolean("self_harm_instructions").default(false).notNull(),
    violence: boolean("violence").default(false).notNull(),
    violence_graphic: boolean("violence_graphic").default(false).notNull(),
    // Timestamps
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("AutoMod_userId_idx").on(table.userId),
      relationTypeIdx: index("AutoMod_relationType_idx").on(table.relationType),
      createdAtIdx: index("AutoMod_createdAt_idx").on(table.createdAt),
    };
  },
);

export const sector = mysqlTable(
  "Sector",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    sector: smallint("sector").notNull(),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    shrineLevel: tinyint("shrineLevel").default(1).notNull(),
    /** Captured reserves keep their shrine and ownership but lose boosts until this instant. */
    boostLockedUntil: datetime("boostLockedUntil", { mode: "date", fsp: 3 }),
    capturedAt: datetime("capturedAt", { mode: "date", fsp: 3 }),
    nextMaintainanceDueDate: datetime("nextMaintainanceDueDate", {
      mode: "date",
      fsp: 3,
    }),
  },
  (table) => {
    return {
      sectorKey: uniqueIndex("Sector_sector_key").on(table.sector),
      // Village territory lookups, including every profile read.
      villageIdIdx: index("Sector_villageId_idx").on(table.villageId),
    };
  },
);
export type SectorType = InferSelectModel<typeof sector>;

export const sectorMap = mysqlTable(
  "SectorMap",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    sector: smallint("sector", { unsigned: true }).notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    width: smallint("width", { unsigned: true }).notNull(),
    height: smallint("height", { unsigned: true }).notNull(),
    status: mysqlEnum("status", consts.SectorMapStatuses).notNull(),
    version: int("version", { unsigned: true }).default(1).notNull(),
    sourceHash: varchar("sourceHash", { length: 191 }),
    rawTiledJson: json("rawTiledJson").$type<unknown>(),
    normalizedJson: json("normalizedJson").$type<NormalizedSectorMap>().notNull(),
    publishedAt: datetime("publishedAt", { mode: "date", fsp: 3 }),
    publishedByUserId: varchar("publishedByUserId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      sectorVersionKey: uniqueIndex("SectorMap_sector_version_key").on(
        table.sector,
        table.version,
      ),
      sectorStatusIdx: index("SectorMap_sector_status_idx").on(
        table.sector,
        table.status,
      ),
    };
  },
);
export type SectorMapType = InferSelectModel<typeof sectorMap>;

export const sectorMapRelations = relations(sectorMap, ({ one }) => ({
  publishedBy: one(userData, {
    fields: [sectorMap.publishedByUserId],
    references: [userData.userId],
  }),
}));

export const mapAsset = mysqlTable(
  "MapAsset",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    key: varchar("key", { length: 191 }).notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    category: varchar("category", { length: 191 }).default("").notNull(),
    imageUrl: varchar("imageUrl", { length: 512 }).notNull(),
    windAffected: boolean("windAffected").default(false).notNull(),
    small: boolean("small").default(false).notNull(),
    randomRotation: boolean("randomRotation").default(false).notNull(),
    // Default rendered sprite height in hex-height units for objects without an
    // explicit size; a per-object size authored in Tiled always wins
    renderScale: double("renderScale").default(1).notNull(),
    licenseDetails: text("licenseDetails").default("TNR").notNull(),
    createdByUserId: varchar("createdByUserId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      keyKey: uniqueIndex("MapAsset_key_key").on(table.key),
      categoryIdx: index("MapAsset_category_idx").on(table.category),
    };
  },
);
export type MapAsset = InferSelectModel<typeof mapAsset>;

export const mapTerrain = mysqlTable(
  "MapTerrain",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    key: varchar("key", { length: 191 }).notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    // Three-shade palette driving the in-game tile materials (light band,
    // mid band, dark band)
    colors: json("colors").$type<[string, string, string]>().notNull(),
    // Optional texture blended over the palette (e.g. ocean waves, ice sheen)
    textureUrl: varchar("textureUrl", { length: 512 }),
    // Solid color representing this terrain in the Tiled editor palette
    swatchColor: varchar("swatchColor", { length: 16 }).notNull(),
    // Which combat arena background battles on this terrain use
    battleBiome: mysqlEnum("battleBiome", consts.COMBAT_BIOMES)
      .default("ground")
      .notNull(),
    // Water terrain: recessed + animated waves. Standard water is walkable;
    // the Tiled palette can still provide an explicitly blocked obstacle tile.
    isWater: boolean("isWater").default(false).notNull(),
    // How deep the tile face is sunk below ground level, as a fraction of the
    // tile edge (ocean 0.5, ice sheet 0.25, solid ground 0)
    depression: float("depression").default(0).notNull(),
    defaultWalkCost: int("defaultWalkCost").default(1).notNull(),
    // The five built-in biomes are protected: the globe generator and combat
    // fall back to them, so their keys cannot change and they cannot be deleted
    protected: boolean("protected").default(false).notNull(),
    licenseDetails: text("licenseDetails").default("TNR").notNull(),
    createdByUserId: varchar("createdByUserId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      keyKey: uniqueIndex("MapTerrain_key_key").on(table.key),
    };
  },
);
export type MapTerrain = InferSelectModel<typeof mapTerrain>;

export const sectorRelations = relations(sector, ({ one, many }) => ({
  village: one(village, {
    fields: [sector.villageId],
    references: [village.id],
  }),
  wars: many(war, { relationName: "sectorWars" }),
}));

export const supportReview = mysqlTable("SupportReview", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  apiRoute: varchar("apiRoute", { length: 191 }).notNull(),
  chatHistory: json("chatHistory").$type<ModelMessage[]>().notNull(),
  userId: varchar("userId", { length: 191 }).notNull(),
  sentiment: mysqlEnum("sentiment", consts.Sentiment).notNull(),
  createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
});

export const village = mysqlTable(
  "Village",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    mapName: varchar("mapName", { length: 191 }),
    sector: int("sector").default(1).notNull(),
    description: varchar("description", { length: 512 }).default("").notNull(),
    kageId: varchar("kageId", { length: 191 }).notNull(),
    tokens: int("tokens").default(0).notNull(),
    territoryWarBoostUntil: datetime("territoryWarBoostUntil", {
      mode: "date",
      fsp: 3,
    }),
    structureMaintenanceDue: int("structureMaintenanceDue").default(0).notNull(),
    structureMaintenanceMonth: varchar("structureMaintenanceMonth", { length: 7 }),
    activeMission:
      json("activeMission").$type<
        import("@/validators/villageMission").VillageMission
      >(),
    missionCounters: json("missionCounters")
      .$type<Partial<Record<consts.VillageMissionTask, number>>>()
      .default({})
      .notNull(),
    type: mysqlEnum("type", consts.SECTOR_TYPES).default("VILLAGE").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    leaderUpdatedAt: datetime("leaderUpdatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    hexColor: varchar("hexColor", { length: 191 }).default("#000000").notNull(),
    populationCount: int("populationCount").default(0).notNull(),
    allianceSystem: boolean("allianceSystem").default(true).notNull(),
    joinable: boolean("joinable").default(true).notNull(),
    pvpDisabled: boolean("pvpDisabled").default(false).notNull(),
    villageLogo: varchar("villageLogo", { length: 191 }).default("").notNull(),
    villageGraphic: varchar("villageGraphic", { length: 191 }).default("").notNull(),
    lastMaintenancePaidAt: datetime("lastMaintenancePaidAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    belowMemberMinimumSince: datetime("belowMemberMinimumSince", {
      mode: "date",
      fsp: 3,
    }),
    raidRetryCooldowns: json("raidRetryCooldowns")
      .$type<Record<string, string>>()
      .default({})
      .notNull(),
    wasDowngraded: boolean("wasDowngraded").default(false).notNull(),
    strongholdRelocatedAt: datetime("strongholdRelocatedAt", { mode: "date", fsp: 3 }),
    kageSchedule:
      json("kageSchedule").$type<import("@/validators/kage").KageDefenseSchedule>(),
    kageScheduleVersion: int("kageScheduleVersion").default(0).notNull(),
    kageScheduleAvailableAt: datetime("kageScheduleAvailableAt", {
      mode: "date",
      fsp: 3,
    })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    wallpaperOverwrite: varchar("wallpaperOverwrite", { length: 191 }),
    warExhaustionEndedAt: datetime("warExhaustionEndedAt", { mode: "date", fsp: 3 }),
    lastWarEndedAt: datetime("lastWarEndedAt", { mode: "date", fsp: 3 }),
    shrineSettings: json("shrineSettings")
      .$type<{
        unlockedAiIds: string[];
        activeBoosts: Record<string, string>; // boost type -> expiry ISO string
        activeAiIds: string[];
        boostTemplate?: Array<{
          boostType: consts.SHRINE_BOOST_TYPE;
          dayOfWeek: number; // 0 = Sunday, 6 = Saturday (UTC)
          slotIndex: number; // 0–11, maps to hours 0–22 in steps of 2
        }>;
        boostTemplateUpdatedBy?: string; // username of last editor
        boostTemplateUpdatedAt?: string; // ISO timestamp of last edit
      }>()
      .default({ unlockedAiIds: [], activeBoosts: {}, activeAiIds: [] })
      .notNull(),
  },
  (table) => {
    return {
      nameKey: uniqueIndex("Village_name_key").on(table.name),
      sectorKey: uniqueIndex("Village_sector_key").on(table.sector),
    };
  },
);
export type Village = InferSelectModel<typeof village>;

export const villageRelations = relations(village, ({ many, one }) => ({
  dutyShift: one(villageDutyShift, {
    fields: [village.id],
    references: [villageDutyShift.villageId],
  }),
  structures: many(villageStructure),
  relationshipA: many(villageAlliance, { relationName: "villageA" }),
  relationshipB: many(villageAlliance, { relationName: "villageB" }),
  kage: one(userData, {
    fields: [village.kageId],
    references: [userData.userId],
  }),
  notice: one(userNindo, {
    fields: [village.id],
    references: [userNindo.userId],
  }),
  sectors: many(sector),
  declaredWars: many(war, { relationName: "attackerVillage" }),
  receivedWars: many(war, { relationName: "defenderVillage" }),
}));

export const villageStructure = mysqlTable(
  "VillageStructure",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    route: varchar("route", { length: 191 }).default("").notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    // Atlas, numerical material and stair geometry travel with each structure's published artwork.
    worldArt:
      json("worldArt").$type<import("@/libs/rendering/worldStructures").StructureArt>(),
    // Signed: -1/-1 marks structures without a map position (Walls, Protectors)
    longitude: smallint("longitude").default(10).notNull(),
    latitude: smallint("latitude").default(10).notNull(),
    hasPage: tinyint("hasPage").default(0).notNull(),
    curSp: int("curSp").default(100).notNull(),
    maxSp: int("maxSp").default(100).notNull(),
    allyAccess: tinyint("allyAccess").default(1).notNull(),
    showInVillagePage: boolean("showInVillagePage").default(true).notNull(),
    // upgrade current level
    level: int("level").default(1).notNull(),
    maxLevel: int("maxLevel").default(10).notNull(),
    lastUpgradedAt: datetime("lastUpgradedAt", { mode: "date", fsp: 3 }),
    // Per level advantages
    anbuSquadsPerLvl: tinyint("anbuSquadsPerLvl").default(0).notNull(),
    arenaRewardPerLvl: tinyint("arenaRewardPerLvl").default(0).notNull(),
    bankInterestPerLvl: tinyint("bankInterestPerLvl").default(0).notNull(),
    blackDiscountPerLvl: tinyint("blackDiscountPerLvl").default(0).notNull(),
    clansPerLvl: tinyint("clansPerLvl").default(0).notNull(),
    hospitalSpeedupPerLvl: tinyint("hospitalSpeedupPerLvl").default(0).notNull(),
    itemDiscountPerLvl: tinyint("itemDiscountPerLvl").default(0).notNull(),
    missionRewardPerLvl: tinyint("missionRewardPerLvl").default(0).notNull(),
    patrolSlotsPerLvl: tinyint("patrolSlotsPerLvl").default(0).notNull(),
    ramenDiscountPerLvl: tinyint("ramenDiscountPerLvl").default(0).notNull(),
    regenIncreasePerLvl: tinyint("regenIncreasePerLvl").default(0).notNull(),
    sleepRegenPerLvl: tinyint("sleepRegenPerLvl").default(0).notNull(),
    structureDiscountPerLvl: tinyint("structureDiscountPerLvl").default(0).notNull(),
    trainBoostPerLvl: tinyint("trainBoostPerLvl").default(0).notNull(),
    villageDefencePerLvl: tinyint("villageDefencePerLvl").default(0).notNull(),
    raidBoostExpiresAt: datetime("raidBoostExpiresAt", { mode: "date", fsp: 3 }),
    raidProtectedUntil: datetime("raidProtectedUntil", { mode: "date", fsp: 3 }),
    temporaryLevelBonus: int("temporaryLevelBonus").default(0).notNull(),
    temporaryLevelCap: tinyint("temporaryLevelCap"),
    temporaryLevelBonusExpiresAt: datetime("temporaryLevelBonusExpiresAt", {
      mode: "date",
      fsp: 3,
    }),
  },
  (table) => {
    return {
      nameVillageIdKey: uniqueIndex("VillageStructure_name_villageId_key").on(
        table.name,
        table.villageId,
      ),
      villageIdIdx: index("VillageStructure_villageId_idx").on(table.villageId),
    };
  },
);
export type VillageStructure = InferSelectModel<typeof villageStructure>;
export type VillageStructureInsert = InferInsertModel<typeof villageStructure>;

/** One CAS-protected roster per village; defeated copies cannot be replaced within its game hour. */
export const villageDutyShift = mysqlTable("VillageDutyShift", {
  capacity: tinyint("capacity", { unsigned: true }).notNull(),
  villageId: varchar("villageId", { length: 191 }).primaryKey().notNull(),
  startedAt: datetime("startedAt", { mode: "date", fsp: 3 }).notNull(),
  revision: int("revision", { unsigned: true }).default(0).notNull(),
  patrols: json("patrols").$type<VillageDutyPatrol[]>().notNull(),
});

export type VillageDutyShift = InferSelectModel<typeof villageDutyShift>;

/** Travel-only heartbeats let guards pursue active visitors without attacking offline characters. */
export const villageDutyPresence = mysqlTable(
  "VillageDutyPresence",
  {
    userId: varchar("userId", { length: 191 }).primaryKey().notNull(),
    sector: smallint("sector", { unsigned: true }).notNull(),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (table) => ({
    sectorExpiryIdx: index("VillageDutyPresence_sector_expiresAt_idx").on(
      table.sector,
      table.expiresAt,
    ),
    expiryIdx: index("VillageDutyPresence_expiresAt_idx").on(table.expiresAt),
  }),
);

export const villageDutyShiftRelations = relations(villageDutyShift, ({ one }) => ({
  village: one(village, {
    fields: [villageDutyShift.villageId],
    references: [village.id],
  }),
}));

export const villageDutyPresenceRelations = relations(
  villageDutyPresence,
  ({ one }) => ({
    user: one(userData, {
      fields: [villageDutyPresence.userId],
      references: [userData.userId],
    }),
  }),
);

export const villageStructureRelations = relations(villageStructure, ({ one }) => ({
  village: one(village, {
    fields: [villageStructure.villageId],
    references: [village.id],
  }),
}));

export const villageAlliance = mysqlTable(
  "VillageAlliance",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    villageIdA: varchar("villageIdA", { length: 191 }).notNull(),
    villageIdB: varchar("villageIdB", { length: 191 }).notNull(),
    status: mysqlEnum("status", consts.AllianceStates).notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }),
  },
  (table) => {
    return {
      villageIdAIdx: index("VillageAlliance_villageIdA_idx").on(table.villageIdA),
      villageIdBIdx: index("VillageAlliance_villageIdB_idx").on(table.villageIdB),
      statusIdx: index("VillageAlliance_status_idx").on(table.status),
    };
  },
);
export type VillageAlliance = InferSelectModel<typeof villageAlliance>;

export const villageAllianceRelations = relations(villageAlliance, ({ one }) => ({
  villageA: one(village, {
    fields: [villageAlliance.villageIdA],
    references: [village.id],
    relationName: "villageA",
  }),
  villageB: one(village, {
    fields: [villageAlliance.villageIdB],
    references: [village.id],
    relationName: "villageB",
  }),
}));

/**
 * One row follows a title challenge from queue admission through its final result.
 * Historical defenses have no recorded tenure; unplayed entries have no result or rounds.
 */
export const kageDefendedChallenges = mysqlTable(
  "KageDefendedChallenges",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    battleId: varchar("battleId", { length: 191 }),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    kageId: varchar("kageId", { length: 191 }).notNull(),
    tenure: datetime("tenure", { mode: "date", fsp: 3 }),
    status: mysqlEnum("status", consts.KAGE_MATCH_STATUSES).default("QUEUED").notNull(),
    activeChallengerId: varchar("activeChallengerId", {
      length: 191,
    }).generatedAlwaysAs(
      sql`CASE WHEN \`status\` IN ('QUEUED','SCHEDULED','STARTING','BATTLE') THEN \`userId\` ELSE NULL END`,
      { mode: "stored" },
    ),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    scheduledAt: datetime("scheduledAt", { mode: "date", fsp: 3 }),
    notBefore: datetime("notBefore", { mode: "date", fsp: 3 }).notNull(),
    checkedInAt: datetime("checkedInAt", { mode: "date", fsp: 3 }),
    rescheduled: boolean("rescheduled").default(false).notNull(),
    hospitalDeferred: boolean("hospitalDeferred").default(false).notNull(),
    aiRequested: boolean("aiRequested").default(false).notNull(),
    aiAccepted: boolean("aiAccepted").default(false).notNull(),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 }),
    resolvedAt: datetime("resolvedAt", { mode: "date", fsp: 3 }),
    outcome: varchar("outcome", { length: 512 }),
    didWin: tinyint("didWin"),
    rounds: int("rounds"),
  },
  (table) => ({
    activeKey: uniqueIndex("KageDefendedChallenges_activeChallenger_key").on(
      table.activeChallengerId,
    ),
    battleIdKey: uniqueIndex("KageDefendedChallenges_battleId_key").on(table.battleId),
    queueIdx: index("KageDefendedChallenges_village_status_created_idx").on(
      table.villageId,
      table.status,
      table.createdAt,
    ),
    resolvedIdx: index("KageDefendedChallenges_village_status_resolved_idx").on(
      table.villageId,
      table.status,
      table.resolvedAt,
    ),
    historyIdx: index("KageDefendedChallenges_user_started_idx").on(
      table.userId,
      table.startedAt,
    ),
    kageIDIdx: index("VillageKageChallenges_kageID_idx").on(table.kageId),
  }),
);
export type KageDefendedChallenge = InferSelectModel<typeof kageDefendedChallenges>;

export const kageDefendedChallengesRelations = relations(
  kageDefendedChallenges,
  ({ one }) => ({
    user: one(userData, {
      fields: [kageDefendedChallenges.userId],
      references: [userData.userId],
    }),
    kage: one(userData, {
      fields: [kageDefendedChallenges.kageId],
      references: [userData.userId],
    }),
  }),
);

export const dataBattleAction = mysqlTable(
  "DataBattleAction",
  {
    id: int("id").autoincrement().primaryKey().notNull(),
    type: mysqlEnum("type", consts.BattleDataEntryType).notNull(),
    periodStart: int("periodStart").notNull().default(0),
    userLevel: int("userLevel").notNull().default(0),
    userRank: mysqlEnum("userRank", consts.UserRanks).notNull().default("NONE"),
    turnOrder: tinyint("turnOrder").notNull().default(0),
    contentId: varchar("contentId", { length: 191 }).notNull(),
    relatedBloodlineId: varchar("relatedBloodlineId", { length: 191 }).default(""),
    battleType: mysqlEnum("battleType", consts.BattleTypes).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    battleWon: tinyint("battleWon").notNull(),
    count: int("count").notNull().default(1),
  },
  (table) => {
    return {
      uniqueContentIdIdx: unique("uniqueContentId").on(
        table.type,
        table.contentId,
        table.battleType,
        table.battleWon,
        table.relatedBloodlineId,
        table.periodStart,
        table.userLevel,
        table.userRank,
        table.turnOrder,
      ),
      periodIdx: index("DataBattleActions_period_idx").on(table.periodStart),
      battleWonIdx: index("DataBattleActions_battleWon_idx").on(table.battleWon),
      battleTypeIdx: index("DataBattleActions_battleType_idx").on(table.battleType),
      contentIdIdx: index("DataBattleActions_contentId_idx").on(table.contentId),
      countIdx: index("DataBattleActions_count_idx").on(table.count),
      createdAt: index("DataBattleActions_createdAt").on(table.createdAt),
    };
  },
);

/**
 * One row per counted head-to-head PvP battle (two human fighters, the same activity rule
 * as DataBattleAction), so staff can compare first and second movers per battle and per
 * player. winner: 0 none (draw or flee), 1 first mover, 2 second mover.
 */
export const dataBattleTurnOrder = mysqlTable(
  "DataBattleTurnOrder",
  {
    battleId: varchar("battleId", { length: 191 }).primaryKey().notNull(),
    periodStart: int("periodStart").notNull(),
    battleType: mysqlEnum("battleType", consts.BattleTypes).notNull(),
    firstUserId: varchar("firstUserId", { length: 191 }).notNull(),
    firstLevel: int("firstLevel").notNull().default(0),
    firstRank: mysqlEnum("firstRank", consts.UserRanks).notNull().default("NONE"),
    secondUserId: varchar("secondUserId", { length: 191 }).notNull(),
    secondLevel: int("secondLevel").notNull().default(0),
    secondRank: mysqlEnum("secondRank", consts.UserRanks).notNull().default("NONE"),
    winner: tinyint("winner").notNull().default(0),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      periodIdx: index("DataBattleTurnOrder_period_idx").on(table.periodStart),
      firstUserIdx: index("DataBattleTurnOrder_firstUserId_idx").on(table.firstUserId),
      secondUserIdx: index("DataBattleTurnOrder_secondUserId_idx").on(
        table.secondUserId,
      ),
    };
  },
);
export type DataBattleTurnOrder = InferInsertModel<typeof dataBattleTurnOrder>;

/** Reusable catalog source; quests retain copied payloads rather than resolving it at payout. */
export const rewardPackage = mysqlTable("RewardPackage", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  name: varchar("name", { length: 191 }).notNull(),
  description: text("description").notNull(),
  rewards: json("rewards").$type<ObjectiveRewardType>().notNull(),
  createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
});
/** Singleton reward pool for the War-Torn shrine's weekend resource silo. */
export const resourceSilo = mysqlTable("ResourceSilo", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  entries: json("entries").$type<ResourceSiloEntryType[]>().notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 }).notNull(),
});

/** Named editor grouping of existing reward fields, with no independent payout behavior. */
export const rewardNode = mysqlTable("RewardNode", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  name: varchar("name", { length: 191 }).notNull(),
  fields: json("fields").$type<(keyof ObjectiveRewardType)[]>().notNull(),
});

export const quest = mysqlTable(
  "Quest",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    image: varchar("image", { length: 191 }),
    description: varchar("description", { length: 5000 }),
    successDescription: varchar("successDescription", { length: 5000 }),
    questRank: mysqlEnum("questRank", consts.LetterRanks).default("D").notNull(),
    medicalRank: mysqlEnum("medicalRank", consts.MEDNIN_RANKS).default("NONE"),
    huntingRank: mysqlEnum("huntingRank", consts.HUNTING_RANKS).default("NONE"),
    gatheringRank: mysqlEnum("gatheringRank", consts.GATHERING_RANKS).default("NONE"),
    /** Content opt-in for a companion to earn final rewards without traversing objectives. */
    petTaskMinutes: int("petTaskMinutes", { unsigned: true }),
    requiredLevel: int("requiredLevel").default(1).notNull(),
    requiredFarmingLevel: int("requiredFarmingLevel").default(0).notNull(),
    prerequisiteQuestId: varchar("prerequisiteQuestId", { length: 191 }),
    tierLevel: int("tierLevel"),
    questType: mysqlEnum("questType", consts.QuestTypes).notNull(),
    content: json("content").$type<QuestContentType>().notNull(),
    hidden: boolean("hidden").default(false).notNull(),
    consecutiveObjectives: boolean("consecutiveObjectives").default(true).notNull(),
    teamEnabled: boolean("teamEnabled").default(false).notNull(),
    teamMaxPlayers: tinyint("teamMaxPlayers")
      .default(consts.DEFAULT_PARTY_PLAYERS)
      .notNull(),
    publicLocations: boolean("publicLocations").default(false).notNull(),
    requiredVillage: varchar("requiredVillage", { length: 191 }),
    requiredBloodlineId: varchar("requiredBloodlineId", { length: 191 }),
    requiredSageModeId: varchar("requiredSageModeId", { length: 191 }),
    requiredSageRank: mysqlEnum("requiredSageRank", consts.SAGE_MASTERY_RANKS),
    /** Optional earned minima for quest eligibility, before equipment or bloodline bonuses. */
    requiredNinjutsuMastery: int("requiredNinjutsuMastery"),
    requiredGenjutsuMastery: int("requiredGenjutsuMastery"),
    requiredTaijutsuMastery: int("requiredTaijutsuMastery"),
    requiredBukijutsuMastery: int("requiredBukijutsuMastery"),
    requiredBloodlineMastery: int("requiredBloodlineMastery"),
    requiredSageMastery: int("requiredSageMastery"),
    maxLevel: int("maxLevel").default(100).notNull(),
    maxAttempts: int("maxAttempts").default(1).notNull(),
    maxCompletes: int("maxCompletes").default(1).notNull(),
    retryDelay: mysqlEnum("retryDelay", consts.RetryQuestDelays)
      .default("none")
      .notNull(),
    attemptDelay: mysqlEnum("attemptDelay", consts.RetryQuestDelays)
      .default("none")
      .notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    endsAt: date("endsAt", { mode: "string" }),
    startsAt: date("startsAt", { mode: "string" }),
    // Raid-specific fields (AI and sector are stored in the objective, not here)
    raidMaxPlayers: tinyint("raidMaxPlayers")
      .default(consts.DEFAULT_PARTY_PLAYERS)
      .notNull(),
    raidBossMaxHealth: bigint("raidBossMaxHealth", { mode: "number" }),
    raidBossCurrentHealth: bigint("raidBossCurrentHealth", { mode: "number" }),
    /** Open raid runs advance only when a defeated boss is restored. */
    raidStartedAt: datetime("raidStartedAt", { mode: "date", fsp: 3 }),
    raidEndsAt: datetime("raidEndsAt", { mode: "date", fsp: 3 }),
    raidCaptureDeadline: datetime("raidCaptureDeadline", { mode: "date", fsp: 3 }),
    raidGracePeriodEnd: datetime("raidGracePeriodEnd", { mode: "date", fsp: 3 }),
    /**
     * Content revision: a hash of every column but the live raid state, which combat writes
     * during a raid. MySQL recomputes it on every write, whichever path makes it, so revision
     * reads select it instead of hashing each definition; `questRevisions.test.ts` checks the
     * column list against the table.
     */
    revision: varchar("revision", { length: 64 })
      .generatedAlwaysAs(
        sql`SHA2(JSON_ARRAY(
        \`name\`, \`image\`, \`description\`, \`successDescription\`, \`questRank\`,
        \`medicalRank\`, \`huntingRank\`, \`gatheringRank\`, \`petTaskMinutes\`,
        \`requiredLevel\`, \`requiredFarmingLevel\`, \`prerequisiteQuestId\`,
        \`tierLevel\`, \`questType\`, \`content\`, \`hidden\`,
        \`consecutiveObjectives\`, \`teamEnabled\`, \`teamMaxPlayers\`,
        \`publicLocations\`, \`requiredVillage\`, \`requiredBloodlineId\`,
        \`requiredSageModeId\`, \`requiredSageRank\`, \`requiredNinjutsuMastery\`,
        \`requiredGenjutsuMastery\`, \`requiredTaijutsuMastery\`,
        \`requiredBukijutsuMastery\`, \`requiredBloodlineMastery\`,
        \`requiredSageMastery\`, \`maxLevel\`, \`maxAttempts\`, \`maxCompletes\`,
        \`retryDelay\`, \`attemptDelay\`, \`createdAt\`, \`updatedAt\`, \`endsAt\`,
        \`startsAt\`, \`raidMaxPlayers\`, \`raidBossMaxHealth\`
      ), 256)`,
        { mode: "stored" },
      )
      .notNull(),
  },
  (table) => {
    return {
      tierLevel: unique("tierLevel").on(table.tierLevel),
      publicLocationsIdx: index("Quest_publicLocations_hidden_idx").on(
        table.publicLocations,
        table.hidden,
      ),
      questRankIdx: index("Quest_questRank_idx").on(table.questRank),
      requiredLevelIdx: index("Quest_requiredLevel_idx").on(table.requiredLevel),
      requiredFarmingLevelIdx: index("Quest_requiredFarmingLevel_idx").on(
        table.requiredFarmingLevel,
      ),
      maxLevelIdx: index("Quest_maxLevel_idx").on(table.maxLevel),
      requiredVillageIdx: index("Quest_requiredVillage_idx").on(table.requiredVillage),
      requiredBloodlineIdx: index("Quest_requiredBloodline_idx").on(
        table.requiredBloodlineId,
      ),
      requiredSageModeIdx: index("Quest_requiredSageMode_idx").on(
        table.requiredSageModeId,
      ),
      endsAtIdx: index("Quest_endsAt_idx").on(table.endsAt),
      startsAtIdx: index("Quest_startsAt_idx").on(table.startsAt),
      prerequisiteQuestIdIdx: index("Quest_prerequisiteQuestId_idx").on(
        table.prerequisiteQuestId,
      ),
      // Composite index for fetchUncompletedQuests: WHERE questType = ? AND questRank IN (...) AND requiredLevel <= ?
      questTypeRankLevelIdx: index("Quest_questType_questRank_requiredLevel_idx").on(
        table.questType,
        table.questRank,
        table.requiredLevel,
      ),
      // Raid-specific indexes
      raidEndsAtIdx: index("Quest_raidEndsAt_idx").on(table.raidEndsAt),
    };
  },
);
export type Quest = InferSelectModel<typeof quest>;

export const questRelations = relations(quest, ({ one, many }) => ({
  village: one(village, {
    fields: [quest.requiredVillage],
    references: [village.id],
  }),
  bloodline: one(bloodline, {
    fields: [quest.requiredBloodlineId],
    references: [bloodline.id],
  }),
  sageMode: one(sageMode, {
    fields: [quest.requiredSageModeId],
    references: [sageMode.id],
  }),
  raidParticipations: many(raidParticipation),
  raidDamageThresholds: many(raidDamageThreshold),
}));

/** Canonical quest progress and acknowledged member contributions, guarded by party version CAS. */
export const questParty = mysqlTable(
  "QuestParty",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    questId: varchar("questId", { length: 191 }).notNull(),
    leaderId: varchar("leaderId", { length: 191 }).notNull(),
    maxPlayers: tinyint("maxPlayers").default(consts.DEFAULT_PARTY_PLAYERS).notNull(),
    isPublic: boolean("isPublic").default(false).notNull(),
    memberIds: json("memberIds").$type<string[]>().notNull(),
    invitedUserIds: json("invitedUserIds").$type<string[]>().notNull(),
    tracker: json("tracker").$type<QuestTrackerType>().notNull(),
    contributions: json("contributions")
      .$type<Record<string, QuestTrackerType["goals"]>>()
      .notNull(),
    version: int("version").default(0).notNull(),
    battleId: varchar("battleId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({ questIdIdx: index("QuestParty_questId_idx").on(table.questId) }),
);
/** Persisted team progress; personal reward and side-effect receipts stay on each character. */
export type QuestParty = InferSelectModel<typeof questParty>;
/** Hydrate the quest definition and attached character snapshots with the party's initial read. */
export const questPartyRelations = relations(questParty, ({ one, many }) => ({
  quest: one(quest, { fields: [questParty.questId], references: [quest.id] }),
  members: many(userData),
}));

export const questHistory = mysqlTable(
  "QuestHistory",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    questId: varchar("questId", { length: 191 }).notNull(),
    questType: mysqlEnum("questType", consts.QuestTypes).notNull(),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    endAt: datetime("endedAt", { mode: "date", fsp: 3 }),
    completed: tinyint("completed").default(0).notNull(),
    previousCompletes: int("previousCompletes").default(0).notNull(),
    previousAttempts: int("previousAttempts").default(0).notNull(),
    // Completions counted within the current retryDelay calendar period.
    periodCompletes: int("periodCompletes").default(0).notNull(),
    periodStartAt: datetime("periodStartAt", { mode: "date", fsp: 3 }),
    /** First-battle receipt; retained across floors/checkpoints until the attempt restarts. */
    entryPaid: boolean("entryPaid").default(false).notNull(),
    /** Attempt-owned restriction that survives hidden content, tracker resets and logout. */
    isolated: boolean("isolated").default(false).notNull(),
    /** Content revision accepted at entry; authored changes require a new attempt. */
    questVersion: datetime("questVersion", { mode: "date", fsp: 3 }),
    // Reward offer of a "choose" quest completion, cleared atomically when the player picks.
    pendingRewardChoice: json("pendingRewardChoice").$type<PendingRewardChoice>(),
  },
  (table) => {
    return {
      uniqueUserIdQuestIdKey: unique("uniqueUserIdQuestId").on(
        table.userId,
        table.questId,
      ),
      questTypeIdx: index("QuestHistory_questType_idx").on(table.questType),
      endAtIdx: index("QuestHistory_endedAt_idx").on(table.endAt),
      completedIdx: index("QuestHistory_completed_idx").on(table.completed),
      // Composite index for completedQuests: WHERE userId = ? AND completed >= 1
      userIdCompletedIdx: index("QuestHistory_userId_completed_idx").on(
        table.userId,
        table.completed,
      ),
      // Composite index for userQuests: WHERE userId = ? AND questType = 'achievement'
      userIdQuestTypeIdx: index("QuestHistory_userId_questType_idx").on(
        table.userId,
        table.questType,
      ),
      // Composite index for LEFT JOIN in fetchUncompletedQuests: ON quest.id = questHistory.questId AND questHistory.userId = ?
      questIdUserIdCompletedIdx: index("QuestHistory_questId_userId_completed_idx").on(
        table.questId,
        table.userId,
        table.completed,
      ),
    };
  },
);
export type QuestHistory = InferInsertModel<typeof questHistory>;
export type UserQuest = QuestHistory & { quest: Quest };

export const questHistoryRelations = relations(questHistory, ({ one }) => ({
  user: one(userData, {
    fields: [questHistory.userId],
    references: [userData.userId],
    relationName: "userQuests",
  }),
  victor: one(userData, {
    fields: [questHistory.userId],
    references: [userData.userId],
    relationName: "completedQuests",
  }),
  quest: one(quest, {
    fields: [questHistory.questId],
    references: [quest.id],
  }),
}));

export const userQuestAttempt = mysqlTable(
  "UserQuestAttempt",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    questId: varchar("questId", { length: 191 }).notNull(),
    lastAttemptAt: datetime("lastAttemptAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (table) => {
    return {
      userQuestKey: primaryKey(table.userId, table.questId),
      questIdx: index("UserQuestAttempt_questId_idx").on(table.questId),
    };
  },
);
export type UserQuestAttempt = InferSelectModel<typeof userQuestAttempt>;

// ============================================
// Raid System Tables
// ============================================

export const raidParticipation = mysqlTable(
  "RaidParticipation",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    questId: varchar("questId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    damageDealt: bigint("damageDealt", { mode: "number" }).default(0).notNull(),
    battleCount: int("battleCount").default(0).notNull(),
    rewardsClaimed: json("rewardsClaimed").$type<string[]>().default([]).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      uniqueQuestUserKey: unique("RaidParticipation_questId_userId").on(
        table.questId,
        table.userId,
      ),
      userIdIdx: index("RaidParticipation_userId_idx").on(table.userId),
      damageDealtIdx: index("RaidParticipation_damageDealt_idx").on(table.damageDealt),
      // Composite index for leaderboard queries: WHERE questId = ? ORDER BY damageDealt DESC
      questIdDamageDealtIdx: index("RaidParticipation_questId_damageDealt_idx").on(
        table.questId,
        table.damageDealt,
      ),
    };
  },
);
export type RaidParticipation = InferSelectModel<typeof raidParticipation>;

export const raidParticipationRelations = relations(raidParticipation, ({ one }) => ({
  quest: one(quest, {
    fields: [raidParticipation.questId],
    references: [quest.id],
  }),
  user: one(userData, {
    fields: [raidParticipation.userId],
    references: [userData.userId],
  }),
}));

export const raidDamageThreshold = mysqlTable(
  "RaidDamageThreshold",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    questId: varchar("questId", { length: 191 }).notNull(),
    damageRequired: bigint("damageRequired", { mode: "number" }).notNull(),
    sortOrder: tinyint("sortOrder").default(0).notNull(),
    rewards: json("rewards").$type<ObjectiveRewardType>().notNull(),
    effects: json("effects").$type<ZodAllTags[]>().default([]).notNull(),
    effectDurationMinutes: int("effectDurationMinutes").default(60).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      questIdIdx: index("RaidDamageThreshold_questId_idx").on(table.questId),
      sortOrderIdx: index("RaidDamageThreshold_sortOrder_idx").on(table.sortOrder),
    };
  },
);
export type RaidDamageThreshold = InferSelectModel<typeof raidDamageThreshold>;

export const raidDamageThresholdRelations = relations(
  raidDamageThreshold,
  ({ one }) => ({
    quest: one(quest, {
      fields: [raidDamageThreshold.questId],
      references: [quest.id],
    }),
  }),
);

/** Completion receipts keep XP independent of output stacks being traded or merged. */
export const userCookingJob = mysqlTable(
  "UserCookingJob",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    experience: int("experience").notNull(),
    finishesAt: datetime("finishesAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (table) => ({
    userFinishIdx: index("UserCookingJob_userId_finishesAt_idx").on(
      table.userId,
      table.finishesAt,
    ),
  }),
);
export const userCookingJobRelations = relations(userCookingJob, ({ one }) => ({
  user: one(userData, {
    fields: [userCookingJob.userId],
    references: [userData.userId],
  }),
}));

export const userRaidBuff = mysqlTable(
  "UserRaidBuff",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    questId: varchar("questId", { length: 191 }),
    itemId: varchar("itemId", { length: 191 }),
    effects: json("effects").$type<ZodAllTags[]>().default([]).notNull(),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      questIdIdx: index("UserRaidBuff_questId_idx").on(table.questId),
      expiresAtIdx: index("UserRaidBuff_expiresAt_idx").on(table.expiresAt),
      // Composite index for loading active buffs: WHERE userId = ? AND expiresAt > NOW()
      userIdExpiresAtIdx: index("UserRaidBuff_userId_expiresAt_idx").on(
        table.userId,
        table.expiresAt,
      ),
    };
  },
);
export type UserRaidBuff = InferSelectModel<typeof userRaidBuff>;

export const userRaidBuffRelations = relations(userRaidBuff, ({ one }) => ({
  item: one(item, { fields: [userRaidBuff.itemId], references: [item.id] }),
  user: one(userData, {
    fields: [userRaidBuff.userId],
    references: [userData.userId],
  }),
  quest: one(quest, {
    fields: [userRaidBuff.questId],
    references: [quest.id],
  }),
}));

export const gameSetting = mysqlTable(
  "GameSetting",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    time: datetime("time", { mode: "date", fsp: 3 }).notNull(),
    value: double("value").default(0).notNull(),
  },
  (table) => {
    return { name: index("name").on(table.name) };
  },
);
export type GameSetting = InferSelectModel<typeof gameSetting>;

/** Immutable event messages remain retryable after reusable game rows change. */
export const discordEventDelivery = mysqlTable(
  "DiscordEventDelivery",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    category: mysqlEnum("category", ["raids", "wars", "territory"]).notNull(),
    message: text("message").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
    claimedAt: datetime("claimedAt", { mode: "date", fsp: 3 }),
    delivered: boolean("delivered").default(false).notNull(),
  },
  (table) => ({
    pendingIdx: index("DiscordEventDelivery_delivered_createdAt_idx").on(
      table.delivered,
      table.createdAt,
    ),
  }),
);
export type DiscordEventDelivery = InferSelectModel<typeof discordEventDelivery>;

export const userLikes = mysqlTable(
  "UserLikes",
  {
    type: mysqlEnum("type", consts.SmileyEmotions).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    imageId: varchar("imageId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("userLikes_userId_idx").on(table.userId),
      imageIdIdx: index("userLikes_imageId_idx").on(table.imageId),
    };
  },
);

export const conceptImage = mysqlTable(
  "ConceptImage",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    image: varchar("image", { length: 191 }),
    video: varchar("video", { length: 191 }),
    mediaType: mysqlEnum("mediaType", ["image", "video"]).default("image").notNull(),
    replicateId: varchar("replicateId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    status: varchar("status", { length: 191 }).default("started").notNull(),
    hidden: boolean("hidden").default(false).notNull(),
    // prompt schema
    prompt: varchar("prompt", { length: 5000 }).notNull(),
    negative_prompt: varchar("negative_prompt", { length: 5000 }).default("").notNull(),
    seed: int("seed").notNull().default(42),
    guidance_scale: int("guidance_scale").notNull().default(4),
    // References
    n_likes: int("n_likes").default(0).notNull(),
    n_loves: int("n_loves").default(0).notNull(),
    n_laugh: int("n_laugh").default(0).notNull(),
    n_comments: int("n_comments").default(0).notNull(),
    description: varchar("description", { length: 255 }),
    done: boolean("done").default(false).notNull(),
  },
  (table) => {
    return {
      imageKey: uniqueIndex("concept_image_key").on(table.image),
      doneIdx: index("image_done_idx").on(table.done),
      userIdIdx: index("image_userId_idx").on(table.userId),
    };
  },
);
export type ContentImage = InferSelectModel<typeof conceptImage>;

export const likeRelations = relations(userLikes, ({ one }) => ({
  likes: one(conceptImage, {
    fields: [userLikes.imageId],
    references: [conceptImage.id],
  }),
}));

export const imageRelations = relations(conceptImage, ({ many, one }) => ({
  likes: many(userLikes),
  user: one(userData, {
    fields: [conceptImage.userId],
    references: [userData.userId],
  }),
}));

export const bankTransfers = mysqlTable(
  "BankTransfers",
  {
    senderId: varchar("senderId", { length: 191 }).notNull(),
    receiverId: varchar("receiverId", { length: 191 }).notNull(),
    amount: bigint("amount", { mode: "number" }).notNull(),
    type: mysqlEnum("type", consts.BankTransferTypes).default("bank").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      receiverIdIdx: index("BankTransfers_receiverId_idx").on(table.receiverId),
      senderReceiverIdx: index("BankTransfers_senderId_receiverId_idx").on(
        table.senderId,
        table.receiverId,
      ),
      createdAtIdx: index("BankTransfers_createdAt_idx").on(table.createdAt),
    };
  },
);

export const bankTransferRelations = relations(bankTransfers, ({ one }) => ({
  sender: one(userData, {
    fields: [bankTransfers.senderId],
    references: [userData.userId],
  }),
  receiver: one(userData, {
    fields: [bankTransfers.receiverId],
    references: [userData.userId],
  }),
}));

export const dailyBankInterest = mysqlTable(
  "DailyBankInterest",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    amount: bigint("amount", { mode: "number" }).notNull(),
    date: date("date", { mode: "string" }).notNull(),
    claimed: boolean("claimed").default(false).notNull(),
    interestPercent: int("interestPercent").notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdDateKey: unique("DailyBankInterest_userId_date_key").on(
        table.userId,
        table.date,
      ),
      dateIdx: index("DailyBankInterest_date_idx").on(table.date),
      updatedAtIdx: index("DailyBankInterest_updatedAt_idx").on(table.updatedAt),
      claimedUpdatedAtIdx: index("DailyBankInterest_claimed_updatedAt_idx").on(
        table.claimed,
        table.updatedAt,
      ),
    };
  },
);
export type DailyBankInterest = InferSelectModel<typeof dailyBankInterest>;

export const dailyBankInterestRelations = relations(dailyBankInterest, ({ one }) => ({
  user: one(userData, {
    fields: [dailyBankInterest.userId],
    references: [userData.userId],
  }),
}));

/** Staff catalog; legacy labels belong to one player and stay out of catalog tools. */
export const title = mysqlTable(
  "Title",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    description: varchar("description", { length: 512 }).default("").notNull(),
    effects: json("effects").$type<TitleEffect[]>().default([]).notNull(),
    legacyOwnerId: varchar("legacyOwnerId", { length: 191 }),
    archived: boolean("archived").default(false).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    catalog: index("Title_catalog_idx").on(table.legacyOwnerId, table.archived),
  }),
);
export type Title = InferSelectModel<typeof title>;

/** Snapshot permanent bonuses at acquisition so content edits cannot rewrite accrued recovery. */
export const userTitle = mysqlTable(
  "UserTitle",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    titleId: varchar("titleId", { length: 191 }).notNull(),
    effects: json("effects").$type<TitleEffect[]>().default([]).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.titleId] }),
    title: index("UserTitle_title_idx").on(table.titleId),
  }),
);
export type UserTitle = InferSelectModel<typeof userTitle>;
export const userTitleRelations = relations(userTitle, ({ one }) => ({
  title: one(title, { fields: [userTitle.titleId], references: [title.id] }),
  user: one(userData, { fields: [userTitle.userId], references: [userData.userId] }),
}));

export const badge = mysqlTable(
  "Badge",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    image: varchar("image", { length: 191 }).notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    description: varchar("description", { length: 500 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      nameKey: uniqueIndex("Badge_name_key").on(table.name),
    };
  },
);
export type Badge = InferSelectModel<typeof badge>;

export const userBadge = mysqlTable(
  "UserBadge",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    badgeId: varchar("badgeId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("UserBadge_userId_idx").on(table.userId),
      badgeIdIdx: index("UserBadge_badgeId_idx").on(table.badgeId),
    };
  },
);
export type UserBadge = InferSelectModel<typeof userBadge>;

export const userBadgeRelations = relations(userBadge, ({ one }) => ({
  badge: one(badge, {
    fields: [userBadge.badgeId],
    references: [badge.id],
  }),
  user: one(userData, {
    fields: [userBadge.userId],
    references: [userData.userId],
  }),
}));

/** Home-only finishes and visibility stay outside the frequently read account snapshot. */
export const userHome = mysqlTable("UserHome", {
  userId: varchar("userId", { length: 191 }).primaryKey().notNull(),
  roomStyles: json("roomStyles").$type<HomeRoomStyle[]>().default([]).notNull(),
  isPublic: boolean("isPublic").default(false).notNull(),
});

export const userRequest = mysqlTable(
  "UserRequest",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    senderId: varchar("senderId", { length: 191 }).notNull(),
    receiverId: varchar("receiverId", { length: 191 }).notNull(),
    status: mysqlEnum("status", consts.UserRequestStates).notNull(),
    type: mysqlEnum("type", consts.UserRequestTypes).notNull(),
    value: int("value").default(0),
    relatedId: varchar("relatedId", { length: 191 }),
    // Terminal invitations release this slot; the same owner cannot grant duplicate active access.
    activeHomeReceiverId: varchar("activeHomeReceiverId", {
      length: 191,
    }).generatedAlwaysAs(
      sql`CASE WHEN \`type\` = 'HOME' AND \`status\` IN ('PENDING', 'ACCEPTED') THEN \`receiverId\` ELSE NULL END`,
      { mode: "stored" },
    ),
    // MySQL unique indexes allow multiple NULLs, so this atomically limits a
    // sender to one pending ANBU request while leaving every other request type
    // and terminal ANBU request unrestricted.
    pendingAnbuSenderId: varchar("pendingAnbuSenderId", {
      length: 191,
    }).generatedAlwaysAs(
      sql`CASE WHEN \`type\` = 'ANBU' AND \`status\` = 'PENDING' THEN \`senderId\` ELSE NULL END`,
      { mode: "stored" },
    ),
    // One pending Kessen challenge per pair of players, whoever sent it.
    pendingKessenPair: varchar("pendingKessenPair", {
      length: 383,
    }).generatedAlwaysAs(
      sql`CASE WHEN \`type\` = 'KESSEN' AND \`status\` = 'PENDING' THEN CONCAT(LEAST(\`senderId\`, \`receiverId\`), ':', GREATEST(\`senderId\`, \`receiverId\`)) ELSE NULL END`,
      { mode: "stored" },
    ),
    useRankedRules: boolean("useRankedRules").default(false),
    spectatable: boolean("spectatable").default(false),
    /** The public conversation a challenge was sent from, which announces its match. */
    conversationId: varchar("conversationId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      createdAtIdx: index("UserRequest_createdAt_idx").on(table.createdAt),
      challengedIdIdx: index("UserRequest_receiverId_idx").on(table.receiverId),
      typeIdx: index("UserRequest_type_idx").on(table.type),
      relatedIdTypeCreatedAtIdx: index("UserRequest_relatedId_type_createdAt_idx").on(
        table.relatedId,
        table.type,
        table.createdAt,
      ),
      pendingAnbuSenderUnique: unique("UserRequest_pending_anbu_sender_unique").on(
        table.pendingAnbuSenderId,
      ),
      activeHomePairUnique: unique("UserRequest_active_home_pair_unique").on(
        table.senderId,
        table.activeHomeReceiverId,
      ),
      pendingKessenPairUnique: unique("UserRequest_pending_kessen_pair_unique").on(
        table.pendingKessenPair,
      ),
    };
  },
);
export type UserRequest = InferSelectModel<typeof userRequest>;

export const userRequestRelations = relations(userRequest, ({ one }) => ({
  sender: one(userData, {
    fields: [userRequest.senderId],
    references: [userData.userId],
  }),
  receiver: one(userData, {
    fields: [userRequest.receiverId],
    references: [userData.userId],
  }),
}));

export const userRewards = mysqlTable(
  "UserRewards",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    awardedById: varchar("awardedById", { length: 191 }).notNull(),
    receiverId: varchar("receiverId", { length: 191 }).notNull(),
    reputationAmount: float("reputationAmount").default(0).notNull(),
    moneyAmount: bigint("moneyAmount", { mode: "number" }).default(0).notNull(),
    reason: text("reason").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      awardedByIdIdx: index("UserRewards_awardedById_idx").on(table.awardedById),
      receiverIdIdx: index("UserRewards_receiverId_idx").on(table.receiverId),
      createdAtIdx: index("UserRewards_createdAt_idx").on(table.createdAt),
    };
  },
);

export type UserRewards = InferSelectModel<typeof userRewards>;

export const userRewardsRelations = relations(userRewards, ({ one }) => ({
  awardedBy: one(userData, {
    fields: [userRewards.awardedById],
    references: [userData.userId],
  }),
  receiver: one(userData, {
    fields: [userRewards.receiverId],
    references: [userData.userId],
  }),
}));

export const linkPromotion = mysqlTable(
  "LinkPromotion",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    url: varchar("url", { length: 191 }).notNull(),
    description: varchar("description", {
      length: consts.MAX_LINK_PROMOTION_DESCRIPTION_LENGTH,
    })
      .default("")
      .notNull(),
    points: int("points").default(0).notNull(),
    reviewed: boolean("reviewed").default(false).notNull(),
    reviewedBy: varchar("reviewedBy", { length: 191 }),
    reviewedAt: datetime("reviewedAt", { mode: "date", fsp: 3 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("LinkPromotion_userId_idx").on(table.userId),
      reviewedByIdx: index("LinkPromotion_reviewedBy_idx").on(table.reviewedBy),
    };
  },
);

export type LinkPromotion = InferSelectModel<typeof linkPromotion>;

export const linkPromotionRelations = relations(linkPromotion, ({ one }) => ({
  user: one(userData, {
    fields: [linkPromotion.userId],
    references: [userData.userId],
    relationName: "userPromotions",
  }),
  reviewer: one(userData, {
    fields: [linkPromotion.reviewedBy],
    references: [userData.userId],
  }),
}));

export const userVote = mysqlTable(
  "UserVote",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    topWebGames: boolean("topWebGames").default(false).notNull(),
    topRankinGames: boolean("topRankinGames").default(false).notNull(),
    topRankinGamesVoteId: varchar("topRankinGamesVoteId", { length: 128 }),
    topRankinGamesVotedAt: datetime("topRankinGamesVotedAt", { mode: "date", fsp: 3 }),
    shinobiRank: boolean("shinobiRank").default(false).notNull(),
    shinobiRankVoteId: varchar("shinobiRankVoteId", { length: 128 }),
    shinobiRankVotedAt: datetime("shinobiRankVotedAt", { mode: "date", fsp: 3 }),
    webGameCharts: boolean("webGameCharts").default(false).notNull(),
    webGameChartsVoteId: varchar("webGameChartsVoteId", { length: 128 }),
    webGameChartsVotedAt: datetime("webGameChartsVotedAt", { mode: "date", fsp: 3 }),
    top100Arena: boolean("top100Arena").default(false).notNull(),
    mmoHub: boolean("mmoHub").default(false).notNull(),
    arenaTop100: boolean("arenaTop100").default(false).notNull(),
    xtremeTop100: boolean("xtremeTop100").default(false).notNull(),
    topOnlineMmorpg: boolean("topOnlineMmorpg").default(false).notNull(),
    browserMmorpg: boolean("browserMmorpg").default(false).notNull(),
    apexWebGaming: boolean("apexWebGaming").default(false).notNull(),
    bbogd: boolean("bbogd").default(false).notNull(),
    claimed: boolean("claimed").default(false).notNull(),
    totalClaims: int("totalClaims").default(0).notNull(),
    secret: varchar("secret", { length: 191 }).notNull(),
    lastVoteAt: datetime("lastVoteAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: uniqueIndex("UserVote_userId_idx").on(table.userId),
      // Vote-site postbacks find the row by secret. Not unique: claims re-roll the short random
      // secret, and a collision must not fail the claim.
      secretIdx: index("UserVote_secret_idx").on(table.secret),
    };
  },
);
export type UserVote = InferSelectModel<typeof userVote>;

export const userVoteRelations = relations(userVote, ({ one }) => ({
  user: one(userData, {
    fields: [userVote.userId],
    references: [userData.userId],
  }),
}));

// War System Tables
export const war = mysqlTable(
  "War",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    attackerVillageId: varchar("attackerVillageId", { length: 191 })
      .default("")
      .notNull(),
    defenderVillageId: varchar("defenderVillageId", { length: 191 })
      .default("")
      .notNull(),
    winnerVillageId: varchar("winnerVillageId", { length: 191 }),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    endedAt: datetime("endedAt", { mode: "date", fsp: 3 }),
    settlement: json("settlement").$type<WarSettlement>(),
    /**
     * Objective-war rules, kept unchanged once the war is approved. Null for sector wars,
     * raids and village wars declared while objective wars are disabled.
     */
    rules: json("rules").$type<WarRules>(),
    objectiveState: json("objectiveState").$type<ObjectiveWarState>(),
    combatStartedAt: datetime("combatStartedAt", { mode: "date", fsp: 3 }),
    settlementPending: boolean("settlementPending").default(false).notNull(),
    status: mysqlEnum("status", consts.WAR_STATES).notNull(),
    type: mysqlEnum("type", consts.WAR_TYPES).notNull(),
    sector: smallint("sector").default(0).notNull(),
    // Attacker shrine (only used in VILLAGE_WAR and WAR_RAID)
    attackerShrineHp: smallint("attackerShrineHp")
      .default(consts.WAR_RAID_SHRINE_HP)
      .notNull(),
    attackerShrineMaxHp: smallint("attackerShrineMaxHp")
      .default(consts.WAR_RAID_SHRINE_HP)
      .notNull(),
    attackerShrineStatus: mysqlEnum("attackerShrineStatus", consts.SHRINE_STATUSES)
      .default("ACTIVE")
      .notNull(),
    // Defender shrine (used in all war types)
    defenderShrineHp: smallint("defenderShrineHp")
      .default(consts.SHRINE_HP_BY_LEVEL[1])
      .notNull(),
    defenderShrineMaxHp: smallint("defenderShrineMaxHp")
      .default(consts.SHRINE_HP_BY_LEVEL[1])
      .notNull(),
    defenderShrineStatus: mysqlEnum("defenderShrineStatus", consts.SHRINE_STATUSES)
      .default("ACTIVE")
      .notNull(),
    lastTokenReductionAt: datetime("lastTokenReductionAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    targetStructureRoute: varchar("targetStructureRoute", { length: 191 })
      .default("/townhall")
      .notNull(),
    attackerWarHealth: int("attackerWarHealth")
      .default(consts.WAR_INSTANCE_HEALTH)
      .notNull(),
    defenderWarHealth: int("defenderWarHealth")
      .default(consts.WAR_INSTANCE_HEALTH)
      .notNull(),
    attackerWarHealthMax: int("attackerWarHealthMax")
      .default(consts.WAR_INSTANCE_HEALTH)
      .notNull(),
    defenderWarHealthMax: int("defenderWarHealthMax")
      .default(consts.WAR_INSTANCE_HEALTH)
      .notNull(),
  },
  (table) => {
    return {
      attackerVillageIdIdx: index("War_attackerVillageId_idx").on(
        table.attackerVillageId,
      ),
      defenderVillageIdIdx: index("War_defenderVillageId_idx").on(
        table.defenderVillageId,
      ),
      sectorIdx: index("War_sector_idx").on(table.sector),
      statusIdx: index("War_status_idx").on(table.status),
      endedAtIdx: index("War_endedAt_idx").on(table.endedAt),
      settlementPendingIdx: index("War_settlementPending_idx").on(
        table.settlementPending,
      ),
    };
  },
);
export type War = InferSelectModel<typeof war>;

export const warRelations = relations(war, ({ one, many }) => ({
  attackerVillage: one(village, {
    fields: [war.attackerVillageId],
    references: [village.id],
    relationName: "attackerVillage",
  }),
  defenderVillage: one(village, {
    fields: [war.defenderVillageId],
    references: [village.id],
    relationName: "defenderVillage",
  }),
  winnerVillage: one(village, {
    fields: [war.winnerVillageId],
    references: [village.id],
    relationName: "winnerVillage",
  }),
  warAllies: many(warAlly),
  warMercenaries: many(warMercenary),
  participants: many(warParticipant),
  warObjectives: many(warObjective),
  warCamps: many(warCamp),
  warCypherHunts: many(warCypherHunt),
  sector: one(sector, {
    fields: [war.sector],
    references: [sector.sector],
    relationName: "sectorWars",
  }),
}));

export const warAlly = mysqlTable(
  "WarAlly",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    warId: varchar("warId", { length: 191 }).notNull(),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    supportVillageId: varchar("supportVillageId", { length: 191 }).notNull(),
    tokensPaid: int("tokensPaid").notNull(),
    acceptedAt: datetime("acceptedAt", { mode: "date", fsp: 3 }).default(
      sql`(CURRENT_TIMESTAMP(3))`,
    ),
    endedAt: datetime("endedAt", { mode: "date", fsp: 3 }),
    // Pending delivery also reserves membership; a departed ally releases it.
    activeVillageId: varchar("activeVillageId", { length: 191 }).generatedAlwaysAs(
      sql`CASE WHEN \`endedAt\` IS NULL THEN \`villageId\` ELSE NULL END`,
      { mode: "stored" },
    ),
    joinedAt: datetime("joinedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      villageIdIdx: index("WarAlly_villageId_idx").on(table.villageId),
      activeVillageUnique: uniqueIndex("WarAlly_active_village_key").on(
        table.warId,
        table.activeVillageId,
      ),
    };
  },
);
export type WarAlly = InferSelectModel<typeof warAlly>;

export const warAllyRelations = relations(warAlly, ({ one }) => ({
  war: one(war, {
    fields: [warAlly.warId],
    references: [war.id],
  }),
  village: one(village, {
    fields: [warAlly.villageId],
    references: [village.id],
  }),
}));

/** Invitations reserve one of three slots; accepted contracts reserve the player globally. */
export const warMercenary = mysqlTable(
  "WarMercenary",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    warId: varchar("warId", { length: 191 }).notNull(),
    sideVillageId: varchar("sideVillageId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    invitedById: varchar("invitedById", { length: 191 }).notNull(),
    tokens: int("tokens", { unsigned: true }).notNull(),
    slot: tinyint("slot", { unsigned: true }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    acceptedAt: datetime("acceptedAt", { mode: "date", fsp: 3 }),
    endedAt: datetime("endedAt", { mode: "date", fsp: 3 }),
    activeSlot: tinyint("activeSlot", { unsigned: true }).generatedAlwaysAs(
      sql`CASE WHEN \`endedAt\` IS NULL THEN \`slot\` ELSE NULL END`,
      { mode: "stored" },
    ),
    activeUserId: varchar("activeUserId", { length: 191 }).generatedAlwaysAs(
      sql`CASE WHEN \`acceptedAt\` IS NOT NULL AND \`endedAt\` IS NULL THEN \`userId\` ELSE NULL END`,
      { mode: "stored" },
    ),
    invitedUserId: varchar("invitedUserId", { length: 191 }).generatedAlwaysAs(
      sql`CASE WHEN \`endedAt\` IS NULL THEN \`userId\` ELSE NULL END`,
      { mode: "stored" },
    ),
  },
  (table) => ({
    slots: uniqueIndex("WarMercenary_slot_key").on(
      table.warId,
      table.sideVillageId,
      table.activeSlot,
    ),
    activeUser: uniqueIndex("WarMercenary_active_user_key").on(table.activeUserId),
    invitation: uniqueIndex("WarMercenary_invitation_key").on(
      table.warId,
      table.invitedUserId,
    ),
    user: index("WarMercenary_user_idx").on(table.userId),
  }),
);
export type WarMercenary = InferSelectModel<typeof warMercenary>;
export const warMercenaryRelations = relations(warMercenary, ({ one }) => ({
  war: one(war, { fields: [warMercenary.warId], references: [war.id] }),
  user: one(userData, { fields: [warMercenary.userId], references: [userData.userId] }),
  village: one(village, {
    fields: [warMercenary.sideVillageId],
    references: [village.id],
  }),
}));

// Village elder vote (war declaration or kage removal proposals)
export const villageElderVote = mysqlTable(
  "VillageElderVote",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    type: mysqlEnum("type", consts.ELDER_VOTE_TYPES).notNull(),
    initiatedByUserId: varchar("initiatedByUserId", { length: 191 }).notNull(),
    // For WAR_DECLARATION: target village ID. For KAGE_REMOVAL: kage user ID.
    targetId: varchar("targetId", { length: 191 }).notNull(),
    reason: varchar("reason", { length: 1000 }).default("").notNull(),
    tenure: datetime("tenure", { mode: "date", fsp: 3 }),
    resolvedAt: datetime("resolvedAt", { mode: "date", fsp: 3 }),
    successorId: varchar("successorId", { length: 191 }),
    // Only set for WAR_DECLARATION votes
    warType: mysqlEnum("warType", consts.WAR_TYPES),
    targetStructureRoute: varchar("targetStructureRoute", { length: 191 }),
    status: mysqlEnum("status", consts.ELDER_VOTE_STATUSES)
      .notNull()
      .default("PENDING"),
    // Stored generated column: 1 when PENDING, NULL otherwise.
    // NULL values are ignored by MySQL unique indexes, so only one PENDING motion
    // per (villageId, type, targetId) is enforced atomically at the DB level.
    activeFlag: int("activeFlag").generatedAlwaysAs(
      sql`CASE WHEN \`status\` = 'PENDING' THEN 1 ELSE NULL END`,
      { mode: "stored" },
    ),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    endsAt: datetime("endsAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (table) => ({
    typeIdx: index("VillageElderVote_type_idx").on(table.type),
    statusIdx: index("VillageElderVote_status_idx").on(table.status),
    endsAtIdx: index("VillageElderVote_endsAt_idx").on(table.endsAt),
    initiatedByUserIdIdx: index("VillageElderVote_initiatedByUserId_idx").on(
      table.initiatedByUserId,
    ),
    activePendingUnique: unique("VillageElderVote_active_pending_unique").on(
      table.villageId,
      table.type,
      table.targetId,
      table.activeFlag,
    ),
  }),
);
export type VillageElderVote = InferSelectModel<typeof villageElderVote>;

export const villageElderVoteEntry = mysqlTable(
  "VillageElderVoteEntry",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    voteId: varchar("voteId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    vote: mysqlEnum("vote", ["YES", "NO"]).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    userIdIdx: index("VillageElderVoteEntry_userId_idx").on(table.userId),
    uniqueVoter: unique("VillageElderVoteEntry_voteId_userId_unique").on(
      table.voteId,
      table.userId,
    ),
  }),
);
export type VillageElderVoteEntry = InferSelectModel<typeof villageElderVoteEntry>;

export const villageElderVoteRelations = relations(
  villageElderVote,
  ({ one, many }) => ({
    village: one(village, {
      fields: [villageElderVote.villageId],
      references: [village.id],
    }),
    initiatedBy: one(userData, {
      fields: [villageElderVote.initiatedByUserId],
      references: [userData.userId],
    }),
    entries: many(villageElderVoteEntry),
  }),
);

export const villageElderVoteEntryRelations = relations(
  villageElderVoteEntry,
  ({ one }) => ({
    vote: one(villageElderVote, {
      fields: [villageElderVoteEntry.voteId],
      references: [villageElderVote.id],
    }),
    user: one(userData, {
      fields: [villageElderVoteEntry.userId],
      references: [userData.userId],
    }),
  }),
);

export const warKill = mysqlTable(
  "WarKill",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    warId: varchar("warId", { length: 191 }).notNull(),
    killerId: varchar("killerId", { length: 191 }).notNull(),
    victimId: varchar("victimId", { length: 191 }).notNull(),
    killerVillageId: varchar("killerVillageId", { length: 191 }).notNull(),
    victimVillageId: varchar("victimVillageId", { length: 191 }).notNull(),
    sector: smallint("sector").default(1337).notNull(),
    shrineHpChange: smallint("shrineHpChange").default(1337).notNull(),
    townhallHpChange: smallint("townhallHpChange").default(1337).notNull(),
    killedAt: datetime("killedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      warIdIdx: index("WarKill_warId_idx").on(table.warId),
      killerIdIdx: index("WarKill_killerId_idx").on(table.killerId),
      victimIdIdx: index("WarKill_victimId_idx").on(table.victimId),
      killerVillageIdIdx: index("WarKill_killerVillageId_idx").on(
        table.killerVillageId,
      ),
      victimVillageIdIdx: index("WarKill_victimVillageId_idx").on(
        table.victimVillageId,
      ),
      killedAtIdx: index("WarKill_killedAt_idx").on(table.killedAt),
    };
  },
);

export const warKillRelations = relations(warKill, ({ one }) => ({
  war: one(war, {
    fields: [warKill.warId],
    references: [war.id],
  }),
  killer: one(userData, {
    fields: [warKill.killerId],
    references: [userData.userId],
  }),
  victim: one(userData, {
    fields: [warKill.victimId],
    references: [userData.userId],
  }),
  killerVillage: one(village, {
    fields: [warKill.killerVillageId],
    references: [village.id],
  }),
  victimVillage: one(village, {
    fields: [warKill.victimVillageId],
    references: [village.id],
  }),
}));

// Survey schema
export const survey = mysqlTable(
  "Survey",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description").notNull(),
    reputationReward: int("reputationReward", { unsigned: true }).default(0).notNull(),
    isActive: boolean("isActive").default(true).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({ isActiveIdx: index("Survey_isActive_idx").on(table.isActive) }),
);

// Account IDs enforce one response per player and are omitted from owner-facing results.
export const surveyResponse = mysqlTable(
  "SurveyResponse",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    surveyId: varchar("surveyId", { length: 191 }).notNull(),
    score: tinyint("score", { unsigned: true }).notNull(),
    description: text("description").notNull(),
  },
  (table) => ({
    userSurveyIdx: uniqueIndex("SurveyResponse_userId_surveyId_idx").on(
      table.userId,
      table.surveyId,
    ),
    surveyIdIdx: index("SurveyResponse_surveyId_idx").on(table.surveyId),
  }),
);

export const poll = mysqlTable(
  "Poll",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description").notNull(),
    allowCustomOptions: boolean("allowCustomOptions").default(false).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    endDate: datetime("endDate", { mode: "date", fsp: 3 }),
    createdByUserId: varchar("createdByUserId", { length: 191 }).notNull(),
    isActive: boolean("isActive").default(true).notNull(),
  },
  (table) => {
    return {
      createdByUserIdIdx: index("Poll_createdByUserId_idx").on(table.createdByUserId),
      isActiveIdx: index("Poll_isActive_idx").on(table.isActive),
      endDateIdx: index("Poll_endDate_idx").on(table.endDate),
    };
  },
);

export const pollRelations = relations(poll, ({ one, many }) => ({
  createdBy: one(userData, {
    fields: [poll.createdByUserId],
    references: [userData.userId],
  }),
  options: many(pollOption),
  votes: many(userPollVote),
}));

export type Poll = InferSelectModel<typeof poll>;

// Poll option schema
export const pollOption = mysqlTable(
  "PollOption",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    pollId: varchar("pollId", { length: 191 }).notNull(),
    text: varchar("text", { length: 255 }).notNull(),
    optionType: mysqlEnum("optionType", consts.PollOptionTypes)
      .default("text")
      .notNull(),
    targetUserId: varchar("targetUserId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    createdByUserId: varchar("createdByUserId", { length: 191 }).notNull(),
    isCustomOption: boolean("isCustomOption").default(false).notNull(),
  },
  (table) => {
    return {
      pollIdIdx: index("PollOption_pollId_idx").on(table.pollId),
      createdByUserIdIdx: index("PollOption_createdByUserId_idx").on(
        table.createdByUserId,
      ),
      targetUserIdIdx: index("PollOption_targetUserId_idx").on(table.targetUserId),
    };
  },
);

export const pollOptionRelations = relations(pollOption, ({ one, many }) => ({
  poll: one(poll, {
    fields: [pollOption.pollId],
    references: [poll.id],
  }),
  createdBy: one(userData, {
    fields: [pollOption.createdByUserId],
    references: [userData.userId],
  }),
  targetUser: one(userData, {
    fields: [pollOption.targetUserId],
    references: [userData.userId],
  }),
  votes: many(userPollVote),
}));

export type PollOption = InferSelectModel<typeof pollOption>;

// User poll vote schema
export const userPollVote = mysqlTable(
  "UserPollVote",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    pollId: varchar("pollId", { length: 191 }).notNull(),
    optionId: varchar("optionId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdPollIdIdx: uniqueIndex("UserPollVote_userId_pollId_idx").on(
        table.userId,
        table.pollId,
      ),
      pollIdIdx: index("UserPollVote_pollId_idx").on(table.pollId),
      optionIdIdx: index("UserPollVote_optionId_idx").on(table.optionId),
    };
  },
);

export type UserPollVote = InferSelectModel<typeof userPollVote>;

export const userPollVoteRelations = relations(userPollVote, ({ one }) => ({
  user: one(userData, {
    fields: [userPollVote.userId],
    references: [userData.userId],
  }),
  poll: one(poll, {
    fields: [userPollVote.pollId],
    references: [poll.id],
  }),
  option: one(pollOption, {
    fields: [userPollVote.optionId],
    references: [pollOption.id],
  }),
}));

// User upload schema
export const userUpload = mysqlTable(
  "UserUpload",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    imageUrl: varchar("imageUrl", { length: 255 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("UserUpload_userId_idx").on(table.userId),
    };
  },
);

export const userUploadRelations = relations(userUpload, ({ one }) => ({
  user: one(userData, {
    fields: [userUpload.userId],
    references: [userData.userId],
  }),
}));

export type UserUpload = InferSelectModel<typeof userUpload>;

export const bounty = mysqlTable(
  "Bounty",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    targetUserId: varchar("targetUserId", { length: 191 }).notNull(),
    creatorUserId: varchar("creatorUserId", { length: 191 }).notNull(),
    amountRyo: bigint("amountRyo", { mode: "number" }).notNull(),
    originalAmountRyo: bigint("originalAmountRyo", { mode: "number" }).notNull(),
    status: mysqlEnum("status", consts.BOUNTY_STATUSES).default("OPEN").notNull(),
    claimedByUserId: varchar("claimedByUserId", { length: 191 }), // Only one person can claim the prize
    collectedAt: datetime("collectedAt", { mode: "date", fsp: 3 }),
    claimedAt: datetime("claimedAt", { mode: "date", fsp: 3 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      targetIdx: index("Bounty_targetUserId_idx").on(table.targetUserId),
      creatorIdx: index("Bounty_creatorUserId_idx").on(table.creatorUserId),
      statusIdx: index("Bounty_status_idx").on(table.status),
    };
  },
);
export type Bounty = InferSelectModel<typeof bounty>;

export const bountyRelations = relations(bounty, ({ one, many }) => ({
  target: one(userData, {
    fields: [bounty.targetUserId],
    references: [userData.userId],
    relationName: "bounties",
  }),
  creator: one(userData, {
    fields: [bounty.creatorUserId],
    references: [userData.userId],
  }),
  claimedBy: one(userData, {
    fields: [bounty.claimedByUserId],
    references: [userData.userId],
  }),
  hunters: many(bountySignup),
}));

export const bountySignup = mysqlTable(
  "BountySignup",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    bountyId: varchar("bountyId", { length: 191 }).notNull(),
    hunterUserId: varchar("hunterUserId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      bountyHunterKey: uniqueIndex("BountySignup_bounty_hunter_key").on(
        table.bountyId,
        table.hunterUserId,
      ),
      hunterIdx: index("BountySignup_hunterUserId_idx").on(table.hunterUserId),
    };
  },
);
export type BountySignup = InferSelectModel<typeof bountySignup>;

export const bountySignupRelations = relations(bountySignup, ({ one }) => ({
  bounty: one(bounty, {
    fields: [bountySignup.bountyId],
    references: [bounty.id],
  }),
  hunter: one(userData, {
    fields: [bountySignup.hunterUserId],
    references: [userData.userId],
  }),
}));

export const bountyContribution = mysqlTable(
  "BountyContribution",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    bountyId: varchar("bountyId", { length: 191 }).notNull(),
    contributorUserId: varchar("contributorUserId", { length: 191 }).notNull(),
    amountRyo: bigint("amountRyo", { mode: "number" }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      bountyIdx: index("BountyContribution_bountyId_idx").on(table.bountyId),
      contributorIdx: index("BountyContribution_contributorUserId_idx").on(
        table.contributorUserId,
      ),
    };
  },
);
export type BountyContribution = InferSelectModel<typeof bountyContribution>;

export const bountyContributionRelations = relations(bountyContribution, ({ one }) => ({
  bounty: one(bounty, {
    fields: [bountyContribution.bountyId],
    references: [bounty.id],
  }),
  contributor: one(userData, {
    fields: [bountyContribution.contributorUserId],
    references: [userData.userId],
  }),
}));

export const supportTicket = mysqlTable(
  "SupportTicket",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description").notNull(),
    category: mysqlEnum("category", consts.SupportTicketCategories).notNull(),
    priority: mysqlEnum("priority", consts.SupportTicketPriorities)
      .default("MEDIUM")
      .notNull(),
    status: mysqlEnum("status", consts.SupportTicketStatuses).default("OPEN").notNull(),
    isPublic: boolean("isPublic").default(false).notNull(),
    tags: json("tags").$type<string[]>().notNull().default([]),
    conversationId: varchar("conversationId", { length: 191 }).notNull(),
    createdByUserId: varchar("createdByUserId", { length: 191 }).notNull(),
    assignedToUserId: varchar("assignedToUserId", { length: 191 }),
    githubIssueUrl: varchar("githubIssueUrl", { length: 500 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    closedAt: datetime("closedAt", { mode: "date", fsp: 3 }),
  },
  (table) => {
    return {
      createdByIdx: index("SupportTicket_createdByUserId_idx").on(
        table.createdByUserId,
      ),
      assignedToIdx: index("SupportTicket_assignedToUserId_idx").on(
        table.assignedToUserId,
      ),
      statusIdx: index("SupportTicket_status_idx").on(table.status),
      categoryIdx: index("SupportTicket_category_idx").on(table.category),
      priorityIdx: index("SupportTicket_priority_idx").on(table.priority),
      publicIdx: index("SupportTicket_isPublic_idx").on(table.isPublic),
      createdAtIdx: index("SupportTicket_createdAt_idx").on(table.createdAt),
      conversationIdIdx: index("SupportTicket_conversationId_idx").on(
        table.conversationId,
      ),
    };
  },
);
export type SupportTicket = InferSelectModel<typeof supportTicket>;

export const supportTicketActivity = mysqlTable(
  "SupportTicketActivity",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    ticketId: varchar("ticketId", { length: 191 }).notNull(),
    authorId: varchar("authorId", { length: 191 }).notNull(),
    action: mysqlEnum("action", consts.SupportTicketActivityActions).notNull(),
    oldValue: text("oldValue"),
    newValue: text("newValue"),
    metadata: json("metadata").$type<Record<string, any>>().notNull().default({}),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      ticketIdx: index("SupportTicketActivity_ticketId_idx").on(table.ticketId),
      authorIdx: index("SupportTicketActivity_authorId_idx").on(table.authorId),
      actionIdx: index("SupportTicketActivity_action_idx").on(table.action),
      createdAtIdx: index("SupportTicketActivity_createdAt_idx").on(table.createdAt),
    };
  },
);
export type SupportTicketActivity = InferSelectModel<typeof supportTicketActivity>;

export const cannedResponse = mysqlTable(
  "CannedResponse",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description").notNull(),
    createdByUserId: varchar("createdByUserId", { length: 191 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      createdByIdx: index("CannedResponse_createdByUserId_idx").on(
        table.createdByUserId,
      ),
      titleIdx: index("CannedResponse_title_idx").on(table.title),
    };
  },
);
export type CannedResponse = InferSelectModel<typeof cannedResponse>;

export const supportTicketRelations = relations(supportTicket, ({ one, many }) => ({
  createdBy: one(userData, {
    fields: [supportTicket.createdByUserId],
    references: [userData.userId],
  }),
  assignedTo: one(userData, {
    fields: [supportTicket.assignedToUserId],
    references: [userData.userId],
  }),
  conversation: one(conversation, {
    fields: [supportTicket.conversationId],
    references: [conversation.id],
  }),
  activities: many(supportTicketActivity),
}));

export const supportTicketActivityRelations = relations(
  supportTicketActivity,
  ({ one }) => ({
    ticket: one(supportTicket, {
      fields: [supportTicketActivity.ticketId],
      references: [supportTicket.id],
    }),
    author: one(userData, {
      fields: [supportTicketActivity.authorId],
      references: [userData.userId],
    }),
  }),
);

export const cannedResponseRelations = relations(cannedResponse, ({ one }) => ({
  createdBy: one(userData, {
    fields: [cannedResponse.createdByUserId],
    references: [userData.userId],
  }),
}));

// ---------------- Staff Applications ----------------
export const staffApplication = mysqlTable(
  "StaffApplication",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    applicantUserId: varchar("applicantUserId", { length: 191 }).notNull(),
    targetRole: mysqlEnum("targetRole", consts.UserRoles).notNull(),
    state: mysqlEnum("state", consts.StaffApplicationStates)
      .default("PENDING")
      .notNull(),
    conversationId: varchar("conversationId", { length: 191 }).notNull(),
    motivation: text("motivation"),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      applicantIdx: index("StaffApplication_applicantUserId_idx").on(
        table.applicantUserId,
      ),
      targetRoleIdx: index("StaffApplication_targetRole_idx").on(table.targetRole),
      stateIdx: index("StaffApplication_state_idx").on(table.state),
      createdAtIdx: index("StaffApplication_createdAt_idx").on(table.createdAt),
    };
  },
);
export type StaffApplication = InferSelectModel<typeof staffApplication>;

export const staffApplicationRelations = relations(
  staffApplication,
  ({ one, many }) => ({
    applicant: one(userData, {
      fields: [staffApplication.applicantUserId],
      references: [userData.userId],
    }),
    conversation: one(conversation, {
      fields: [staffApplication.conversationId],
      references: [conversation.id],
    }),
    approvals: many(staffApplicationApproval),
  }),
);

export const staffApplicationApproval = mysqlTable(
  "StaffApplicationApproval",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    applicationId: varchar("applicationId", { length: 191 }).notNull(),
    approverUserId: varchar("approverUserId", { length: 191 }).notNull(),
    group: mysqlEnum("group", consts.StaffApprovalGroups).notNull(),
    state: mysqlEnum("state", consts.StaffApplicationApprovalStates)
      .default("APPROVED")
      .notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      approverIdx: index("StaffApplicationApproval_approverUserId_idx").on(
        table.approverUserId,
      ),
      uniqueGroupPerApp: uniqueIndex(
        "StaffApplicationApproval_applicationId_group_key",
      ).on(table.applicationId, table.group),
      uniqueUserPerApp: uniqueIndex(
        "StaffApplicationApproval_applicationId_approverUserId_key",
      ).on(table.applicationId, table.approverUserId),
    };
  },
);
export type StaffApplicationApproval = InferSelectModel<
  typeof staffApplicationApproval
>;

export const staffApplicationApprovalRelations = relations(
  staffApplicationApproval,
  ({ one }) => ({
    application: one(staffApplication, {
      fields: [staffApplicationApproval.applicationId],
      references: [staffApplication.id],
    }),
    approver: one(userData, {
      fields: [staffApplicationApproval.approverUserId],
      references: [userData.userId],
    }),
  }),
);

/**
 * Internal analytics data
 */
export const referralSource = mysqlTable(
  "ReferralSource",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    source: varchar("source", { length: 191 }).notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("ReferralSource_userId_idx").on(table.userId),
      sourceIdx: index("ReferralSource_source_idx").on(table.source),
    };
  },
);

export const abEvent = mysqlTable(
  "AbEvent",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }),
    experiment: varchar("experiment", { length: 191 }).notNull(),
    variant: varchar("variant", { length: 191 }).notNull(),
    event: varchar("event", { length: 191 }).notNull(),
    source: varchar("source", { length: 191 }),
    ipHash: varchar("ipHash", { length: 64 }),
    userAgent: varchar("userAgent", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("AbEvent_userId_idx").on(table.userId),
      eventIdx: index("AbEvent_event_idx").on(table.event),
      sourceIdx: index("AbEvent_source_idx").on(table.source),
      experimentEventIpHashUnique: uniqueIndex(
        "AbEvent_experiment_event_ipHash_key",
      ).on(table.experiment, table.event, table.ipHash),
      createdAtIdx: index("AbEvent_createdAt_idx").on(table.createdAt),
    };
  },
);
export type AbEvent = InferSelectModel<typeof abEvent>;

// Google Ads click IDs from landing URLs. Character creation links a click to the new
// character, and the hourly conversion upload reports its sign-up and tutorial completion.
export const adClick = mysqlTable(
  "AdClick",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    clickId: varchar("clickId", { length: 191 }).notNull(),
    clickIdType: mysqlEnum("clickIdType", consts.AdClickIdTypes).notNull(),
    ipHash: varchar("ipHash", { length: 64 }).notNull(),
    userId: varchar("userId", { length: 191 }),
    adUserDataConsent: mysqlEnum("adUserDataConsent", consts.AdClickConsents).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    // When Google settled the conversion: processed it, or rejected it for good.
    registerReportedAt: datetime("registerReportedAt", { mode: "date", fsp: 3 }),
    tutorialReportedAt: datetime("tutorialReportedAt", { mode: "date", fsp: 3 }),
  },
  (table) => {
    return {
      clickIdUnique: uniqueIndex("AdClick_clickId_key").on(table.clickId),
      ipHashCreatedAtIdx: index("AdClick_ipHash_createdAt_idx").on(
        table.ipHash,
        table.createdAt,
      ),
      userIdIdx: index("AdClick_userId_idx").on(table.userId),
      createdAtIdx: index("AdClick_createdAt_idx").on(table.createdAt),
    };
  },
);
export type AdClick = InferSelectModel<typeof adClick>;

// Consent decisions survive withdrawal so an older in-flight grant cannot restore it.
export const metaConsent = mysqlTable(
  "MetaConsent",
  {
    id: varchar("id", { length: 36 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }),
    granted: boolean("granted").notNull(),
    revision: int("revision").notNull(),
    decidedAt: datetime("decidedAt", { mode: "date", fsp: 3 }).notNull(),
    withdrawnAt: datetime("withdrawnAt", { mode: "date", fsp: 3 }),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (table) => ({
    userIdx: index("MetaConsent_userId_idx").on(table.userId),
    expiryIdx: index("MetaConsent_expiresAt_idx").on(table.expiresAt),
  }),
);

// One opaque event ID per confirmed conversion, shared by browser and server delivery.
export const metaTracking = mysqlTable(
  "MetaTracking",
  {
    userId: varchar("userId", { length: 191 }).primaryKey().notNull(),
    consentId: varchar("consentId", { length: 36 }).notNull(),
    decidedAt: datetime("decidedAt", { mode: "date", fsp: 3 }).notNull(),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }).notNull(),
    fbc: varchar("fbc", { length: 512 }),
    fbp: varchar("fbp", { length: 128 }),
    userAgent: varchar("userAgent", { length: 1024 }).notNull(),
    registrationAt: datetime("registrationAt", { mode: "date", fsp: 3 }),
    registrationEventId: varchar("registrationEventId", { length: 36 }).notNull(),
    tutorialEventId: varchar("tutorialEventId", { length: 36 }).notNull(),
    registrationReportedAt: datetime("registrationReportedAt", {
      mode: "date",
      fsp: 3,
    }),
    tutorialReportedAt: datetime("tutorialReportedAt", { mode: "date", fsp: 3 }),
    tutorialUserAgent: varchar("tutorialUserAgent", { length: 1024 }),
  },
  (table) => ({
    consentIdx: index("MetaTracking_consentId_idx").on(table.consentId),
    expiryIdx: index("MetaTracking_expiresAt_idx").on(table.expiresAt),
  }),
);

// Conversions sent to the Data Manager API whose processing Google has not reported yet.
// The next upload run reads each request's status by `requestId`, where Google names
// failed events by their position in the request.
export const adConversionUpload = mysqlTable(
  "AdConversionUpload",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    requestId: varchar("requestId", { length: 191 }).notNull(),
    eventIndex: int("eventIndex").notNull(),
    adClickId: varchar("adClickId", { length: 191 }).notNull(),
    action: mysqlEnum("action", consts.AdConversionActions).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      requestIdIdx: index("AdConversionUpload_requestId_idx").on(table.requestId),
      adClickActionUnique: uniqueIndex("AdConversionUpload_adClickId_action_key").on(
        table.adClickId,
        table.action,
      ),
      createdAtIdx: index("AdConversionUpload_createdAt_idx").on(table.createdAt),
    };
  },
);

// Tracks unique anonymous visitors before account creation
export const visitorLog = mysqlTable(
  "VisitorLog",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    ipHash: varchar("ipHash", { length: 64 }).notNull(),
    ref: varchar("ref", { length: 191 }),
    utmSource: varchar("utmSource", { length: 191 }),
    userAgent: varchar("userAgent", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      ipHashUnique: uniqueIndex("VisitorLog_ipHash_key").on(table.ipHash),
      refIdx: index("VisitorLog_ref_idx").on(table.ref),
      utmSourceIdx: index("VisitorLog_utmSource_idx").on(table.utmSource),
      createdAtIdx: index("VisitorLog_createdAt_idx").on(table.createdAt),
      // Composite index for revenue analytics join (ipHash) + filter (utmSource)
      ipHashUtmSourceIdx: index("VisitorLog_ipHash_utmSource_idx").on(
        table.ipHash,
        table.utmSource,
      ),
    };
  },
);
export type VisitorLog = InferSelectModel<typeof visitorLog>;

// ============================================
// Tower Defense Tables
// ============================================

/** Permanent Guard Hall levels; `upgradeId` is a `TdDojoUpgrade` key from `libs/towerDefense/content`. */
export const userTowerDefenseUpgrade = mysqlTable(
  "UserTowerDefenseUpgrade",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    upgradeId: varchar("upgradeId", { length: 191 }).notNull(),
    level: int("level").default(1).notNull(),
    purchasedAt: datetime("purchasedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userUpgradeKey: uniqueIndex("UserTowerDefenseUpgrade_userId_upgradeId_key").on(
        table.userId,
        table.upgradeId,
      ),
    };
  },
);
export type UserTowerDefenseUpgrade = InferSelectModel<typeof userTowerDefenseUpgrade>;

export const userTowerDefenseUpgradeRelations = relations(
  userTowerDefenseUpgrade,
  ({ one }) => ({
    user: one(userData, {
      fields: [userTowerDefenseUpgrade.userId],
      references: [userData.userId],
    }),
  }),
);

/** Leaderboard entry per claimed run; cleared by the monthly reset. */
export const towerDefenseRun = mysqlTable(
  "TowerDefenseRun",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    seed: varchar("seed", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    endedAt: datetime("endedAt", { mode: "date", fsp: 3 }),
    startWave: int("startWave").default(1).notNull(),
    wave: int("wave").default(0).notNull(),
    /** Enemies defeated. */
    score: int("score").default(0).notNull(),
  },
  (table) => {
    return {
      userIdStartedAtIdx: index("TowerDefenseRun_userId_startedAt_id_idx").on(
        table.userId,
        table.startedAt,
        table.id,
      ),
      waveScoreIdx: index("TowerDefenseRun_wave_score_idx").on(table.wave, table.score),
    };
  },
);
export type TowerDefenseRun = InferSelectModel<typeof towerDefenseRun>;

export const towerDefenseRunRelations = relations(towerDefenseRun, ({ one }) => ({
  user: one(userData, {
    fields: [towerDefenseRun.userId],
    references: [userData.userId],
  }),
}));

/**
 * One row per claimed tower-defense run. The unique claim key (from the signed run nonce)
 * makes each run claimable once, and the rows outlive the monthly leaderboard reset that
 * clears TowerDefenseRun.
 */
export const towerDefenseClaimReceipt = mysqlTable(
  "TowerDefenseClaimReceipt",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    claimKey: varchar("claimKey", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    wave: int("wave").notNull(),
    score: int("score").notNull(),
    pointsEarned: int("pointsEarned").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      claimKeyKey: uniqueIndex("TowerDefenseClaimReceipt_claimKey_key").on(
        table.claimKey,
      ),
      userIdIdx: index("TowerDefenseClaimReceipt_userId_idx").on(table.userId),
    };
  },
);
export type TowerDefenseClaimReceipt = InferSelectModel<
  typeof towerDefenseClaimReceipt
>;

/**
 * A player's Chakra Storm progress: intel banked from verified scouting runs, Training
 * Hall levels bought with it, each region's best run, and the nonce of the latest signed
 * run, which is the only one that can be claimed.
 */
export const chakraStormProgress = mysqlTable("ChakraStormProgress", {
  userId: varchar("userId", { length: 191 }).primaryKey().notNull(),
  intel: int("intel").default(0).notNull(),
  /** `CsTrainingLevels` keyed by Training Hall upgrade. */
  training: json("training").$type<Partial<Record<string, number>>>().notNull(),
  /** `CsStageRecord` keyed by region. */
  stages: json("stages")
    .$type<
      Partial<
        Record<string, { seconds: number; kills: number; level: number; won: boolean }>
      >
    >()
    .notNull(),
  activeRun: varchar("activeRun", { length: 21 }),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
});
export type ChakraStormProgress = InferSelectModel<typeof chakraStormProgress>;

/**
 * One row per claimed Chakra Storm run. The unique claim key (from the signed run nonce)
 * makes each run claimable once and answers a claim retried after its response was lost.
 */
export const chakraStormClaimReceipt = mysqlTable(
  "ChakraStormClaimReceipt",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    claimKey: varchar("claimKey", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    stage: varchar("stage", { length: 32 }).notNull(),
    seconds: int("seconds").notNull(),
    kills: int("kills").notNull(),
    level: int("level").notNull(),
    won: boolean("won").notNull(),
    intelEarned: int("intelEarned").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      claimKeyKey: uniqueIndex("ChakraStormClaimReceipt_claimKey_key").on(
        table.claimKey,
      ),
      userIdIdx: index("ChakraStormClaimReceipt_userId_idx").on(table.userId),
      stageCreatedAtIdx: index("ChakraStormClaimReceipt_stage_createdAt_idx").on(
        table.stage,
        table.createdAt,
      ),
    };
  },
);
export type ChakraStormClaimReceipt = InferSelectModel<typeof chakraStormClaimReceipt>;

export const chakraStormClaimReceiptRelations = relations(
  chakraStormClaimReceipt,
  ({ one }) => ({
    user: one(userData, {
      fields: [chakraStormClaimReceipt.userId],
      references: [userData.userId],
    }),
  }),
);

/**
 * A player's Silent Blade progress: marks banked from verified contracts, Shadow Den
 * techniques bought with them, each contract's best run, the elusive targets taken, and
 * the nonce of the latest signed run, which is the only one that can be claimed.
 */
export const silentBladeProgress = mysqlTable("SilentBladeProgress", {
  userId: varchar("userId", { length: 191 }).primaryKey().notNull(),
  marks: int("marks").default(0).notNull(),
  /** `SbTrainingLevels` keyed by technique. */
  training: json("training").$type<Partial<Record<string, number>>>().notNull(),
  /** `SbRecord` keyed by contract key. */
  contracts: json("contracts")
    .$type<Partial<Record<string, { stars: string[]; seconds: number }>>>()
    .notNull(),
  elusiveTally: int("elusiveTally").default(0).notNull(),
  activeRun: varchar("activeRun", { length: 21 }),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
});
export type SilentBladeProgress = InferSelectModel<typeof silentBladeProgress>;

/**
 * One row per claimed Silent Blade contract. The unique claim key (from the signed run
 * nonce) makes each run claimable once and answers a claim retried after its response
 * was lost; cleared daily and elusive contracts rank on their leaderboards and score for
 * the village the player belonged to when they claimed.
 */
export const silentBladeClaimReceipt = mysqlTable(
  "SilentBladeClaimReceipt",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    claimKey: varchar("claimKey", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    /** The claimant's village at the time, which the run scores for. */
    villageId: varchar("villageId", { length: 191 }),
    /** The contract's key: `horizon-0`, `heat-mei-5`, `daily-2026-11-29`, `elusive-…`. */
    contract: varchar("contract", { length: 32 }).notNull(),
    won: boolean("won").notNull(),
    stars: tinyint("stars").notNull(),
    /** Run length in ticks, so equal seconds still rank. */
    ticks: int("ticks").notNull(),
    takedowns: int("takedowns").notNull(),
    alarms: int("alarms").notNull(),
    marksEarned: int("marksEarned").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      claimKeyKey: uniqueIndex("SilentBladeClaimReceipt_claimKey_key").on(
        table.claimKey,
      ),
      userIdIdx: index("SilentBladeClaimReceipt_userId_idx").on(
        table.userId,
        table.contract,
      ),
      contractIdx: index("SilentBladeClaimReceipt_contract_idx").on(
        table.contract,
        table.won,
      ),
    };
  },
);
export type SilentBladeClaimReceipt = InferSelectModel<typeof silentBladeClaimReceipt>;

export const silentBladeClaimReceiptRelations = relations(
  silentBladeClaimReceipt,
  ({ one }) => ({
    user: one(userData, {
      fields: [silentBladeClaimReceipt.userId],
      references: [userData.userId],
    }),
  }),
);

/**
 * One row per settled week of Silent Blade village standings: the villages that tied for
 * the most points and how many of their members were paid. Inserting the row claims the
 * week's payout, so a week pays at most once.
 */
export const silentBladeVillageWeek = mysqlTable("SilentBladeVillageWeek", {
  /** The week's Monday in UTC, `YYYY-MM-DD`. */
  week: varchar("week", { length: 10 }).primaryKey().notNull(),
  winners: json("winners")
    .$type<{ villageId: string; name: string; points: number }[]>()
    .notNull(),
  members: int("members").notNull(),
  createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
});
export type SilentBladeVillageWeek = InferSelectModel<typeof silentBladeVillageWeek>;

/** A saved Kessen deck: a leader card plus deck cards with copy counts, all Item ids. */
export const kessenDeck = mysqlTable(
  "KessenDeck",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    name: varchar("name", { length: 64 }).notNull(),
    leaderItemId: varchar("leaderItemId", { length: 191 }).notNull(),
    cards: json("cards").$type<KessenDeckCard[]>().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userIdIdx: index("KessenDeck_userId_idx").on(table.userId),
    };
  },
);
export type KessenDeck = InferSelectModel<typeof kessenDeck>;
export type KessenDeckCard = { itemId: string; count: number };

export const kessenDeckRelations = relations(kessenDeck, ({ one }) => ({
  user: one(userData, {
    fields: [kessenDeck.userId],
    references: [userData.userId],
  }),
}));

/**
 * One Kessen match. `userId` sits in seat 0; seat 1 is the Circuit NPC `npcKey` (kind NPC)
 * or the player `opponentId` (FRIENDLY and RANKED duels, which have no NPC or tier).
 * `state` is the engine's serialised match; every write moves `version` on, and turns
 * and settlements are a compare-and-set on it. A duel's `turnDeadline` is when the
 * acting seat's clock runs out; `rated` is the ranked rating claim.
 */
export const kessenMatch = mysqlTable(
  "KessenMatch",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    kind: mysqlEnum("kind", consts.KessenMatchKinds).default("NPC").notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    opponentId: varchar("opponentId", { length: 191 }),
    npcKey: varchar("npcKey", { length: 64 }),
    tier: mysqlEnum("tier", consts.KessenTiers),
    deckId: varchar("deckId", { length: 191 }),
    status: mysqlEnum("status", consts.KessenMatchStatuses).default("ACTIVE").notNull(),
    version: int("version").default(1).notNull(),
    engineVersion: int("engineVersion").notNull(),
    seed: varchar("seed", { length: 191 }).notNull(),
    state: json("state").$type<Record<string, unknown>>().notNull(),
    rewarded: boolean("rewarded").default(false).notNull(),
    rated: boolean("rated").default(false).notNull(),
    turnDeadline: datetime("turnDeadline", { mode: "date", fsp: 3 }),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    finishedAt: datetime("finishedAt", { mode: "date", fsp: 3 }),
  },
  (table) => {
    return {
      userStatusIdx: index("KessenMatch_userId_status_idx").on(
        table.userId,
        table.status,
      ),
      opponentStatusIdx: index("KessenMatch_opponentId_status_idx").on(
        table.opponentId,
        table.status,
      ),
      // First-win matches per NPC record; with a null `npcKey`, the player's duels.
      userNpcFinishedIdx: index("KessenMatch_userId_npcKey_finishedAt_idx").on(
        table.userId,
        table.npcKey,
        table.finishedAt,
      ),
      statusUpdatedAtIdx: index("KessenMatch_status_updatedAt_idx").on(
        table.status,
        table.updatedAt,
      ),
      statusDeadlineIdx: index("KessenMatch_status_turnDeadline_idx").on(
        table.status,
        table.turnDeadline,
      ),
    };
  },
);
export type KessenMatch = InferSelectModel<typeof kessenMatch>;

export const kessenMatchRelations = relations(kessenMatch, ({ one }) => ({
  user: one(userData, {
    fields: [kessenMatch.userId],
    references: [userData.userId],
  }),
}));

/**
 * Per-player Kessen progress: pack pity counters, the one-time starter grant, Academy
 * lessons and the day/week counters behind the reward caps. Day and week keys are UTC
 * dates (`YYYY-MM-DD`, weeks keyed by their Monday) that guard the counter increments.
 */
export const kessenProgress = mysqlTable("KessenProgress", {
  userId: varchar("userId", { length: 191 }).primaryKey().notNull(),
  packsSinceEpic: int("packsSinceEpic").default(0).notNull(),
  packsSinceLegendary: int("packsSinceLegendary").default(0).notNull(),
  firstBundleOpened: boolean("firstBundleOpened").default(false).notNull(),
  starterFaction: varchar("starterFaction", { length: 32 }).$type<KessenFaction>(),
  starterGranted: boolean("starterGranted").default(false).notNull(),
  /**
   * Completed Academy lessons: lesson key to the match that completed it first, which
   * claimed the lesson's reward. The first lesson unlocks the starter, Circuit and duels.
   */
  academy: json("academy").$type<Record<string, string>>().notNull(),
  /** The match whose lesson completed the whole Academy and claimed its pack. */
  academyGraduatedMatchId: varchar("academyGraduatedMatchId", { length: 191 }),
  seenKeywords: json("seenKeywords").$type<string[]>().notNull(),
  dayKey: varchar("dayKey", { length: 10 }).default("").notNull(),
  rewardedToday: int("rewardedToday").default(0).notNull(),
  dropsToday: int("dropsToday").default(0).notNull(),
  npcWinsToday: json("npcWinsToday").$type<Record<string, number>>().notNull(),
  weekKey: varchar("weekKey", { length: 10 }).default("").notNull(),
  weeklyWins: int("weeklyWins").default(0).notNull(),
  /** The match whose reward claimed the counters last, so its settlement can resume. */
  rewardedMatchId: varchar("rewardedMatchId", { length: 191 }),
  autoSellSurplus: boolean("autoSellSurplus").default(false).notNull(),
  /** Ranked ladder: Elo rating and the record of rated matches. */
  rating: int("rating").default(consts.KESSEN_RANKED_START_RATING).notNull(),
  rankedPlayed: int("rankedPlayed").default(0).notNull(),
  rankedWins: int("rankedWins").default(0).notNull(),
  rankedLosses: int("rankedLosses").default(0).notNull(),
  rankedDraws: int("rankedDraws").default(0).notNull(),
  /** Rewarded ranked wins today and this week, keyed like the NPC counters. */
  rankedRewardDay: varchar("rankedRewardDay", { length: 10 }).default("").notNull(),
  rankedRewardsToday: int("rankedRewardsToday").default(0).notNull(),
  rankedWeekKey: varchar("rankedWeekKey", { length: 10 }).default("").notNull(),
  rankedWeeklyWins: int("rankedWeeklyWins").default(0).notNull(),
  /** The ranked match whose reward claimed the counters last, so its settlement can resume. */
  rankedRewardMatchId: varchar("rankedRewardMatchId", { length: 191 }),
  createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
});
export type KessenProgress = InferSelectModel<typeof kessenProgress>;

/**
 * Players waiting for a ranked Kessen duel, with the rating and deck they queued with.
 * `seenAt` is the last poll; matchmaking claims two rows by writing the new match's id
 * into both `matchId`s in one guarded statement.
 */
export const kessenRankedQueue = mysqlTable(
  "KessenRankedQueue",
  {
    userId: varchar("userId", { length: 191 }).primaryKey().notNull(),
    rating: int("rating").notNull(),
    deck: json("deck").$type<Record<string, unknown>>().notNull(),
    queuedAt: datetime("queuedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    seenAt: datetime("seenAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    matchId: varchar("matchId", { length: 191 }),
    matchedAt: datetime("matchedAt", { mode: "date", fsp: 3 }),
  },
  (table) => {
    return {
      matchIdIdx: index("KessenRankedQueue_matchId_idx").on(table.matchId),
    };
  },
);
export type KessenRankedQueue = InferSelectModel<typeof kessenRankedQueue>;

export const kessenProgressRelations = relations(kessenProgress, ({ one }) => ({
  user: one(userData, {
    fields: [kessenProgress.userId],
    references: [userData.userId],
  }),
}));

/** Lifetime Kessen record of one player against one NPC (keyed by the NPC's code key). */
export const kessenNpcProgress = mysqlTable(
  "KessenNpcProgress",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    npcKey: varchar("npcKey", { length: 64 }).notNull(),
    wins: int("wins").default(0).notNull(),
    firstWinAt: datetime("firstWinAt", { mode: "date", fsp: 3 }),
    ascendedFirstWinAt: datetime("ascendedFirstWinAt", { mode: "date", fsp: 3 }),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      pk: primaryKey({ columns: [table.userId, table.npcKey] }),
    };
  },
);
export type KessenNpcProgress = InferSelectModel<typeof kessenNpcProgress>;

export const kessenNpcProgressRelations = relations(kessenNpcProgress, ({ one }) => ({
  user: one(userData, {
    fields: [kessenNpcProgress.userId],
    references: [userData.userId],
  }),
}));

// Activity Streak System Tables
export const activityStreakConfig = mysqlTable("ActivityStreakConfig", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  name: varchar("name", { length: 191 }).notNull(),
  description: text("description"),
  image: varchar("image", { length: 500 }),
  totalDays: int("totalDays").default(14).notNull(),
  streakType: mysqlEnum("streakType", consts.ActivityStreakTypes)
    .default("RECURRING")
    .notNull(),
  isActive: boolean("isActive").default(true).notNull(),
  ryoCost: int("ryoCost").default(0).notNull(),
  repsCost: int("repsCost").default(0).notNull(),
  seichiSilverCost: int("seichiSilverCost").default(0).notNull(),
  startDate: datetime("startDate", { mode: "date", fsp: 3 }),
  endDate: datetime("endDate", { mode: "date", fsp: 3 }),
  createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
  createdByUserId: varchar("createdByUserId", { length: 191 }),
});
export type ActivityStreakConfig = InferSelectModel<typeof activityStreakConfig>;

export const activityStreakReward = mysqlTable(
  "ActivityStreakReward",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    configId: varchar("configId", { length: 191 }).notNull(),
    dayNumber: int("dayNumber").notNull(),
    rewards: json("rewards").$type<ObjectiveRewardType>().notNull(),
    image: varchar("image", { length: 500 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      dayNumberIdx: index("ActivityStreakReward_dayNumber_idx").on(table.dayNumber),
      configDayKey: uniqueIndex("ActivityStreakReward_configId_dayNumber_key").on(
        table.configId,
        table.dayNumber,
      ),
    };
  },
);
export type ActivityStreakReward = InferSelectModel<typeof activityStreakReward>;

export const userStreakProgress = mysqlTable(
  "UserStreakProgress",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    configId: varchar("configId", { length: 191 }).notNull(),
    currentDay: int("currentDay").default(0).notNull(),
    lastClaimDate: datetime("lastClaimDate", { mode: "date", fsp: 3 }),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      configIdIdx: index("UserStreakProgress_configId_idx").on(table.configId),
      userConfigKey: uniqueIndex("UserStreakProgress_userId_configId_key").on(
        table.userId,
        table.configId,
      ),
    };
  },
);
export type UserStreakProgress = InferSelectModel<typeof userStreakProgress>;

// Relations for activity streak tables
export const activityStreakConfigRelations = relations(
  activityStreakConfig,
  ({ many, one }) => ({
    rewards: many(activityStreakReward),
    progress: many(userStreakProgress),
    createdBy: one(userData, {
      fields: [activityStreakConfig.createdByUserId],
      references: [userData.userId],
    }),
  }),
);

export const activityStreakRewardRelations = relations(
  activityStreakReward,
  ({ one }) => ({
    config: one(activityStreakConfig, {
      fields: [activityStreakReward.configId],
      references: [activityStreakConfig.id],
    }),
  }),
);

export const userStreakProgressRelations = relations(userStreakProgress, ({ one }) => ({
  user: one(userData, {
    fields: [userStreakProgress.userId],
    references: [userData.userId],
  }),
  config: one(activityStreakConfig, {
    fields: [userStreakProgress.configId],
    references: [activityStreakConfig.id],
  }),
}));

export const farmPlot = mysqlTable(
  "FarmPlot",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    slotIndex: smallint("slotIndex", { unsigned: true }).notNull(),
    seedItemId: varchar("seedItemId", { length: 191 }),
    plantedAt: datetime("plantedAt", { mode: "date", fsp: 3 }),
    finishAt: datetime("finishAt", { mode: "date", fsp: 3 }),
    lastWateredAt: datetime("lastWateredAt", { mode: "date", fsp: 3 }),
    fertilizerApplied: boolean("fertilizerApplied").default(false).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userSlotKey: uniqueIndex("FarmPlot_userId_slotIndex_key").on(
        table.userId,
        table.slotIndex,
      ),
    };
  },
);
export type FarmPlot = InferSelectModel<typeof farmPlot>;

export const farmPlotRelations = relations(farmPlot, ({ one }) => ({
  user: one(userData, {
    fields: [farmPlot.userId],
    references: [userData.userId],
  }),
  seedItem: one(item, {
    fields: [farmPlot.seedItemId],
    references: [item.id],
  }),
}));

export const farmCollectionLog = mysqlTable(
  "FarmCollectionLog",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    itemId: varchar("itemId", { length: 191 }).notNull(),
    firstHarvestedAt: datetime("firstHarvestedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    itemIdIdx: index("FarmCollectionLog_itemId_idx").on(table.itemId),
    userItemKey: uniqueIndex("FarmCollectionLog_userId_itemId_key").on(
      table.userId,
      table.itemId,
    ),
  }),
);
export type FarmCollectionLog = InferSelectModel<typeof farmCollectionLog>;

export const farmCollectionLogRelations = relations(farmCollectionLog, ({ one }) => ({
  user: one(userData, {
    fields: [farmCollectionLog.userId],
    references: [userData.userId],
  }),
  item: one(item, {
    fields: [farmCollectionLog.itemId],
    references: [item.id],
  }),
}));

export const farmExtraction = mysqlTable(
  "FarmExtraction",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    extractorSlot: smallint("extractorSlot", { unsigned: true }).notNull(),
    cropItemId: varchar("cropItemId", { length: 191 }).notNull(),
    seedItemId: varchar("seedItemId", { length: 191 }).notNull(),
    cropQuantity: int("cropQuantity").notNull(),
    seedQuantity: int("seedQuantity").notNull(),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 }).notNull(),
    finishAt: datetime("finishAt", { mode: "date", fsp: 3 }).notNull(),
    /** Set while a request is paying this extraction out; see settleFarmExtractions. */
    claimedAt: datetime("claimedAt", { mode: "date", fsp: 3 }),
    /** Set once the seeds are in the inventory. A settled row is only ever cleaned up. */
    settledAt: datetime("settledAt", { mode: "date", fsp: 3 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    userIdIdx: index("FarmExtraction_userId_idx").on(table.userId),
    userExtractorKey: uniqueIndex("FarmExtraction_userId_extractorSlot_key").on(
      table.userId,
      table.extractorSlot,
    ),
    userFinishIdx: index("FarmExtraction_userId_finishAt_idx").on(
      table.userId,
      table.finishAt,
    ),
  }),
);
export type FarmExtraction = InferSelectModel<typeof farmExtraction>;

export const farmExtractionRelations = relations(farmExtraction, ({ one }) => ({
  user: one(userData, {
    fields: [farmExtraction.userId],
    references: [userData.userId],
  }),
  cropItem: one(item, {
    fields: [farmExtraction.cropItemId],
    references: [item.id],
    relationName: "farmExtractionCropItem",
  }),
  seedItem: one(item, {
    fields: [farmExtraction.seedItemId],
    references: [item.id],
    relationName: "farmExtractionSeedItem",
  }),
}));

// Native push notifications ---------------------------------------------------

export const userDevice = mysqlTable(
  "UserDevice",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    // APNs tokens are 64 hex chars; FCM registration tokens run to ~200 and are
    // documented as variable length, so this is sized well above both.
    token: varchar("token", { length: 512 }).notNull(),
    platform: mysqlEnum("platform", consts.PUSH_PLATFORMS).notNull(),
    appVersion: varchar("appVersion", { length: 32 }),
    locale: varchar("locale", { length: 16 }),
    /**
     * Bearer credential for `/api/widget/status`. Home screen widgets run outside the
     * WebView and cannot see the Clerk session, so they need something of their own; it
     * is scoped to one device and grants nothing but that device's own status.
     */
    widgetToken: varchar("widgetToken", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    lastSeenAt: datetime("lastSeenAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      // A device that signs into a second account must move, not duplicate: the
      // token is the identity, so re-registering it rebinds the row.
      tokenKey: uniqueIndex("UserDevice_token_key").on(table.token),
      widgetTokenKey: uniqueIndex("UserDevice_widgetToken_key").on(table.widgetToken),
      // Composite, userId first: every read here is scoped to one player and then either
      // ranges on lastSeenAt or orders by it. A bare lastSeenAt index serves none of them,
      // because the equality column has to lead.
      userIdLastSeenAtIdx: index("UserDevice_userId_lastSeenAt_idx").on(
        table.userId,
        table.lastSeenAt,
      ),
    };
  },
);
export type UserDevice = InferSelectModel<typeof userDevice>;

export const userDeviceRelations = relations(userDevice, ({ one }) => ({
  user: one(userData, {
    fields: [userDevice.userId],
    references: [userData.userId],
  }),
}));

/**
 * Only opt-outs are stored. A missing row means the category is enabled, so adding a
 * category to `PUSH_CATEGORIES` needs no migration and no backfill.
 */
export const userPushPreference = mysqlTable(
  "UserPushPreference",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    category: mysqlEnum("category", consts.PUSH_CATEGORIES).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userCategoryKey: uniqueIndex("UserPushPreference_userId_category_key").on(
        table.userId,
        table.category,
      ),
    };
  },
);
export type UserPushPreference = InferSelectModel<typeof userPushPreference>;

export const userPushPreferenceRelations = relations(userPushPreference, ({ one }) => ({
  user: one(userData, {
    fields: [userPushPreference.userId],
    references: [userData.userId],
  }),
}));

/**
 * Live Activities the device has started and the server can push updates to.
 *
 * One row per activity. A player can have the same kind active on multiple devices, and
 * each ActivityKit instance has its own APNs token.
 */
export const userLiveActivity = mysqlTable(
  "UserLiveActivity",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    /** ActivityKit's identifier, so the device and the server agree which one this is. */
    activityId: varchar("activityId", { length: 191 }).notNull(),
    kind: mysqlEnum("kind", consts.LIVE_ACTIVITY_KINDS).notNull(),
    /** APNs token for this specific activity. Distinct from the device's push token. */
    pushToken: varchar("pushToken", { length: 512 }).notNull(),
    endsAt: datetime("endsAt", { mode: "date", fsp: 3 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      userActivityKey: uniqueIndex("UserLiveActivity_userId_activityId_key").on(
        table.userId,
        table.activityId,
      ),
      userKindIdx: index("UserLiveActivity_userId_kind_idx").on(
        table.userId,
        table.kind,
      ),
      endsAtIdx: index("UserLiveActivity_endsAt_idx").on(table.endsAt),
    };
  },
);
export type UserLiveActivity = InferSelectModel<typeof userLiveActivity>;

export const userLiveActivityRelations = relations(userLiveActivity, ({ one }) => ({
  user: one(userData, {
    fields: [userLiveActivity.userId],
    references: [userData.userId],
  }),
}));

/**
 * In-app purchases from the App Store and Play Billing.
 *
 * The unique index on `transactionId` is the idempotency guard. `grantedAt` is claimed in
 * the same multi-table UPDATE that changes the user's balance/status, which gives the grant
 * one atomic commit without relying on transactions PlanetScale cannot provide.
 */
export const storePurchase = mysqlTable(
  "StorePurchase",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    /** Application user id RevenueCat attached to the original purchase event. */
    originalUserId: varchar("originalUserId", { length: 191 }).notNull(),
    transactionId: varchar("transactionId", { length: 191 }).notNull(),
    productId: varchar("productId", { length: 191 }).notNull(),
    store: mysqlEnum("store", consts.STORE_PLATFORMS).notNull(),
    reputationPoints: int("reputationPoints").default(0).notNull(),
    federalStatus: mysqlEnum("federalStatus", consts.FederalStatuses),
    /** Sandbox receipts are recorded for debugging but never move a balance. */
    isSandbox: boolean("isSandbox").default(false).notNull(),
    /**
     * When this receipt was accepted as real value for its current owner, or null while it
     * must not be counted.
     *
     * Not the same question as `isSandbox`, which records the environment truthfully. A
     * sandbox receipt normally counts for nothing, but App Review and TestFlight can only
     * transact in the sandbox, so an allowlisted account's sandbox purchase does count.
     * Ownership reconciliation refreshes this marker after every transfer. Federal-floor
     * readers also check the current allowlist so a stale marker can never grant value.
     */
    acceptedAt: datetime("acceptedAt", { mode: "date", fsp: 3 }),
    /** Set atomically with the balance/status write; null receipts are safe to retry. */
    grantedAt: datetime("grantedAt", { mode: "date", fsp: 3 }),
    /** Store transaction/billing-period time, independent of webhook delivery order. */
    purchasedAt: datetime("purchasedAt", { mode: "date", fsp: 3 }).notNull(),
    /** End of the paid entitlement period, including extensions granted by the store. */
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }),
    /**
     * When the store told us the subscription this receipt paid for had ended.
     *
     * A receipt outlives the thing it bought, so on its own it cannot say whether the
     * player is still a subscriber. Everything that asks "does a store subscription still
     * vouch for this tier" — the reconciliation in /api/cleaner and the floor the PayPal
     * writers apply — reads this to tell a live subscription from a spent one.
     */
    revokedAt: datetime("revokedAt", { mode: "date", fsp: 3 }),
    rawData: json("rawData").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      transactionKey: uniqueIndex("StorePurchase_transactionId_key").on(
        table.transactionId,
      ),
      // Every reader loads one player's receipts, windowed on createdAt or newest-first.
      userIdCreatedAtIdx: index("StorePurchase_userId_createdAt_idx").on(
        table.userId,
        table.createdAt,
      ),
      userIdPurchasedAtIdx: index("StorePurchase_userId_purchasedAt_idx").on(
        table.userId,
        table.purchasedAt,
      ),
      originalUserIdStoreIdx: index("StorePurchase_originalUserId_store_idx").on(
        table.originalUserId,
        table.store,
      ),
    };
  },
);
export type StorePurchase = InferSelectModel<typeof storePurchase>;

export const storePurchaseRelations = relations(storePurchase, ({ one }) => ({
  user: one(userData, {
    fields: [storePurchase.userId],
    references: [userData.userId],
  }),
}));

/**
 * Latest subscription period known to have ended for each player's store account.
 *
 * Unlike a receipt's `revokedAt`, this survives an EXPIRATION that arrives before the
 * corresponding purchase webhook. A delayed older grant is compared with this watermark
 * before it is allowed to change federal status.
 */
export const storeEntitlementState = mysqlTable(
  "StoreEntitlementState",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    store: mysqlEnum("store", consts.STORE_PLATFORMS).notNull(),
    /** RevenueCat environment; production and sandbox billing histories are independent. */
    isSandbox: boolean("isSandbox").default(false).notNull(),
    revokedThrough: datetime("revokedThrough", { mode: "date", fsp: 3 }).notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    userStoreKey: uniqueIndex("StoreEntitlementState_userId_store_isSandbox_key").on(
      table.userId,
      table.store,
      table.isSandbox,
    ),
  }),
);
export type StoreEntitlementState = InferSelectModel<typeof storeEntitlementState>;

/**
 * Individual expiry facts retained separately from the aggregate watermark.
 * Transaction-scoped expiries must not spill across a transfer onto a different billing
 * period, while a transaction-less expiry delivered before its receipt must still block
 * that delayed receipt once ownership history arrives.
 */
export const storeEntitlementRevocation = mysqlTable(
  "StoreEntitlementRevocation",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    eventId: varchar("eventId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    store: mysqlEnum("store", consts.STORE_PLATFORMS).notNull(),
    /** RevenueCat environment; never apply this fact to the other environment. */
    isSandbox: boolean("isSandbox").default(false).notNull(),
    productId: varchar("productId", { length: 191 }),
    transactionId: varchar("transactionId", { length: 191 }),
    revokedThrough: datetime("revokedThrough", { mode: "date", fsp: 3 }).notNull(),
    occurredAt: datetime("occurredAt", { mode: "date", fsp: 3 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    eventUserStoreKey: uniqueIndex(
      "StoreEntitlementRevocation_eventId_userId_store_isSandbox_key",
    ).on(table.eventId, table.userId, table.store, table.isSandbox),
    ownerStoreCutoffIdx: index("StoreEntitlementRevocation_owner_env_cutoff_idx").on(
      table.userId,
      table.store,
      table.isSandbox,
      table.revokedThrough,
    ),
  }),
);
export type StoreEntitlementRevocation = InferSelectModel<
  typeof storeEntitlementRevocation
>;

/** Durable canonicalization for staff-driven application user-id renames. */
export const storeUserIdAlias = mysqlTable("StoreUserIdAlias", {
  oldUserId: varchar("oldUserId", { length: 191 }).primaryKey().notNull(),
  newUserId: varchar("newUserId", { length: 191 }).notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
});
export type StoreUserIdAlias = InferSelectModel<typeof storeUserIdAlias>;

/**
 * Durable ownership redirects emitted by RevenueCat TRANSFER events.
 *
 * RevenueCat may deliver a transfer before the purchase it moves, and TRANSFER payloads
 * do not always identify a store. Keeping every chronological ownership epoch lets a
 * delayed receipt follow the owner at that receipt's point in history instead of whichever
 * transfer happened to arrive last.
 */
export const storePurchaseTransfer = mysqlTable(
  "StorePurchaseTransfer",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    /** Stable RevenueCat delivery id; retries retain the first stored cutoff. */
    eventId: varchar("eventId", { length: 191 }).notNull(),
    sourceUserId: varchar("sourceUserId", { length: 191 }).notNull(),
    destinationUserId: varchar("destinationUserId", { length: 191 }).notNull(),
    store: mysqlEnum("store", consts.STORE_PLATFORMS).notNull(),
    /** RevenueCat environment; sandbox restores must never redirect production receipts. */
    isSandbox: boolean("isSandbox").default(false).notNull(),
    transferredAt: datetime("transferredAt", { mode: "date", fsp: 3 }).notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    eventSourceStoreKey: uniqueIndex(
      "StorePurchaseTransfer_eventId_sourceUserId_store_isSandbox_key",
    ).on(table.eventId, table.sourceUserId, table.store, table.isSandbox),
    sourceStoreTimeIdx: index("StorePurchaseTransfer_source_env_time_idx").on(
      table.sourceUserId,
      table.store,
      table.isSandbox,
      table.transferredAt,
    ),
    destinationIdx: index(
      "StorePurchaseTransfer_destinationUserId_store_isSandbox_idx",
    ).on(table.destinationUserId, table.store, table.isSandbox),
  }),
);
export type StorePurchaseTransfer = InferSelectModel<typeof storePurchaseTransfer>;

export const guideArticle = mysqlTable(
  "GuideArticle",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    slug: varchar("slug", { length: 191 }).notNull(),
    title: varchar("title", { length: 191 }).notNull(),
    subtitle: varchar("subtitle", { length: 255 }),
    excerpt: text("excerpt"),
    seoTitle: varchar("seoTitle", { length: 80 }),
    seoDescription: varchar("seoDescription", { length: 180 }),
    category: mysqlEnum("category", consts.GuideCategories).notNull(),
    content: mediumtext("content").notNull(),
    image: varchar("image", { length: 512 }),
    faq: json("faq").$type<GuideFaqItem[]>(),
    sortOrder: int("sortOrder").default(0).notNull(),
    published: boolean("published").default(false).notNull(),
    relatedBloodlineId: varchar("relatedBloodlineId", { length: 191 }),
    relatedItemId: varchar("relatedItemId", { length: 191 }),
    relatedJutsuId: varchar("relatedJutsuId", { length: 191 }),
    sourceUrl: varchar("sourceUrl", { length: 512 }),
    reviewNotes: text("reviewNotes"),
    updatedByUserId: varchar("updatedByUserId", { length: 191 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => {
    return {
      slugKey: uniqueIndex("GuideArticle_slug_key").on(table.slug),
      categoryPublishedIdx: index("GuideArticle_category_published_idx").on(
        table.category,
        table.published,
      ),
      publishedIdx: index("GuideArticle_published_idx").on(table.published),
    };
  },
);
export type GuideArticle = InferSelectModel<typeof guideArticle>;
export type GuideArticleInsert = InferInsertModel<typeof guideArticle>;

export const guideArticleRelations = relations(guideArticle, ({ one }) => ({
  updatedBy: one(userData, {
    fields: [guideArticle.updatedByUserId],
    references: [userData.userId],
  }),
  relatedBloodline: one(bloodline, {
    fields: [guideArticle.relatedBloodlineId],
    references: [bloodline.id],
  }),
  relatedItem: one(item, {
    fields: [guideArticle.relatedItemId],
    references: [item.id],
  }),
  relatedJutsu: one(jutsu, {
    fields: [guideArticle.relatedJutsuId],
    references: [jutsu.id],
  }),
}));

// Meta requests remove Facebook data independently of game-account deletion.
// The encrypted app-scoped ID is discarded as soon as the worker finishes.
export const metaDeletion = mysqlTable(
  "MetaDeletion",
  {
    code: varchar("code", { length: 64 }).primaryKey().notNull(),
    encryptedId: varchar("encryptedId", { length: 191 }),
    issuedAt: datetime("issuedAt", { mode: "date", fsp: 3 }).notNull(),
    nextAttemptAt: datetime("nextAttemptAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    leaseId: varchar("leaseId", { length: 32 }),
    attempts: int("attempts").default(0).notNull(),
    completedAt: datetime("completedAt", { mode: "date", fsp: 3 }),
  },
  (table) => ({
    pendingIdx: index("MetaDeletion_pending_idx").on(
      table.completedAt,
      table.nextAttemptAt,
    ),
  }),
);

// A durable deletion request survives removal of both the character and Clerk identity.
// Never store email addresses, verification codes or credentials in this queue.
export const accountDeletion = mysqlTable(
  "AccountDeletion",
  {
    appleRevokedSubject: varchar("appleRevokedSubject", { length: 191 }),
    userId: varchar("userId", { length: 191 }).primaryKey().notNull(),
    phase: mysqlEnum("phase", ["QUEUED", "IDENTITY_DELETED", "COMPLETE"])
      .default("QUEUED")
      .notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    nextAttemptAt: datetime("nextAttemptAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    leaseId: varchar("leaseId", { length: 191 }),
    leaseUntil: datetime("leaseUntil", { mode: "date", fsp: 3 }),
    attempts: int("attempts").default(0).notNull(),
    completedAt: datetime("completedAt", { mode: "date", fsp: 3 }),
  },
  (table) => ({
    pendingIdx: index("AccountDeletion_pending_idx").on(
      table.phase,
      table.nextAttemptAt,
    ),
  }),
);

/**
 * Minimal record of a ban or silence that was still running when its account was deleted,
 * so a new account for the same person serves the remainder (see
 * `server/utils/sanctionTombstone.ts`). Identifiers are keyed hashes, never plain email or
 * provider ids or IP addresses, and no character or chat content is kept. The hourly
 * cleaner removes a row once `sanctionEndsAt` passes.
 */
export const sanctionTombstone = mysqlTable(
  "SanctionTombstone",
  {
    /** Clerk user id of the deleted account. */
    userId: varchar("userId", { length: 191 }).notNull(),
    /** Stable source key: the original moderation report id. */
    sourceId: varchar("sourceId", { length: 191 }).notNull(),
    /** Current type, including subsequent staff revisions of a carryover report. */
    sanction: mysqlEnum("sanction", consts.SanctionTombstoneTypes).notNull(),
    sanctionEndsAt: datetime("sanctionEndsAt", { mode: "date", fsp: 3 }).notNull(),
    /** Keyed hash of the verified primary email, when Clerk had one. */
    emailHash: varchar("emailHash", { length: 64 }),
    /** Keyed hashes of each linked OAuth provider and provider user id. */
    accountHashes: json("accountHashes").$type<string[]>().notNull(),
    /** Keyed hashes of valid last-used and historical IP addresses. */
    ipHashes: json("ipHashes").$type<string[]>().notNull().default([]),
    /** Carryover reports whose clearing must also retire this retained sanction. */
    carryoverReportIds: json("carryoverReportIds")
      .$type<string[]>()
      .notNull()
      .default([]),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.sourceId] }),
    // Registration reads every unexpired row and matches identifiers in memory: rows only
    // exist while a deleted account's sanction runs, so the set stays small.
    sanctionEndsAtIdx: index("SanctionTombstone_sanctionEndsAt_idx").on(
      table.sanctionEndsAt,
    ),
  }),
);
export type SanctionTombstone = InferSelectModel<typeof sanctionTombstone>;

/**
 * The Discord account linked to a character (see `server/utils/discord/`). The unique key on
 * `userId` allows one link per character; the unique key on (`discordId`, `slot`) caps a
 * Discord account at DISCORD_MAX_CHARACTERS_PER_ACCOUNT characters, since each link takes one
 * of the numbered slots. The `isPrimary` link of a Discord account decides its server
 * nickname, village and rank roles and Linked Roles metadata. OAuth tokens are AES-256-GCM encrypted at rest and only used to push
 * Linked Roles metadata and to add the member to the server. Links made from the player's
 * Clerk Discord sign-in (`tokenSource` CLERK) store no token and fetch Clerk's on each use.
 *
 * The `synced*` columns record what was last applied on Discord. The sync cron compares them
 * with the character's current state, so a failed or skipped update is retried until both
 * agree.
 */
export const discordLink = mysqlTable(
  "DiscordLink",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    /** Discord snowflake id. */
    discordId: varchar("discordId", { length: 32 }).notNull(),
    discordUsername: varchar("discordUsername", { length: 191 }).notNull(),
    /** 1..DISCORD_MAX_CHARACTERS_PER_ACCOUNT; unique per Discord account. */
    slot: tinyint("slot").default(1).notNull(),
    /** The character whose name, village and level the Discord account shows. */
    isPrimary: boolean("isPrimary").default(true).notNull(),
    /** Creation time encoded in the Discord snowflake. */
    discordCreatedAt: datetime("discordCreatedAt", { mode: "date", fsp: 3 }).notNull(),
    /** Discord id the character signs in with through Clerk, when it has one. */
    clerkDiscordId: varchar("clerkDiscordId", { length: 32 }),
    linkedAt: datetime("linkedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    tokenSource: mysqlEnum("tokenSource", consts.DiscordTokenSources)
      .default("OAUTH")
      .notNull(),
    /** Encrypted OAuth token pair; null for CLERK links, whose token Clerk holds. */
    accessToken: text("accessToken"),
    refreshToken: text("refreshToken"),
    tokenExpiresAt: datetime("tokenExpiresAt", { mode: "date", fsp: 3 }),
    scopes: varchar("scopes", { length: 191 }).notNull(),
    syncedAt: datetime("syncedAt", { mode: "date", fsp: 3 }),
    syncedUsername: varchar("syncedUsername", { length: 191 }),
    syncedVillageId: varchar("syncedVillageId", { length: 191 }),
    syncedLevel: int("syncedLevel"),
    /** Rank role key (`discordRankRoleKey`) last applied; null for a rank without one. */
    syncedRank: varchar("syncedRank", { length: 32 }),
    syncedBanned: boolean("syncedBanned").default(false).notNull(),
    syncError: varchar("syncError", { length: 500 }),
  },
  (table) => ({
    userIdKey: uniqueIndex("DiscordLink_userId_key").on(table.userId),
    discordIdSlotKey: uniqueIndex("DiscordLink_discordId_slot_key").on(
      table.discordId,
      table.slot,
    ),
    clerkDiscordIdIdx: index("DiscordLink_clerkDiscordId_idx").on(table.clerkDiscordId),
    syncedAtIdx: index("DiscordLink_syncedAt_idx").on(table.syncedAt),
  }),
);
export type DiscordLink = InferSelectModel<typeof discordLink>;

export const discordLinkRelations = relations(discordLink, ({ one }) => ({
  user: one(userData, {
    fields: [discordLink.userId],
    references: [userData.userId],
  }),
}));

/**
 * Ended Discord links, keyed by the link id so archiving the same link twice is a no-op.
 * Unlink cooldowns and staff abuse reviews read it.
 */
export const discordLinkHistory = mysqlTable(
  "DiscordLinkHistory",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    discordId: varchar("discordId", { length: 32 }).notNull(),
    discordUsername: varchar("discordUsername", { length: 191 }).notNull(),
    linkedAt: datetime("linkedAt", { mode: "date", fsp: 3 }).notNull(),
    unlinkedAt: datetime("unlinkedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    reason: mysqlEnum("reason", consts.DiscordUnlinkReasons).notNull(),
    /** Staff member who removed the link, for staff unlinks. */
    unlinkedByUserId: varchar("unlinkedByUserId", { length: 191 }),
    /** Staff can lift the unlink cooldown, e.g. when correcting a mistaken link. */
    cooldownWaived: boolean("cooldownWaived").default(false).notNull(),
  },
  (table) => ({
    userIdIdx: index("DiscordLinkHistory_userId_unlinkedAt_idx").on(
      table.userId,
      table.unlinkedAt,
    ),
    discordIdIdx: index("DiscordLinkHistory_discordId_unlinkedAt_idx").on(
      table.discordId,
      table.unlinkedAt,
    ),
  }),
);
export type DiscordLinkHistory = InferSelectModel<typeof discordLinkHistory>;

/**
 * A suggested content change, decided in /manual/review. `statusChangedAt` marks the last
 * status change so rejected and outdated rows can be removed after the retention window;
 * `expiresAt` is set when the suggestion rests on usage statistics, which go stale.
 */
export const contentProposal = mysqlTable(
  "ContentProposal",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    title: varchar("title", { length: 191 }).notNull(),
    rationale: text("rationale").notNull(),
    category: mysqlEnum("category", consts.ContentProposalCategories).notNull(),
    status: mysqlEnum("status", consts.ContentProposalStatuses)
      .default("PENDING")
      .notNull(),
    source: mysqlEnum("source", consts.ContentProposalSources).notNull(),
    agentName: varchar("agentName", { length: 191 }),
    runUrl: varchar("runUrl", { length: 512 }),
    focus: varchar("focus", { length: 32 }),
    confidence: tinyint("confidence"),
    createdByUserId: varchar("createdByUserId", { length: 191 }),
    reviewedByUserId: varchar("reviewedByUserId", { length: 191 }),
    rejectReason: mysqlEnum("rejectReason", consts.ContentProposalRejectReasons),
    reviewNote: text("reviewNote"),
    outdatedReason: varchar("outdatedReason", { length: 191 }),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    statusChangedAt: datetime("statusChangedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    statusCategoryIdx: index("ContentProposal_status_category_idx").on(
      table.status,
      table.category,
      table.createdAt,
    ),
    sourceStatusIdx: index("ContentProposal_source_status_idx").on(
      table.source,
      table.status,
      table.createdAt,
    ),
    statusChangedIdx: index("ContentProposal_status_changed_idx").on(
      table.status,
      table.statusChangedAt,
    ),
  }),
);
export type ContentProposal = InferSelectModel<typeof contentProposal>;

/**
 * One entity a suggestion changes or creates. `before` and `after` hold only the top-level
 * editable fields that change, and the server fills `before` from the live row, never from
 * the submitter. On approval, `applied` records what the entity stored (revert compares the
 * live row against it) and a created entity's id fills `entityId`.
 */
export const contentProposalChange = mysqlTable(
  "ContentProposalChange",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    proposalId: varchar("proposalId", { length: 191 }).notNull(),
    entityType: mysqlEnum("entityType", consts.ContentProposalEntityTypes).notNull(),
    entityId: varchar("entityId", { length: 191 }),
    operation: mysqlEnum("operation", consts.ContentProposalOperations)
      .default("UPDATE")
      .notNull(),
    before: json("before").$type<Record<string, unknown>>().notNull(),
    after: json("after").$type<Record<string, unknown>>().notNull(),
    applied: json("applied").$type<Record<string, unknown>>(),
    sortOrder: tinyint("sortOrder").default(0).notNull(),
  },
  (table) => ({
    proposalIdx: index("ContentProposalChange_proposalId_idx").on(table.proposalId),
    entityIdx: index("ContentProposalChange_entity_idx").on(
      table.entityType,
      table.entityId,
    ),
  }),
);
export type ContentProposalChange = InferSelectModel<typeof contentProposalChange>;

/**
 * The entities a suggestion relied on, with the version it saw. Any later edit to one of
 * them changes its version and outdates the suggestion.
 */
export const contentProposalBasis = mysqlTable(
  "ContentProposalBasis",
  {
    proposalId: varchar("proposalId", { length: 191 }).notNull(),
    entityType: mysqlEnum("entityType", consts.ContentProposalEntityTypes).notNull(),
    entityId: varchar("entityId", { length: 191 }).notNull(),
    version: varchar("version", { length: 16 }).notNull(),
    role: mysqlEnum("role", consts.ContentProposalBasisRoles).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.proposalId, table.entityType, table.entityId] }),
    entityIdx: index("ContentProposalBasis_entity_idx").on(
      table.entityType,
      table.entityId,
    ),
  }),
);
export type ContentProposalBasis = InferSelectModel<typeof contentProposalBasis>;

/**
 * Sound, image and animation candidates for one field of a change. Uploaded files are kept
 * only for the chosen candidate; `fileKey` lets the cleanup delete the rest from storage.
 */
export const contentProposalMedia = mysqlTable(
  "ContentProposalMedia",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    proposalId: varchar("proposalId", { length: 191 }).notNull(),
    changeId: varchar("changeId", { length: 191 }).notNull(),
    path: varchar("path", { length: 191 }).notNull(),
    source: mysqlEnum("source", consts.ContentProposalMediaSources).notNull(),
    kind: mysqlEnum("kind", consts.ContentProposalMediaKinds).notNull(),
    externalId: varchar("externalId", { length: 191 }),
    title: varchar("title", { length: 191 }).notNull(),
    url: varchar("url", { length: 512 }),
    fileKey: varchar("fileKey", { length: 191 }),
    lengthMs: int("lengthMs"),
    prompt: text("prompt"),
    chosen: boolean("chosen").default(false).notNull(),
    sortOrder: tinyint("sortOrder").default(0).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    proposalIdx: index("ContentProposalMedia_proposalId_idx").on(table.proposalId),
    sourceChosenIdx: index("ContentProposalMedia_source_chosen_idx").on(
      table.source,
      table.chosen,
    ),
  }),
);
export type ContentProposalMedia = InferSelectModel<typeof contentProposalMedia>;

export const contentProposalRelations = relations(contentProposal, ({ one, many }) => ({
  changes: many(contentProposalChange),
  basis: many(contentProposalBasis),
  media: many(contentProposalMedia),
  createdBy: one(userData, {
    fields: [contentProposal.createdByUserId],
    references: [userData.userId],
    relationName: "contentProposalCreatedBy",
  }),
  reviewedBy: one(userData, {
    fields: [contentProposal.reviewedByUserId],
    references: [userData.userId],
    relationName: "contentProposalReviewedBy",
  }),
}));

export const contentProposalChangeRelations = relations(
  contentProposalChange,
  ({ one }) => ({
    proposal: one(contentProposal, {
      fields: [contentProposalChange.proposalId],
      references: [contentProposal.id],
    }),
  }),
);

export const contentProposalBasisRelations = relations(
  contentProposalBasis,
  ({ one }) => ({
    proposal: one(contentProposal, {
      fields: [contentProposalBasis.proposalId],
      references: [contentProposal.id],
    }),
  }),
);

export const contentProposalMediaRelations = relations(
  contentProposalMedia,
  ({ one }) => ({
    proposal: one(contentProposal, {
      fields: [contentProposalMedia.proposalId],
      references: [contentProposal.id],
    }),
  }),
);

/** PIN credentials stay separate from public profiles and general preferences. */
export const parentalControl = mysqlTable("ParentalControl", {
  userId: varchar("userId", { length: 191 }).primaryKey(),
  enabled: boolean("enabled").default(false).notNull(),
  tavernDisabled: boolean("tavernDisabled").default(false).notNull(),
  privateMessages: mysqlEnum("privateMessages", ["EVERYONE", "APPROVED", "NONE"])
    .default("EVERYONE")
    .notNull(),
  approvedUserIds: json("approvedUserIds").$type<string[]>().default([]).notNull(),
  pinHash: varchar("pinHash", { length: 191 }),
  failedAttempts: int("failedAttempts").default(0).notNull(),
  attemptWindowStart: datetime("attemptWindowStart", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
  version: int("version").default(0).notNull(),
});
export type ParentalControl = InferSelectModel<typeof parentalControl>;

/** Personal historical contributions survive conversion and balance expiry. */
export const warContribution = mysqlTable(
  "WarContribution",
  {
    warId: varchar("warId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    damage: int("damage").default(0).notNull(),
    recovery: int("recovery").default(0).notNull(),
    convertedAt: datetime("convertedAt", { mode: "date", fsp: 3 }),
    expiredAt: datetime("expiredAt", { mode: "date", fsp: 3 }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.warId, table.userId] }),
    userClaimsIdx: index("WarContribution_user_claim_idx").on(
      table.userId,
      table.convertedAt,
      table.expiredAt,
    ),
  }),
);

/** A unique combat/mission receipt makes retrying strategic effects harmless. */
export const warActionReceipt = mysqlTable("WarActionReceipt", {
  applied: boolean("applied").default(false).notNull(),
  damage: int("damage").default(0).notNull(),
  recovery: int("recovery").default(0).notNull(),
  shrineDamage: int("shrineDamage").default(0).notNull(),
  captured: boolean("captured").default(false).notNull(),
  actingVillageId: varchar("actingVillageId", { length: 191 }),
  targetVillageId: varchar("targetVillageId", { length: 191 }),
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  warId: varchar("warId", { length: 191 }).notNull(),
});
/** One uniquely keyed slot per war; scores and the resolution receipt settle together. */
export const warCamp = mysqlTable(
  "WarCamp",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    warId: varchar("warId", { length: 191 }).notNull(),
    sector: smallint("sector").notNull(),
    guardianId: varchar("guardianId", { length: 191 }).notNull(),
    startsAt: datetime("startsAt", { mode: "date", fsp: 3 }).notNull(),
    endsAt: datetime("endsAt", { mode: "date", fsp: 3 }).notNull(),
    attackerScore: int("attackerScore").default(0).notNull(),
    defenderScore: int("defenderScore").default(0).notNull(),
    resolvedAt: datetime("resolvedAt", { mode: "date", fsp: 3 }),
  },
  (table) => ({
    warIdx: index("WarCamp_warId_idx").on(table.warId),
    unresolvedIdx: index("WarCamp_unresolved_idx").on(table.resolvedAt, table.endsAt),
  }),
);
export type WarCamp = InferSelectModel<typeof warCamp>;

export const warCampRelations = relations(warCamp, ({ one, many }) => ({
  war: one(war, { fields: [warCamp.warId], references: [war.id] }),
  scores: many(warCampScore),
}));

/** Per-settlement War Camp score rows for N-sided World Wars. */
export const warCampScore = mysqlTable(
  "WarCampScore",
  {
    campId: varchar("campId", { length: 191 }).notNull(),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    score: int("score").default(0).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.campId, table.villageId] }),
    campScoreIdx: index("WarCampScore_campId_score_idx").on(table.campId, table.score),
  }),
);
export type WarCampScore = InferSelectModel<typeof warCampScore>;

export const warCampScoreRelations = relations(warCampScore, ({ one }) => ({
  camp: one(warCamp, { fields: [warCampScore.campId], references: [warCamp.id] }),
  village: one(village, { fields: [warCampScore.villageId], references: [village.id] }),
}));

/** One uniquely keyed rotating Cypher Hunt window per war; each side races to decrypt and defeat its persistent boss. */
export const warCypherHunt = mysqlTable(
  "WarCypherHunt",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    warId: varchar("warId", { length: 191 }).notNull(),
    startsAt: datetime("startsAt", { mode: "date", fsp: 3 }).notNull(),
    endsAt: datetime("endsAt", { mode: "date", fsp: 3 }).notNull(),
    attackerSector: smallint("attackerSector").default(0).notNull(),
    defenderSector: smallint("defenderSector").default(0).notNull(),
    attackerBossId: varchar("attackerBossId", { length: 191 }).default("").notNull(),
    defenderBossId: varchar("defenderBossId", { length: 191 }).default("").notNull(),
    attackerBossMaxHealth: int("attackerBossMaxHealth").default(0).notNull(),
    attackerBossCurrentHealth: int("attackerBossCurrentHealth").default(0).notNull(),
    defenderBossMaxHealth: int("defenderBossMaxHealth").default(0).notNull(),
    defenderBossCurrentHealth: int("defenderBossCurrentHealth").default(0).notNull(),
    attackerProgress: int("attackerProgress").default(0).notNull(),
    defenderProgress: int("defenderProgress").default(0).notNull(),
    attackerDecryptedAt: datetime("attackerDecryptedAt", { mode: "date", fsp: 3 }),
    defenderDecryptedAt: datetime("defenderDecryptedAt", { mode: "date", fsp: 3 }),
    winnerVillageId: varchar("winnerVillageId", { length: 191 }),
    resolvedAt: datetime("resolvedAt", { mode: "date", fsp: 3 }),
  },
  (table) => ({
    warIdx: index("WarCypherHunt_warId_idx").on(table.warId),
    unresolvedIdx: index("WarCypherHunt_unresolved_idx").on(
      table.resolvedAt,
      table.endsAt,
    ),
  }),
);
export type WarCypherHunt = InferSelectModel<typeof warCypherHunt>;

export const warCypherHuntRelations = relations(warCypherHunt, ({ one, many }) => ({
  war: one(war, { fields: [warCypherHunt.warId], references: [war.id] }),
  participants: many(warCypherHuntParticipant),
}));

/** Per-settlement boss & encryption progress for N-sided World War Cypher Hunts. */
export const warCypherHuntParticipant = mysqlTable(
  "WarCypherHuntParticipant",
  {
    huntId: varchar("huntId", { length: 191 }).notNull(),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    sector: smallint("sector").notNull(),
    bossId: varchar("bossId", { length: 191 }).notNull(),
    bossMaxHealth: int("bossMaxHealth").notNull(),
    bossCurrentHealth: int("bossCurrentHealth").notNull(),
    progress: int("progress").default(0).notNull(),
    decryptedAt: datetime("decryptedAt", { mode: "date", fsp: 3 }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.huntId, table.villageId] }),
  }),
);
export type WarCypherHuntParticipant = InferSelectModel<
  typeof warCypherHuntParticipant
>;

export const warCypherHuntParticipantRelations = relations(
  warCypherHuntParticipant,
  ({ one }) => ({
    hunt: one(warCypherHunt, {
      fields: [warCypherHuntParticipant.huntId],
      references: [warCypherHunt.id],
    }),
    village: one(village, {
      fields: [warCypherHuntParticipant.villageId],
      references: [village.id],
    }),
  }),
);

/** One row per participating settlement in an N-sided World War. */
export const warParticipant = mysqlTable(
  "WarParticipant",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    warId: varchar("warId", { length: 191 }).notNull(),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    warHealth: int("warHealth").notNull(),
    warHealthMax: int("warHealthMax").notNull(),
    espionage: int("espionage").default(0).notNull(),
    /** UTC scores for daily quotas and lifetime tiebreaks survive player history cleanup. */
    killsByDay: json("killsByDay")
      .$type<Record<string, number>>()
      .default({})
      .notNull(),
    eliminatedAt: datetime("eliminatedAt", { mode: "date", fsp: 3 }),
    penaltyAppliedAt: datetime("penaltyAppliedAt", { mode: "date", fsp: 3 }),
    placement: smallint("placement"),
  },
  (table) => ({
    warVillageUnique: uniqueIndex("WarParticipant_warId_villageId_key").on(
      table.warId,
      table.villageId,
    ),
    villageIdx: index("WarParticipant_villageId_idx").on(table.villageId),
    warEliminatedIdx: index("WarParticipant_warId_eliminatedAt_idx").on(
      table.warId,
      table.eliminatedAt,
    ),
  }),
);
export type WarParticipant = InferSelectModel<typeof warParticipant>;

export const warParticipantRelations = relations(warParticipant, ({ one }) => ({
  war: one(war, { fields: [warParticipant.warId], references: [war.id] }),
  village: one(village, {
    fields: [warParticipant.villageId],
    references: [village.id],
  }),
}));

/** Normalized shrine objectives for N-sided World Wars (owned and temporary war-only sectors). */
export const warObjective = mysqlTable(
  "WarObjective",
  {
    warId: varchar("warId", { length: 191 }).notNull(),
    sector: smallint("sector").notNull(),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    hp: int("hp").notNull(),
    maxHp: int("maxHp").notNull(),
    isReserve: boolean("isReserve").default(false).notNull(),
    isTemporary: boolean("isTemporary").default(false).notNull(),
    destroyed: boolean("destroyed").default(false).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.warId, table.sector] }),
    sectorDestroyedIdx: index("WarObjective_sector_destroyed_idx").on(
      table.sector,
      table.destroyed,
    ),
    warVillageIdx: index("WarObjective_warId_villageId_idx").on(
      table.warId,
      table.villageId,
    ),
  }),
);
export type WarObjective = InferSelectModel<typeof warObjective>;

export const warObjectiveRelations = relations(warObjective, ({ one }) => ({
  war: one(war, { fields: [warObjective.warId], references: [war.id] }),
  village: one(village, {
    fields: [warObjective.villageId],
    references: [village.id],
  }),
}));

/** Published web store offers. Orders copy their payload so later edits cannot alter delivery. */
export const webStoreBundle = mysqlTable("WebStoreBundle", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description").notNull(),
  priceCents: int("priceCents").notNull(),
  isActive: boolean("isActive").default(false).notNull(),
  /** Maximum lifetime bundles received per account; zero means unlimited. */
  purchaseLimit: int("purchaseLimit").default(0).notNull(),
  contents: json("contents").$type<StoreContents>().notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
    .default(sql`(CURRENT_TIMESTAMP(3))`)
    .notNull(),
});

/** Immutable checkout snapshot and expiring reputation-cap reservation. */
export const webStoreOrder = mysqlTable(
  "WebStoreOrder",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    buyerId: varchar("buyerId", { length: 191 }).notNull(),
    recipientId: varchar("recipientId", { length: 191 }).notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    /** Published offer identity; null for custom or unattributed historical quotes. */
    bundleId: varchar("bundleId", { length: 191 }),
    priceCents: int("priceCents").notNull(),
    contents: json("contents").$type<StoreContents>().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }).notNull(),
    /** Attempt CAS token; keeps pending captures reserved beyond quote expiry. */
    captureAttemptId: varchar("captureAttemptId", { length: 191 }),
    grantedAt: datetime("grantedAt", { mode: "date", fsp: 3 }),
    captureId: varchar("captureId", { length: 191 }),
  },
  (table) => [
    index("WebStoreOrder_recipientId_idx").on(table.recipientId),
    index("WebStoreOrder_buyer_bundle_idx").on(table.buyerId, table.bundleId),
    index("WebStoreOrder_recipient_bundle_idx").on(table.recipientId, table.bundleId),
    uniqueIndex("WebStoreOrder_captureId_key").on(table.captureId),
  ],
);

/** A unique predecessor prevents concurrent scheduler ticks from opening two global events. */
export const territoryWar = mysqlTable(
  "TerritoryWar",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    predecessorId: varchar("predecessorId", { length: 191 }).notNull(),
    sector: smallint("sector").notNull(),
    guardianId: varchar("guardianId", { length: 191 }).notNull(),
    startsAt: datetime("startsAt", { mode: "date", fsp: 3 }).notNull(),
    endsAt: datetime("endsAt", { mode: "date", fsp: 3 }).notNull(),
    resolvedAt: datetime("resolvedAt", { mode: "date", fsp: 3 }),
    version: int("version").default(0).notNull(),
  },
  (table) => [
    uniqueIndex("TerritoryWar_predecessor_key").on(table.predecessorId),
    index("TerritoryWar_startsAt_idx").on(table.startsAt),
  ],
);
export type TerritoryWar = InferSelectModel<typeof territoryWar>;

/** Stable village:/clan: identity per event; rewarded is claimed with treasury/boost delivery. */
export const territoryWarScore = mysqlTable(
  "TerritoryWarScore",
  {
    warId: varchar("warId", { length: 191 }).notNull(),
    competitorId: varchar("competitorId", { length: 191 }).notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    clanId: varchar("clanId", { length: 191 }),
    villageId: varchar("villageId", { length: 191 }),
    points: int("points").default(0).notNull(),
    rewarded: boolean("rewarded").default(false).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.warId, table.competitorId] }),
    index("TerritoryWarScore_competitor_rewarded_idx").on(
      table.competitorId,
      table.rewarded,
    ),
  ],
);

/** Immutable decided-combat receipt, committed with the battle version claim and score delivery. */
export const territoryWarReceipt = mysqlTable(
  "TerritoryWarReceipt",
  {
    battleId: varchar("battleId", { length: 191 }).primaryKey().notNull(),
    warId: varchar("warId", { length: 191 }).notNull(),
  },
  (table) => [index("TerritoryWarReceipt_warId_idx").on(table.warId)],
);

export const forumGrantRelations = relations(forumGrant, ({ one }) => ({
  user: one(userData, { fields: [forumGrant.userId], references: [userData.userId] }),
}));
export const forumRestrictionRelations = relations(forumRestriction, ({ one }) => ({
  user: one(userData, {
    fields: [forumRestriction.userId],
    references: [userData.userId],
  }),
}));

export const forumReactionRelations = relations(forumReaction, ({ one }) => ({
  post: one(forumPost, { fields: [forumReaction.postId], references: [forumPost.id] }),
}));

/** Public service offers; an absent or disabled price means the service is unavailable. */
export const craftingServicePrice = mysqlTable(
  "CraftingServicePrice",
  {
    revision: int("revision", { unsigned: true }).default(0).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    service: mysqlEnum("service", consts.CRAFTING_SERVICES).notNull(),
    rarity: mysqlEnum("rarity", consts.ItemRarities).notNull(),
    fee: int("fee", { unsigned: true }).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
  },
  (table) => ({
    key: primaryKey({ columns: [table.userId, table.service, table.rarity] }),
  }),
);

/** A durable escrow receipt. Equipment is owned by the receipt ID until delivery/refund. */
export const craftingServiceRequest = mysqlTable(
  "CraftingServiceRequest",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    requesterId: varchar("requesterId", { length: 191 }).notNull(),
    crafterId: varchar("crafterId", { length: 191 }).notNull(),
    service: mysqlEnum("service", consts.CRAFTING_SERVICES).notNull(),
    status: mysqlEnum("status", ["PENDING", "ACTIVE", "COMPLETED", "REFUNDED"])
      .default("PENDING")
      .notNull(),
    fee: int("fee", { unsigned: true }).notNull(),
    itemId: varchar("itemId", { length: 191 }).notNull(),
    itemName: varchar("itemName", { length: 191 }).notNull(),
    targetUserItemId: varchar("targetUserItemId", { length: 191 }),
    crystalItemId: varchar("crystalItemId", { length: 191 }),
    imbuementId: varchar("imbuementId", { length: 191 }),
    materials: json("materials").$type<CraftingQueueMaterial[]>().notNull(),
    repairDurability: int("repairDurability", { unsigned: true }),
    fortify: json("fortify").$type<FortifyResult>(),
    outputQuantity: int("outputQuantity", { unsigned: true }).default(1).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 }),
    finishesAt: datetime("finishesAt", { mode: "date", fsp: 3 }),
  },
  (table) => ({
    crafterStatus: index("CraftingServiceRequest_crafter_status_idx").on(
      table.crafterId,
      table.status,
    ),
    requesterStatus: index("CraftingServiceRequest_requester_status_idx").on(
      table.requesterId,
      table.status,
    ),
  }),
);
export type CraftingServiceRequest = InferSelectModel<typeof craftingServiceRequest>;
export const craftingServiceRequestRelations = relations(
  craftingServiceRequest,
  ({ one }) => ({
    crafter: one(userData, {
      fields: [craftingServiceRequest.crafterId],
      references: [userData.userId],
      relationName: "serviceCrafter",
    }),
    requester: one(userData, {
      fields: [craftingServiceRequest.requesterId],
      references: [userData.userId],
      relationName: "serviceRequester",
    }),
    crystal: one(item, {
      fields: [craftingServiceRequest.crystalItemId],
      references: [item.id],
      relationName: "serviceCrystal",
    }),
    item: one(item, { fields: [craftingServiceRequest.itemId], references: [item.id] }),
  }),
);

/** Independently scheduled announcements retain disabled topics as editorial history. */
export const splashAnnouncement = mysqlTable(
  "SplashAnnouncement",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    topicKey: varchar("topicKey", { length: 100 }).notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    description: text("description").notNull(),
    image: varchar("image", { length: 1000 }).default("").notNull(),
    href: varchar("href", { length: 300 }).notNull(),
    linkLabel: varchar("linkLabel", { length: 60 }).notNull(),
    priority: int("priority").default(0).notNull(),
    enabled: boolean("enabled").default(false).notNull(),
    startsAt: datetime("startsAt", { mode: "date", fsp: 3 }),
    endsAt: datetime("endsAt", { mode: "date", fsp: 3 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => [
    uniqueIndex("SplashAnnouncement_topicKey_key").on(table.topicKey),
    index("SplashAnnouncement_enabled_priority_idx").on(table.enabled, table.priority),
  ],
);
export type SplashAnnouncement = InferSelectModel<typeof splashAnnouncement>;

/** Production choices and the settlement clock of a village's Warehouse structure. */
export const villageWarehouse = mysqlTable("VillageWarehouse", {
  villageId: varchar("villageId", { length: 191 }).primaryKey().notNull(),
  productionItemIds: json("productionItemIds").$type<string[]>().notNull(),
  /** Start of the first production cycle that has not been credited yet. */
  productionSettledAt: datetime("productionSettledAt", {
    mode: "date",
    fsp: 3,
  }).notNull(),
  updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 }).notNull(),
});
export type VillageWarehouse = InferSelectModel<typeof villageWarehouse>;

/** Shared village stock; reserved units are held for caravans and cannot be withdrawn. */
export const warehouseStock = mysqlTable(
  "WarehouseStock",
  {
    villageId: varchar("villageId", { length: 191 }).notNull(),
    itemId: varchar("itemId", { length: 191 }).notNull(),
    quantity: int("quantity", { unsigned: true }).default(0).notNull(),
    reserved: int("reserved", { unsigned: true }).default(0).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.villageId, table.itemId] }),
    index("WarehouseStock_itemId_idx").on(table.itemId),
  ],
);
export type WarehouseStock = InferSelectModel<typeof warehouseStock>;

/**
 * Per player and item, across villages: the deposit cooldown, withdrawn units that earn no
 * deposit bonus when returned, and the fractional bonus carried between deposits (thousandths).
 */
export const warehouseDepositLedger = mysqlTable(
  "WarehouseDepositLedger",
  {
    userId: varchar("userId", { length: 191 }).notNull(),
    itemId: varchar("itemId", { length: 191 }).notNull(),
    lastDepositAt: datetime("lastDepositAt", { mode: "date", fsp: 3 }),
    withdrawnUnits: int("withdrawnUnits", { unsigned: true }).default(0).notNull(),
    bonusCarry: int("bonusCarry", { unsigned: true }).default(0).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.itemId] })],
);
export type WarehouseDepositLedger = InferSelectModel<typeof warehouseDepositLedger>;

/**
 * A player's daily withdrawals, kept across village changes so rejoining grants no second
 * allowance, and their Kage approval, valid only in the approving village since joining it.
 */
export const warehouseMember = mysqlTable(
  "WarehouseMember",
  {
    userId: varchar("userId", { length: 191 }).primaryKey().notNull(),
    allowanceDay: varchar("allowanceDay", { length: 10 }),
    allowanceUsed: int("allowanceUsed", { unsigned: true }).default(0).notNull(),
    approvedVillageId: varchar("approvedVillageId", { length: 191 }),
    approvedAt: datetime("approvedAt", { mode: "date", fsp: 3 }),
    /** Wartime approvals expire with this war. */
    approvedWarId: varchar("approvedWarId", { length: 191 }),
  },
  (table) => [
    index("WarehouseMember_approvedVillageId_idx").on(table.approvedVillageId),
  ],
);
export type WarehouseMember = InferSelectModel<typeof warehouseMember>;

/** Append-only movement history of a village's Warehouse. */
export const warehouseLog = mysqlTable(
  "WarehouseLog",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }),
    itemId: varchar("itemId", { length: 191 }),
    type: mysqlEnum("type", consts.WAREHOUSE_LOG_TYPES).notNull(),
    quantity: int("quantity").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (table) => [
    index("WarehouseLog_villageId_createdAt_idx").on(table.villageId, table.createdAt),
    index("WarehouseLog_userId_idx").on(table.userId),
  ],
);
export type WarehouseLog = InferSelectModel<typeof warehouseLog>;

/**
 * A trade agreement between two Warehouses (ids sorted). openPair is set while the route is
 * proposed or active, so a pair can hold only one open route.
 */
export const tradeRoute = mysqlTable(
  "TradeRoute",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    villageIdA: varchar("villageIdA", { length: 191 }).notNull(),
    villageIdB: varchar("villageIdB", { length: 191 }).notNull(),
    openPair: varchar("openPair", { length: 383 }),
    status: mysqlEnum("status", consts.TRADE_ROUTE_STATUSES).notNull(),
    proposedByVillageId: varchar("proposedByVillageId", { length: 191 }).notNull(),
    level: tinyint("level", { unsigned: true }).default(1).notNull(),
    /** Sectors from village A's home sector to village B's. */
    path: json("path").$type<number[]>().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
    acceptedAt: datetime("acceptedAt", { mode: "date", fsp: 3 }),
    closedAt: datetime("closedAt", { mode: "date", fsp: 3 }),
  },
  (table) => [
    uniqueIndex("TradeRoute_openPair_key").on(table.openPair),
    index("TradeRoute_villageIdA_idx").on(table.villageIdA),
    index("TradeRoute_villageIdB_idx").on(table.villageIdB),
  ],
);
export type TradeRoute = InferSelectModel<typeof tradeRoute>;

/** Hidden capturable point of a route; a NULL controller means its own villages hold it. */
export const tradeRouteMarker = mysqlTable(
  "TradeRouteMarker",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    routeId: varchar("routeId", { length: 191 }).notNull(),
    sector: smallint("sector").notNull(),
    controllerVillageId: varchar("controllerVillageId", { length: 191 }),
    control: int("control").default(consts.TRADE_ROUTE_MARKER_MAX_CONTROL).notNull(),
  },
  (table) => [
    index("TradeRouteMarker_routeId_idx").on(table.routeId),
    index("TradeRouteMarker_sector_idx").on(table.sector),
  ],
);
export type TradeRouteMarker = InferSelectModel<typeof tradeRouteMarker>;

/** Markers a village found by searching their sector, revealed until expiry. */
export const tradeRouteDiscovery = mysqlTable(
  "TradeRouteDiscovery",
  {
    markerId: varchar("markerId", { length: 191 }).notNull(),
    villageId: varchar("villageId", { length: 191 }).notNull(),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.markerId, table.villageId] })],
);

/**
 * One shipment along a trade route. Cargo is the immutable dispatched manifest; every loss
 * is a share of it (lossBp) so the cap holds across concurrent attackers. version guards
 * every lifecycle transition.
 */
export const caravan = mysqlTable(
  "Caravan",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    routeId: varchar("routeId", { length: 191 }).notNull(),
    originVillageId: varchar("originVillageId", { length: 191 }).notNull(),
    destinationVillageId: varchar("destinationVillageId", { length: 191 }).notNull(),
    status: mysqlEnum("status", consts.CARAVAN_STATUSES).notNull(),
    cargo: json("cargo").$type<{ itemId: string; quantity: number }[]>().notNull(),
    lossBp: smallint("lossBp", { unsigned: true }).default(0).notNull(),
    delayMinutes: smallint("delayMinutes", { unsigned: true }).default(0).notNull(),
    disruptedUntil: datetime("disruptedUntil", { mode: "date", fsp: 3 }),
    checkpointsProcessed: tinyint("checkpointsProcessed", { unsigned: true })
      .default(0)
      .notNull(),
    /** Route sectors from origin to destination, frozen when the caravan is prepared. */
    path: json("path").$type<number[]>().notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
    departedAt: datetime("departedAt", { mode: "date", fsp: 3 }),
    arrivesAt: datetime("arrivesAt", { mode: "date", fsp: 3 }),
    resolvedAt: datetime("resolvedAt", { mode: "date", fsp: 3 }),
    version: int("version", { unsigned: true }).default(0).notNull(),
  },
  (table) => [
    index("Caravan_status_arrivesAt_idx").on(table.status, table.arrivesAt),
    index("Caravan_originVillageId_status_idx").on(table.originVillageId, table.status),
    index("Caravan_destinationVillageId_status_idx").on(
      table.destinationVillageId,
      table.status,
    ),
    index("Caravan_routeId_status_idx").on(table.routeId, table.status),
    index("Caravan_originVillageId_resolvedAt_idx").on(
      table.originVillageId,
      table.resolvedAt,
    ),
    index("Caravan_destinationVillageId_resolvedAt_idx").on(
      table.destinationVillageId,
      table.resolvedAt,
    ),
  ],
);
export type Caravan = InferSelectModel<typeof caravan>;

/**
 * A player's side on one journey. The key keeps them on that side for good; activeUserId
 * reserves them for this journey only, so nobody guards or attacks two caravans at once.
 */
export const caravanParticipant = mysqlTable(
  "CaravanParticipant",
  {
    caravanId: varchar("caravanId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    role: mysqlEnum("role", consts.CARAVAN_ROLES).notNull(),
    activeUserId: varchar("activeUserId", { length: 191 }),
    guardSlot: tinyint("guardSlot", { unsigned: true }),
    /** Attackers riding in one interception group share their leader's id. */
    groupLeaderId: varchar("groupLeaderId", { length: 191 }),
    /** Completed defences and checkpoint check-ins of a guard. */
    objectives: smallint("objectives", { unsigned: true }).default(0).notNull(),
    lastCheckpoint: tinyint("lastCheckpoint", { unsigned: true }).default(0).notNull(),
    /** Stolen goods a bandit can claim once their robbery resolved. */
    loot: json("loot").$type<{ itemId: string; quantity: number }[]>(),
    lootClaimedAt: datetime("lootClaimedAt", { mode: "date", fsp: 3 }),
    rewardedAt: datetime("rewardedAt", { mode: "date", fsp: 3 }),
    joinedAt: datetime("joinedAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.caravanId, table.userId] }),
    uniqueIndex("CaravanParticipant_activeUserId_key").on(table.activeUserId),
    uniqueIndex("CaravanParticipant_guardSlot_key").on(
      table.caravanId,
      table.guardSlot,
    ),
    index("CaravanParticipant_userId_idx").on(table.userId),
  ],
);
export type CaravanParticipant = InferSelectModel<typeof caravanParticipant>;

/** Time-limited knowledge of a caravan: its route and departure, or a sighting's sector. */
export const caravanDiscovery = mysqlTable(
  "CaravanDiscovery",
  {
    caravanId: varchar("caravanId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    kind: mysqlEnum("kind", consts.CARAVAN_DISCOVERY_KINDS).notNull(),
    sector: smallint("sector"),
    seenAt: datetime("seenAt", { mode: "date", fsp: 3 }).notNull(),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.caravanId, table.userId, table.kind] }),
    index("CaravanDiscovery_userId_expiresAt_idx").on(table.userId, table.expiresAt),
  ],
);
export type CaravanDiscovery = InferSelectModel<typeof caravanDiscovery>;

/**
 * A timed scouting or sabotage action. Its outcome is rolled when it starts, so retries
 * cannot reroll it; activeUserId allows one running operation per player.
 */
export const caravanOperation = mysqlTable(
  "CaravanOperation",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    activeUserId: varchar("activeUserId", { length: 191 }),
    role: mysqlEnum("role", consts.CARAVAN_ROLES).notNull(),
    type: mysqlEnum("type", consts.CARAVAN_OPERATION_TYPES).notNull(),
    caravanId: varchar("caravanId", { length: 191 }),
    sector: smallint("sector").notNull(),
    succeeds: boolean("succeeds").notNull(),
    status: mysqlEnum("status", consts.CARAVAN_OPERATION_STATUSES).notNull(),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 }).notNull(),
    finishesAt: datetime("finishesAt", { mode: "date", fsp: 3 }).notNull(),
    resolvedAt: datetime("resolvedAt", { mode: "date", fsp: 3 }),
  },
  (table) => [
    uniqueIndex("CaravanOperation_activeUserId_key").on(table.activeUserId),
    index("CaravanOperation_status_finishesAt_idx").on(table.status, table.finishesAt),
    index("CaravanOperation_caravanId_status_idx").on(table.caravanId, table.status),
    index("CaravanOperation_userId_startedAt_idx").on(table.userId, table.startedAt),
  ],
);
export type CaravanOperation = InferSelectModel<typeof caravanOperation>;

/**
 * A fight over a caravan or a route marker. activeCaravanId and activeMarkerId are set until
 * it resolves, so each caravan and marker has at most one open encounter.
 */
export const caravanEncounter = mysqlTable(
  "CaravanEncounter",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    type: mysqlEnum("type", consts.CARAVAN_ENCOUNTER_TYPES).notNull(),
    status: mysqlEnum("status", consts.CARAVAN_ENCOUNTER_STATUSES).notNull(),
    caravanId: varchar("caravanId", { length: 191 }),
    activeCaravanId: varchar("activeCaravanId", { length: 191 }),
    activeMarkerId: varchar("activeMarkerId", { length: 191 }),
    battleId: varchar("battleId", { length: 191 }),
    leaderId: varchar("leaderId", { length: 191 }),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
    resolvedAt: datetime("resolvedAt", { mode: "date", fsp: 3 }),
  },
  (table) => [
    uniqueIndex("CaravanEncounter_activeCaravanId_key").on(table.activeCaravanId),
    uniqueIndex("CaravanEncounter_activeMarkerId_key").on(table.activeMarkerId),
    index("CaravanEncounter_caravanId_idx").on(table.caravanId),
    index("CaravanEncounter_status_idx").on(table.status),
  ],
);
export type CaravanEncounter = InferSelectModel<typeof caravanEncounter>;

export const tradeRouteRelations = relations(tradeRoute, ({ one, many }) => ({
  villageA: one(village, {
    fields: [tradeRoute.villageIdA],
    references: [village.id],
  }),
  villageB: one(village, {
    fields: [tradeRoute.villageIdB],
    references: [village.id],
  }),
  markers: many(tradeRouteMarker),
}));
export const tradeRouteMarkerRelations = relations(tradeRouteMarker, ({ one }) => ({
  route: one(tradeRoute, {
    fields: [tradeRouteMarker.routeId],
    references: [tradeRoute.id],
  }),
}));

/** Staff-authored Circuit artwork and opponents; matches snapshot their chosen opponent. */
export const kessenGauntlet = mysqlTable("KessenGauntlet", {
  id: varchar("id", { length: 191 }).primaryKey().notNull(),
  revision: int("revision", { unsigned: true }).default(1).notNull(),
  configuration: json("configuration").$type<KessenGauntletConfiguration>().notNull(),
});

/** Private opening loadout, replaced on confirmed lobby changes and consumed by the archive. */
export const pvpArchiveOpening = mysqlTable(
  "PvpArchiveOpening",
  {
    battleId: varchar("battleId", { length: 191 }).primaryKey(),
    version: int("version").notNull(),
    snapshot: mediumBlob("snapshot").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
    dueAt: datetime("dueAt", { mode: "date", fsp: 3 }).notNull(),
  },
  (table) => ({
    due: index("PvpArchiveOpening_due").on(table.dueAt),
    age: index("PvpArchiveOpening_age").on(table.createdAt),
  }),
);

/** A staged compressed file becomes a small permanent receipt after private read-back. */
export const pvpArchive = mysqlTable(
  "PvpArchive",
  {
    digest: varchar("digest", { length: 64 }).primaryKey(),
    firstAt: datetime("firstAt", { mode: "date", fsp: 3 }).notNull(),
    lastAt: datetime("lastAt", { mode: "date", fsp: 3 }).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
    verifiedAt: datetime("verifiedAt", { mode: "date", fsp: 3 }),
    battles: int("battles").notNull(),
    bytes: int("bytes").notNull(),
    fileKey: varchar("fileKey", { length: 255 }),
    payload: mediumBlob("payload"),
  },
  (table) => ({
    pending: index("PvpArchive_pending").on(table.verifiedAt, table.createdAt),
    dates: index("PvpArchive_dates").on(table.firstAt),
  }),
);

/** Staff-authored PvE boss gauntlet; activeSlot enforces at most one ACTIVE Trial at a time. */
export const trial = mysqlTable(
  "Trial",
  {
    id: varchar("id", { length: 191 }).primaryKey().notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    description: text("description").notNull(),
    image: varchar("image", { length: 191 })
      .default(consts.IMG_AVATAR_DEFAULT)
      .notNull(),
    status: mysqlEnum("status", consts.TrialStatuses).default("HIDDEN").notNull(),
    activeSlot: tinyint("activeSlot"),
    startsAt: datetime("startsAt", { mode: "date", fsp: 3 }),
    endsAt: datetime("endsAt", { mode: "date", fsp: 3 }),
    statScalingPercent: double("statScalingPercent").default(10).notNull(),
    tagScalingPercent: double("tagScalingPercent").default(10).notNull(),
    bosses: json("bosses").$type<TrialBossEntry[]>().notNull(),
    levelReward: json("levelReward").$type<ObjectiveRewardType>().notNull(),
    completionReward: json("completionReward").$type<ObjectiveRewardType>().notNull(),
    leaderboardRewards: json("leaderboardRewards")
      .$type<ObjectiveRewardType[]>()
      .notNull(),
    revision: int("revision").default(1).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    activeSlotKey: uniqueIndex("Trial_activeSlot_key").on(table.activeSlot),
    statusIdx: index("Trial_status_idx").on(table.status),
  }),
);
export type Trial = InferSelectModel<typeof trial>;
export type InsertTrial = InferInsertModel<typeof trial>;

/** Per-player progression, reward-claim tracking, and fastest final-boss clear per Trial. */
export const userTrialProgress = mysqlTable(
  "UserTrialProgress",
  {
    trialId: varchar("trialId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    unlockedBossIndex: tinyint("unlockedBossIndex").default(0).notNull(),
    unlockedLevel: tinyint("unlockedLevel").default(1).notNull(),
    clearedLevels: json("clearedLevels").$type<string[]>().notNull(),
    claimedLevels: json("claimedLevels").$type<string[]>().notNull(),
    completedAt: datetime("completedAt", { mode: "date", fsp: 3 }),
    completionRewardClaimed: boolean("completionRewardClaimed")
      .default(false)
      .notNull(),
    bestFinalBossMs: int("bestFinalBossMs"),
    bestFinalBossAt: datetime("bestFinalBossAt", { mode: "date", fsp: 3 }),
    leaderboardRewardClaimed: boolean("leaderboardRewardClaimed")
      .default(false)
      .notNull(),
    version: int("version").default(0).notNull(),
    updatedAt: datetime("updatedAt", { mode: "date", fsp: 3 })
      .default(sql`(CURRENT_TIMESTAMP(3))`)
      .notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.trialId, table.userId] }),
    userIdx: index("UserTrialProgress_userId_idx").on(table.userId),
    leaderboardIdx: index("UserTrialProgress_leaderboard_idx").on(
      table.trialId,
      table.bestFinalBossMs,
      table.bestFinalBossAt,
      table.userId,
    ),
  }),
);
export type UserTrialProgress = InferSelectModel<typeof userTrialProgress>;

export const userTrialProgressRelations = relations(userTrialProgress, ({ one }) => ({
  trial: one(trial, {
    fields: [userTrialProgress.trialId],
    references: [trial.id],
  }),
  user: one(userData, {
    fields: [userTrialProgress.userId],
    references: [userData.userId],
  }),
}));

/** Immutable server-recorded Trial victory receipts, keyed by battleId for idempotent settlement. */
export const trialClearReceipt = mysqlTable(
  "TrialClearReceipt",
  {
    battleId: varchar("battleId", { length: 191 }).primaryKey().notNull(),
    trialId: varchar("trialId", { length: 191 }).notNull(),
    userId: varchar("userId", { length: 191 }).notNull(),
    bossIndex: tinyint("bossIndex").notNull(),
    level: tinyint("level").notNull(),
    isFinalBoss: boolean("isFinalBoss").default(false).notNull(),
    trialRevision: int("trialRevision").notNull(),
    startedAt: datetime("startedAt", { mode: "date", fsp: 3 }).notNull(),
    completedAt: datetime("completedAt", { mode: "date", fsp: 3 }).notNull(),
    elapsedMs: int("elapsedMs").notNull(),
  },
  (table) => ({
    trialFinalIdx: index("TrialClearReceipt_trial_final_idx").on(
      table.trialId,
      table.isFinalBoss,
      table.elapsedMs,
      table.completedAt,
    ),
    userIdx: index("TrialClearReceipt_userId_idx").on(table.userId),
  }),
);
export type TrialClearReceipt = InferSelectModel<typeof trialClearReceipt>;
