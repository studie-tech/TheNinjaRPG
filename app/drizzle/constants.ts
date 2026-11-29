/** Original images shared through posts and conversations. */
export const TAVERN_IMAGE_MAX_SIZE_MB = 4;
export const TAVERN_IMAGE_UPLOAD_DAILY_LIMIT = 50;
/**
 * Upload attempts per rolling day shared by moderated player image destinations
 * (avatars, content artwork, concept art, ANBU, clan and tournament images).
 */
export const AVATAR_UPLOAD_DAILY_LIMIT = 50;

export const OCCUPATIONS = ["GATHERING", "HUNTER", "CRAFTING"] as const;
export const OCCUPATION_SWITCH_DELAY_HOURS = 72;

/** Story guidance: full pointers, hints only, or none beyond "New" badges. */
export const GuidanceLevels = ["FULL", "HINTS", "OFF"] as const;
export type GuidanceLevel = (typeof GuidanceLevels)[number];
export type OccupationType = (typeof OCCUPATIONS)[number];

export const VARIANT_COST_TYPES = [
  "MONEY",
  "REPUTATION",
  "SEICHI_SILVER",
  "VILLAGE_PRESTIGE",
  "VARIANT_TOKEN",
] as const;
export type VariantCostType = (typeof VARIANT_COST_TYPES)[number];

/** Balance paying for each variant currency; VARIANT_TOKEN consumes an item instead. */
export const VARIANT_CURRENCY_FIELD = {
  MONEY: "money",
  REPUTATION: "reputationPoints",
  SEICHI_SILVER: "seichiSilver",
  VILLAGE_PRESTIGE: "villagePrestige",
} as const satisfies Record<Exclude<VariantCostType, "VARIANT_TOKEN">, string>;
export type VariantCurrency = keyof typeof VARIANT_CURRENCY_FIELD;
export type VariantCurrencyField = (typeof VARIANT_CURRENCY_FIELD)[VariantCurrency];

export const MAX_ITEM_VARIANTS = 7;
/** Rows in the sidebar banner of users with the most ranked LP. */
export const STRONGEST_USERS_COUNT = 10;
export const ItemPurchaseLimitPeriods = ["NONE", "DAILY", "WEEKLY", "MONTHLY"] as const;
export const MAX_ITEM_PURCHASE_LIMIT = 100;
export const MAX_ITEM_STACK_SIZE = 9_999;
export const MAX_ITEM_CRAFTING_REQUIREMENT_QUANTITY = MAX_ITEM_STACK_SIZE;
export const MAX_ITEM_SHOP_PURCHASE_QUANTITY = 50;
/** Minimum fraction of the configured Ryo price retained after item-shop discounts. */
export const MIN_ITEM_SHOP_DISCOUNT_FACTOR = 0.05;

export const ActivityStreakTypes = ["RECURRING", "EVENT_PASS"] as const;
export type ActivityStreakType = (typeof ActivityStreakTypes)[number];

export const AUCTION_MAX_DURATION_HOURS = 72;
export const TRADEABLE_CURRENCY_TYPES = ["MONEY", "REPUTATION"] as const;
export type TradeableCurrencyType = (typeof TRADEABLE_CURRENCY_TYPES)[number];

/** Waiting period before a character can be explicitly deleted. */
export const CHARACTER_DELETION_DELAY_DAYS = 2;
/** Verbatim confirmation for self-service timer creation and permanent deletion. */
export const CHARACTER_DELETION_CONFIRMATION = "Delete my character";

/** Parent PIN attempts allowed per window before parental-control saves lock. */
export const PARENTAL_PIN_MAX_ATTEMPTS = 5;
export const PARENTAL_PIN_WINDOW_MINUTES = 15;

export const PollOptionTypes = ["text", "user"] as const;
export type PollOptionType = (typeof PollOptionTypes)[number];
/** Player-suggested options one poll accepts, so its public listing stays bounded. */
export const POLL_MAX_CUSTOM_OPTIONS = 30;
/** Player-suggested options one player may add to a single poll. */
export const POLL_MAX_CUSTOM_OPTIONS_PER_USER = 3;

export const STARTER_VILLAGES = [
  "NONE",
  "SHIROHANA",
  "TSUKIMORI",
  "HYORIN",
  "AKASUMI",
  "AKIKAZE",
] as const;
export type StarterVillage = (typeof STARTER_VILLAGES)[number];

// bbogd.com stopped resolving (Oct 2026); its UserVote column is kept but no longer active
export const ACTIVE_VOTING_SITES = [
  "mmoHub",
  "arenaTop100",
  "topWebGames",
  "topRankinGames",
  "shinobiRank",
  "webGameCharts",
] as const;
/** Player-facing names of the voting sites; the ids stay the vote column keys. */
export const VOTING_SITE_NAMES: Record<(typeof ACTIVE_VOTING_SITES)[number], string> = {
  mmoHub: "MMOHub",
  arenaTop100: "Arena Top 100",
  topWebGames: "Top Web Games",
  topRankinGames: "TopRankinGames",
  shinobiRank: "Shinobi Rank",
  webGameCharts: "Web Game Charts",
};
/** Reputation credited once a day for voting on every active site. */
export const VOTE_REWARD_REPUTATION = 1;

export const GameAssetTypes = [
  "STATIC",
  "ANIMATION",
  "SCENE_BACKGROUND",
  "SCENE_CHARACTER",
  "SFX",
  "MUSIC",
  "CHARACTER",
] as const;
export type GameAssetType = (typeof GameAssetTypes)[number];

// Image orientations
export const IMG_ORIENTATIONS = ["square", "portrait", "landscape"] as const;
export type IMG_ORIENTATION = (typeof IMG_ORIENTATIONS)[number];

// How many seconds to regen a given regen value
export const REGEN_SECONDS = 60;

/** Shared bound for authored title bonuses in validation and the staff editor. */
export const TITLE_MAX_EFFECTS = 20;

export const ContentTypes = [
  "activityStreak",
  "asset",
  "ai",
  "badge",
  "title",
  "bloodline",
  "bloodline_reskin",
  "item",
  "jutsu",
  "jutsu_reskin",
  "mapAsset",
  "mapTerrain",
  "quest",
  "sageMode",
  "user",
  "skillTree",
  "guide",
  "splash",
] as const;
export type ContentType = (typeof ContentTypes)[number];

export const GuideCategories = [
  "getting-started",
  "combat",
  "world",
  "villages",
  "bloodlines",
  "farming",
  "economy",
  "ranks",
  "reference",
] as const;
export type GuideCategory = (typeof GuideCategories)[number];

export const GUIDE_CATEGORY_LABELS: Record<GuideCategory, string> = {
  "getting-started": "Getting Started",
  combat: "Combat",
  world: "World & Travel",
  villages: "Villages",
  bloodlines: "Bloodlines",
  farming: "Farming",
  economy: "Economy",
  ranks: "Ranks",
  reference: "Reference",
};

/** Hub and tab order. Kept separate from `GuideCategories` so the SQL enum does not change. */
export const GUIDE_HUB_CATEGORY_ORDER: GuideCategory[] = [
  "getting-started",
  "combat",
  "world",
  "villages",
  "economy",
  "ranks",
  "bloodlines",
  "farming",
  "reference",
];

export const GUIDE_RESERVED_SLUGS = ["edit", "new"] as const;

// Worldgen also keeps reserved sectors on land, so changing this list requires
// regenerating src/data/hexasphere.json (see getWorldProtectedLandSectors).
export const MAP_RESERVED_SECTORS = [
  73, 72, 75, 78, 275, 279, 201, 183, 272, 264, 270, 308, 289, 259, 260, 253, 304, 307,
  283, 284, 340, 334, 330, 331, 332, 337, 342, 336, 341, 335, 113, 109, 443,
  // Home of the starter quest's puppy (migration 0038). Reserved so a shrine,
  // war or clan hideout cannot take the sector the tutorial sends every new
  // player into.
  227,
];
export const MAP_SECTOR_ID_MIN = 0;
// Cylindrical longitude/latitude sector grid. East/west wraps; the north and
// south edges terminate at 25-degree non-navigable polar caps. 72 * 27 preserves
// the existing 1,944 sector ids so database references do not need remapping.
export const MAP_WORLD_COLUMNS = 72;
export const MAP_WORLD_ROWS = 27;
export const MAP_NAVIGABLE_LATITUDE_LIMIT = 65;
export const MAP_TOTAL_SECTORS = MAP_WORLD_COLUMNS * MAP_WORLD_ROWS;
export const MAP_SECTOR_ID_MAX = MAP_TOTAL_SECTORS - 1;
// Saved travel pins kept per player, and the length of their labels.
export const MAX_TRAVEL_PINS = 20;
export const MAX_TRAVEL_PIN_LABEL_LENGTH = 40;
export const MAP_WAKE_ISLAND_SECTOR = 222;
// When true, PvP combat attacks are blocked for everyone in the Wake Island sector.
// Robbery, farming and crafting restrictions on Wake Island are independent of this.
export const WAKE_ISLAND_PVP_PROTECTION = false;
export const MAP_WAR_TORN_BATTLEGROUND_SECTOR = 335;
export const RESOURCE_SILO_POINTS_REQUIRED = 60;
export const RESOURCE_SILO_WIN_POINTS = 10;
export const RESOURCE_SILO_LOSS_POINTS = 5;
export const RESOURCE_SILO_RESPAWN_COST = 40000;
export const RESOURCE_SILO_INTERVAL_HOURS = 3;
export const RESOURCE_SILO_DURATION_HOURS = 1;
export const MAP_WAR_TORN_BATTLEGROUND_COLOR = "#dc2626";
export const MAP_GLOBAL_TRAVEL_TIME_CAP_SECS = 10;
export const SECTOR_MAP_MAX_DIMENSION = 64;
export const SECTOR_MAP_VERSION = 1;

export const SectorMapStatuses = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export type SectorMapStatus = (typeof SectorMapStatuses)[number];

/** Absolute character-level ceiling, including earned Elite Jonin milestones. */
export const MAX_PLAYER_LEVEL = 110;
/** XP progression stops here; higher Elite Jonin levels require milestones. */
export const MAX_EXPERIENCE_LEVEL = 100;
/** Elite Jonin use a rank-based bracket independently of their accumulated XP. */
export const ELITE_JONIN_BRACKET = 8;
/** Inclusive upper bound shared by bracket filters and displays. */
export const MAX_PVP_BRACKET = ELITE_JONIN_BRACKET;
// XP Bracket system — maps experience to protection tiers for PvP eligibility.
// Bracket 0 is reserved for Academy students & Genin (RANKS_RESTRICTED_FROM_PVP).
export const XP_BRACKETS = [
  { bracket: 1, min: 0, max: 500_000 },
  { bracket: 2, min: 500_001, max: 1_000_000 },
  { bracket: 3, min: 1_000_001, max: 1_500_000 },
  { bracket: 4, min: 1_500_001, max: 2_000_000 },
  { bracket: 5, min: 2_000_001, max: 2_500_000 },
  { bracket: 6, min: 2_500_001, max: 3_000_000 },
  { bracket: 7, min: 3_000_001, max: Infinity },
] as const;
export const PLAYER_LEVEL_XP_BASE_FACTOR = 500;
export const PLAYER_LEVEL_XP_HIGH_FACTOR = 950;
export const PLAYER_LEVEL_XP_HIGH_THRESHOLD = 80;

/** Active seconds of bracket exposure after PvP, shrine attacks or war missions; paused in combat. */
export const BRACKET_IMMUNITY_LIFT_SECS = 1800;

/** Seconds of war participation after starting a war mission, wartime PvP or a shrine attack. */
export const WAR_PARTICIPANT_SECS = 7200; // 2 hours
/** Days a war kill row is kept after its kill, regardless of the war's state. */
export const WAR_KILL_RETENTION_DAYS = 30;

/** Retain only opt-in item movements and quest rolls for staff investigations. */
export const ITEM_HISTORY_DAYS = 90;
export const ITEM_HISTORY_KINDS = [
  "ROLL_MISS",
  "OFFER",
  "GRANT",
  "REWARD",
  "CONSUME",
  "AUCTION",
  "TRADE",
  "SALE",
  "DELETE",
  "PURCHASE",
  "ADJUST",
  "STAFF_GRANT",
] as const;

export const CoreVillages = [
  "Shirohana",
  "Tsukimori",
  "Hyorin",
  "Akasumi",
  "Akikaze",
] as const;

export const LegacyVillageNames = ["Shine", "Glacier", "Shroud", "Current"] as const;

export const BUILDING_UPGRADE_BASE_COST = 200_000;
export const BUILDING_UPGRADE_PER_LEVEL_COST = 150_000;
export const VILLAGE_STRUCTURE_UPGRADE_BASE_COST = 100_000;
export const VILLAGE_STRUCTURE_UPGRADE_PER_LEVEL_COST = 50_000;
export const VILLAGE_STRUCTURE_MONTHLY_COST = 100_000;
export const VILLAGE_MAINTAINED_STRUCTURE_ROUTES = [
  "/anbu",
  "/bank",
  "/battlearena",
  "/clanhall",
  "/home",
  "/hospital",
  "/itemshop",
  "/missionhall",
  "/ramenshop",
  "/townhall",
  "/traininggrounds",
  "/warehouse",
] as const;
/** Shared-progress objectives only a village mission can carry. */
export const VILLAGE_MISSION_ONLY_TASKS = [
  "siege_operation",
  "combined_mission_effort",
] as const;
export const VILLAGE_MISSION_TASKS = [
  "pvp_kills",
  "siege_operation",
  "combined_mission_effort",
  "d_missions_total",
  "c_missions_total",
  "b_missions_total",
  "a_missions_total",
] as const;
export type VillageMissionTask = (typeof VILLAGE_MISSION_TASKS)[number];
export const VILLAGE_MISSION_RANK_POINTS = { D: 1, C: 3, B: 7, A: 14 } as const;

export const HOSPITAL_BASE_HEAL_SECONDS = 600;
export const HOSPITAL_RYO_PER_100_HP = 400;

export const LetterRanks = ["D", "C", "B", "A", "S", "H"] as const;
export type LetterRank = (typeof LetterRanks)[number];

export const LOG_TYPES = [
  "ai",
  "badge",
  "title",
  "battleAction",
  "bloodline",
  "clan",
  "gameAsset",
  "guide",
  "item",
  "jutsu",
  "poll",
  "quest",
  "user",
  "userjutsu",
  "village",
  "villageStructure",
  "war",
] as const;
export type LogType = (typeof LOG_TYPES)[number];

// Content review: suggested content changes from the scheduled audit and staff, decided in
// /manual/review. See app/src/libs/contentReview/.

/** What a suggestion improves; the review desk filters by it. */
export const ContentProposalCategories = [
  "GRAMMAR",
  "BALANCE",
  "SOUND",
  "ANIMATION",
  "VISUAL",
  "CONSISTENCY",
  "NEW_CONTENT",
] as const;
export type ContentProposalCategory = (typeof ContentProposalCategories)[number];
/**
 * A suggestion is PENDING until a reviewer applies or rejects it, OUTDATED when an entity it
 * rests on changes or its usage data expires first, and REVERTED once its change is undone.
 */
export const ContentProposalStatuses = [
  "PENDING",
  "APPLIED",
  "REJECTED",
  "OUTDATED",
  "REVERTED",
] as const;
export type ContentProposalStatus = (typeof ContentProposalStatuses)[number];
/** AGENT for the content audit, STAFF for a suggestion made from the manual. */
export const ContentProposalSources = ["AGENT", "STAFF"] as const;
export type ContentProposalSource = (typeof ContentProposalSources)[number];
/** Content a suggestion can change or create. */
export const ContentProposalEntityTypes = [
  "JUTSU",
  "ITEM",
  "BLOODLINE",
  "QUEST",
  "BADGE",
  "TITLE",
  "GAME_ASSET",
  "AI",
  "SPLASH",
] as const;
export type ContentProposalEntityType = (typeof ContentProposalEntityTypes)[number];
/** Whether a change edits an existing entity or creates a new one. */
export const ContentProposalOperations = ["UPDATE", "CREATE"] as const;
/** TARGET entities are the ones a suggestion changes; CONTEXT entities only informed it. */
export const ContentProposalBasisRoles = ["TARGET", "CONTEXT"] as const;
/** Where a media candidate comes from: the asset library, Epidemic Sound or a generation. */
export const ContentProposalMediaSources = [
  "CATALOG",
  "EPIDEMIC",
  "GENERATED",
] as const;
/** Sounds and animations fill a field with an asset id, images with an image URL. */
export const ContentProposalMediaKinds = ["SFX", "ANIMATION", "IMAGE"] as const;
export type ContentProposalMediaKind = (typeof ContentProposalMediaKinds)[number];
/** Why a reviewer rejected a suggestion; the next audit reads it. */
export const ContentProposalRejectReasons = [
  "NOT_AN_IMPROVEMENT",
  "FACTUALLY_WRONG",
  "STYLE_MISMATCH",
  "WRONG_CHANGE",
  "OTHER",
] as const;
export type ContentProposalRejectReason = (typeof ContentProposalRejectReasons)[number];
/** What one audit run concentrates on; a rotating run takes the next one in this order. */
export const ContentAuditFocuses = [
  "grammar",
  "balance",
  "sound",
  "animation",
  "visual",
  "consistency",
  "new_content",
  "splash",
] as const;
export type ContentAuditFocus = (typeof ContentAuditFocuses)[number];
/** Hours between scheduled audit runs; the cron in .github/workflows/content-audit.yml. */
export const CONTENT_AUDIT_INTERVAL_HOURS = 3;
/** Maximum number of live entries in the combined announcement and daily-reward dialog. */
export const SPLASH_MAX_VISIBLE = 10;
/** Rejected and outdated suggestions are removed this long after they were decided. */
export const CONTENT_PROPOSAL_RETENTION_DAYS = 90;
/** Suggestions resting on usage statistics go out of date after this many days. */
export const CONTENT_PROPOSAL_EVIDENCE_DAYS = 14;
/** Most entities one audit suggestion may list as its basis. */
export const CONTENT_PROPOSAL_MAX_BASIS = 25;
/** Most media candidates offered for one field. */
export const CONTENT_PROPOSAL_MAX_CANDIDATES = 3;
/** Epidemic Sound searches one audit run may make; they cost API quota. */
export const CONTENT_AUDIT_MAX_SOUND_SEARCHES = 3;
/** Replicate generations one audit run may request; they cost money. */
export const CONTENT_AUDIT_MAX_GENERATIONS = 2;
/** Most suggestions one bulk approval takes. */
export const CONTENT_REVIEW_BULK_LIMIT = 25;
/** Length bounds of a suggestion's title and rationale, and the longest rejection note. */
export const CONTENT_PROPOSAL_TITLE_LENGTH = { min: 3, max: 120 } as const;
export const CONTENT_PROPOSAL_RATIONALE_LENGTH = { min: 10, max: 4000 } as const;
export const CONTENT_PROPOSAL_NOTE_MAX_LENGTH = 500;
/** Sound effects one search in the SFX picker returns. */
export const CONTENT_REVIEW_SFX_SEARCH_RESULTS = 12;

export const StatTypes = [
  "None",
  "Ninjutsu",
  "Genjutsu",
  "Taijutsu",
  "Bukijutsu",
] as const;
export type StatType = (typeof StatTypes)[number];

export const MasteryTypes = [
  "Ninjutsu",
  "Genjutsu",
  "Taijutsu",
  "Bukijutsu",
  "Bloodline",
  "Sage",
] as const;
export type MasteryType = (typeof MasteryTypes)[number];

/** Display names of the unified combat stats that increasestat/decreasestat move. */
export const CombatStatTypes = ["Offence", "Defence"] as const;
export type CombatStatType = (typeof CombatStatTypes)[number];

export const GeneralTypes = [
  "Highest",
  "Strength",
  "Intelligence",
  "Willpower",
  "Speed",
] as const;
export type GeneralType = (typeof GeneralTypes)[number];

export const AdjustableBasicActions = [
  "basicAttack",
  "basicHeal",
  "meditate",
  "offensiveStance",
  "defensiveStance",
  "move",
  "replacementTechnique",
  "clear",
  "cleanse",
] as const;
export type AdjustableBasicAction = (typeof AdjustableBasicActions)[number];

export const PoolTypes = ["Health", "Chakra", "Stamina"] as const;
export const MaxPoolTypes = [...PoolTypes, "Energy"] as const;
export type PoolType = (typeof PoolTypes)[number];

export const ItemRarities = ["COMMON", "RARE", "EPIC", "LEGENDARY"] as const;
export type ItemRarity = (typeof ItemRarities)[number];
/** Most backpack stacks one bulk sell or drop request may remove. */
export const MAX_BULK_SELL_ITEMS = 100;
/** Rarities a bulk sell names again in a second confirmation before they go. */
export const BULK_SELL_WARN_RARITIES: readonly ItemRarity[] = [
  "RARE",
  "EPIC",
  "LEGENDARY",
];

export const ItemSlotTypes = [
  "HEAD",
  "CHEST",
  "LEGS",
  "FEET",
  "HAND",
  "THROWN",
  "ITEM",
  "WAIST",
  "KEYSTONE",
  "NONE",
] as const;

export const StructureRoutes = [
  "",
  "/academy",
  "/adminbuilding",
  "/anbu",
  "/bank",
  "/battlearena",
  "/blackmarket",
  "/clanhall",
  "/dungeon",
  "/globalanbuhq",
  "/home",
  "/hospital",
  "/itemshop",
  "/missionhall",
  "/ramenshop",
  "/science",
  "/pets",
  "/souvenirs",
  "/townhall",
  "/traininggrounds",
  "/occupation",
  "/auctionhouse",
  "/warehouse",
] as const;
export type StructureRoute = (typeof StructureRoutes)[number];

/** Shared dungeon limits for content validation, party commands, combat and player-facing rules. */
export const MIN_PARTY_PLAYERS = 1;
export const MAX_PARTY_PLAYERS = 8;
export const DEFAULT_PARTY_PLAYERS = 3;
/** Bound the attack-protected wait for an unstarted dungeon squad. */
export const DUNGEON_LOBBY_SECONDS = 15 * 60;
/** Owned companions occupy the other combat slots in a solo dungeon squad. */
export const DUNGEON_SOLO_PETS = 2;
export const DUNGEON_RUN_SECONDS = 60 * 60;
export const DUNGEON_MAX_TIERS = 4;
export const DUNGEON_FLOORS_PER_TIER = 5;
export const DUNGEON_MAX_WAVES = 5;
export const QUEST_MAX_PROTECTED_ALLIES = 3;
export const QUEST_MAX_PROTECTION_ROUNDS = 100;
export const QUEST_MAX_ATTACKER_WAVES = 5;
export const QUEST_MAX_ATTACKERS = 10;
export const ENCOUNTER_MAX_WAVE_DELAY_ROUNDS = 20;
export const DUNGEON_MAX_MOBS = 10;
/** Maximum authored completion-drop entries per definition. */
export const DUNGEON_MAX_DROPS = 100;
/** Maximum copies granted by one successful completion drop. */
export const DUNGEON_MAX_REWARD_QUANTITY = 100;
/** Worst-case inventory delivery per member, including multiplied package contents. */
export const DUNGEON_MAX_GRANTED_ITEMS = 2_000;
/** Scalar payout ceiling shared by direct and multiplied package rewards. */
export const DUNGEON_MAX_REWARD_AMOUNT = 1e9;
export const DUNGEON_INACTIVE_ROUNDS = 3;

export const ItemSlots = [
  "HEAD",
  "CHEST",
  "LEGS",
  "FEET",
  "HAND_1",
  "HAND_2",
  "THROWN",
  "WAIST",
  "KEYSTONE",
  "ITEM_1",
  "ITEM_2",
  "ITEM_3",
  "ITEM_4",
  "ITEM_5",
  "ITEM_6",
  "NONE",
] as const;
export type ItemSlot = (typeof ItemSlots)[number];

export const AutomoderationCategories = [
  "comment",
  "privateMessage",
  "forumPost",
  "userReport",
  "userNindo",
  "clanOrder",
  "anbuOrder",
  "kageOrder",
  "userAvatar",
] as const;
export type AutomoderationCategory = (typeof AutomoderationCategories)[number];

// Forum pagination
export const FORUM_BOARD_THREADS_PER_PAGE = 20;
/** Threads per page in game-destination forums; the first page is server-rendered. */
export const FANCY_FORUM_THREADS_PER_PAGE = 10;
/** Posts per page in a forum thread. The thread route server-renders this many. */
export const FORUM_THREAD_POSTS_PER_PAGE = 10;

export const UserRoles = [
  "USER",
  "OWNER",
  "CODING-ADMIN",
  "CONTENT-ADMIN",
  "EVENT-ADMIN",
  "MODERATOR-ADMIN",
  "HEAD_MODERATOR",
  "MODERATOR",
  "JR_MODERATOR",
  "HEAD_CONTENT",
  "HEAD_BALANCE",
  "CONTENT",
  "BALANCE",
  "HEAD_EVENT",
  "EVENT",
  "CODER",
] as const;
export type UserRole = (typeof UserRoles)[number];

/** Minimum progression rank for skill-tree access in UI and server guards. */
export const SKILL_TREE_REQUIRED_RANK: UserRank = "CHUNIN";

// Staff Applications
export const StaffApplicationStates = ["PENDING", "APPROVED", "REJECTED"] as const;
export type StaffApplicationState = (typeof StaffApplicationStates)[number];

// Approval groups required for promotion
export const StaffApprovalGroups = [
  "EVENT-ADMIN",
  "CODING-ADMIN",
  "MODERATOR-ADMIN",
  "CONTENT-ADMIN",
] as const satisfies readonly UserRole[];
export type StaffApprovalGroup = (typeof StaffApprovalGroups)[number];

/** Type guard to check if a UserRole is a StaffApprovalGroup */
export const isStaffApprovalGroup = (role: UserRole): role is StaffApprovalGroup => {
  return (StaffApprovalGroups as readonly string[]).includes(role);
};

// Per-group approval decision states
export const StaffApplicationApprovalStates = ["APPROVED", "REJECTED"] as const;

// Roles users are allowed to apply for
export const StaffApplicationTargetRoles = [
  "CONTENT",
  "BALANCE",
  "HEAD_CONTENT",
  "HEAD_BALANCE",
  "CODER",
  "EVENT",
  "HEAD_EVENT",
  "JR_MODERATOR",
  "MODERATOR",
  "HEAD_MODERATOR",
] as const satisfies readonly UserRole[];
export type StaffApplicationTargetRole = (typeof StaffApplicationTargetRoles)[number];

/** How long an open solo game can hold protection without reporting in. */
export const MINIGAME_PROTECTION_SECONDS = 300;
export const MINIGAME_RENEW_INTERVAL_MS = 90_000;

export const UserStatuses = [
  "AWAKE",
  "HOSPITALIZED",
  "TRAVEL",
  "BATTLE",
  "QUEUED",
  "ASLEEP",
] as const;
export type UserStatus = (typeof UserStatuses)[number];

/**
 * Federal support tiers from lowest to highest; a tier's position is its rank. DIAMOND is
 * sold through PayPal, Stripe and the app stores like the other tiers, but has no reputation
 * price or upgrade path.
 */
export const FederalStatuses = ["NONE", "NORMAL", "SILVER", "GOLD", "DIAMOND"] as const;
export type FederalStatus = (typeof FederalStatuses)[number];

/** Largest supported AI footprint radius, in hexes. */
export const AI_BATTLE_FOOTPRINT_MAX_RADIUS = 2;

/**
 * Which way an AI's avatar artwork points. Combat mirrors the sprite when the
 * opponent it should look at sits on the opposite side of the battlefield.
 */
export const AvatarFacings = ["left", "right"] as const;
export type AvatarFacing = (typeof AvatarFacings)[number];

/** Bound character atlas downloads, decoded memory and loop duration. */
export const SPRITE_ANIMATION_LIMITS = {
  frames: 192,
  cells: 192,
  seconds: 16,
} as const;

/** Life of a staff sprite request, from gameasset.dev's queue to the shared library. */
export const SpriteGenerationStatuses = [
  "QUEUED",
  "PROCESSING",
  "PREPARING",
  "READY",
  "ACCEPTED",
  "DISCARDED",
  "FAILED",
] as const;
export type SpriteGenerationStatus = (typeof SpriteGenerationStatuses)[number];
/** The loop kinds gameasset.dev understands; everything but idle and move is custom. */
export const SpriteGenerationMotions = ["idle", "move", "custom"] as const;
export type SpriteGenerationMotion = (typeof SpriteGenerationMotions)[number];

export const UserRanks = [
  "STUDENT",
  "GENIN",
  "CHUNIN",
  "JONIN",
  "ELITE JONIN",
  "NONE",
] as const;
export type UserRank = (typeof UserRanks)[number];
/**
 * The shinobi progression, lowest first. Village offices do not affect progression.
 */
export const USER_RANK_ORDER: UserRank[] = [
  "STUDENT",
  "GENIN",
  "CHUNIN",
  "JONIN",
  "ELITE JONIN",
];

export const EMAIL_REMINDER_EXPERIENCE_REWARD = 10_000;

/** Shared availability gate for companion combat, including saved opt-in settings. */
export const PET_BATTLE_CONFIG = {
  enabled: true,
  battleTypes: ["QUEST"] as readonly BattleType[],
};
export const PET_BASE_STAT = 10;
/** Ryo charged once per successful same-species assigned-XP transfer. */
export const PET_EXPERIENCE_TRANSFER_COST = 1_000_000;
/** Maximum percentage of a source companion's assigned XP movable per transfer. */
export const PET_EXPERIENCE_TRANSFER_MAX_PERCENT = 70;
/** Species choose a fixed acquisition value or a weighted acquisition roll. */
export const PetPotentialModes = ["FIXED", "RANDOM"] as const;
/**
 * Potential raises rank-based training ceilings by at most fifty percent.
 * Species weights are relative and normalized within their enabled range.
 */
export const PET_POTENTIAL_TIERS = [
  { value: 1, title: "Modest", capMultiplier: 1, weight: 70 },
  { value: 2, title: "Promising", capMultiplier: 1.125, weight: 50 },
  { value: 3, title: "Gifted", capMultiplier: 1.25, weight: 20 },
  { value: 4, title: "Exceptional", capMultiplier: 1.375, weight: 10 },
  { value: 5, title: "Perfect", capMultiplier: 1.5, weight: 2 },
] as const;
export const PET_REPLACEMENT_COST = 30;
export const PET_MAX_COLLECTION_SLOTS = 6;
export const PET_COLLECTION_SLOT_COST = 20;
export const PET_SEICHI_SILVER_COST = 50;
export const PetPaymentCurrencies = ["REPUTATION", "SEICHI_SILVER"] as const;
export type PetPaymentCurrency = (typeof PetPaymentCurrencies)[number];
/** Supporter capacity is temporary; purchased collection slots remain permanent. */
export const PET_FED_COLLECTION_SLOTS: Record<FederalStatus, number> = {
  NONE: 0,
  NORMAL: 1,
  SILVER: 2,
  GOLD: 3,
  DIAMOND: 4,
};
export const PET_MAX_ABILITY_SLOTS = 6;
export const PET_MAX_CONSUME_PETS = 1;
/** Longest companion name players can choose. */
export const PET_NAME_MAX_LENGTH = 40;
export const PET_TASK_MIN_RANK = 5;
export const PET_TASK_MAX_MINUTES = 7 * 24 * 60;
export const PET_FEED_EXPERIENCE_BY_RARITY: Record<ItemRarity, number> = {
  COMMON: 500,
  RARE: 750,
  EPIC: 1000,
  LEGENDARY: 1200,
};
/** Rolling cooldown between companion meals. */
export const PET_FEED_COOLDOWN_HOURS = 3;
export const PetRarities = ["COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY"] as const;
export type PetRarity = (typeof PetRarities)[number];
export const PET_ABILITY_SLOTS_BY_RARITY: Record<PetRarity, number> = {
  COMMON: 2,
  UNCOMMON: 3,
  RARE: 4,
  EPIC: 5,
  LEGENDARY: 6,
};
export const PetRoles = ["SUPPORT", "HEALER", "ASSAULT"] as const;
/** Species passives either empower both bonded actors or trigger on their enemy hits. */
export const PetSkillTargets = ["SELF", "ENEMIES"] as const;
/** Later supporter choices use these rarity weights; earlier choices remain shared. */
export const PET_SPECIES_RARITY_WEIGHTS: Record<
  FederalStatus,
  Record<PetRarity, number>
> = {
  NONE: { COMMON: 7000, UNCOMMON: 2200, RARE: 600, EPIC: 170, LEGENDARY: 30 },
  NORMAL: { COMMON: 6000, UNCOMMON: 2500, RARE: 1000, EPIC: 400, LEGENDARY: 100 },
  SILVER: { COMMON: 5000, UNCOMMON: 2800, RARE: 1500, EPIC: 550, LEGENDARY: 150 },
  GOLD: { COMMON: 4000, UNCOMMON: 3000, RARE: 2000, EPIC: 750, LEGENDARY: 250 },
  DIAMOND: { COMMON: 4000, UNCOMMON: 3000, RARE: 2000, EPIC: 750, LEGENDARY: 250 },
};
/** Image attempts per evolution rank, including its initial generation. */
export const PET_MAX_GENERATION_ATTEMPTS = 3;
export const PET_GENERATION_LEASE_MS = 15 * 60 * 1000;
export const PET_GENERATION_TIMEOUT_MS = 4 * 60 * 1000;
export const PET_GENERATION_RETRY_MS = 60 * 1000;
/** Usual time from an appearance request to its accepted portrait; paces the painting progress. */
export const PET_GENERATION_EXPECTED_MS = 20 * 1000;
/** Image providers for companion art; the GameSetting row stores the array index, absent = GPT. */
export const PetArtProviders = ["GPT", "NANO_BANANA"] as const;
export type PetArtProvider = (typeof PetArtProviders)[number];
export const PET_ART_PROVIDER_SETTING = "petArtProvider";
export const PET_SANCTUARY_NAME = "Bondkeeper Sanctuary";
export const PET_SANCTUARY_LORE =
  "Beneath Wake Island's wind-bent cedars, the Bondkeepers shelter creatures touched by Seichi's wandering chakra. Their sanctuary was founded after the island's keepers learned that a willing pact could steady both shinobi and beast. No creature is bought or bound here: choose the signs of the companion you hope to meet, and the keepers will guide your first bond. A released companion returns to the sanctuary's wild groves.";
export const PET_OPTION_COUNTS: Record<FederalStatus, number> = {
  NONE: 3,
  NORMAL: 5,
  SILVER: 6,
  GOLD: 8,
  DIAMOND: 8,
};
export const PetSpawnPositions = ["BEHIND", "LEFT", "RIGHT", "FRONT"] as const;
export type PetSpawnPosition = (typeof PetSpawnPositions)[number];
export const PetGenerationStatuses = [
  "PENDING",
  "GENERATING",
  "READY",
  "FAILED",
] as const;
/** Companion sex; drives sex-specific art (e.g. a lion's mane). Pets adopted before it existed store NULL. */
export const PetGenders = ["MALE", "FEMALE"] as const;
export type PetGender = (typeof PetGenders)[number];
export const PET_GENDER_LABELS: Record<PetGender, string> = {
  MALE: "Male",
  FEMALE: "Female",
};
/**
 * Owners may set or change a companion's gender in its settings until this instant.
 * TODO: after this cutoff the gender edit control (PetProfile settings, updatePet gender
 * field and isPetGenderEditable) can be removed; adoption keeps the required choice.
 */
export const PET_GENDER_EDIT_UNTIL = new Date("2026-11-26T00:00:00Z");

/** Pet progression follows the player experience curve at each previous rank's level cap. */
export const PET_RANKS = [
  {
    rank: 1,
    name: "Companion",
    minUserRank: "STUDENT",
    levelCap: 5,
    experienceRequired: 0,
  },
  {
    rank: 2,
    name: "Scout",
    minUserRank: "GENIN",
    levelCap: 10,
    experienceRequired: 7500,
  },
  {
    rank: 3,
    name: "Tracker",
    minUserRank: "GENIN",
    levelCap: 15,
    experienceRequired: 27500,
  },
  {
    rank: 4,
    name: "Guardian",
    minUserRank: "CHUNIN",
    levelCap: 20,
    experienceRequired: 60000,
  },
  {
    rank: 5,
    name: "Hunter",
    minUserRank: "CHUNIN",
    levelCap: 30,
    experienceRequired: 105000,
  },
  {
    rank: 6,
    name: "Warden",
    minUserRank: "JONIN",
    levelCap: 40,
    experienceRequired: 232500,
  },
  {
    rank: 7,
    name: "Sentinel",
    minUserRank: "JONIN",
    levelCap: 50,
    experienceRequired: 410000,
  },
  {
    rank: 8,
    name: "Mythic",
    minUserRank: "ELITE JONIN",
    levelCap: 60,
    experienceRequired: 637500,
  },
  {
    rank: 9,
    name: "Sovereign",
    minUserRank: "ELITE JONIN",
    levelCap: 80,
    experienceRequired: 915000,
  },
  {
    rank: 10,
    name: "Celestial",
    minUserRank: "ELITE JONIN",
    levelCap: 100,
    experienceRequired: 1620000,
  },
] as const satisfies readonly {
  rank: number;
  name: string;
  minUserRank: UserRank;
  levelCap: number;
  experienceRequired: number;
}[];

export const ItemTypes = [
  "WEAPON",
  "CONSUMABLE",
  "ARMOR",
  "ACCESSORY",
  "MATERIAL",
  "COOKING",
  "MEAL",
  "KEYSTONE",
  "CRYSTAL",
  "FURNITURE",
  "COSMETIC",
  "CARD",
  "OTHER",
] as const;
export type ItemType = (typeof ItemTypes)[number];

/** Item types that never enter combat, so they need no effects or effect assets. */
export const NonBattleItemTypes = [
  "MATERIAL",
  "COOKING",
  "CRYSTAL",
  "FURNITURE",
  "COSMETIC",
  "CARD",
] as const satisfies readonly ItemType[];
/** Description of a newly created item until staff replace it. */
export const DEFAULT_ITEM_DESCRIPTION = "New item description";
/** Shortest jutsu and bloodline description the content checks accept. */
export const MIN_CONTENT_DESCRIPTION_LENGTH = 50;
export const NonActionItemTypes: ItemType[] = [
  "MEAL",
  "MATERIAL",
  "COOKING",
  "CRYSTAL",
  "ARMOR",
  "ACCESSORY",
  "KEYSTONE",
  "FURNITURE",
  "COSMETIC",
  "CARD",
];

export const BanStates = [
  "UNVIEWED",
  "REPORT_CLEARED",
  "BAN_ACTIVATED",
  "SILENCE_ACTIVATED",
  "TIMEOUT_ACTIVATED",
  "BAN_ESCALATED",
  "SILENCE_ESCALATED",
  "OFFICIAL_WARNING",
  "TRADE_BAN_ACTIVATED",
] as const;
export type BanState = (typeof BanStates)[number];

/** Report states that enforce a ban; an escalated ban stays in force until an admin decides. */
export const ActiveBanStates: BanState[] = ["BAN_ACTIVATED", "BAN_ESCALATED"];

/** Report states that enforce a silence; a timeout is a short silence. Bans do not count. */
export const ActiveSilenceStates: BanState[] = [
  "SILENCE_ACTIVATED",
  "TIMEOUT_ACTIVATED",
];

/** Sanctions that outlive a deleted account; timeouts count as silences. */
export const SanctionTombstoneTypes = ["BAN", "SILENCE"] as const;
export type SanctionTombstoneType = (typeof SanctionTombstoneTypes)[number];

export const TERR_BOT_ID = "iDoQgjrffFd81z8dCYdw7";

export const TimeUnits = ["minutes", "hours", "days", "weeks", "months"] as const;
export type TimeUnit = (typeof TimeUnits)[number];

export const WeaponTypes = [
  "STAFF",
  "AXE",
  "FIST_WEAPON",
  "SHURIKEN",
  "SICKLE",
  "DAGGER",
  "SWORD",
  "POLEARM",
  "FLAIL",
  "CHAIN",
  "FAN",
  "BOW",
  "HAMMER",
  "NONE",
] as const;

export const AttackTargets = [
  "SELF",
  "OTHER_USER",
  "OPPONENT",
  "ALLY",
  "CHARACTER",
  "GROUND",
  "EMPTY_GROUND",
] as const;
export type AttackTarget = (typeof AttackTargets)[number];

// Targets for passive skill tree effects applied on battle start
export const SkillTreeTargets = ["SELF", "ENEMIES", "ALLIES"] as const;
export type SkillTreeTarget = (typeof SkillTreeTargets)[number];

// Durability config
export const DURABILITY_MAX_DEFAULT = 100;
export const DURABILITY_USABILITY_THR = 0;
export const DURABILITY_POINT_PRICE_PERCENT = 0.1;
// Repair price per durability-point percent, by rarity.
export const ITEM_REPAIR_BASE_COST: Record<ItemRarity, number> = {
  COMMON: 50,
  RARE: 200,
  EPIC: 400,
  LEGENDARY: 800,
};
// Selling discount off the item cost before other discounts, and the cap on all of them.
export const ITEM_SELL_BASE_DISCOUNT_PERC = 80;
export const ITEM_SELL_MAX_DISCOUNT_PERC = 95;

// Skill Tree Entry Types
export const SkillTreeEntryTypes = ["DEFAULT", "SPECIAL"] as const;

/** Maximum extra columns or rows on each side of a method's default footprint. */
export const MAX_METHOD_SIZE = 10;

export const AttackMethods = [
  "SINGLE",
  "ALL",
  "AOE_CIRCLE_SPAWN",
  "AOE_LINE_SHOOT",
  "AOE_WALL_SHOOT",
  "AOE_LARGE_WALL_SHOOT",
  "AOE_CIRCLE_SHOOT",
  "AOE_SPIRAL_SHOOT",
  "COORDINATES",
] as const;
export type AttackMethod = (typeof AttackMethods)[number];

export const JutsuTypes = [
  "NORMAL",
  "SPECIAL",
  "BLOODLINE",
  "FORBIDDEN",
  "LOYALTY",
  "CLAN",
  "EVENT",
  "AI",
  "PETS",
] as const;
export type JutsuType = (typeof JutsuTypes)[number];

/** Jutsu types that cannot be initially learned via training grounds (leveling owned ones is allowed). */
export const JUTSU_TRAIN_TO_LEARN_RESTRICTED_TYPES = [
  "EVENT",
  "LOYALTY",
  "SPECIAL",
  "FORBIDDEN",
] as const satisfies readonly JutsuType[];

export const CombatStatNames = [
  "offence",
  "defence",
  "intelligence",
  "speed",
  "willpower",
  "strength",
] as const;
export type CombatStatName = (typeof CombatStatNames)[number];

export const MasteryNames = [
  "ninjutsuMastery",
  "genjutsuMastery",
  "taijutsuMastery",
  "bukijutsuMastery",
  "bloodlineMastery",
  "sageMastery",
] as const;
export type MasteryName = (typeof MasteryNames)[number];

/** Disciplines sharing the earned mastery total cap; Bloodline and Sage progress independently. */
export const CappedMasteryNames = MasteryNames.filter(
  (stat) => stat !== "bloodlineMastery" && stat !== "sageMastery",
);

export const UserStatNames = [...CombatStatNames, ...MasteryNames] as const;
export type UserStatName = (typeof UserStatNames)[number];

/** How a battle ended for one fighter. */
export const BattleOutcomes = ["Won", "Lost", "Draw", "Fled"] as const;
export type BattleOutcome = (typeof BattleOutcomes)[number];

export const BattleTypes = [
  "ARENA",
  "COMBAT",
  "SPARRING",
  "KAGE_AI",
  "KAGE_PVP",
  "CLAN_CHALLENGE",
  "CLAN_BATTLE",
  "SHRINE_WAR",
  "TERRITORY_WAR",
  "TOURNAMENT",
  "QUEST",
  "RANDOM_ENCOUNTER",
  "VILLAGE_PROTECTOR",
  "TRAINING",
  "RANKED_PVP",
  "RANKED_SPARRING",
  "RAID",
  "OVERWORLD",
  "HUNTING",
  "CARAVAN",
  "QUICK_PVP",
] as const;
export type BattleType = (typeof BattleTypes)[number];

/** Player-facing name of each battle type. */
export const BattleTypeLabels: Record<BattleType, string> = {
  ARENA: "Arena",
  HUNTING: "Hunting",
  COMBAT: "Open World PvP",
  SPARRING: "Sparring",
  KAGE_AI: "Kage AI",
  KAGE_PVP: "Kage PvP",
  CLAN_CHALLENGE: "Clan Challenge",
  CLAN_BATTLE: "Clan Battle",
  TERRITORY_WAR: "Territory War",
  SHRINE_WAR: "Shrine War",
  TOURNAMENT: "Tournament",
  QUEST: "Quest",
  VILLAGE_PROTECTOR: "Village Protector",
  TRAINING: "Training",
  QUICK_PVP: "Quick PvP",
  RANKED_PVP: "Ranked PvP",
  RANKED_SPARRING: "Ranked Sparring",
  RANDOM_ENCOUNTER: "Random Encounter",
  RAID: "Raid",
  OVERWORLD: "Overworld",
  CARAVAN: "Caravan",
};

/** PvP lobbies that fight with the player's own loadouts, so the lobby lets them switch. */
export const LobbyLoadoutBattleTypes: BattleType[] = [
  "COMBAT",
  "SPARRING",
  "QUICK_PVP",
];

export const PvpBattleTypes: BattleType[] = [
  "QUICK_PVP",
  "COMBAT",
  "SPARRING",
  "CLAN_BATTLE",
  "TOURNAMENT",
  "RANKED_SPARRING",
  "KAGE_PVP",
  "KAGE_AI",
  "RANKED_PVP",
];

export const RankedBattleTypes: BattleType[] = ["RANKED_PVP", "RANKED_SPARRING"];

export const QuestBattleTypes: BattleType[] = [
  "HUNTING",
  "QUEST",
  "RANDOM_ENCOUNTER",
  "RAID",
  "OVERWORLD",
];

export const BattleUsageTypes = ["PVE", "PVP", "BOTH"] as const;
export type BattleUsageType = (typeof BattleUsageTypes)[number];

// Combat backgrounds
export const COMBAT_BIOMES = [
  "ocean",
  "ground",
  "dessert",
  "ice",
  "snow",
  "arena",
  "default",
] as const;
export type CombatBiome = (typeof COMBAT_BIOMES)[number];

// HEX grid settings
export const HEX_STACKING_DISPLACEMENT = 0.25; // To compensate for how hexagons stack, this is how much (in percent of width) we lose from a stacking op
export const HEX_ASPECT_RATIO = 0.5; // To give perspective, make hex height smaller than width
export const NO_DURABILITY_LOSS_COMBATS: BattleType[] = ["SPARRING"];

/** Practice battles: consumables are kept, pools are not persisted and nobody is hospitalized. */
export const PRACTICE_BATTLE_TYPES: BattleType[] = [
  "SPARRING",
  "RANKED_PVP",
  "RANKED_SPARRING",
];
/** Battles that grant no money, mastery or other rewards: practice battles plus training. */
export const NO_REWARD_BATTLE_TYPES: BattleType[] = [
  ...PRACTICE_BATTLE_TYPES,
  "TRAINING",
];
/** Spars, ranked or not: no PvP outcome and the loser stays on the map. */
export const SPARRING_BATTLE_TYPES: BattleType[] = ["SPARRING", "RANKED_SPARRING"];
/** Battles started from an MPvP queue, whose queue and battle-user rows are cleaned up after. */
export const MPVP_QUEUE_BATTLE_TYPES: BattleType[] = [
  "RAID",
  "SHRINE_WAR",
  "TERRITORY_WAR",
];

// Sector settings. Every sector uses the same unrotated local hex frame; the
// cylindrical world grid only needs ordinary N/S and E/W edge stitching.
export const SECTOR_WIDTH = 26;
export const SECTOR_HEIGHT = 26;

// Alliance hall settings default
export const ALLIANCEHALL_LONG = 10;
export const ALLIANCEHALL_LAT = 7;

// Hospital settings default
export const HOSPITAL_LONG = 13;
export const HOSPITAL_LAT = 8;

// The structure's own tile plus its neighbours under either hex column parity
export const STRUCTURE_ADJACENTS = [
  { dCol: -1, dRow: 0 },
  { dCol: -1, dRow: 1 },
  { dCol: -1, dRow: -1 },
  { dCol: 1, dRow: -1 },
  { dCol: 1, dRow: 1 },
  { dCol: 1, dRow: 0 },
  { dCol: 0, dRow: 0 },
  { dCol: 0, dRow: 1 },
  { dCol: 0, dRow: -1 },
];

export const TournamentTypes = ["CLAN", "EVENT"] as const;

export const TournamentStates = ["OPEN", "IN_PROGRESS", "COMPLETED"] as const;

export const TournamentMatchStates = ["WAITING", "PLAYED", "NO_SHOW"] as const;
export type TournamentMatchState = (typeof TournamentMatchStates)[number];

export const AutoBattleTypes: readonly BattleType[] = ["KAGE_AI", "CLAN_CHALLENGE"];

/**
 * Battle types that start under manual control, whatever the player's stored
 * defaultAutoCombat says: every PvP type, plus SHRINE_WAR, whose shrine
 * lobbies put human attackers against human defenders and which counts as an
 * act of war (it lifts the attacker's immunity like a PvP attack). Only a
 * player's separate opt-in defaultPvpAutoCombat starts them on auto, so nobody
 * leaves their profile fighting other players unattended by default. SHRINE_WAR
 * stays out of PvpBattleTypes because that list also drives the lobby timer,
 * initiative order and PvP rewards, which shrine battles deliberately do not share.
 */
export const ManualStartBattleTypes: BattleType[] = [...PvpBattleTypes, "SHRINE_WAR"];

/**
 * Battle types that may be STARTED with auto combat already enabled, from the
 * arena page's toggle or a player's stored defaultAutoCombat: every battle type
 * not in ManualStartBattleTypes, so a newly added PvE type is eligible by
 * default. Tournament AI games and mutually agreed Kage AI matches are PvP
 * types that initiateBattle admits separately.
 *
 * The in-combat toggle is broader: it is available in every battle type except
 * AutoBattleTypes, which are always fully AI-driven.
 */
export const AutoCombatBattleTypes: BattleType[] = BattleTypes.filter(
  (type) => !ManualStartBattleTypes.includes(type),
);

/** Length of a UTC balance reporting window. */
export const BALANCE_PERIOD_DAYS = 14;

/**
 * Balance samples need the battle to reach this round when a player settles. Shorter
 * fights (instant flees, one-turn knockouts of idle players) say little about content.
 */
export const BALANCE_MIN_ROUNDS = 3;

/**
 * Basic actions that do not show a player was playing. A participant whose only actions
 * are these (or who let every turn time out) is idle, and a side where every human is
 * idle keeps the whole battle out of the balance data.
 */
export const BALANCE_IDLE_ACTION_IDS: readonly string[] = ["wait", "flee"];

/**
 * `participant` rows with these content ids count settlements left out of the balance
 * data, so staff can see the filter's effect. They carry turn order 0, so they are never
 * read as head-to-head samples.
 */
export const BALANCE_EXCLUSION_IDS = {
  short: "excluded-short",
  idle: "excluded-idle",
} as const;
export type BalanceExclusion = keyof typeof BALANCE_EXCLUSION_IDS;

export const BattleDataEntryType = [
  "jutsu",
  "item",
  "bloodline",
  "basic",
  "ai",
  "participant",
] as const;

export const RetryQuestDelays = ["daily", "weekly", "monthly", "none"] as const;
export type RetryQuestDelay = (typeof RetryQuestDelays)[number];

/** How a quest's completion reward is granted: everything, or a player-picked subset. */
export const QUEST_REWARD_MODES = ["all", "choose"] as const;
export type QuestRewardMode = (typeof QUEST_REWARD_MODES)[number];
/** Upper bound for how many rewards a "choose" quest lets the player pick. */
export const QUEST_REWARD_PICK_MAX = 5;

export const QUEST_PARTY_MAX_INVITATIONS = 30;
export const QUEST_PARTY_TYPES = ["story", "event", "anbu"] as const;

export const QuestTypes = [
  "starter",
  "tier",
  "daily",
  "mission",
  "village_mission",
  "errand",
  "crime",
  "exam",
  "event",
  "story",
  "anbu",
  "medical",
  "hunting",
  "gathering",
  "battlepyramid",
  "pvp",
  "achievement",
  "war",
  "raid",
  "overworld",
  "mastery",
  "special",
] as const;
export type QuestType = (typeof QuestTypes)[number];
/** Action log marker for staff resets, which never draw on the monthly allowance. */
export const SKILL_RESET_STAFF_RELATED_MSG = "Free reset for staff member";
/** Solo assignments from the Mission Hall; one can be active at a time. */
export const MISSION_HALL_SOLO_QUEST_TYPES: readonly QuestType[] = [
  "mission",
  "crime",
  "errand",
  "medical",
  "pvp",
];
/** Daily-capped assignments accepted at the Mission Hall. */
export const MISSION_HALL_QUEST_TYPES: readonly QuestType[] = [
  ...MISSION_HALL_SOLO_QUEST_TYPES,
  "war",
];
export const NPC_ONLY_QUEST_TYPES = [
  "overworld",
] as const satisfies readonly QuestType[];
/** Quest types a regular player may abandon. */
export const ABANDONABLE_QUEST_TYPES = [
  "mission",
  "crime",
  "event",
  "errand",
  "story",
  "hunting",
  "gathering",
  "medical",
  "battlepyramid",
  "pvp",
  "overworld",
  "mastery",
  "special",
  "war",
] as const satisfies readonly QuestType[];
/** Types started only through a dedicated acquisition flow, never from public listings. */
export const RESTRICTED_QUEST_TYPES = [
  ...NPC_ONLY_QUEST_TYPES,
  "special",
] as const satisfies readonly QuestType[];
/** Contracts a companion may take on. */
export const PET_TASK_QUEST_TYPES = [
  "hunting",
  "gathering",
] as const satisfies readonly QuestType[];
/** Narrow companion assignments to hunting and gathering contracts. */
export const isPetTaskQuestType = (
  questType: QuestType,
): questType is (typeof PET_TASK_QUEST_TYPES)[number] =>
  (PET_TASK_QUEST_TYPES as readonly QuestType[]).includes(questType);
/** Quests run together, without personal entry receipts. */
export const SHARED_RUN_QUEST_TYPES = [
  "raid",
  "village_mission",
  "achievement",
] as const satisfies readonly QuestType[];
/** Identify quest types excluded from personal entry receipts. */
export const isSharedRunQuestType = (questType: QuestType) =>
  (SHARED_RUN_QUEST_TYPES as readonly QuestType[]).includes(questType);
export const QUESTS_CONCURRENT_LIMIT = 4;

// Ordering here represents the default ordering for tutorial component
export const OrderedQuestTypesInTutorial: QuestType[] = [
  "starter",
  "tier",
  "daily",
  "mission",
  "errand",
  "crime",
  "exam",
  "event",
  "story",
] as const;

// Quest reward metrics used in balance statistics and filters
export const QuestRewardMetrics = [
  "reward_money",
  "reward_seichi_silver",
  "reward_clanpoints",
  "reward_anbupoints",
  "reward_exp",
  "reward_tokens",
  "reward_prestige",
  "reward_reputation",
  "reward_skillpoints",
  "reward_medical_experience",
  "reward_hunting_experience",
  "reward_crafting_experience",
  "reward_gathering_experience",
] as const;
export type QuestRewardMetric = (typeof QuestRewardMetrics)[number];

/** Stored quest limit representing no attempt or completion cap. */
export const QUEST_LIMIT_UNLIMITED = -1;

export const QuestTypesWithMaxAttempts: readonly QuestType[] = [
  "mastery",
  "event",
  "story",
  "battlepyramid",
  "starter",
  "raid",
  "overworld",
];

export const SmileyEmotions = ["like", "love", "laugh"] as const;

export const TrainingSpeeds = [
  "15min",
  "1hr",
  "4hrs",
  "8hrs",
  "12hrs",
  "24hrs",
] as const;
export type TrainingSpeed = (typeof TrainingSpeeds)[number];
/** Duration, stat efficiency (%) and experience multiplier of each training interval. */
export const TRAINING_SPEED_CONFIG: Record<
  TrainingSpeed,
  { seconds: number; efficiency: number; multiplier: number }
> = {
  "15min": { seconds: 15 * 60, efficiency: 100, multiplier: 0.01 },
  "1hr": { seconds: 60 * 60, efficiency: 90, multiplier: 0.04 },
  "4hrs": { seconds: 4 * 60 * 60, efficiency: 80, multiplier: 0.16 },
  "8hrs": { seconds: 8 * 60 * 60, efficiency: 70, multiplier: 0.32 },
  "12hrs": { seconds: 12 * 60 * 60, efficiency: 60, multiplier: 0.48 },
  "24hrs": { seconds: 24 * 60 * 60, efficiency: 50, multiplier: 0.96 },
};

// Content difficulty ratings
export const BloodlineDifficultyRatings = ["Easy", "Medium", "Hard", "Expert"] as const;
export type BloodlineDifficultyRating = (typeof BloodlineDifficultyRatings)[number];

export const UserAssociations = ["MARRIAGE", "DIVORCED"] as const;

export type UserAssociation = (typeof UserAssociations)[number];

export const UserRequestStates = [
  "PENDING",
  "ACCEPTED",
  "REJECTED",
  "CANCELLED",
  "EXPIRED",
] as const;
export type UserRequestState = (typeof UserRequestStates)[number];

export const UserRequestTypes = [
  "SPAR",
  "ALLIANCE",
  "SURRENDER",
  "SENSEI",
  "ANBU",
  "CLAN",
  "MARRIAGE",
  "KAGE",
  "WAR_ALLY",
  "HOME",
  "KESSEN",
] as const;
export type UserRequestType = (typeof UserRequestTypes)[number];

export const AllianceStates = ["NEUTRAL", "ALLY", "ENEMY"] as const;
export type AllianceState = (typeof AllianceStates)[number];

export const BasicElementName = [
  "Fire",
  "Water",
  "Wind",
  "Earth",
  "Lightning",
] as const;

export type BasicElement = (typeof BasicElementName)[number];

/** Targets supported by timed training; each section has an independent queue. */
export const TimedMasteryNames = [...MasteryNames, ...BasicElementName] as const;
export type TimedMasteryName = (typeof TimedMasteryNames)[number];
export const ELEMENTAL_MASTERY_CAP = 300_000;
export const ELEMENTAL_MASTERY_BOOST = 15;

export const ElementNames = [
  ...BasicElementName,
  "Ice",
  "Crystal",
  "Dust",
  "Shadow",
  "Wood",
  "Scorch",
  "Storm",
  "Magnet",
  "Yin-Yang",
  "Lava",
  "Explosion",
  "Light",
  "Boil",
  "Metal",
  "Sand",
  "Blood",
  "None",
] as const;
export type ElementName = (typeof ElementNames)[number];

// User stats config
export const HP_PER_LVL = 50;
export const SP_PER_LVL = 50;
export const CP_PER_LVL = 50;
export const ENERGY_PER_LVL = 50;
export const STATS_PER_ENERGY = 0.085;
/** Allowed timed durations and overflow-Energy efficiencies for away stat training. */
export const AWAY_TRAINING_SPEEDS = ["4hrs", "8hrs"] as const;
export const AWAY_TRAINING_EFFICIENCY = { "4hrs": 0.5, "8hrs": 0.4 } as const;
/** Kinds of entries held in `UserQueue`. */
export const QueueKinds = ["JUTSU", "CRAFT", "MASTERY", "ENERGY", "ELEMENT"] as const;
export const MasteryQueueKinds = ["MASTERY", "ELEMENT"] as const;
export type MasteryQueueKind = (typeof MasteryQueueKinds)[number];
/** Player-facing names for the two mastery training queue categories. */
export const MASTERY_QUEUE_KIND_LABELS: Record<MasteryQueueKind, string> = {
  MASTERY: "Mastery",
  ELEMENT: "Elemental",
};
export type QueueKind = (typeof QueueKinds)[number];
/** Queue kinds started on a timer and settled in the database. */
export const TimedQueueKinds = [
  "JUTSU",
  "CRAFT",
] as const satisfies readonly QueueKind[];
export type TimedQueueKind = (typeof TimedQueueKinds)[number];

export const QUEUE_WAITING_SLOTS = {
  NONE: 1,
  NORMAL: 2,
  SILVER: 3,
  GOLD: 4,
  DIAMOND: 5,
} as const satisfies Record<FederalStatus, number>;
// Training captcha cadence: no captcha below the minimum daily trainings, then one at
// every Nth daily training, rarer for higher federal tiers.
export const TRAINING_CAPTCHA_MIN_TRAININGS = 10;
// Count-based captcha interval (before federal tiers): every 4th below 30, every 3rd below
// 40, every 2nd below 50, then every training. The rarer of this and the tier interval applies.
export const TRAINING_CAPTCHA_COUNT_INTERVALS = [
  { below: 30, every: 4 },
  { below: 40, every: 3 },
  { below: 50, every: 2 },
] as const;
// After a solved training captcha, no further captcha is asked for this many minutes.
// Energy training and queue edits do not advance `dailyTrainings`, so without this window
// every Energy action asks again while the counter rests on a captcha count.
export const TRAINING_CAPTCHA_SOLVED_GRACE_MINUTES = 10;
// New training captchas (requested or after a wrong answer) a user can get per minute.
export const TRAINING_CAPTCHA_REFRESHES_PER_MINUTE = 5;
export const TRAINING_CAPTCHA_INTERVAL = {
  NONE: 2,
  NORMAL: 3,
  SILVER: 4,
  GOLD: 5,
  DIAMOND: 6,
} as const satisfies Record<FederalStatus, number>;
// Energy restored (up to capacity) when a quest of one of these types is completed.
export const ENERGY_QUEST_REWARDS: Partial<Record<QuestType, number>> = {
  mission: 20,
  battlepyramid: 100,
  story: 20,
  starter: 20,
  event: 100,
};
export const ENERGY_PVP_WIN_REWARD = 250;
export const ENERGY_PVP_LOSS_REWARD = 200;
export const MAX_ATTRIBUTES = 5;
export const BANK_INTEREST_CLAIM_DAYS = 8;
export const RYO_CAP = 3000000000;
// Independent base progression caps. Effective mastery buffs may exceed these caps.
/** Highest earned offence/defence cap; individual ranks may have lower ceilings. */
export const MAX_STATS_CAP = 1500000;
/** Highest earned cap for each general; individual ranks may have lower ceilings. */
export const MAX_GENS_CAP = 600000;
/** Non-Elite endgame offence/defence ceiling. */
export const JONIN_STATS_CAP = 1300000;
/** Non-Elite endgame ceiling for each general. */
export const JONIN_GENS_CAP = 400000;
export const MAX_MASTERY_CAP = 1500000;
/** Shared ceiling for earned Ninjutsu, Genjutsu, Taijutsu and Bukijutsu mastery. */
export const TOTAL_MASTERY_CAP = 4200000;
/** Persisted progression order, independent of the character's ninja rank. */
export const MASTERY_RANKS = [
  "NONE",
  "NOVICE",
  "ADEPT",
  "MASTER",
  "LEGENDARY",
] as const;
export type MasteryRank = (typeof MASTERY_RANKS)[number];
/** Gain ceiling at each current rank; the Legendary exam changes rank without raising it. */
export const MASTERY_RANK_CAPS: Record<MasteryRank, number> = {
  NONE: 375000,
  NOVICE: 600000,
  ADEPT: 1000000,
  MASTER: MAX_MASTERY_CAP,
  LEGENDARY: MAX_MASTERY_CAP,
};
/** Default earned minimums for exam templates; published quests may override these. */
export const MASTERY_RANK_REQUIREMENTS: Record<MasteryRank, number> = {
  NONE: 0,
  NOVICE: 375000,
  ADEPT: 600000,
  MASTER: 1000000,
  LEGENDARY: MAX_MASTERY_CAP,
};
export const PVP_EXPERIENCE_PARTICIPATION_REWARD = 100;
export const PVP_EXPERIENCE_WIN_REWARD = 150;
export const PVP_EXPERIENCE_DAILY_DECAY = 0.1;
export const PVP_EXPERIENCE_AVERAGE_SETTING = "pvpExperienceAverage";
export const PVP_WEEKLY_KILL_BOOST = 0.25;
export const PVP_WEEKLY_KILL_BOOST_CAP = 20;
export const PVP_EXPERIENCE_BOOST_TIERS = [
  { ratio: 1.4, percent: 15 },
  { ratio: 1.3, percent: 10 },
  { ratio: 1.2, percent: 5 },
  { ratio: 0.8, percent: 2 },
] as const;

export const PVP_MASTERY_WIN_REWARD = 200;
export const PVP_MASTERY_LOSS_REWARD = 100;
// AI rows retain their catalog tuning: half the level budget over 6 stats is 1/12 each.
export const SCALED_AI_STAT_BUDGET_SHARE = 0.5;
export const MAX_DAILY_AI_CALLS = 100;

export const ROLL_CHANCE_PERCENTAGE = {
  H: 0,
  S: 0.005,
  A: 0.01,
  B: 0.05,
  C: 0.25,
} as const;

// Calculate cumulative probabilities from individual percentages
export const ROLL_CHANCE = {
  H: 0,
  S: ROLL_CHANCE_PERCENTAGE.S,
  A: ROLL_CHANCE_PERCENTAGE.S + ROLL_CHANCE_PERCENTAGE.A,
  B: ROLL_CHANCE_PERCENTAGE.S + ROLL_CHANCE_PERCENTAGE.A + ROLL_CHANCE_PERCENTAGE.B,
  C:
    ROLL_CHANCE_PERCENTAGE.S +
    ROLL_CHANCE_PERCENTAGE.A +
    ROLL_CHANCE_PERCENTAGE.B +
    ROLL_CHANCE_PERCENTAGE.C,
} as const;

// Bloodline Pricing
export const BLOODLINE_COST = {
  H: 999999,
  S: 999999,
  A: 200,
  B: 190,
  C: 180,
  D: 170,
} as const;

export const REMOVAL_COST = 5;

export const Sentiment = ["POSITIVE", "NEGATIVE", "NEUTRAL"] as const;
export type SentimentType = (typeof Sentiment)[number];

/** Tutorial assistant portrait (Lemu). */
export const IMG_URL_ASSISTANT =
  "https://uploadthing.b-cdn.net/f/content-NBVEXpYD8aRhwFof6jq45.webp" as const;
/** The Bondkeeper elder who speaks for the sanctuary in its lessons. */
export const IMG_BONDKEEPER_ELDER =
  "https://ui0arpl8sm.ufs.sh/f/bondkeeper-cdd81aa4abf844a5.webp" as const;
export const IMG_URL_HANDPOINTER =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIvN7gkJxfOewksxBoS1HQCihpL7c42Ky9uUF.webp" as const;
export const TUTORIAL_JUTSU_ID = "clh4d6pxd0006tb0h4y1yudi5";
export const TUTORIAL_ITEM_ID = "VOditPJ3X2id0yC-F5Kz3";
/** Shuriken Express Trials hand out in place of the skipped shop lesson. */
export const EXPRESS_TRIALS_SHURIKEN = 3;
export const TUTORIAL_STARTER_QUEST_ID = "eYDVpL63vPhK3lywMexdv";
export const TUTORIAL_GENIN_EXAM_QUEST_ID = "9-t1rNWEzXbIfdUfxWrny";
/** Scene characters that stand for Lemu in quest content; she is drawn as IMG_URL_ASSISTANT. */
export const LEMU_SCENE_CHARACTER_IDS: readonly string[] = [
  "UxcxyMdvZoae6zaSMZklT",
  "alsLzZGTl2s2Tag9zmKVv",
];
export const HEAVENLY_SONATA_BLOODLINE_ID = "clh4d6q6s000atb0h0qdqdh1z";
export const BLUE_BLADE_EYES_BLOODLINE_ID = "clh4d6qo4000itb0hrx8t06wq";
export const TUTORIAL_ARENA_DUMMY_ID = "ICXb49Z0Jle3GyJ-rosTi";
/** Navigation intensity of a story chapter: G3 spotlights, G0 only marks it new. */
export const StoryNavigationLevels = ["G3", "G2", "G1", "G0"] as const;
export type StoryNavigationLevel = (typeof StoryNavigationLevels)[number];

/** The debrief that closes chapter 16, straight after Deployment. */
export const BLACKSTEEL_DEBRIEF_QUEST_ID = "jYyTQ5Ead2o3i5kzFSH2m";

/**
 * The Blacksteel Thread: the story chapters that follow the Academy Trials up to the
 * Chunin Exams. Every chapter is picked up at the Academy. `navigation` says how much
 * the dock points at a chapter once it unlocks, fading as the player grows used to
 * finding chapters themselves. Optional chapters never gate the next one. A chapter's
 * `followUpQuestIds` continue it in order; the last one closes it.
 */
export const BLACKSTEEL_CHAPTERS = [
  {
    chapter: 8,
    questId: "fBl8FVD4ZRDsFiNk4kSC6",
    title: "The Ledger",
    level: 5,
    navigation: "G3",
    leadQuestIds: ["blacksteel-lead-dockmaster", "blacksteel-lead-ramen-tab"],
  },
  {
    chapter: 9,
    questId: "skI_tgvM3bxxji1Ok0m7w",
    title: "Watchtowers",
    level: 7,
    navigation: "G2",
    leadQuestIds: ["blacksteel-lead-escort-ledger", "blacksteel-lead-night-watch"],
  },
  {
    chapter: 10,
    questId: "khBAD-GDRwvU2q9_UjQ4H",
    title: "Conductors",
    level: 10,
    navigation: "G2",
    leadQuestIds: ["blacksteel-lead-crate-seals", "blacksteel-lead-false-courier"],
  },
  {
    chapter: 11,
    questId: "ps9Li4LSfWC1wkz3Evvh6",
    title: "Proving Grounds",
    level: 12,
    navigation: "G1",
    leadQuestIds: ["blacksteel-lead-raid-site", "blacksteel-lead-arena-whispers"],
  },
  {
    chapter: 12,
    questId: "XGYnC6bQKNK77wYE4NXCM",
    title: "The Cold Trail",
    level: 14,
    navigation: "G1",
    leadQuestIds: ["blacksteel-lead-scent-markers"],
  },
  {
    chapter: 13,
    questId: "blacksteel-ch13-sick-pup",
    title: "The Sick Pup",
    level: 16,
    navigation: "G1",
    optional: true,
    leadQuestIds: ["blacksteel-lead-violet-glow"],
  },
  {
    chapter: 14,
    questId: "kjzWlxhmRqtw8EnvdNPbZ",
    title: "Active Duty",
    level: 20,
    navigation: "G0",
    leadQuestIds: ["blacksteel-lead-junction-thefts"],
  },
  {
    chapter: 15,
    questId: "I8UmQH2-Hei-hRrA-vP6f",
    title: "Sparring Clearance",
    level: 22,
    navigation: "G0",
    leadQuestIds: ["blacksteel-lead-dark-plate"],
  },
  {
    chapter: 16,
    questId: "KP0__fXg2i6pLOQ95yTWX",
    title: "Deployment",
    level: 24,
    navigation: "G0",
    leadQuestIds: [],
    followUpQuestIds: [BLACKSTEEL_DEBRIEF_QUEST_ID],
  },
  {
    chapter: 17,
    questId: "blacksteel-ch17-exam-prep",
    title: "Exam Prep",
    level: 26,
    navigation: "G0",
    optional: true,
    leadQuestIds: [],
  },
] as const satisfies readonly {
  chapter: number;
  questId: string;
  title: string;
  level: number;
  navigation: StoryNavigationLevel;
  optional?: boolean;
  leadQuestIds: readonly string[];
  followUpQuestIds?: readonly string[];
}[];
export type BlacksteelChapter = (typeof BLACKSTEEL_CHAPTERS)[number];
export const CHUNIN_EXAM_QUEST_ID = "iB3mdNvAZfBWVhsMEVBBl";
/** Story side quests from Archivist Sora, offered at the Academy after their chapter. */
export const BLACKSTEEL_LEAD_QUEST_IDS: readonly string[] = BLACKSTEEL_CHAPTERS.flatMap(
  (chapter) => chapter.leadQuestIds,
);
/** Shinobi Fundamentals dailies that ask for story-onboarding actions. */
export const ONBOARDING_DAILY_QUEST_IDS: readonly string[] = [
  "caepucHZEbYSBvLLKObWl",
  "blacksteel-daily-first-steps",
  "blacksteel-daily-active-duty",
];
/** Opponent of the Academy Trials' first fight: the double the masked courier leaves at Horizon. */
export const BLACKSTEEL_DOUBLE_AI_ID = "blacksteel-smoke-double";
/** The masked courier of the Academy Trials. */
export const BLACKSTEEL_COURIER_AI_ID = "blacksteel-masked-courier";
/** The pup the courier hunts, as it runs across the sector map. */
export const ARRIVAL_PUP_AI_ID = "oY4j0GzdZ_VUQSU45lPKx";
/** Opponent of the Genin exam's practical test. */
export const BLACKSTEEL_PROCTOR_AI_ID = "blacksteel-proctor-clone";
/** The seeded training dummy fought from the arena. */
export const TRAINING_ARENA_DUMMY_ID = "tra93opw09262024jut5ufa8f";

// Recruitment analytics metric options (used by frontend and backend)
export const RecruitmentMetrics = [
  "level",
  "pveFights",
  "pvpFights",
  "missionsD",
  "missionsC",
  "missionsB",
  "missionsA",
  "crimesD",
  "crimesC",
  "crimesB",
  "crimesA",
  "completedQuests",
] as const;
export type RecruitmentMetric = (typeof RecruitmentMetrics)[number];

// Default clamp maxima for recruitment metrics (min is always 0)
export const RecruitmentMetricMax: Record<RecruitmentMetric, number> = {
  level: 50,
  pveFights: 50,
  pvpFights: 50,
  missionsD: 50,
  missionsC: 50,
  missionsB: 50,
  missionsA: 50,
  crimesD: 50,
  crimesC: 50,
  crimesB: 50,
  crimesA: 50,
  completedQuests: 50,
};

export const RECRUITMENT_GOALS = {
  SIGNUP_RATE_PERCENT: 20,
  /** Signups that graduated the Academy Trials to Genin or beyond. */
  GENIN_RATE_PERCENT: 50,
  /** Signups promoted to Chunin or beyond. */
  CHUNIN_RATE_PERCENT: 10,
  PVP_RATE_PERCENT: 5,
  TUTORIAL_RATE_PERCENT: 50,
  SIGNUP_VALUE_USD: 0.5,
} as const;

// Which signups recruitment progress follows: new players, those who registered as having
// played before (and can skip lessons with Express Trials), or both.
export const RecruitmentCohorts = ["new", "returning", "all"] as const;
export type RecruitmentCohort = (typeof RecruitmentCohorts)[number];

// Days without activity after which recruitment analytics count a player as stopped.
export const RECRUITMENT_STALLED_AFTER_DAYS = 7;

// Length of TUTORIAL_STEPS in hooks/tutorial.tsx; tests/libs/tutorial.test.ts enforces it.
export const TUTORIAL_STEPS_COUNT = 52;

/**
 * The order of the tutorial's lessons (the first 12 hex digits of the SHA-256 of their ids,
 * one per line; tests/layout/tutorial-assistant-steps.test.tsx enforces it). Players save
 * the index of their lesson, so a tab still running a build with another order would save
 * a lesson it means under its own order: step saves name the order they were made under,
 * and the server refuses one from another. Reordering the lessons needs a new fingerprint
 * and a migration that remaps saved steps, applied once the new build is live, since the
 * build before it reads the new numbers as other lessons.
 */
export const TUTORIAL_STEPS_FINGERPRINT = "f6ae167305bc";

// Recruitment rewards config
export const RECRUITMENT_REWARDS = [
  "MONEY",
  "REPUTATION",
  "PRESTIGE",
  "CLAN_POINTS",
  "RANK_MILESTONE",
] as const;

/** Recruiters earn this many ryo times their recruit's new level cubed on each level-up. */
export const RECRUITER_LEVEL_REWARD_FACTOR = 10;
/** Share of a recruit's quest prestige passed to their recruiter. */
export const RECRUIT_PRESTIGE_SHARE = 0.1;
/** Most reputation a reviewer can grant for one promotion link. */
export const MAX_LINK_PROMOTION_POINTS = 500;
export const MAX_LINK_PROMOTION_DESCRIPTION_LENGTH = 2000;
/** Largest experience amount staff can award to every player at once. */
export const MAX_MASS_EXPERIENCE_AWARD = 100000;

// Reputation points a recruiter receives the first time an eligible recruit reaches each rank,
// in rank order. Reaching a rank also reaches every milestone below it.
export const RECRUIT_RANK_MILESTONES = [
  { rank: "GENIN", reputation: 1 },
  { rank: "CHUNIN", reputation: 5 },
  { rank: "JONIN", reputation: 10 },
  { rank: "ELITE JONIN", reputation: 10 },
] as const satisfies readonly { rank: RecruitMilestoneRank; reputation: number }[];
export const RECRUIT_MILESTONE_RANKS = [
  "GENIN",
  "CHUNIN",
  "JONIN",
  "ELITE JONIN",
] as const;
export type RecruitMilestoneRank = (typeof RECRUIT_MILESTONE_RANKS)[number];
// Outcome recorded for each (recruit, rank) milestone; only PAID moved reputation.
// PRE_EXISTING: the rank was already held when milestones were introduced.
// INELIGIBLE: the referral is ineligible, or has no eligibility record.
// NO_RECRUITER: the recruiter account no longer exists.
export const RECRUIT_MILESTONE_STATUSES = [
  "PAID",
  "PRE_EXISTING",
  "INELIGIBLE",
  "NO_RECRUITER",
] as const;
export type RecruitMilestoneStatus = (typeof RECRUIT_MILESTONE_STATUSES)[number];

// Why a referral is (in)eligible for rank milestone rewards. Internal: the recruitment page
// only says whether a recruit is eligible, never which account or IP matched.
// IP_NOT_SHARED / IP_UNKNOWN: eligible at signup (no match / no client IP on the request).
// SHARED_IP: the signup IP was already recorded for another account.
// SELF_REFERRAL: the account used its own recruitment link.
// BACKFILL_*: referrals that predate the signup check, judged from stored IP history.
export const RECRUIT_ELIGIBILITY_REASONS = [
  "IP_NOT_SHARED",
  "IP_UNKNOWN",
  "SHARED_IP",
  "SELF_REFERRAL",
  "BACKFILL_IP_NOT_SHARED",
  "BACKFILL_SHARED_IP",
  "BACKFILL_UNVERIFIED",
] as const;
export type RecruitEligibilityReason = (typeof RECRUIT_ELIGIBILITY_REASONS)[number];

// Bank config
export const BankTransferTypes = ["bank", "sensei", "recruiter"] as const;

// Caps lookup table
export const USER_CAPS: Record<
  UserRank,
  { GENS_CAP: number; STATS_CAP: number; LVL_CAP: number }
> = {
  STUDENT: { GENS_CAP: 20000, STATS_CAP: 20000, LVL_CAP: 10 },
  GENIN: { GENS_CAP: 60000, STATS_CAP: 60000, LVL_CAP: 30 },
  CHUNIN: {
    GENS_CAP: JONIN_GENS_CAP,
    STATS_CAP: JONIN_STATS_CAP,
    LVL_CAP: MAX_EXPERIENCE_LEVEL,
  },
  JONIN: {
    GENS_CAP: JONIN_GENS_CAP,
    STATS_CAP: JONIN_STATS_CAP,
    LVL_CAP: MAX_EXPERIENCE_LEVEL,
  },
  "ELITE JONIN": {
    GENS_CAP: MAX_GENS_CAP,
    STATS_CAP: MAX_STATS_CAP,
    LVL_CAP: MAX_PLAYER_LEVEL,
  },
  NONE: {
    GENS_CAP: JONIN_GENS_CAP,
    STATS_CAP: JONIN_STATS_CAP,
    LVL_CAP: MAX_EXPERIENCE_LEVEL,
  },
} as const;

// OpenAI models
export const OPENAI_REVIEW_MODEL = "gpt-6-luna";
export const OPENAI_DECISION_MODEL = "gpt-6-luna";
export const STAFF_CONCERN_PROBABILITY_THRESHOLD = 0.8;
/** OpenAI's moderation endpoint model, used as the text gate and for image screening. */
export const OPENAI_OMNI_MODERATION_MODEL = "omni-moderation-latest";
export const OPENAI_MODERATION_MODEL = "gpt-6-luna";
export const MODERATION_PROMPT_VERSION = "evidence-v4";
export const MODERATION_SCAN_RETENTION_DAYS = 90;
export const OPENAI_REPORT_EMBEDDING_MODEL = "text-embedding-3-small";
export const REPORT_EMBEDDING_DIMENSIONS = 1536;
export const OPENAI_CHAT_MODEL = "gpt-6-luna";

// Paypal shop config
export const PAYPAL_DISCOUNT_PERCENT = 0;
export const TRANSACTION_TYPES = ["REP_PURCHASE", "REFERRAL"] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

// Outlaw config
export const ROBBING_SUCCESS_CHANCE = 0.4;
export const ROBBING_STOLLEN_AMOUNT = 0.3;
export const ROBBING_VILLAGE_PRESTIGE_GAIN = 5;
export const ROBBING_IMMUNITY_DURATION = 90;
/** Robbing is limited to targets within this many effective levels, outside war-torn sectors. */
export const ROBBING_MAX_LEVEL_DIFFERENCE = 15;
export const KILLING_NOTORIETY_GAIN = 5;

// Reputation cost config
export const STARTING_REPUTATION_POINTS = 11;
/** Shared charge for avatar affordability checks, guarded debit, and cache delta. */
export const COST_GENERATE_AVATAR = 1;
export const COST_CHANGE_USERNAME = 5;
export const COST_CHANGE_GENDER = 5;
export const COST_TAVERN_COLOR_CHANGE = 10;
export const COST_SWAP_BLOODLINE = 50;
export const COST_SWAP_VILLAGE = 0;
export const COST_RESET_STATS = 15;
export const COST_EXTRA_ITEM_SLOT = 10;
export const COST_EXTRA_JUTSU_SLOT = 50;
export const COST_REROLL_ELEMENT = 10;
export const COST_SKILL_RESET = 30;
export const COST_CONCEPT_IMAGE = 1;
export const COST_CONCEPT_VIDEO = 15;
export const COST_STREAK_CATCHUP_DAY = 1;
export const MAX_EXTRA_JUTSU_SLOTS = 2;
export const BATTLE_LOG_FULL_LIMIT = 1000;
export const BATTLE_LOG_DEFAULT_LIMIT = 30;
export const MAX_EXTRA_RESKIN_SLOTS = 255;
export const MAX_MARRIAGE_SLOTS = 7;
/** How long a marriage proposal stays listed, and how long a rejection blocks a new one. */
export const MARRIAGE_PROPOSAL_WINDOW_HOURS = 12;
/** Proposals, cancelled ones included, one player may send another per proposal window. */
export const MARRIAGE_PROPOSALS_PER_WINDOW = 3;

/**
 * User-selectable tavern colours. These semantic IDs are persisted instead of
 * arbitrary colour values so the server remains the source of truth for the palette.
 */
export const TavernColorPresets = [
  "DEFAULT",
  "MIDNIGHT",
  "NAVY",
  "COBALT",
  "YELLOW",
  "SLATE",
  "CHARCOAL",
  "GOLD",
  "CRIMSON",
  "FUCHSIA",
  "MINT",
  "LIME",
] as const;
export type TavernColorPreset = (typeof TavernColorPresets)[number];
export const BLOODLINE_ROLL_TYPES = [
  "NATURAL",
  "ITEM",
  "PITY",
  "DIRECT",
  "QUEST",
  "REGISTRATION",
] as const;

// Bloodline swap config
export const BLOODLINE_SWAP_COOLDOWN_HOURS = 120;
export const BLOODLINE_SWAP_FREE_DAYS = 30;
export const BLOODLINE_SWAP_FREE: Record<FederalStatus, number> = {
  NONE: 0,
  NORMAL: 0,
  SILVER: 0,
  GOLD: 1,
  DIAMOND: 1,
};
/**
 * Ranks Diamond supporters may switch to, freely and as often as they like, among released
 * bloodlines open to their village. Such bloodlines are not owned: they are never recorded
 * as rolls and are reverted when Diamond support ends.
 */
export const DIAMOND_BLOODLINE_RANKS = [
  "D",
  "C",
  "B",
  "A",
] as const satisfies readonly LetterRank[];
/**
 * Days past the end of a paid Diamond period (PayPal, Stripe or app store) that still
 * protect the Diamond bloodline, so a renewal not yet confirmed does not revert it.
 */
export const DIAMOND_RENEWAL_GRACE_DAYS = 2;

/** Provenance stored on `SageModeRolls.type`. There is no pity or swap path. */
export const SAGE_MODE_ROLL_TYPES = ["ITEM", "QUEST"] as const;
/** Combat levels a mode can apply. Catalog `level` is a roll-pool gate, not this. */
export const SAGE_MODE_MAX_LEVEL = 2;

/** Mastery ladder. `NONE` means no mode equipped; INITIATE+ require `sageModeId`. */
export const SAGE_MASTERY_RANKS = [
  "NONE",
  "INITIATE",
  "ADEPT",
  "MASTER",
  "LEGENDARY",
] as const;
export type SAGE_MASTERY_RANK = (typeof SAGE_MASTERY_RANKS)[number];

/** Experience thresholds for `getSageMasteryRank`. INITIATE and NONE both start at 0. */
export const SAGE_MASTERY_REQUIRED_EXP: Record<SAGE_MASTERY_RANK, number> = {
  NONE: 0,
  INITIATE: 0,
  ADEPT: 150000,
  MASTER: 250000,
  LEGENDARY: 450000,
};
/** Hard cap on `userData.sageMasteryExperience` (Legendary threshold). */
export const SAGE_MASTERY_EXP_CAP = SAGE_MASTERY_REQUIRED_EXP.LEGENDARY;

/** Daily Activation uses allowed at each mastery rank. NONE and INITIATE share 10. */
export const SAGE_MASTERY_DAILY_ACTIVATIONS: Record<SAGE_MASTERY_RANK, number> = {
  NONE: 10,
  INITIATE: 10,
  ADEPT: 12,
  MASTER: 15,
  LEGENDARY: 20,
};

/** Battle types that never offer or accept sage Activation. */
export const SAGE_MODE_DISABLED_BATTLES: BattleType[] = [
  "RANKED_PVP",
  "RANKED_SPARRING",
];

/** Injectable jutsu that runs sage-mode activation (costs + effects come from `SageMode` row). */
export const SAGE_MODE_ACTIVATION_JUTSU_ID = "cmj8sagemodeactivatejutsu000000";

/** Combat-log line when a mode has no `battleDescription`. `%user` is templated. */
export const SAGE_MODE_DEFAULT_ACTIVATION_MESSAGE = "%user enters sage mode!";

/** AP cost % of the Activation action when a mode defines no value of its own. */
export const SAGE_MODE_DEFAULT_ACTION_COST_PERC = 80;

// Skill tree config
export const SKILL_TREE_RESET_FREE: Record<FederalStatus, number> = {
  NONE: 1,
  NORMAL: 1,
  SILVER: 1,
  GOLD: 2,
  DIAMOND: 2,
};

// Jutsu level transfer config
export const JUTSU_TRANSFER_DAYS = 20;
export const JUTSU_TRANSFER_COST = 20;
export const JUTSU_TRANSFER_MAX_LEVEL = 25;
export const JUTSU_TRANSFER_MINIMUM_LEVEL = 10;
export const JUTSU_TRANSFER_FREE: Record<FederalStatus, number> = {
  NONE: 2,
  NORMAL: 3,
  SILVER: 4,
  GOLD: 5,
  DIAMOND: 6,
};

// Jutsu reskin config
export const RESKIN_LIMIT = 2;
export const COST_RESKIN_JUTSU = 60;

// Village config
export const VILLAGE_LEAVE_REQUIRED_RANK = "CHUNIN";
export const VILLAGE_REDUCED_GAINS_DAYS = 7;
export const KAGE_KICK_COOLDOWN_DAYS = 14;
export const VILLAGE_KICK_REJOIN_DAYS = 7;
export const VILLAGE_KICK_REASON_MIN_LENGTH = 10;
export const VILLAGE_KICK_REASON_MAX_LENGTH = 1000;
// Regeneration and training multiplier while village gains are reduced.
export const VILLAGE_REDUCED_GAINS_FACTOR = 0.5;
// Highest level a Horizon user can reach before joining one of the main villages.
export const HORIZON_MAX_LEVEL = 10;
/** Level the Road to Genin exam asks for; Express Trials start returning players at it. */
export const GENIN_EXAM_LEVEL = 5;
/**
 * The Genin exam stops offering a village while its players active this week exceed the
 * quietest joinable village's by this factor and by at least VILLAGE_CHOICE_FULL_MIN_GAP
 * players, so new Genin fill the quieter villages. The VILLAGE_CHOICE_MIN_OPEN quietest
 * villages are always offered.
 */
export const VILLAGE_CHOICE_FULL_RATIO = 1.25;
export const VILLAGE_CHOICE_FULL_MIN_GAP = 20;
export const VILLAGE_CHOICE_MIN_OPEN = 2;
export const VILLAGE_SYNDICATE_ID = "ryBk0qD4EgvPPyav2K4OC";
/** Ranks eligible to enroll and provide a village duty defender. */
export const VILLAGE_DUTY_RANKS = ["CHUNIN", "JONIN", "ELITE JONIN"] as const;
/** Minimum rank used by the enrollment UI and in-memory eligibility checks. */
export const VILLAGE_DUTY_MIN_RANK = VILLAGE_DUTY_RANKS[0];
/** Patrol capacity contributed by each Village Protectors level. */
export const VILLAGE_DUTY_SLOTS_PER_LEVEL = 2;
/** Shared cap for active patrol selection, appearance payloads and the town hall roster. */
export const VILLAGE_DUTY_MAX_PATROLS = 20;
/** Travel-only presence expires promptly when a visitor leaves or backgrounds the map. */
export const VILLAGE_DUTY_PRESENCE_SECONDS = 25;
/** All clients select the same roster for each UTC game hour. */
export const VILLAGE_DUTY_ROTATION_SECONDS = 3600;
/** Patrol wander radius in tiles; movement also stays within the village zone. */
export const VILLAGE_DUTY_WANDER_RADIUS = 5;
/** Guardian AI behind village protector encounters and the last-resort shrine defence. */
export const VILLAGE_PROTECTOR_AI_ID = "MJMzOE67Cx2YP3NX8SAbh";
/** Ascending, incremental milestones; repeated categories add percentage points. */
export const VILLAGE_LOYALTY_TIERS = [
  { days: 7, bonus: "regen", percent: 5 },
  { days: 14, bonus: "villageRewards", percent: 3 },
  { days: 20, bonus: "statGains", percent: 5 },
  { days: 30, bonus: "pvpRewards", percent: 5 },
  { days: 40, bonus: "shopDiscount", percent: 5 },
  { days: 50, bonus: "regen", percent: 10 },
  { days: 60, bonus: "missionRewards", percent: 5 },
  { days: 70, bonus: "statGains", percent: 10 },
  { days: 80, bonus: "masteryTraining", percent: 15 },
  { days: 90, bonus: "villageRewards", percent: 10 },
  { days: 100, bonus: "masteryTraining", percent: 15 },
] as const;
/** Bonus categories named by the configured loyalty milestones. */
export type VillageLoyaltyBonus = (typeof VILLAGE_LOYALTY_TIERS)[number]["bonus"];
export const ALLIANCE_VILLAGE_TYPES = ["VILLAGE", "HIDEOUT", "STRONGHOLD"] as const;
/** Village types owned by a faction (clan), led by its leader without an elder council */
export const FACTION_VILLAGE_TYPES = ["HIDEOUT", "STRONGHOLD"] as const;
export type AllianceVillageType = (typeof ALLIANCE_VILLAGE_TYPES)[number];

// ANBU config
export const ANBU_MEMBER_RANK_REQUIREMENT = "CHUNIN";
export const ANBU_LEADER_RANK_REQUIREMENT = "JONIN";
export const ANBU_MAX_MEMBERS = 4;
export const ANBU_HOSPITAL_DISCOUNT_PERC = 5;
export const ANBU_ITEMSHOP_DISCOUNT_PERC = 5;
export const ANBU_DELAY_SECS = 5 * 24 * 3600; // Delay before kage can disband ANBU squads (5 days)
export const ANBU_REQUEST_EXPIRY_SECS = 12 * 3600; // Pending join requests stay listed and blocking this long
export const ANBU_MAX_ESPIONAGE_LEVEL = 10;
export const ANBU_ESPIONAGE_BASE_CHANCE_PERC = 10;
export const ANBU_ESPIONAGE_CHANGE_PER_LEVEL = 5;
export const ANBU_ESPIONAGE_UPGRADE_COST = 200;
export const ANBU_ESPIONAGE_PRESTIGE_COST = 10000;
export const ANBU_ESPIONAGE_POINTS_COST = 100;
export const ANBU_MAX_STEALTH_LEVEL = 10;
export const ANBU_STEALTH_BASE_CHANCE_PERC = 10;
export const ANBU_STEALTH_CHANGE_PER_LEVEL = 5;
export const ANBU_STEALTH_UPGRADE_COST = 200;

// Sensei config
/** Minimum progression rank for becoming a sensei. */
export const SENSEI_REQUIRED_RANK: UserRank = "JONIN";
export const SENSEI_STUDENT_RYO_PER_MISSION = 100;
export const SENSEI_GENIN_TRAIN_EXP_BOOST_PERC = 5; // % extra stat training experience for Genin
export const SENSEI_JUTSU_TRAINING_BOOST_PERC = 5; // % faster jutsu training for Genin with a sensei
export const SENSEI_GENIN_MED_EXP_SHARE_PERC = 5; // % of medical exp shared to Genin student when sensei heals
export const SENSEI_STUDENT_MISSION_EXP_BOOST_PERC = 3; // % extra mission experience for Chunin (<= lvl 40)
export const SENSEI_MAX_STUDENT_LEVEL = 40;
export const SENSEI_MAX_ACTIVE_STUDENTS = 3; // Active (Genin) students per sensei
export const SENSEI_JUTSU_TRAIN_COST_REDUCTION_PERC = 5; // % reduced jutsu training cost for Chunin (<= lvl 40) and their senseis

// Medical Ninja config
export const MEDNIN_HEAL_ITEM_DISCOUNT_PERC = 30;
export const MEDNIN_HEALABLE_STATES = ["HOSPITALIZED", "AWAKE"] as const;
export const MEDNIN_MIN_RANK = "GENIN";
export const MEDNIN_RANKS = [
  "NONE",
  "NOVICE",
  "APPRENTICE",
  "MASTER",
  "LEGENDARY",
] as const;
export const MEDNIN_HEAL_TO_EXP = 0.1;
export type MEDNIN_RANK = (typeof MEDNIN_RANKS)[number];
export const MEDNIN_REQUIRED_EXP: Record<MEDNIN_RANK, number> = {
  NONE: 0,
  NOVICE: 0,
  APPRENTICE: 100000,
  MASTER: 400000,
  LEGENDARY: 600000,
};
export const MEDNIN_EXP_CAP = 4000000; // 4 million medical experience cap
export const MEDNIN_EXP_PER_IMPROVEMENT = 340000; // 340k exp per improvement
export const MEDNIN_CHAKRA_REDUCTION_PER_IMPROVEMENT = 0.01; // 0.01 reduction per improvement
export const MEDNIN_MIN_CHAKRA_FACTOR = 0.05; // Minimum chakra factor
// Chakra paid per healed HP is MEDNIN_BASE_CHAKRA_FACTOR minus the rank's reduction;
// unranked users cannot heal.
export const MEDNIN_BASE_CHAKRA_FACTOR = 0.5;
export const MEDNIN_CHAKRA_FACTOR_REDUCTION: Record<
  Exclude<MEDNIN_RANK, "NONE">,
  number
> = {
  NOVICE: 0.05,
  APPRENTICE: 0.1,
  MASTER: 0.25,
  LEGENDARY: 0.35,
};
// Percentage of the target's pools a combat heal restores, by mednin rank.
export const MEDNIN_COMBAT_HEAL_PERC: Record<MEDNIN_RANK, number> = {
  NONE: 30,
  NOVICE: 30,
  APPRENTICE: 40,
  MASTER: 50,
  LEGENDARY: 60,
};

// Hunting config
/** Staff-editor starting values; each saved contract supplies its own encounter rules. */
export const HUNTING_CONTRACT_DEFAULTS = {
  preparationSeconds: 30,
  hunts: 3,
  cooldownSeconds: 3600,
  experience: 100,
} as const;
export const HUNTING_RANKS = [
  "NONE",
  "D RANK",
  "C RANK",
  "B RANK",
  "A RANK",
  "S RANK",
] as const;
export type HUNTING_RANK = (typeof HUNTING_RANKS)[number];
export const HUNTING_REQUIRED_EXP: Record<HUNTING_RANK, number> = {
  NONE: 0,
  "D RANK": 0,
  "C RANK": 360500,
  "B RANK": 1081500,
  "A RANK": 2163000,
  "S RANK": 3244500,
};
export const HUNTING_ITEM_DROP_CHANCES: Record<
  HUNTING_RANK,
  Record<ItemRarity, number>
> = {
  NONE: {
    COMMON: 15,
    RARE: 0,
    EPIC: 0,
    LEGENDARY: 0,
  },
  "D RANK": {
    COMMON: 15,
    RARE: 10,
    EPIC: 0,
    LEGENDARY: 0,
  },
  "C RANK": {
    COMMON: 20,
    RARE: 15,
    EPIC: 5,
    LEGENDARY: 1,
  },
  "B RANK": {
    COMMON: 25,
    RARE: 20,
    EPIC: 10,
    LEGENDARY: 2,
  },
  "A RANK": {
    COMMON: 30,
    RARE: 25,
    EPIC: 15,
    LEGENDARY: 5,
  },
  "S RANK": {
    COMMON: 40,
    RARE: 30,
    EPIC: 20,
    LEGENDARY: 10,
  },
};

// Gathering config
export const GATHERING_RANKS = [
  "NONE",
  "D RANK",
  "C RANK",
  "B RANK",
  "A RANK",
  "S RANK",
] as const;
export type GATHERING_RANK = (typeof GATHERING_RANKS)[number];
export const GATHERING_REQUIRED_EXP: Record<GATHERING_RANK, number> = {
  NONE: 0,
  "D RANK": 0,
  "C RANK": 360500,
  "B RANK": 1081500,
  "A RANK": 2163000,
  "S RANK": 3244500,
};
export const GATHERING_ITEM_DROP_CHANCES: Record<
  GATHERING_RANK,
  Record<ItemRarity, number>
> = {
  NONE: {
    COMMON: 0,
    RARE: 0,
    EPIC: 0,
    LEGENDARY: 0,
  },
  "D RANK": {
    COMMON: 15,
    RARE: 10,
    EPIC: 0,
    LEGENDARY: 0,
  },
  "C RANK": {
    COMMON: 20,
    RARE: 15,
    EPIC: 5,
    LEGENDARY: 1,
  },
  "B RANK": {
    COMMON: 25,
    RARE: 20,
    EPIC: 10,
    LEGENDARY: 2,
  },
  "A RANK": {
    COMMON: 30,
    RARE: 25,
    EPIC: 15,
    LEGENDARY: 5,
  },
  "S RANK": {
    COMMON: 40,
    RARE: 30,
    EPIC: 20,
    LEGENDARY: 10,
  },
};

// Cooking levels follow the Farming XP curve; ranks are milestones on that curve.
export const COOKING_RANKS = [
  { title: "Apprentice Cook", level: 1 },
  { title: "Chef", level: 25 },
  { title: "1 Star Master Chef", level: 50 },
  { title: "2 Star Master Chef", level: 75 },
  { title: "3 Star Master Chef", level: 100 },
] as const;
export const MAX_COOKING_BATCHES = 10;
export const MAX_COOKING_OUTPUT = 100;
export const MAX_MEAL_DURATION_SECONDS = 604800;

// Crafting config
export const CRAFTING_SERVICES = [
  "CRAFT",
  "IMBUE",
  "DISIMBUE",
  "REPAIR",
  "FORTIFY",
] as const;
export const CRAFTING_SERVICE_MAX_FEE = 1_000_000_000;
export const CRAFTING_REPAIR_BONUS = {
  NOVICE: 0.05,
  APPRENTICE: 0.1,
  MASTER: 0.15,
  FORGEMASTER: 0.2,
} as const;

export const CRAFTING_RANKS = [
  "NOVICE",
  "APPRENTICE",
  "MASTER",
  "FORGEMASTER",
] as const;
export type CRAFTING_RANK = (typeof CRAFTING_RANKS)[number];
export const CRAFTING_REQUIRED_EXP: Record<CRAFTING_RANK, number> = {
  NOVICE: 0,
  APPRENTICE: 540750,
  MASTER: 1622250,
  FORGEMASTER: 3244500,
};
export const CRAFTING_MAX_IMBUED_ITEMS: Record<CRAFTING_RANK, number> = {
  NOVICE: 0,
  APPRENTICE: 1,
  MASTER: 2,
  FORGEMASTER: 3,
};
export const CRAFTING_TIMES_MINS: Record<CRAFTING_RANK, Record<ItemRarity, number>> = {
  NOVICE: {
    COMMON: 60,
    RARE: 0, // Cannot craft rare items
    EPIC: 0, // Cannot craft epic items
    LEGENDARY: 0, // Cannot craft legendary items
  },
  APPRENTICE: {
    COMMON: 40,
    RARE: 65,
    EPIC: 0, // Cannot craft epic items
    LEGENDARY: 0, // Cannot craft legendary items
  },
  MASTER: {
    COMMON: 30,
    RARE: 50,
    EPIC: 70,
    LEGENDARY: 0, // Cannot craft legendary items
  },
  FORGEMASTER: {
    COMMON: 15,
    RARE: 30,
    EPIC: 60,
    LEGENDARY: 160,
  },
};

// Consumable crafting times by crafting rank, independent of item rarity.
export const CONSUMABLE_CRAFTING_TIMES_MINS: Record<CRAFTING_RANK, number> = {
  NOVICE: 2,
  APPRENTICE: 1.5,
  MASTER: 1,
  FORGEMASTER: 0.5,
};

// Ai profile config
export const MAX_STORED_POOL = 5_000_000;
/**
 * Rules per AI profile. A player's jutsu loadout rules end with the backup rules, which do not
 * count; other profiles count every rule.
 */
export const AI_PROFILE_MAX_RULES = 20;
export const NPC_AI_PROFILE_MAX_RULES = 50;

// Training config
export const JUTSU_XP_TO_LEVEL = 1000;
export const JUTSU_LEVEL_CAP = 20;
export const JUTSU_TRAIN_LEVEL_CAP = 25;
export const ELITE_JONIN_JUTSU_LEVEL_CAP = 30;
export const ELITE_JONIN_JUTSU_XP_TO_LEVEL = 5000;
export const ELITE_JONIN_JUTSU_ADVANCED_XP_TO_LEVEL = 10000;
export const ELITE_JONIN_JUTSU_TRAIN_TIME_MULTIPLIER = 5;
export const MAX_DAILY_TRAININGS = 64;
export const MAX_JUTSU_TRAIN_TIME_MS = 60 * 60 * 1000; // 1 hour in milliseconds

// Item level config (PvP ownership XP on UserItem)
/** Default Item.xpToLevel when creating/editing items; each item can override this. */
export const ITEM_XP_TO_LEVEL = 1000;
export const ITEM_LEVEL_CAP = 25;
export const ITEM_XP_ON_WIN = 200;
export const ITEM_XP_ON_LOSS = 100;
export const ITEM_XP_BATTLE_TYPES: BattleType[] = [
  "QUICK_PVP",
  "COMBAT",
  "RANKED_PVP",
  "KAGE_PVP",
  "CLAN_BATTLE",
  "TOURNAMENT",
  "SHRINE_WAR",
];

/** Shared evolution graph limits (jutsu, items, …). */
export const EVOLUTION_MAX_CHILDREN = 3;
export const EVOLUTION_MAX_DEPTH = 3;

// Combat config
export const BATTLE_ARENA_DAILY_LIMIT = 99999;
/** Levels above or below your own that count as "near my level" when finding spar opponents. */
export const SPARRING_NEAR_LEVEL_RANGE = 5;
/** Minutes since a player's last activity during which they count as online. */
export const ONLINE_WINDOW_MINUTES = 30;
export const BATTLE_ARENA_HEAL_COST = 500;
export const ARENA_RECOVERY_IMMUNITY_SECONDS = 3;
/** Time without any immunity before another arena recovery window can be granted. */
export const ARENA_RECOVERY_COOLDOWN_SECONDS = 60;
/** Battles heal this many points for each point of a flat heal's power. */
export const BATTLE_HEAL_SCALE = 10;
export const BATTLE_TAG_STACKING = true;
export const RANKS_RESTRICTED_FROM_PVP: readonly UserRank[] = ["STUDENT", "GENIN"];

/**
 * The game's creator. Attacking them on the map, or a quest fight naming them, opens a PvE
 * trial instead, so their account never enters combat. The map offers that attack whatever
 * their rank and however crowded their tile.
 */
export const CREATOR_USERNAME = "Terriator";
/** Sheet an AI plays as it arrives by transformation, from its previous form to its own. */
export const TRANSFORMATION_ACTION = "transform";
/** First form of the creator's boss fight; later forms are ordinary `AiTransformation` rows. */
export const CREATOR_TRIAL_FIRST_FORM = "creator-trial-student";
/** Longest chain of forms one boss fight can run, opening form included. */
export const BOSS_FIGHT_MAX_FORMS = 8;
/** Battles where an AI's transformation applies; raids, wars and events keep their own rules. */
export const BossFightBattleTypes: BattleType[] = [
  "ARENA",
  "QUEST",
  "RANDOM_ENCOUNTER",
  "HUNTING",
  "OVERWORLD",
];
/** Intensity of an arrival cinematic, weakest first. */
export const TRANSFORMATION_TIERS = [
  {
    tier: 1,
    label: "Spark",
    description: "A quick flash: one ring and a light shake.",
  },
  {
    tier: 2,
    label: "Surge",
    description: "Two rings, more lightning and a stronger shake.",
  },
  {
    tier: 3,
    label: "Overload",
    description: "Three rings, heavy lightning and a darker field.",
  },
  {
    tier: 4,
    label: "Cataclysm",
    description:
      "Five rings, a glitching field and a hard, long shake. Save it for the final form.",
  },
] as const;
export const STREAK_LEVEL_DIFF = 10;

/**
 * Upper bound on the HP a single shield effect may hold. Enforced by ShieldTag.health
 * and used to clamp shields generated in combat (e.g. by the consume tag) so they can
 * never exceed what the schema accepts.
 */
export const SHIELD_MAX_HEALTH = 100000;

/**
 * Effect types that depend on post-mitigated damage values.
 * These must be processed AFTER damage modifiers and pierce have been applied.
 */
export const POST_DAMAGE_MODIFIER_TYPES: string[] = [
  "parry",
  "siphon",
  "wound",
  "afterburn",
  "reflect",
  "recoil",
  "lifesteal",
  "absorb",
  "vamp",
  "consume",
];

// Black market config
export const RYO_FOR_REP_DAYS_FROZEN = 3;
/** Days a ryo-for-rep offer stays listed before the cleaner returns its reputation points. */
export const RYO_FOR_REP_DAYS_LISTED = 7;
export const RYO_FOR_REP_MAX_LISTINGS = 5;
export const RYO_FOR_REP_MIN_REPS = 10;
/** Reputation points a seller must keep after every ryo-for-rep listing. */
export const RYO_FOR_REP_RESERVE = 10;
export const PITY_BLOODLINE_ROLLS = 200;

// Reputation purchase config
export const MAX_REPS_PER_MONTH = 4000;
export const MAX_REPS_EXTRA_PER_MONTH = 250;
/** Share of a referred player's purchased reputation paid to their recruiter. */
export const REFERRAL_REPUTATION_SHARE = 0.1;

// Federal config
/** Days one PayPal or reputation payment keeps its federal tier. */
export const PAYPAL_PAID_PERIOD_DAYS = 31;
/** Days a store receipt with no expiry still vouches: a monthly cycle plus billing retry. */
export const STORE_RECEIPT_FALLBACK_DAYS = 63;
/** Federal tiers sold for reputation points; DIAMOND is sold for money only. */
export type RepsFederalStatus = Exclude<FederalStatus, "NONE" | "DIAMOND">;
export const FED_REPS_COST = {
  NORMAL: 15,
  SILVER: 35,
  GOLD: 50,
} as const satisfies Record<RepsFederalStatus, number>;
/** Reputation charged to move a paid federal tier up to a higher one; never into DIAMOND. */
export const FED_UPGRADE_REPS_COST: Partial<
  Record<FederalStatus, Partial<Record<FederalStatus, number>>>
> = {
  NORMAL: { SILVER: 20, GOLD: 40 },
  SILVER: { GOLD: 20 },
};
/** Daily interest percentage points added to the village bank rate. */
export const FED_BANK_INTEREST: Record<FederalStatus, number> = {
  NONE: 0,
  NORMAL: 2,
  SILVER: 5,
  GOLD: 8,
  DIAMOND: 8,
};
/** Most ryo one daily interest payment can credit, for every federal tier. */
export const BANK_INTEREST_DAILY_CAP = 1_000_000;
export const FED_INVENTORY_SLOTS: Record<FederalStatus, number> = {
  NONE: 0,
  NORMAL: 2,
  SILVER: 5,
  GOLD: 10,
  DIAMOND: 10,
};
export const FED_JUTSU_SLOTS: Record<FederalStatus, number> = {
  NONE: 0,
  NORMAL: 1,
  SILVER: 2,
  GOLD: 3,
  DIAMOND: 3,
};
export const FED_JUTSU_LOADOUTS_BASE = 2;
/** Loadouts added to the base allowance. */
export const FED_JUTSU_LOADOUTS: Record<FederalStatus, number> = {
  NONE: 0,
  NORMAL: 1,
  SILVER: 2,
  GOLD: 3,
  DIAMOND: 4,
};

export const FED_ITEM_LOADOUTS_BASE = 2;
/** Loadouts added to the base allowance. */
export const FED_ITEM_LOADOUTS: Record<FederalStatus, number> = {
  NONE: 0,
  NORMAL: 1,
  SILVER: 2,
  GOLD: 3,
  DIAMOND: 4,
};
export const LOADOUT_NAME_MAX_LENGTH = 24;
// Matches the `actionLog.relatedText` varchar column width; audit text must be
// clamped to this before insert or a long reason fails the write.
export const ACTION_LOG_RELATED_MSG_MAX_LENGTH = 191;
// Max magnitude of a single staff Seichi Silver adjustment (shared by the zod
// schema and the client-side form validation so the bounds stay in sync).
export const SEICHI_SILVER_ADJUST_LIMIT = 1_000_000;
export const FED_EVENT_ITEMS: Record<FederalStatus, number> = {
  NONE: 10,
  NORMAL: 15,
  SILVER: 20,
  GOLD: 25,
  DIAMOND: 30,
};

// Missions config
export const ERRANDS_PER_DAY = 10;
export const MISSIONS_PER_DAY = 9;
/** Overworld quests a player can receive from friendly NPCs per day. */
export const OVERWORLD_QUEST_ROLLS_PER_DAY = 20;

/**
 * Sentinel a client sends as a dialog "contentId"/"nextObjectiveId" when the player picks
 * a terminal dialog branch (a branch with no follow-up objective). The suffix is the dialog
 * objective's own id, so the server completes exactly that objective without routing onward.
 * The prefix distinguishes it from a real next-objective id (plain nanoids, never prefixed),
 * so it can never be mistaken for routing. The quest editor rejects terminal branches; stored
 * quest content may still contain them, and the runtime completes the objective rather than
 * re-opening its dialog.
 */
export const TERMINAL_DIALOG_PREFIX = "__terminal__:";

/** AMBIENT placements are scenery: they roam the map and offer no interaction. */
export const OverworldInteractionTypes = ["FRIENDLY", "HOSTILE", "AMBIENT"] as const;
export type OverworldInteractionType = (typeof OverworldInteractionTypes)[number];

/** `biome` spawns its groups in every sector of the chosen habitats instead of one sector. */
export const OverworldSectorTypes = [
  "specific",
  "random",
  "from_list",
  "biome",
] as const;
export type OverworldSectorType = (typeof OverworldSectorTypes)[number];

export const OverworldLocationTypes = ["specific", "random"] as const;
export type OverworldLocationType = (typeof OverworldLocationTypes)[number];

/** Globe regions random and biome placements spawn in; ocean hosts none. */
export const OverworldHabitats = ["grassland", "desert", "snow"] as const;
export type OverworldHabitat = (typeof OverworldHabitats)[number];
/** Hexes an overworld AI roams from its tile unless staff configure otherwise. */
export const OVERWORLD_DEFAULT_WANDER_RADIUS = 5;
export const OVERWORLD_MAX_WANDER_RADIUS = 10;
/** Copies of one placement across the world; each copy rolls its own tile every day. */
export const OVERWORLD_MAX_SPAWN_COUNT = 500;
export const OVERWORLD_MAX_GROUP_SIZE = 8;
/** Groups a biome placement puts in each of its sectors; it bounds what one sector draws. */
export const OVERWORLD_MAX_GROUPS_PER_SECTOR = 4;
/** Map size range in percent of the default NPC height. */
export const OVERWORLD_MAP_SCALE_RANGE = [30, 250] as const;

export const MEDICAL_MISSIONS_PER_DAY = 9;
export const PVP_MISSIONS_PER_DAY = 9;
/** Number of daily missions that pay full rewards. */
export const MISSIONS_FULL_REWARD_COUNT = 9;
export const ADDITIONAL_MISSION_REWARD_MULTIPLIER = 0.4;

// War config
export const WAR_VILLAGE_MAX_SECTORS = 12;
export const WAR_FACTION_MAX_SECTORS = 6;
export const WAR_MINIMUM_TOKENS_FOR_BEING_ATTACKABLE = 10000;
export const WAR_MINIMUM_MEMBERS_REQUIRED = 10; // Minimum members required for war participation
export const WAR_WINNING_BOOST_DAYS = 3;
export const WAR_WINNING_BOOST_REGEN_PERC = 40;
export const WAR_WINNING_BOOST_TRAINING_PERC = 20;
export const WAR_TOKEN_REDUCTION_INTERVAL_HOURS = 24; // How often tokens should be reduced
export const WAR_LOSING_COOLDOWN_DAYS = 10; // Cooldown for losing a war
export const WAR_WINNING_COOLDOWN_DAYS = 3; // Cooldown for winning a war
export const WAR_VICTORY_TOKEN_BONUS = 3000000; // Victory bonus tokens
export const WAR_PURCHASE_SHRINE_TOKEN_COST = 100000; // Cost in village tokens to purchase a shrine
export const WAR_DECLARATION_COST = 1000000; // Cost in village tokens to declare war
export const WAR_DECLARATION_COOLDOWN_HOURS = 24; // Cooldown after a rejected/cancelled war declaration
export const WAR_MISSION_REQUIRED_RANK: UserRank = "CHUNIN";
export const WAR_MISSIONS_PER_DAY = 5; // Maximum war missions per day
export const WAR_ATTACKER_EXHAUSTION_MULTIPLIER = 1.1; // Attacker gets 10% more war exhaustion
export const WAR_ALLY_OFFER_MIN = 1000; // Minimum token offer for allies
export const WAR_ALLY_MAX_PAYMENT_PERCENTAGE = 0.2; // Maximum payment as percentage of village tokens (20%)

// Faction raids share war combat with a separate outcome policy.
export const FACTION_RAID_COST = 40_000;
export const FACTION_RAID_MIN_MEMBERS = 20;
export const FACTION_RAID_STRUCTURE_HP = 1_000;
export const FACTION_RAID_DAILY_DRAIN = 300;
export const FACTION_RAID_MAX_DAYS = 2;
export const FACTION_RAID_REWARD = 100_000;
export const FACTION_RAID_BOOST_PERCENT = 20;
export const FACTION_RAID_BOOST_HOURS = 24;
export const FACTION_RAID_TARGET_COOLDOWN_HOURS = 48;
export const FACTION_RAID_FAILURE_COOLDOWN_HOURS = 72;
export const FACTION_RAID_STRUCTURE_ROUTES = [
  "/missionhall",
  "/traininggrounds",
  "/itemshop",
  "/battlearena",
  "/warehouse",
] as const;
export const STRONGHOLD_MEMBER_GRACE_HOURS = 72;

// War health system (per-instance health pools)
export const WAR_INSTANCE_HEALTH = 10000; // Base war health per war instance

// War health damage/recovery per kill by rank
export const WAR_HEALTH_REMOVE = 5; // Base war health damage per kill
export const WAR_HEALTH_RECOVER = 2; // Base war health recovery per kill
export const WAR_HEALTH_ANBU_REMOVE = 10;
export const WAR_HEALTH_ANBU_RECOVER = 5;
export const WAR_HEALTH_ASSASSIN_REMOVE = 10;
export const WAR_HEALTH_ASSASSIN_RECOVER = 5;
export const WAR_HEALTH_ELDER_REMOVE = 15;
export const WAR_HEALTH_ELDER_RECOVER = 10;
export const WAR_HEALTH_COLEADER_REMOVE = 15;
export const WAR_HEALTH_COLEADER_RECOVER = 10;
export const WAR_HEALTH_KAGE_REMOVE = 35;
export const WAR_HEALTH_KAGE_RECOVER = 15;
export const WAR_HEALTH_KAGEDEATH_REMOVE = 50;

// Sector control impact on townhall
export const WAR_SECTOR_LOSS_TOWNHALL_DAMAGE = 300; // Townhall HP lost when losing a sector

// Enhanced rewards
export const WAR_VICTORY_STRUCTURE_BOOST_LEVELS = 3; // Temporary level boost for structures on war victory
export const WAR_VICTORY_STRUCTURE_BOOST_DAYS = 5; // Days the structure boost lasts
export const WAR_VICTORY_BOOSTED_STRUCTURES = [
  "/traininggrounds",
  "/ramenshop",
  "/missionhall",
  "/home",
  "/battlearena",
] as const;

// Enhanced punishment
export const WAR_DEFEAT_STRUCTURE_PENALTY_LEVELS = 3; // Levels lost on all structures when losing a war
export const WAR_DEFEAT_STRUCTURE_PENALTY_DAYS = 7; // Days the structure penalty lasts (temporary)

// Percentage-based token decay
export const WAR_DAILY_TOKEN_DECAY_PERCENT_BASE = 3; // 3% daily decay
export const WAR_DAILY_TOKEN_DECAY_PERCENT_DAY_5 = 6; // 6% daily decay after 5 days
export const WAR_DAILY_TOKEN_DECAY_PERCENT_DAY_8 = 10; // 10% daily decay after 8 days

// Daily war health drain (affects both sides equally each day)
export const WAR_DAILY_HEALTH_DRAIN = 400; // War health drained from both sides daily

// War duration limit
export const WAR_MAX_DURATION_DAYS = 14; // Maximum war duration before auto-resolution

// Skill point leveling constants
export const SKILL_POINT_MIN_LEVEL = 31; // Minimum level to start gaining skill points from leveling
export const MAX_SKILL_POINTS_FROM_LEVELING = 30; // Maximum skill points that can be gained from leveling
export const SKILL_POINT_MAX_LEVEL =
  SKILL_POINT_MIN_LEVEL + MAX_SKILL_POINTS_FROM_LEVELING - 1; // Maximum level to gain skill points from leveling

export const WAR_SECTORWAR_AI_SHRINE_REDUCE = 10; // KIlling AI shrine hp decrease
export const WAR_SECTORWAR_AI_SHRINE_RECOVER = 3; // Shrine HP regained per shrine (SHRINE_WAR) battle that goes the owner's way
export const WAR_SECTORWAR_PVP_SHRINE_REDUCE = 20; // Killing a player in a sector war shrine hp decrease
export const WAR_SECTORWAR_PVP_SHRINE_RECOVER = 7; // Shrine HP regained per PvP battle at a contested shrine that goes the owner's way
export const WAR_RAID_SHRINE_HP = 500; // Fixed HP for Village Wars and Raids (abstract mechanic)
export const WAR_SHRINE_CAPTURE_WARHEALTH_DMG = 200; // Damage to war health when shrine is captured (HP <= 0)
export const WAR_SHRINE_RECAPTURE_WARHEALTH_HEAL = 150; // Heal to war health when shrine is recaptured (HP > 25%)
export const WAR_RECAPTURE_THRESHOLD = 0.25; // Threshold for recapture (25% of max shrine HP)
export const SHRINE_STATUSES = ["ACTIVE", "CAPTURED"] as const; // Status tracking for shrine capture/recovery cycles
export const WAR_SHRINE_IMAGE =
  "https://ui0arpl8sm.ufs.sh/f/world-shrine-akikaze-c1602b7764686d7d1bdf028f.webp";
/** Shrine architecture follows the biome; map terrain supplies the ground beneath its foundation. */
export const WAR_SHRINE_IMAGE_BY_BIOME: Record<CombatBiome, string> = {
  ocean:
    "https://ui0arpl8sm.ufs.sh/f/world-shrine-horizon-e0f90ae3ed79479bc27838e4.webp",
  ground: WAR_SHRINE_IMAGE,
  dessert:
    "https://ui0arpl8sm.ufs.sh/f/world-shrine-shirohana-6f2547d00c466af2aa8d400c.webp",
  ice: "https://ui0arpl8sm.ufs.sh/f/world-shrine-hyorin-577db546f0abfb28385b835d.webp",
  snow: "https://ui0arpl8sm.ufs.sh/f/world-shrine-hyorin-577db546f0abfb28385b835d.webp",
  arena: WAR_SHRINE_IMAGE,
  default: WAR_SHRINE_IMAGE,
};
export const WAR_STATES = [
  "ACTIVE",
  "ATTACKER_VICTORY",
  "DEFENDER_VICTORY",
  "DRAW",
  "COMPLETED",
  "CANCELLED",
] as const;
export const WAR_SHRINE_MAINTENANCE_DAYS = 7;
export const WAR_TYPES = [
  "VILLAGE_WAR",
  "SECTOR_WAR",
  "WAR_RAID",
  "WORLD_WAR",
] as const;
/** Wars fought between villages over their shrines, as opposed to sector wars. */
export const VILLAGE_WAR_TYPES: (typeof WAR_TYPES)[number][] = [
  "VILLAGE_WAR",
  "WAR_RAID",
];
export const SHRINE_BOOST_COST = 15_000;
export const SHRINE_BOOST_BASE_PERC = 10; // Base shrine boost with 1+ shrines (10%)
export const SHRINE_BOOST_PER_SHRINE_PERC = 3.33; // Additional boost per shrine (~3.33% per additional shrine for 10-20% range)
export const SHRINE_UPGRADE_COST = 60_000;
export const SHRINE_BOOST_DURATION_HOURS = 2;
/** Each boost template slot lasts one boost. Stored template `slotIndex` values depend on this layout. */
export const SHRINE_BOOST_SLOTS_PER_DAY = 24 / SHRINE_BOOST_DURATION_HOURS;
export const SHRINE_AI_UNLOCK_COST = 10_000;
export const SHRINE_WEEKLY_MAINTENANCE_COST = 5_000;
export const SHRINE_MAX_AI_ASSIGNMENTS = 3;
export const SHRINE_HP_BY_LEVEL = { 1: 3000, 2: 4000, 3: 5000 } as const;
export const SHRINE_MAX_LEVEL = Math.max(
  ...Object.keys(SHRINE_HP_BY_LEVEL).map(Number),
);
export const SHRINE_BOOST_REQUIRED_LEVEL = 3;
export const SHRINE_BOOST_TYPES = [
  "Training",
  "PVP",
  "Mission",
  "Errands",
  "Crafting",
] as const;
export type SHRINE_BOOST_TYPE = (typeof SHRINE_BOOST_TYPES)[number];
// Display metadata co-located with the canonical type list. Adding a new entry to
// SHRINE_BOOST_TYPES will produce a TS error here until matching display data is provided.
export const SHRINE_BOOST_DISPLAY: Record<
  SHRINE_BOOST_TYPE,
  { color: string; abbrev: string }
> = {
  Training: { color: "bg-green-700 text-green-200", abbrev: "Trn" },
  PVP: { color: "bg-purple-700 text-purple-200", abbrev: "PVP" },
  Mission: { color: "bg-orange-700 text-orange-200", abbrev: "Mis" },
  Errands: { color: "bg-red-700 text-red-200", abbrev: "Err" },
  Crafting: { color: "bg-cyan-700 text-cyan-200", abbrev: "Crf" },
};
export type WarType = (typeof WAR_TYPES)[number];
export type WarState = (typeof WAR_STATES)[number];

// PvP Rewards
export const PVP_KILL_TOKEN_REWARD = 300; // Base village tokens for PvP kill
export const PVP_KILL_TOKEN_REWARD_ANBU = 500; // Village tokens for PvP kill by ANBU member
export const PVP_KILL_TOKEN_REWARD_ASSASSIN = 500; // Village tokens for PvP kill by Assassin member
export const PVP_KILL_PRESTIGE_REWARD = 150; // Base prestige for PvP kill
export const PVP_KILL_PRESTIGE_REWARD_ANBU = 300; // Prestige for PvP kill by ANBU member
export const PVP_KILL_PRESTIGE_REWARD_ASSASSIN = 300; // Prestige for PvP kill by Assassin member
export const PVP_KILL_ANBU_POINTS_REWARD = 5; // ANBU points for PvP kill by ANBU member
export const WAR_TORN_SECTOR_BASE_MONEY = 2000; // Base money reward for battles in war-torn sector (sector 335)

// MPVP Battle Types (for generalized multiplayer PvP battles)
export const MPVP_BATTLE_TYPES = [
  "TERRITORY_WAR",
  "CLAN_BATTLE",
  "SHRINE_BATTLE",
  "RAID_BATTLE",
  "CYPHER_HUNT",
] as const;

export const MPVP_BATTLE_SIDES = ["ATTACKER", "DEFENDER"] as const;
export type MpvpBattleSide = (typeof MPVP_BATTLE_SIDES)[number];

// Shrine Battle Config
export const SHRINE_BATTLE_MIN_ATTACKERS = 2;
export const SHRINE_BATTLE_MAX_USERS_PER_SIDE = 3;
export const SHRINE_BATTLE_LOBBY_SECONDS = 60;
export const SHRINE_BATTLE_STALE_LOBBY_SECONDS = 300; // 5 min grace past lobby window

// Raid Battle Config
export const RAID_MAX_CONCURRENT_TEAMS = 5;
export const RAID_BATTLE_LOBBY_SECONDS = 60;
/** Exclusive raid windows begin when a sector shrine falls. */
export const EXCLUSIVE_RAID_DURATION_HOURS = 24;
export const RAID_CLAIMING_TIMEOUT_MS = 30000; // 30 seconds timeout for claiming state

// Clans config
export const CLAN_MPVP_MAX_USERS_PER_SIDE = 3;
export const CLAN_CREATE_PRESTIGE_REQUIREMENT = 100;
export const CLAN_CREATE_RYO_COST = 10000000;
export const CLAN_RANK_REQUIREMENT = "GENIN";
export const CLAN_MAX_MEMBERS = 100;

// Elder nomination schedule
export const ELDER_NOMINATION_CUTOFF_DAY = 25;
export const ELDER_NOMINATION_DEADLINE_DAY = 28;

// Elder governance
export const KAGE_ELDER_REMOVAL_LOCK_SECS = 14 * 24 * 3600; // Minimum kage tenure before elder removal votes
export const ELDER_MIN_VOTING_COUNT = 3; // Minimum elders required to initiate or cast any vote
export const ELDER_WAR_VOTE_HOURS = 24; // Hours elders have to vote on war declarations
export const ELDER_KAGE_REMOVAL_VOTE_DAYS = 7; // Days elders have to vote on kage removal
export const ELDER_VOTE_TYPES = ["WAR_DECLARATION", "KAGE_REMOVAL"] as const;
export const ELDER_VOTE_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export const CLANS_PER_STRUCTURE_LEVEL = 999999;
export const CLAN_LOBBY_SECONDS = 30;
/** Shared clan rewards, credited once per victory rather than once per participant. */
export const CLAN_BATTLE_REWARD_POINTS = 4000;
export const CLAN_BATTLE_REWARD_RYO = 1000000;
/** Banked ryo received for each spendable clan point converted by leadership. */
export const CLAN_POINT_RYO_RATE = 200;

// Clan boost system - Ryo-based
export const CLAN_BOOST_MAX_LEVEL = 10;
export const CLAN_BOOST_PERCENT_PER_LEVEL = 2;

export const ClanBoostTypes = [
  "trainingBoost",
  "ryoBoost",
  "regenBoost",
  "missionRewardBoost",
  "craftingTimeBoost",
  "craftingExpBoost",
  "hunterExpBoost",
  "gathererExpBoost",
] as const;
export type ClanBoostType = (typeof ClanBoostTypes)[number];

export const CLAN_BOOST_CONFIG: Record<
  ClanBoostType,
  { baseCost: number; perLevelCost: number; label: string; villageOnly: boolean }
> = {
  trainingBoost: {
    baseCost: 100000,
    perLevelCost: 30000,
    label: "Training boost",
    villageOnly: false,
  },
  ryoBoost: {
    baseCost: 50000,
    perLevelCost: 30000,
    label: "Ryo gain boost",
    villageOnly: false,
  },
  regenBoost: {
    baseCost: 50000,
    perLevelCost: 20000,
    label: "Regen boost",
    villageOnly: true,
  },
  missionRewardBoost: {
    baseCost: 100000,
    perLevelCost: 30000,
    label: "Mission reward boost",
    villageOnly: true,
  },
  craftingTimeBoost: {
    baseCost: 200000,
    perLevelCost: 30000,
    label: "Crafting time reduction",
    villageOnly: false,
  },
  craftingExpBoost: {
    baseCost: 200000,
    perLevelCost: 40000,
    label: "Crafting exp boost",
    villageOnly: true,
  },
  hunterExpBoost: {
    baseCost: 200000,
    perLevelCost: 40000,
    label: "Hunter exp boost",
    villageOnly: true,
  },
  gathererExpBoost: {
    baseCost: 200000,
    perLevelCost: 40000,
    label: "Gatherer exp boost",
    villageOnly: true,
  },
};

export const CLAN_COLOR_CHANGE_REP_COST = 50;
export const CLAN_ASSASSIN_SLOTS = [
  "assassin1",
  "assassin2",
  "assassin3",
  "assassin4",
  "assassin5",
  "assassin6",
  "assassin7",
  "assassin8",
  "assassin9",
  "assassin10",
] as const;
export type CLAN_ASSASSIN_SLOT = (typeof CLAN_ASSASSIN_SLOTS)[number];

// Assassin config (factions only)
export const ASSASSIN_MAX_PER_FACTION = 10;

// Faction settlement costs
export const HIDEOUT_COST = 50_000_000;
export const STRONGHOLD_REESTABLISH_COST = 100_000_000; // Ryo
export const STRONGHOLD_MONTHLY_MAINTENANCE = 30_000; // Faction points
export const FACTION_MIN_MEMBERS_FOR_STRONGHOLD = 30;

// Tournament Config
export const TOURNAMENT_ROUND_SECONDS = 30 * 60;

// Training gains
export const GAME_SETTING_GAINS_MULTIPLIER = ["0", "2", "4", "8"] as const;

// Map settings
export const SECTOR_TYPES = [
  "VILLAGE",
  "OUTLAW",
  "SAFEZONE",
  "HIDEOUT",
  "STRONGHOLD",
] as const;

// Conversation config
export const CONVERSATION_PAUSE_HIDDEN_MINS = 5;
/** Length bounds of a conversation or report comment. */
export const COMMENT_MIN_LENGTH = 4;
export const COMMENT_MAX_LENGTH = 5000;
/** Conversations a player can mute individually in the chat panel. */
export const MAX_MUTED_CONVERSATIONS = 100;
export const MESSAGING_MIN_LEVEL = 3;
/** Recipients a player can add when starting a conversation. */
export const CONVERSATION_MAX_USERS = 5;
/** Earlier messages a player can quote in one conversation message. */
export const CONVERSATION_MAX_QUOTES = 5;
export const conversationQuoteLimitMessage = `You can quote at most ${CONVERSATION_MAX_QUOTES} messages at once`;
export const FORUM_MIN_LEVEL = 3;
export const AUCTION_HOUSE_MIN_LEVEL = 15;
export const REP_TRADE_MIN_LEVEL = 15;
export const messagingLevelMessage = `You must reach level ${MESSAGING_MIN_LEVEL} to send messages`;
export const forumLevelMessage = `You must reach level ${FORUM_MIN_LEVEL} to post in the forum`;
export const auctionHouseLevelMessage = `You must reach level ${AUCTION_HOUSE_MIN_LEVEL} to use the auction house`;
export const repTradeLevelMessage = `You must reach level ${REP_TRADE_MIN_LEVEL} to buy or sell reputation with other players`;

// Parental controls
/** Players a parent can approve for private messages. */
export const PARENTAL_MAX_APPROVED_PLAYERS = 50;

export const REPORT_CONTEXT_WINDOW = 20;
export const MODERATION_IMAGE_LIMIT = 4;
export const MODERATION_BATTLE_ACTION_LIMIT = 100;
export const MODERATION_TEXT_LIMIT = 12000;
export const MODERATION_CONTEXT_TEXT_LIMIT = 48000;
export const MODERATION_ACCOUNT_HISTORY_DAYS = 365;
export const MODERATION_NETWORK_HISTORY_DAYS = 90;
export const MODERATION_ACCOUNT_CASE_LIMIT = 20;
export const MODERATION_ACCOUNT_REASON_LIMIT = 500;
export const MODERATION_RESPONSE_LIMIT = 40;
export const MODERATION_SUPPORT_LIMIT = 5;
export const MODERATION_RELATED_ACCOUNT_LIMIT = 10;
export const MODERATION_IDENTITY_LIMIT = 20;
export const MODERATION_RELATED_BAN_LIMIT = 100;
/** How long a report timeout silences the reported user. */
export const REPORT_TIMEOUT_HOURS = 1;

// Kage config
export const FRIENDLY_PRESTIGE_COST = 10000; // Prestige cost of killing friendly
export const KAGE_ANBU_DELETE_COST = 3000; // Anbu delete cost
export const KAGE_DEFAULT_PRESTIGE = 5000; // Starting prestige of kage
export const KAGE_DELAY_SECS = 3 * 24 * 3600; // Delay before kage can perform actions (3 days)
export const KAGE_MAX_ELDERS = 3;
export const KAGE_MAX_WEEKLY_PRESTIGE_SEND = 6000; // Maximum weekly prestige send from elders
export const KAGE_MIN_DAYS_IN_VILLAGE = 20; // minimum days in village to become kage
export const KAGE_MIN_PRESTIGE = 10000; // Remove kage if below
export const KAGE_PRESTIGE_COST = 10000; // Cost of failed challenge
export const KAGE_PRESTIGE_REQUIREMENT = 100000; // To challeng kage
export const KAGE_RANK_REQUIREMENT = "JONIN";
export const KAGE_WAR_DECLARE_COST = 10000; // Kage prestige spent to declare an enemy
export const KAGE_CHALLENGE_WIN_PRESTIGE = 5000; // Kage prestige gain of winning challenge
export const WAR_FUNDS_COST = 10000; // Village tokens spent to declare an enemy

// Ranked PVP config
export const RANKED_REQUIRED_RANK: UserRank = "CHUNIN";
export const RANKED_ENTRY_COST = 40000;
export const RANKED_STREAK_BONUS = 2;
// Max seconds a player waits in the ranked queue before rank is ignored and
// they are matched with any other queued player.
export const RANKED_QUEUE_MAX_WAIT_SECS = 300;
// Minimum LP a player gains from a ranked win, regardless of the Elo delta.
export const RANKED_MIN_LP_GAIN = 18;
// LP each player gains from a ranked draw, outside the Elo calculation.
export const RANKED_DRAW_LP = 10;
// LP added to a win per rank the opponent stands above the winner.
export const RANKED_UPSET_BONUS_PER_RANK = 10;
// A loss shrinks by RANKED_LOSS_PROTECTION_FACTOR when the opponent stands at least
// RANKED_LOSS_PROTECTION_RANK_GAP ranks above the loser.
export const RANKED_LOSS_PROTECTION_RANK_GAP = 2;
export const RANKED_LOSS_PROTECTION_FACTOR = 0.5;
// Matchmaking LP radius: RANKED_RADIUS_STEP_LP to start, one more step every
// RANKED_RADIUS_STEP_SECS in queue, capped at RANKED_RADIUS_MAX_LP.
export const RANKED_RADIUS_STEP_LP = 50;
export const RANKED_RADIUS_STEP_SECS = 60;
export const RANKED_RADIUS_MAX_LP = 250;
export const RANKED_SANNIN_TOP_PLAYERS = 10;
export const RANKED_RANKS = [
  "Unranked",
  "Wood",
  "Adept",
  "Master",
  "Legend",
  "Sannin",
] as const;
export type RankedRank = (typeof RANKED_RANKS)[number];
export const RANKED_LEGEND_LP_REQUIREMENT = 900;
/** LP a Legend player loses at each daily reset without a recent ranked battle. */
export const RANKED_LP_DAILY_DECAY = 70;
/** Days without a ranked battle, on either side, before a Legend player's LP decays. */
export const RANKED_DECAY_INACTIVE_DAYS = 5;
/** LP a player enters the ranked season with: the Wood division threshold. */
export const RANKED_ENTRY_LP = 150;
export const RANKED_DIVISIONS = [
  { key: "UNRANKED", name: "Unranked", rankedLp: 0, kFactor: 40 },
  { key: "WOOD", name: "Wood", rankedLp: RANKED_ENTRY_LP, kFactor: 40 },
  { key: "ADEPT", name: "Adept", rankedLp: 300, kFactor: 32 },
  { key: "MASTER", name: "Master", rankedLp: 600, kFactor: 24 },
  {
    key: "LEGEND",
    name: "Legend",
    rankedLp: RANKED_LEGEND_LP_REQUIREMENT,
    kFactor: 16,
  },
  { key: "SANNIN", name: "Sannin", rankedLp: Infinity, kFactor: 16 },
] as const satisfies readonly {
  key: string;
  name: RankedRank;
  rankedLp: number;
  kFactor: number;
}[];
export const QUICK_PVP_REQUIRED_RANK = "CHUNIN";
export const QUICK_PVP_SETTING = "quickPvpEnabled";
export const QUICK_PVP_WIN_SILVER = 2;
export const QUICK_PVP_PARTICIPATION_SILVER = 1;
export const DAILY_PVP_SILVER_CAP = 20;

/** Arena PvP normalizes each mastery independently of the earned progression cap. */
export const RANKED_PVP_STATS = {
  strength: MAX_GENS_CAP,
  intelligence: MAX_GENS_CAP,
  willpower: MAX_GENS_CAP,
  speed: MAX_GENS_CAP,
  offence: MAX_STATS_CAP,
  defence: MAX_STATS_CAP,
  ninjutsuMastery: MAX_MASTERY_CAP,
  genjutsuMastery: MAX_MASTERY_CAP,
  taijutsuMastery: MAX_MASTERY_CAP,
  bukijutsuMastery: MAX_MASTERY_CAP,
  bloodlineMastery: MAX_MASTERY_CAP,
  sageMastery: MAX_MASTERY_CAP,
};
/** Flat damage-given multiplier used in ranked instead of real bloodline tags. */
export const RANKED_BLOODLINE_EFFECT_MULT = 1.4;
export const RANKED_LOADOUT_MAX_JUTSUS = 15;
export const RANKED_LOADOUT_MAX_WEAPONS = 2;
export const RANKED_LOADOUT_MAX_CONSUMABLES = 4;
export const RANKED_LOADOUT_MAX_POISON_ITEMS = 1;
export const RANKED_LOADOUT_MAX_INCREASECOST_ITEMS = 1;

// Game assets
export const ID_ACADEMY_BARRIER = "academy-training-barrier";
export const ID_ACADEMY_CINDER_FIELD = "academy-cinder-field";
export const ID_ANIMATION_SMOKE = "gkYHdSzsHu";
export const ID_ANIMATION_HIT = "oh4kVNrAwF";
export const ID_ANIMATION_HEAL = "I9aYhT5wMB";
export const ID_SFX_SMOKE = "16vlpusdcPY8Ki3zE4qOs";
export const ID_SFX_HIT = "yGzPWg1cLQc6dYd1EpCsl";
export const ID_SFX_HEAL = "4iG_WpgEmPGUzHn8z129r";
export const ID_SFX_MOVE = "Tze4i8gvgSHNZ-D4ffcAu";
export const ID_SFX_CLEANSE = "mOSkDnYv4hchkPbhdpTDd";
export const ID_SFX_CLEAR = "mOSkDnYv4hchkPbhdpTDd";
/** Library sounds behind a boss form's arrival: its power surging, then bursting out. */
export const ID_SFX_TRANSFORMATION_SURGE = "kEtVeccUUea888kBAMLiR";
export const ID_SFX_TRANSFORMATION_BURST = "vJNaizZBpHEKyccPE1wem";

// Discord invite link
export const DISCORD_INVITE_URL = "https://discord.gg/eNtgPdAh7j";

/**
 * Canonical origin for the site. Every absolute URL emitted in metadata, the sitemap
 * and structured data is built from this, so the www/non-www split never produces two
 * indexable copies of the same page.
 */
export const SITE_URL = "https://www.theninja-rpg.com";

// Source repository
export const GITHUB_REPO_URL = "https://github.com/studie-tech/TheNinjaRPG";
export const GITHUB_ISSUES_URL = `${GITHUB_REPO_URL}/issues`;

// GitHub REST endpoint for this repository (support issue escalation)
export const GITHUB_API_ENDPOINT =
  "https://api.github.com/repos/studie-tech/TheNinjaRPG";

// Biome backgrounds
export const IMG_BG_OCEAN =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIo4wHixfOewksxBoS1HQCihpL7c42Ky9uUFv.webp";
export const IMG_BG_ICE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRXmgug0udmODoNtpa0FMcwI4k2Eq7nJhyvjl.webp";
export const IMG_BG_SNOW =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVWyAP1F2veAXohUuE59nTQHRJIYjtiG18aF4.webp";

// Images
export const IMG_DEFAULT_PROFILE_PICTURE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ19UqON6bo95WClq4K0wxZUmJcvThgdVenO3P.webp";
export const IMG_OCCUPATION_GATHERING =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJePgzrqyV3OvUJQExAi0bGoIZDF74LqSnHRdp.webp";
export const IMG_OCCUPATION_HUNTER =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2xooNenMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8.webp";
export const IMG_OCCUPATION_CRAFTING =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7YhkcAXKPBOUWGyFuM4DlL1v5HNTZhkte0z6.webp";

// Shared clock for path publication and its interpolated presentation.
export const SECTOR_WALK_STEP_MS = 100;

// Global day/night cycle (UTC, shared across world views)
export const WORLD_CYCLE_SECONDS = 30 * 60;
export const WORLD_DAY_SECONDS = 15 * 60;
export const WORLD_NIGHT_SECONDS = 15 * 60;
export const WORLD_CYCLE_TRANSITION_SECONDS = 45;
export const WORLD_DAY_BRIGHTNESS = 1;
export const WORLD_NIGHT_BRIGHTNESS = 0.8;

// Farming occupation
export const FARM_STARTING_PLOTS = 5;
export const FARM_PLOT_COLUMNS = 5;
export const FARM_MAX_PLOTS = 20;
export const FARM_WATER_TIME_REDUCTION_SECONDS = 15 * 60;
export const FARM_ACTIVITY_REWARD_TIME_REDUCTION_SECONDS = 60;
export const FARM_PVP_LOSS_TIME_REDUCTION_SECONDS = 60;
export const FARM_PVP_WIN_TIME_REDUCTION_SECONDS = 90;
export const FARM_GOLD_FED_TIME_REDUCTION_PERCENT = 15;
export const FARM_MAX_CROP_SELL_QUANTITY = 50;
/** Maximum quantity per farm-shop purchase, shared by its controls and validator. */
export const FARM_MAX_SHOP_PURCHASE_QUANTITY = 99;
export const FARM_CROPS_PER_EXTRACTOR = 10;
export const FARM_SEED_EXTRACTION_SECONDS_PER_CROP = 5 * 60;
export const FARM_WATER_EXPERIENCE = 15;
export const FARM_PLOT_PURCHASE_COST = 250;
export const FARM_EXTRACTOR_PURCHASE_COST = 500;
export const FARM_GROWTH_STAGES = 4;
export const FARMING_MAX_LEVEL = 100;
export const FARM_PLOT_PURCHASE_MIN_LEVEL = 10;
export const FARM_PLOT_PURCHASE_LEVEL_INTERVAL = 6;

export const FARM_LEVEL_EXTRACTOR_CAP: { level: number; max: number }[] = [
  { level: 1, max: 0 },
  { level: 10, max: 1 },
  { level: 55, max: 2 },
  { level: 100, max: 3 },
];

export const FARM_SHOP_ENTRY_TYPES = [
  "PLOT",
  "EXTRACTOR",
  "SEED",
  "FERTILIZER",
] as const;
export type FarmShopEntryType = (typeof FARM_SHOP_ENTRY_TYPES)[number];

export const FARM_SHOP_ENTRIES: {
  type: FarmShopEntryType;
  label: string;
  cost: number;
  minLevel: number;
  itemId?: string;
}[] = [
  {
    type: "PLOT",
    label: "Extra Farm Plot",
    cost: FARM_PLOT_PURCHASE_COST,
    minLevel: FARM_PLOT_PURCHASE_MIN_LEVEL,
  },
  {
    type: "EXTRACTOR",
    label: "Seed Extractor",
    cost: FARM_EXTRACTOR_PURCHASE_COST,
    minLevel: 10,
  },
];

// Farm scene textures. Source copies: assets/farming/*
export const IMG_FARM_BACKGROUND =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMIve8pJtsO4cexqW2RDgkE3zZbNXSFGitmna";
export const IMG_FARM_PLOT_SOIL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0jZR4BgrYldRWJcD6vE10SjNsXHeA9pVMfQi";

// Merchandise artwork
export const IMG_MERCH_ARTWORK = {
  akasumi: "https://uploadthing.b-cdn.net/f/po9DNoBb_x-y2Ana-4R05.webp",
  akikaze: "https://uploadthing.b-cdn.net/f/60C-fRrHl4nPl93HRMA0j.webp",
  anbu: "https://uploadthing.b-cdn.net/f/TFLBQW_bBzYUn-VjQrpn4.webp",
  bloodenchanted: "https://uploadthing.b-cdn.net/f/AiVd6l2jZgKW7kinKJWIX.webp",
  blueblade: "https://uploadthing.b-cdn.net/f/5g1MOfv7TDgxsS_JiquKe.webp",
  buffpotatoes: "https://uploadthing.b-cdn.net/f/VIQBvqjHwOwVlf-IgYQWb.webp",
  buffsr: "https://uploadthing.b-cdn.net/f/Egfuy9wNzxbMXcXZVeF2T.webp",
  core1:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW22nAzvszvj71yaSYC0MDOmbko5q9JAGuLHf",
  core3:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEJfoY9HLfKL5D7TAFe29bymSaPCIQ846MdzG",
  core2: "https://uploadthing.b-cdn.net/f/m7fO-lHKGjd8MlOc8Ax3F.webp",
  cosmic: "https://uploadthing.b-cdn.net/f/JjJQ23CUkXsdudyoBtyZ6.webp",
  duckcontent: "https://uploadthing.b-cdn.net/f/SUBLqCOioXWryLaJVbyN4.webp",
  forsaken: "https://uploadthing.b-cdn.net/f/FfEwU5uSjvoYtdbsEzJBA.webp",
  horizon: "https://uploadthing.b-cdn.net/f/UhN8zPCGhYp-YrT__eAHv.webp",
  hospital: "https://uploadthing.b-cdn.net/f/NSvaG7Svkb06qqdyhuxvQ.webp",
  hyorin: "https://uploadthing.b-cdn.net/f/CyvEr4LV6tRTQSIRaH1RV.webp",
  momo: "https://uploadthing.b-cdn.net/f/qxERGVGmCSpP-H6qAHp3L.webp",
  monarch: "https://uploadthing.b-cdn.net/f/q46RMroKAMPBRVEVziHyM.webp",
  ramen: "https://uploadthing.b-cdn.net/f/sZWZowANKa8AxzzoYgh6B.webp",
  serverhamster: "https://uploadthing.b-cdn.net/f/Or0hBi_lBNZGhyvVF_MLj.webp",
  shirohana: "https://uploadthing.b-cdn.net/f/BtjyPoE4U21HoMIxoC5mF.webp",
  shiroi: "https://uploadthing.b-cdn.net/f/L-jeOmqr-DDjb3I6BT2Gf.webp",
  spoonharvest: "https://uploadthing.b-cdn.net/f/Y8Bzjer2QQZ33GhH6z9cN.webp",
  syndicate: "https://uploadthing.b-cdn.net/f/W2YlBcDJmZxctWEpOKitR.webp",
  touchgrass: "https://uploadthing.b-cdn.net/f/Sc7QnstyxsnAPGCaYGtPR.webp",
  tsukimori: "https://uploadthing.b-cdn.net/f/jQR3qzAuImY5zChRLCgRa.webp",
} as const;

// Kessen card game artwork. Card illustrations live on each card item (`cardData.artUrl`).
/** Kessen's title logo, matching the minigames' shared visual identity. */
export const IMG_KESSEN_LOGO =
  "https://uploadthing.b-cdn.net/f/kessen-logo-d4de6b291297a6ca.webp";

export const IMG_KESSEN_BOARD =
  "https://uploadthing.b-cdn.net/f/kessen-ASGtfBcVOi.webp";
export const IMG_KESSEN_CARD_BACK =
  "https://uploadthing.b-cdn.net/f/kessen-eFEoi3E6Ci.webp";
export const IMG_KESSEN_HALL_HERO =
  "https://uploadthing.b-cdn.net/f/kessen-SjmMr-x1Mf.webp";
export const IMG_KESSEN_CIRCUIT_MAP =
  "https://uploadthing.b-cdn.net/f/kessen-pCfiLTiQHD.webp";
export const IMG_KESSEN_LESSON_BG =
  "https://uploadthing.b-cdn.net/f/kessen-q2QMx3_sRg.webp";
export const IMG_KESSEN_MINIGAME_TILE =
  "https://uploadthing.b-cdn.net/f/kessen-D5lzabWt4Y.webp";
/** Gold faction roundels with transparent backgrounds, keyed by lowercase faction. */
export const IMG_KESSEN_EMBLEMS = {
  shirohana: "https://uploadthing.b-cdn.net/f/kessen-h-Qk3s7aVB.webp",
  tsukimori: "https://uploadthing.b-cdn.net/f/kessen-QAqZ-GfMYC.webp",
  hyorin: "https://uploadthing.b-cdn.net/f/kessen-G5glckg9YV.webp",
  akasumi: "https://uploadthing.b-cdn.net/f/kessen-P0CYSuopOf.webp",
  akikaze: "https://uploadthing.b-cdn.net/f/kessen-OiS1hvC_xB.webp",
  syndicate: "https://uploadthing.b-cdn.net/f/kessen-LYcNEZ3529.webp",
  neutral: "https://uploadthing.b-cdn.net/f/kessen-6eSBtwUcfV.webp",
} as const;
/** Pack artwork; every Village bundle shares one illustration. */
export const IMG_KESSEN_PACKS = {
  paper: "https://uploadthing.b-cdn.net/f/kessen-orAyrM1sZm.webp",
  village: "https://uploadthing.b-cdn.net/f/kessen-Icpipx_-mT.webp",
  lacquer: "https://uploadthing.b-cdn.net/f/kessen-lUt57NGpKM.webp",
  forbidden: "https://uploadthing.b-cdn.net/f/kessen-GwYicRsqn1.webp",
} as const;
/** Portraits of circuit opponents that have no AI sprite of their own. */
export const IMG_KESSEN_NPC_PORTRAITS = {
  momo: "https://uploadthing.b-cdn.net/f/kessen-PFA8NSPEOj.webp",
  unmeishi: "https://uploadthing.b-cdn.net/f/kessen-24Wo9mDQFx.webp",
} as const;

// Marketing constants
export const TOTAL_PLAYERS_MILESTONE = 1000000;

export const IMG_FRONTPAGE_SCREENSHOT_COMBAT =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeX9BhWyV3OvUJQExAi0bGoIZDF74LqSnHRdp";
export const IMG_FRONTPAGE_SCREENSHOT_JUTSUS =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1YiSNU6bo95WClq4K0wxZUmJcvThgdVenO3P";
export const IMG_FRONTPAGE_SCREENSHOT_GLOBAL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIBaK03xfOewksxBoS1HQCihpL7c42Ky9uUFv";
export const IMG_FRONTPAGE_SCREENSHOT_SECTOR =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrbqP58huJPmdY8zI2ptZXAoEj1c6BMKvrQOx";
export const IMG_FRONTPAGE_SCREENSHOT_VILLAGE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYWrHYFOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d";

export const IMG_REGISTRATIN_STEP1 =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeKNAEEyV3OvUJQExAi0bGoIZDF74LqSnHRdp.webp";
export const IMG_REGISTRATIN_STEP2 =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTOMd6Y5IU29dZYJPoOKSh5vmlqatMub3EigH.webp";
export const IMG_REGISTRATIN_STEP8 =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8B9jC0rkkp45TvAnoIBa0rtCf1lbyXYjVKQ2.webp";
export const IMG_REGISTRATIN_STEP9 =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnjHXr3mojJ0EqeDCvBrNmZaXVdY97gSpOWiA.webp";

export const IMG_SCENE_BACKGROUND =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1HAqWl6bo95WClq4K0wxZUmJcvThgdVenO3P.webp";

/** Objective medallions share a consistent silhouette and palette across activity types. */
export const IMG_BADGE_RESET_QUEST =
  "https://ui0arpl8sm.ufs.sh/f/gXUcsnyYqeFKNEgEK80Ku.webp";
export const IMG_BADGE_FAIL_QUEST =
  "https://ui0arpl8sm.ufs.sh/f/oZRYFtp_jEdTMTk4Lchr6.webp";
export const IMG_BADGE_WIN_QUEST =
  "https://ui0arpl8sm.ufs.sh/f/sz0_SpcWjLPgJ7ZmvDd57.webp";
export const IMG_BADGE_NEW_QUEST =
  "https://ui0arpl8sm.ufs.sh/f/e_82__T24tTMy_xFeo8kz.webp";
export const IMG_BADGE_START_BATTLE =
  "https://ui0arpl8sm.ufs.sh/f/avQS0yZt1AXXcPvbgKFWe.webp";
export const IMG_BADGE_DIALOG =
  "https://ui0arpl8sm.ufs.sh/f/4utB5tlNoLam-iI-zj7x8.webp";
export const IMG_BADGE_RANDOM_ENCOUNTER_WINS =
  "https://ui0arpl8sm.ufs.sh/f/ewaLGtLm3nOtrHGx_qRes.webp";
export const IMG_BADGE_PVPKILLS =
  "https://ui0arpl8sm.ufs.sh/f/aNrqVG4giokYuC3HFawrh.webp";
export const IMG_BADGE_ARENAKILLS =
  "https://ui0arpl8sm.ufs.sh/f/oKuoRoPzTP9h2mVSLhLkN.webp";
export const IMG_BADGE_MINUTES_PASSED =
  "https://ui0arpl8sm.ufs.sh/f/sCwVcW57GN_mHfYpplhRG.webp";
export const IMG_BADGE_ERRANDS_TOTAL =
  "https://ui0arpl8sm.ufs.sh/f/-nJOoy4pvL5OPHukM45g9.webp";
export const IMG_BADGE_D_MISSION_TOTAL =
  "https://ui0arpl8sm.ufs.sh/f/cWQyibYOttT25IRd9yGGI.webp";
export const IMG_BADGE_C_MISSION_TOTAL =
  "https://ui0arpl8sm.ufs.sh/f/VxMXyM0uK_VEOJ0Uwbpdq.webp";
export const IMG_BADGE_B_MISSION_TOTAL =
  "https://ui0arpl8sm.ufs.sh/f/wKG5ehC7oXNDmRub35Th2.webp";
export const IMG_BADGE_A_MISSION_TOTAL =
  "https://ui0arpl8sm.ufs.sh/f/eokjd8AA_Vh0-EaoGa-aa.webp";
export const IMG_BADGE_D_CRIME_TOTAL =
  "https://ui0arpl8sm.ufs.sh/f/ACAeinywl5EYgBA4udOCw.webp";
export const IMG_BADGE_C_CRIME_TOTAL =
  "https://ui0arpl8sm.ufs.sh/f/3_pCbZLTL-YBqLsHo4zXu.webp";
export const IMG_BADGE_B_CRIME_TOTAL =
  "https://ui0arpl8sm.ufs.sh/f/rXd9vlSbn7FkcuiPOUD-G.webp";
export const IMG_BADGE_A_CRIME_TOTAL =
  "https://ui0arpl8sm.ufs.sh/f/91AllqERlSVzatCxk4hfX.webp";
export const IMG_BADGE_MINUTES_TRAINING =
  "https://ui0arpl8sm.ufs.sh/f/KfUdD8eup3d2xREY0NLIR.webp";
export const IMG_BADGE_JUTSUS_MASTERED =
  "https://ui0arpl8sm.ufs.sh/f/n-G7oHmog8hlR0Eeuyh1W.webp";
export const IMG_BADGE_STATS_TRAINED =
  "https://ui0arpl8sm.ufs.sh/f/rKHSPKRZjhT2THkEBlAJz.webp";
export const IMG_BADGE_DAYS_IN_VILLAGE =
  "https://ui0arpl8sm.ufs.sh/f/ZidEpTBA6hBJu-ztTNTxA.webp";
export const IMG_BADGE_REPUTATION_POINTS =
  "https://ui0arpl8sm.ufs.sh/f/lmAIk-R1uaEW2TkwmSUt6.webp";
export const IMG_BADGE_USER_LEVEL =
  "https://ui0arpl8sm.ufs.sh/f/icWSGrpJL5UR3IPq476hX.webp";
export const IMG_BADGE_MOVE_TO_LOCATION =
  "https://ui0arpl8sm.ufs.sh/f/cWFDULaLp71U8E2WWwMvI.webp";
export const IMG_BADGE_BLOODLINE_COLLECTION =
  "https://ui0arpl8sm.ufs.sh/f/u38YiwURW7pypzTorZBgG.webp";
export const IMG_BADGE_COLLECT_ITEM =
  "https://ui0arpl8sm.ufs.sh/f/y2UmySQIMPhCkTCpBcsBf.webp";
export const IMG_BADGE_DEFEAT_OPPONENTS =
  "https://ui0arpl8sm.ufs.sh/f/LFTQiXZ87kv98nwERR44f.webp";
export const IMG_BADGE_EXCLUSIVE_RAID =
  "https://ui0arpl8sm.ufs.sh/f/PT7BTg0JjSonG-peepP0O.webp";
export const IMG_BADGE_OPEN_RAID =
  "https://ui0arpl8sm.ufs.sh/f/kj3f9-_imgX1uw7p2Ql00.webp";
export const IMG_BADGE_MEDICAL_EXPERIENCE =
  "https://ui0arpl8sm.ufs.sh/f/u6kENeqGp_00LfWgr-1-i.webp";
export const IMG_BADGE_GATHERING_EXPERIENCE =
  "https://ui0arpl8sm.ufs.sh/f/aIzBI0oDSP-vCWotlpFYm.webp";
export const IMG_BADGE_HUNTING_EXPERIENCE =
  "https://ui0arpl8sm.ufs.sh/f/TUBJIps22Vh1aIjPDCIzH.webp";
export const IMG_BADGE_CRAFTING_EXPERIENCE =
  "https://ui0arpl8sm.ufs.sh/f/hEA5rzHw2FegUzAk-yyNS.webp";
/** Dedicated artwork keeps the activity and completion achievement goals visually distinct. */
export const IMG_BADGE_DUNGEONS_COMPLETED =
  "https://ui0arpl8sm.ufs.sh/f/8NttzjW8jKBXSuVi712aQ.webp";
export const IMG_BADGE_BATTLE_PYRAMIDS_COMPLETED =
  "https://ui0arpl8sm.ufs.sh/f/Wo9L32H4UUVlIRkqveMsc.webp";
export const IMG_BADGE_RAIDS_COMPLETED =
  "https://ui0arpl8sm.ufs.sh/f/aXfB3WD_PRpAJIvbV7awR.webp";
export const IMG_BADGE_STORIES_COMPLETED =
  "https://ui0arpl8sm.ufs.sh/f/ADzFhkPeaQkEkXLHq0I_e.webp";
export const IMG_BADGE_EVENTS_COMPLETED =
  "https://ui0arpl8sm.ufs.sh/f/DzU8DRMlw4TWG8th5dkan.webp";
export const IMG_BADGE_OVERWORLD_QUESTS_COMPLETED =
  "https://ui0arpl8sm.ufs.sh/f/c1jjG9yPgEZoFe5B-Tcer.webp";
export const IMG_BADGE_PVP_PARTICIPATED =
  "https://ui0arpl8sm.ufs.sh/f/ssUlvljbDqxeDVIiUDUyy.webp";
export const IMG_BADGE_SPARS_PARTICIPATED =
  "https://ui0arpl8sm.ufs.sh/f/VUXvH2oDxQI_mmi593Tcc.webp";
export const IMG_BADGE_RANKED_WINS =
  "https://ui0arpl8sm.ufs.sh/f/DRDd2XdjGStpQFkcCg83Y.webp";
export const IMG_BADGE_RANKED_PARTICIPATED =
  "https://ui0arpl8sm.ufs.sh/f/RdngUH8_Kj7A0OC6A1sJn.webp";
export const IMG_BADGE_OVERWORLD_AI_FOUGHT =
  "https://ui0arpl8sm.ufs.sh/f/RjI036fqQtf2oO9Y1g9k0.webp";

/** Farming objectives use badge artwork independent of the farm terrain textures. */
export const IMG_BADGE_SEEDS_PLANTED =
  "https://ui0arpl8sm.ufs.sh/f/F7zJZpwtgdTYH2i6bJo_Y.webp";
export const IMG_BADGE_PLANTS_WATERED =
  "https://ui0arpl8sm.ufs.sh/f/4f950PjLAtc1ROg1-0v56.webp";
export const IMG_BADGE_PLANTS_FERTILIZED =
  "https://ui0arpl8sm.ufs.sh/f/d9ixQcfx5imDNXCyKA8VL.webp";
export const IMG_BADGE_PLANTS_HARVESTED =
  "https://ui0arpl8sm.ufs.sh/f/HNhsltw6SZJCARs7Uh7jT.webp";
export const IMG_BADGE_FARMING_COLLECTION_LOG =
  "https://ui0arpl8sm.ufs.sh/f/x81-ZiynJNPaCtal5Wt2y.webp";
export const IMG_BADGE_FARMING_LEVEL =
  "https://ui0arpl8sm.ufs.sh/f/WrWchCjEbAfHy42NLEUzx.webp";
export const IMG_BADGE_ESPIONAGE =
  "https://ui0arpl8sm.ufs.sh/f/Axwc5IACkwc8LBo-jbn9H.webp";
export const IMG_BADGE_SABOTAGE =
  "https://ui0arpl8sm.ufs.sh/f/ufTTZl6wdgxi1toHMk7-x.webp";
export const IMG_BADGE_SPARS_WON =
  "https://ui0arpl8sm.ufs.sh/f/z-vwhGA6dbiKmMV5BB4R9.webp";

export const IMG_BADGE_ITEMS_CRAFTED = IMG_BADGE_CRAFTING_EXPERIENCE;
export const IMG_BADGE_CREATURES_HUNTED = IMG_BADGE_HUNTING_EXPERIENCE;
export const IMG_BADGE_HERBS_GATHERED = IMG_BADGE_GATHERING_EXPERIENCE;
export const IMG_BADGE_CRAFT_SPECIFIC_ITEM = IMG_BADGE_ITEMS_CRAFTED;
export const IMG_BADGE_TRAIN_SPECIFIC_JUTSU = IMG_BADGE_JUTSUS_MASTERED;
export const IMG_BADGE_COMPLETE_SPECIFIC_QUEST = IMG_BADGE_WIN_QUEST;
export const IMG_BADGE_BUY_ITEM = IMG_BADGE_COLLECT_ITEM;
export const IMG_BADGE_USE_ITEM_COMBAT = IMG_BADGE_COLLECT_ITEM;
export const IMG_BADGE_USE_JUTSU_COMBAT = IMG_BADGE_JUTSUS_MASTERED;
export const IMG_BADGE_TAG_USAGE_WIN = IMG_BADGE_START_BATTLE;
export const IMG_BADGE_DAMAGE_DEALT = IMG_BADGE_DEFEAT_OPPONENTS;

export const IMG_VILLAGE_FACTION =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyODt1NukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp.webp";

export const IMG_RARITY_RARE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvSyOMsEmSnXwslYEpV1yOeNL8gMtqhjPdf36.webp";
export const IMG_RARITY_LEGENDARY =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoooBQZ9MPZpHJ7VliuEWDfATdxhv62SXnm4B.webp";
export const IMG_RARITY_EPIC =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCIgGvhyV3OvUJQExAi0bGoIZDF74LqSnHRd.webp";
export const IMG_RARITY_COMMON =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQP8otBjhzBPya1rwfCIqOTU0cV5xgsMeo3u2.webp";

export const IMG_PROFILE_LEVELUPGUY =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaeS5LnYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk.webp";
export const IMG_RAMEN_WELCOME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmd2fWKHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap.webp";
export const IMG_HOME_KITCHEN =
  "https://ui0arpl8sm.ufs.sh/f/i520XbXoRXRYIZrNImg62.webp";
export const IMG_RAMEN_SMALL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJj7ESnm4XzPI8f1v96qBot0Q3wsUp2nxu7SMb.webp";
export const IMG_RAMEN_MEDIUM =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyoMsmMukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp.webp";
export const IMG_RAMEN_LARGE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHKlC2sQvYURJhgs76VZtf9wxpMa13Cq0iOnr.webp";
export const IMG_REPSHOP_BRONZE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCg005h26OYrIJuNP1pvSyz29edFtKbngjRcA.webp";
export const IMG_REPSHOP_SILVER =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSk2raeh3jWrEB7TyZlmpoAxMK5Qi16kNPVJu.webp";
export const IMG_REPSHOP_GOLD =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJebK38NyV3OvUJQExAi0bGoIZDF74LqSnHRdp.webp";
export const IMG_MANUAL_ACTIVITY_STREAK =
  "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJTPVewE5IU29dZYJPoOKSh5vmlqatMub3EigH.webp";
export const IMG_MANUAL_TOWER_UPGRADES =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HMAwecnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b.webp";
export const IMG_MANUAL_TOWER_ENEMIES =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwA3KPoT2j854CWbaITZyegfXimvd7s16cO0h.webp";
export const IMG_MANUAL_TOWER_LEADERBOARD =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJGdSeVPRfoVrha0LP4mAS5KM7wtiZbUNXJxdC.webp";
export const IMG_MANUAL_RANKED =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAa3ucxOoZUC4muiGcQNzjfEndY5y1w20B8hT.jpg";
export const IMG_MANUAL_AWARDS =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJD2QXqVzEwoh0WXMnscL279N8ayVQUCbRzS3p.webp";
/** Supply chest representing reward packages and grouped reward nodes. */
export const IMG_MANUAL_REWARDS =
  "https://uploadthing.b-cdn.net/f/orgABef23sCbtFgzqE1ZY.webp";
export const IMG_MANUAL_COMBAT =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUvE8xxILCIhwPniJ69VxpvAbTDWkOyGzS8rM.webp";
/** Championship trophy at Wake Island's arena, shared by tournament navigation and event records. */
export const IMG_MANUAL_TOURNAMENTS =
  "https://uploadthing.b-cdn.net/f/manual-tournaments-U8M843Eo0wxOTeVIJA4Ne-0.webp";
export const IMG_MANUAL_TRAVEL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu1h1uHCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b.webp";
export const IMG_MANUAL_BLOODLINE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaCMo8gYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk.webp";
export const IMG_MANUAL_BLOODRIGHT =
  "https://uploadthing.b-cdn.net/f/O7wpp4YNyyKzJyyr5fVHu.webp";
export const IMG_MANUAL_SAGE_MODE =
  "https://uploadthing.b-cdn.net/f/ZV0VxZ-iWF6FW84u-0B4t.webp";
export const IMG_MANUAL_JUTSU =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMI7fE4tsO4cexqW2RDgkE3zZbNXSFGitmnar.webp";
export const IMG_MANUAL_SKILLTREE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQB2gVJjhzBPya1rwfCIqOTU0cV5xgsMeo3u2.webp";
export const IMG_MANUAL_BALANCE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJunxMxUaCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8.webp";
export const IMG_MANUAL_BACKUP =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJctH7DQSnxBpQqGNDcTHbLmYz8uXAl3oa54ti.webp";
export const IMG_MANUAL_ITEM =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJb59vlYAtYUndMi56GkX19q0A4PzyeIloBrEa.webp";
export const IMG_MANUAL_CRAFTING_RECIPES =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrZmM8nhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx.webp";
export const IMG_MANUAL_AI =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuTQifZCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b.webp";
/** Forest tracking and a marked contract representing the hunting habitat editor. */
export const IMG_MANUAL_HUNTING =
  "https://uploadthing.b-cdn.net/f/Xbmm9Cwl8aBZNAPw-0j4F.webp";
/** Illustrated bestiary representing the companion species catalogue. */
export const IMG_MANUAL_PET_SPECIES =
  "https://ui0arpl8sm.ufs.sh/f/manual-pet-species-17326854-5ec7-4037-a2d0-db475452bd99.webp";
export const IMG_MANUAL_STAFF =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3CT6Io8pYHJX5rdkUTfOKtvu2eGIELmSWqBx.webp";
/** Village notices and welcome supplies for the announcement editor. */
export const IMG_MANUAL_SPLASH =
  "https://uploadthing.b-cdn.net/f/manual-splash-831326f5-0e1e-4802-9f52-1b0d1ee516a3-0.webp";
/** Illustrated masthead for the welcome dispatch, published through the game media CDN. */
export const IMG_WELCOME_DISPATCH =
  "https://uploadthing.b-cdn.net/f/content-YKwL-xgKC3li5b9gyEtUu.webp";
export const IMG_MANUAL_REVIEW =
  "https://uploadthing.b-cdn.net/f/content-WaMWC0umwru8ZLBGJYbsR.webp";
export const IMG_MANUAL_QUEST =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmWVaWXHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap.webp";
export const IMG_MANUAL_DUNGEON =
  "https://uploadthing.b-cdn.net/f/manual-dungeon-oFMdBV90NEEJ0Msv7nz9C.webp";
export const IMG_MANUAL_LOGS =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwvy6QoT2j854CWbaITZyegfXimvd7s16cO0h.webp";
export const IMG_MANUAL_DAM_CALCS =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQF6qYYjhzBPya1rwfCIqOTU0cV5xgsMeo3u2.webp";
export const IMG_MANUAL_BADGE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOUM5LPVHevxIThUauQkGJEBY3D2cPqy8f5sp.webp";
/** Honorary scroll representing collected titles in the manual. */
export const IMG_MANUAL_TITLE = "https://ui0arpl8sm.ufs.sh/f/manual-titles-1925.webp";
export const IMG_MANUAL_ASSET =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaGvHErYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk.webp";
/** Animation workbench for the staff sprite-authoring studio. */
export const IMG_MANUAL_SPRITE_STUDIO =
  "https://uploadthing.b-cdn.net/f/manual-sprite-studio-cc53b598-c008-44cc-a5e2-c45973ffc6dc-0.webp";
export const IMG_MANUAL_OPINION =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0dX0Z3grYldRWJcD6vE10SjNsXHeA9pVMfQi.webp";
export const IMG_MANUAL_RECRUITMENT =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTB8H7n5IU29dZYJPoOKSh5vmlqatMub3EigH.webp";
export const IMG_MANUAL_POLLS =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRc1v3JK0udmODoNtpa0FMcwI4k2Eq7nJhyvj.webp";
export const IMG_LAYOUT_USERBANNER_MIDDLE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6sgzOzDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH.webp";
export const IMG_LAYOUT_SIDESCROLL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAElfIGoZUC4muiGcQNzjfEndY5y1w20B8hTW.webp";
export const IMG_LAYOUT_MOBILE_TOP =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHTt3S9QvYURJhgs76VZtf9wxpMa13Cq0iOnr.webp";
export const IMG_LAYOUT_SIDETOPBANNER_CONTENT =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOG9gcTWVHevxIThUauQkGJEBY3D2cPqy8f5s.webp";
export const IMG_LAYOUT_SIDETOPBANNER_BOTTOM =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ19AHU06bo95WClq4K0wxZUmJcvThgdVenO3P.webp";
export const IMG_LAYOUT_SCROLLBOTTOM_DECOR =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCVjF0e26OYrIJuNP1pvSyz29edFtKbngjRcA.webp";
export const IMG_LAYOUT_USERSBANNER_TOP =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDV31MCzEwoh0WXMnscL279N8ayVQUCbRzS3p.webp";
export const IMG_LAYOUT_USERSBANNER_BOTTOM =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhWwvubMfUBdnwAX5LTajlNc4mrgzi0RJtqpM.webp";
export const IMG_AVATAR_DEFAULT =
  "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp";
export const IMG_WALLPAPER_WINTER =
  "https://tnr-storage-cdn.b-cdn.net/wallpaper-winter.webp";
export const IMG_WALLPAPER_SPRING =
  "https://tnr-storage-cdn.b-cdn.net/wallpaper-spring.webp";
export const IMG_WALLPAPER_SUMMER =
  "https://tnr-storage-cdn.b-cdn.net/wallpaper-summer.webp";
export const IMG_WALLPAPER_FALL =
  "https://tnr-storage-cdn.b-cdn.net/wallpaper-fall.webp";
export const IMG_WALLPAPER_HALLOWEEN =
  "https://tnr-storage-cdn.b-cdn.net/wallpaper-halloween.webp";
export const IMG_WALLPAPER_AKIKAZE =
  "https://tnr-storage-cdn.b-cdn.net/wallpaper-current.webp";
export const IMG_WALLPAPER_HYORIN =
  "https://tnr-storage-cdn.b-cdn.net/wallpaper-glacier.webp";
export const IMG_WALLPAPER_TSUKIMORI =
  "https://tnr-storage-cdn.b-cdn.net/wallpaper-tsukimori.webp";
export const IMG_WALLPAPER_AKASUMI =
  "https://tnr-storage-cdn.b-cdn.net/wallpaper-shroud.webp";
export const IMG_WALLPAPER_SHIROHANA =
  "https://tnr-storage-cdn.b-cdn.net/wallpaper-shine.webp";
export const IMG_WALLPAPER_HORIZON =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhzw4N5MfUBdnwAX5LTajlNc4mrgzi0RJtqpM";
export const IMG_LAYOUT_BUTTONDECOR =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYectQDOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d.webp";
export const IMG_LAYOUT_NAVBAR =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1znttRb6bo95WClq4K0wxZUmJcvThgdVenO3.webp";
export const IMG_LAYOUT_NAVBAR_HALLOWEEN =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbYxvuGAtYUndMi56GkX19q0A4PzyeIloBrEa.webp";
export const IMG_LAYOUT_HANDSIGN =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0hKI3IgrYldRWJcD6vE10SjNsXHeA9pVMfQi.webp";
export const IMG_LAYOUT_HANDSIGN_HALLOWEEN =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJcGYTUXSnxBpQqGNDcTHbLmYz8uXAl3oa54ti.webp";
export const IMG_LAYOUT_WELCOME_IMG =
  "https://tnr-storage-cdn.b-cdn.net/welcomeimage_compressed.webp";
export const IMG_LAYOUT_CLASSIC_PREVIEW =
  "https://ui0arpl8sm.ufs.sh/f/_03vrgYNKcvpN0czPTPcI.webp";
export const IMG_PIXEL_HERO_POSTER =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJW2NIKTvszvj71yaSYC0MDOmbko5q9JAGuLHf.jpg";
export const IMG_LOGO_FULL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHeJzt0QvYURJhgs76VZtf9wxpMa13Cq0iOnr.webp";
export const IMG_LOGO_SHORT =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCClYWI26OYrIJuNP1pvSyz29edFtKbngjRcA.webp";
export const IMG_LOADER =
  "https://uploadthing.b-cdn.net/f/4a3100e5-97c6-4e5a-96e2-1c3520838179-gwm3dh.svg";
export const IMG_SECTOR_INFO =
  "https://uploadthing.b-cdn.net/f/ddab9f31-0491-4445-8e6e-98370533a93d-1xdpq.png";
export const IMG_SECTOR_ATTACK =
  "https://uploadthing.b-cdn.net/f/d6587d1a-c11b-49e3-8e86-74bfb02a80a1-n9ug1k.png";
export const IMG_SECTOR_ROB =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvNL3jBEmSnXwslYEpV1yOeNL8gMtqhjPdf36.webp";
export const IMG_SECTOR_USER_MARKER =
  "https://uploadthing.b-cdn.net/f/cc347416-8bf6-40cf-9184-b4af64e6feae-n771t1.webp";
export const IMG_SECTOR_USER_SPRITE_MASK =
  "https://uploadthing.b-cdn.net/f/40061bc5-d73c-4265-8eff-4798fd840ae2-x83hc4.webp";
/** Neutral 64×128 silhouette baked from the character mesh and shared by every player's projected map shadow. */
export const IMG_CHARACTER_GROUND_SHADOW =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMUzhkarWYxAsuC7ofQn9pM45OD0ERqkdBXJ";
export const IMG_SECTOR_USERSPRITE_LEFT =
  "https://uploadthing.b-cdn.net/f/5c812303-70aa-4fc4-982c-6e72eee3c4b6-u7oujn.webp";
export const IMG_SECTOR_USERSPRITE_RIGHT =
  "https://uploadthing.b-cdn.net/f/b6c5b6ba-99e0-49e5-b4a2-bf6ba9ca1ebc-dbaxa8.webp";
export const IMG_SECTOR_VS_ICON =
  "https://uploadthing.b-cdn.net/f/be789e50-095f-4e50-bffc-fe0fedd8777b-dd7l0q.webp";
export const IMG_MAP_WAR_ICON =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgipq89cU9cpECTimBdjaqbNn7vQsxGR1wLk4.webp";
export const IMG_MAP_QUEST_ICON =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRsb4NN0udmODoNtpa0FMcwI4k2Eq7nJhyvjl.webp";
export const IMG_TRAIN_INTELLIGENCE =
  "https://uploadthing.b-cdn.net/f/815a53ea-23d2-4767-9219-a36ed3d4c619-d73vsv.png";
export const IMG_TRAIN_WILLPOWER =
  "https://uploadthing.b-cdn.net/f/a303f719-e216-4142-b1c2-50b2ac1d98c3-t57iq5.png";
export const IMG_TRAIN_STRENGTH =
  "https://uploadthing.b-cdn.net/f/70e251a8-17d2-4d5d-a121-55fb43bf5b37-tmi4ap.png";
export const IMG_TRAIN_SPEED =
  "https://uploadthing.b-cdn.net/f/893e0cc5-9b53-442c-af5d-9aacd95e6d8b-1ta05j.png";
export const IMG_TRAIN_GEN_OFF =
  "https://uploadthing.b-cdn.net/f/598a40f5-4cfa-4ad7-8378-eb63f0b28282-f9eh41.png";
export const IMG_TRAIN_GEN_DEF =
  "https://uploadthing.b-cdn.net/f/38463f2d-8c5b-4e4f-b74e-52667469a478-z4l40b.png";
export const IMG_TRAIN_TAI_DEF =
  "https://uploadthing.b-cdn.net/f/c6091de0-8c6f-4a17-8d75-067338f9fdf0-8ghs8v.png";
export const IMG_TRAIN_TAI_OFF =
  "https://uploadthing.b-cdn.net/f/6dcf3cfd-0084-49ec-8b5f-36dff3212d35-beounf.png";
export const IMG_TRAIN_BUKI_OFF =
  "https://uploadthing.b-cdn.net/f/b6daa0ab-698a-4e13-8e5f-c7560cfdc499-mcc2dc.png";
export const IMG_TRAIN_BUKI_DEF =
  "https://uploadthing.b-cdn.net/f/5faa1363-2ecc-4533-9077-b3c14afd58c6-stlcpi.png";
export const IMG_TRAIN_NIN_OFF =
  "https://uploadthing.b-cdn.net/f/4727d488-1eb0-475e-adfe-ca26837c45a1-g8pm8u.png";
export const IMG_TRAIN_NIN_DEF =
  "https://uploadthing.b-cdn.net/f/308d9bee-5105-4534-b11c-59592db90181-yx7su0.png";

export const IMG_ELEMENT_YINYANG =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIlW2BrxfOewksxBoS1HQCihpL7c42Ky9uUFv.webp";
export const IMG_ELEMENT_SHADOW =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJvSWrdXEmSnXwslYEpV1yOeNL8gMtqhjPdf36.webp";
export const IMG_ELEMENT_NONE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeC2dFWVyV3OvUJQExAi0bGoIZDF74LqSnHRd.webp";
export const IMG_ELEMENT_EXPLOSION =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCH1oeV26OYrIJuNP1pvSyz29edFtKbngjRcA.webp";
export const IMG_ELEMENT_WIND =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HrMNjAnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b.webp";
export const IMG_ELEMENT_WATER =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoYFqRUhZ9MPZpHJ7VliuEWDfATdxhv62SXnm.webp";
export const IMG_ELEMENT_LAVA =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaK2IZBYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk.webp";
export const IMG_ELEMENT_ICE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCqHOvc26OYrIJuNP1pvSyz29edFtKbngjRcA.webp";
export const IMG_ELEMENT_WOOD =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbZYZaSPAtYUndMi56GkX19q0A4PzyeIloBrE.webp";
export const IMG_ELEMENT_STORM =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzu4spmSemvaQu94EYJs8HpxVzofny6iPtbgC.webp";
export const IMG_ELEMENT_CRYSTAL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJaKoVVmYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk.webp";
export const IMG_ELEMENT_MAGNET =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuNr6tnCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b.webp";
export const IMG_ELEMENT_FIRE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAX1vCjoZUC4muiGcQNzjfEndY5y1w20B8hTW.webp";
export const IMG_ELEMENT_LIGHT =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeVtMZpyV3OvUJQExAi0bGoIZDF74LqSnHRdp.webp";
export const IMG_ELEMENT_EARTH =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgi7liFcU9cpECTimBdjaqbNn7vQsxGR1wLk4.webp";
export const IMG_ELEMENT_SCORCH =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCmW9wm326OYrIJuNP1pvSyz29edFtKbngjRc.webp";
export const IMG_ELEMENT_DUST =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJchNmlmSnxBpQqGNDcTHbLmYz8uXAl3oa54ti.webp";
export const IMG_ELEMENT_SAND =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzu4nv37emvaQu94EYJs8HpxVzofny6iPtbgC.webp";
export const IMG_ELEMENT_LIGHTNING =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4DIVIclYIif5CL8BKvMsOh2ZnmS7yHt0jTD3.webp";
export const IMG_ELEMENT_BOIL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qAGAlo797jl4ubX8xrRqTZasyMp2WA5eLGU.png";
export const IMG_ELEMENT_METAL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJu0t3mRCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b.webp";
export const IMG_ELEMENT_BLOOD =
  "https://uploadthing.b-cdn.net/f/_p842X2jh61uU6t_r7eov.webp";

export const IMG_BASIC_HEAL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnlXNSKmojJ0EqeDCvBrNmZaXVdY97gSpOWiA.webp";
export const IMG_BASIC_MEDITATE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgt4hLTcU9cpECTimBdjaqbNn7vQsxGR1wLk4.webp";
export const ACADEMY_ACTION_IMAGES = {
  field:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCDGGbj26OYrIJuNP1pvSyz29edFtKbngjRcA",
  tonic:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhkyBEvMfUBdnwAX5LTajlNc4mrgzi0RJtqpM",
  wave: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCm9i9026OYrIJuNP1pvSyz29edFtKbngjRcA",
  expose:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJgTgUmPcU9cpECTimBdjaqbNn7vQsxGR1wLk4",
  renew:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzaFs8PemvaQu94EYJs8HpxVzofny6iPtbgCZ",
  bind: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHbjtasQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
  ward: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIumbyVxfOewksxBoS1HQCihpL7c42Ky9uUFv",
  flash:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5qdXiMV797jl4ubX8xrRqTZasyMp2WA5eLGU",
  pierce:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmBuKI6HE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap",
  ember:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzP9vf8emvaQu94EYJs8HpxVzofny6iPtbgCZ",
  feast:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJydB0i1ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp",
  mirror:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJhUIz7c0MfUBdnwAX5LTajlNc4mrgzi0RJtqp",
  siphon:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFx0jDVG2iOewJtjGzvNcmEX3TBnoSfMDZPH4",
  wound:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc8D5zIASnxBpQqGNDcTHbLmYz8uXAl3oa54t",
  drain:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJc4ekTMSnxBpQqGNDcTHbLmYz8uXAl3oa54ti",
  seal: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6iF2PODfT5pyNCaUruzhPtAJqb8Kj9mc1nlH",
  guard:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeCIXFQxyV3OvUJQExAi0bGoIZDF74LqSnHRd",
  strike:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmSA35BHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap",
} as const;
export const IMG_BASIC_ATTACK =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdMXlCrP62PI3ciLaYzgVX8FopBADxSrGmvQl.webp";
export const IMG_BASIC_OFFENSIVE_STANCE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnBZu0YmojJ0EqeDCvBrNmZaXVdY97gSpOWiA.webp";
export const IMG_BASIC_DEFENSIVE_STANCE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJFr82ddG2iOewJtjGzvNcmEX3TBnoSfMDZPH4.webp";
export const IMG_BASIC_FLEE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRohRDR0udmODoNtpa0FMcwI4k2Eq7nJhyvjl.webp";
export const IMG_BASIC_WAIT =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8ByNJwOkkp45TvAnoIBa0rtCf1lbyXYjVKQ2.webp";
export const IMG_BASIC_MOVE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnQxuGeXmojJ0EqeDCvBrNmZaXVdY97gSpOWi.webp";
export const IMG_BASIC_REPLACEMENT_TECHNIQUE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZtjLXMaYQrBIUTu69nkMxWmS4ah0O7LVCp8b.png";
export const IMG_BASIC_CLEANSE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5oYOji797jl4ubX8xrRqTZasyMp2WA5eLGUP.webp";
export const IMG_BASIC_CLEAR =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTWnPJE5IU29dZYJPoOKSh5vmlqatMub3EigH.webp";

export const IMG_ICON_DISCORD =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCZvaND26OYrIJuNP1pvSyz29edFtKbngjRcA.png";
export const IMG_ICON_FACEBOOK =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1zjiDxX6bo95WClq4K0wxZUmJcvThgdVenO3.png";
export const IMG_ICON_GITHUB =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJydaEQfukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp.png";
export const IMG_ICON_GOOGLE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCV0Mc426OYrIJuNP1pvSyz29edFtKbngjRcA.png";
export const IMG_ICON_INSTAGRAM =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJWLbTriPvszvj71yaSYC0MDOmbko5q9JAGuLH.png";
export const IMG_ICON_REDDIT =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPYJEg8pKeUGyX2kj6u45AOQiSa1zYH0mqZoc.png";
export const IMG_ICON_TIKTOK =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoYcyUDSZ9MPZpHJ7VliuEWDfATdxhv62SXnm.png";
export const IMG_ICON_TWITTER =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMi2fCxtsO4cexqW2RDgkE3zZbNXSFGitmnar.png";
export const IMG_ICON_YOUTUBE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy7pL6jukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp.png";

/** The game's social profiles, for the sidebar icons and the schema.org sameAs graph. */
export const SOCIAL_LINKS = [
  { url: DISCORD_INVITE_URL, image: IMG_ICON_DISCORD, alt: "Discord" },
  {
    url: "https://www.facebook.com/profile.php?id=61554961626034",
    image: IMG_ICON_FACEBOOK,
    alt: "Facebook",
  },
  {
    url: "https://www.youtube.com/@TheNinjaRPG",
    image: IMG_ICON_YOUTUBE,
    alt: "YouTube",
  },
  {
    url: "https://twitter.com/RealTheNinjaRPG",
    image: IMG_ICON_TWITTER,
    alt: "Twitter",
  },
  {
    url: "https://www.instagram.com/theninjarpg/",
    image: IMG_ICON_INSTAGRAM,
    alt: "Instagram",
  },
  {
    url: "https://www.tiktok.com/@theninjarpg",
    image: IMG_ICON_TIKTOK,
    alt: "Tiktok",
  },
  {
    url: "https://www.reddit.com/r/theninjarpg/",
    image: IMG_ICON_REDDIT,
    alt: "Reddit",
  },
] as const;
export const IMG_ICON_MOVE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJepKSYSyV3OvUJQExAi0bGoIZDF74LqSnHRdp.png";
export const IMG_ICON_HEAL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrtRSYfhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx.webp";

export const IMG_MISSION_S =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJz3Ph17emvaQu94EYJs8HpxVzofny6iPtbgCZ.webp";
export const IMG_MISSION_A =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ0ORGP9grYldRWJcD6vE10SjNsXHeA9pVMfQi.webp";
export const IMG_MISSION_B =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoVn7VTZ9MPZpHJ7VliuEWDfATdxhv62SXnm4.webp";
export const IMG_MISSION_C =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoe3eJHZ9MPZpHJ7VliuEWDfATdxhv62SXnm4.webp";
export const IMG_MISSION_D =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7r7fFcXKPBOUWGyFuM4DlL1v5HNTZhkte0z6.webp";
export const IMG_MISSION_E =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPAguocQpKeUGyX2kj6u45AOQiSa1zYH0mqZo.webp";
export const IMG_MISSION_M =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJyweIVKukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp.webp";
export const IMG_MISSION_PVP =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzCBxBXemvaQu94EYJs8HpxVzofny6iPtbgCZ.webp";
export const IMG_MISSION_WAR = "/War_mission.webp";

export const IMG_BUILDING_PET_SANCTUARY =
  "https://ui0arpl8sm.ufs.sh/f/jBPMweRXHOHqCpuvFDvkb.webp";
export const IMG_BUILDING_MISSIONHALL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2TCTWInMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8.webp";
export const IMG_BUILDING_SCIENCEBUILDING =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwQxr3PT2j854CWbaITZyegfXimvd7s16cO0h.webp";
export const IMG_BUILDING_NEWS =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYKooj7OMAlNnPZ41ev6fCGcFK3hmjX9I8W7d.webp";
export const IMG_BUILDING_SOUVENIER =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHmrEYkQvYURJhgs76VZtf9wxpMa13Cq0iOnr.webp";
export const IMG_BUILDING_HOSPITAL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ3n9SmD8pYHJX5rdkUTfOKtvu2eGIELmSWqBx.webp";
export const IMG_BUILDING_GLOBALANBU =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIfwMDCxfOewksxBoS1HQCihpL7c42Ky9uUFv.webp";
export const IMG_BUILDING_ACADEMY =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5kYqQv797jl4ubX8xrRqTZasyMp2WA5eLGUP.webp";
export const IMG_BUILDING_BANK =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEHFjuQLfKL5D7TAFe29bymSaPCIQ846MdzGg.webp";
export const IMG_BUILDING_ARCHIVE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJXk8AUJqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv.webp";
export const IMG_BUILDING_WAREHOUSE =
  "https://ui0arpl8sm.ufs.sh/f/warehouse-banner-588cb0985c9eb3fd0ba576dc.webp";
export const IMG_BUILDING_ADMINBUILDING =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMyfWBKtsO4cexqW2RDgkE3zZbNXSFGitmnar.webp";

/** Arena overview scenes, served through the shared game-media CDN. */
export const IMG_ARENA_MODE_ARENA =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX4nt3IqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv";
export const IMG_ARENA_MODE_SPARRING =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmjjOf1bHE4IMO5Goa7cgLxPJ0VC6lU8vbt1A";
export const IMG_ARENA_MODE_PYRAMID =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8B2KsI1kkp45TvAnoIBa0rtCf1lbyXYjVKQ2";
export const IMG_ARENA_MODE_RANKED =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJAdUaSkoZUC4muiGcQNzjfEndY5y1w20B8hTW";
export const IMG_ARENA_MODE_TRAINING =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwfsuvnT2j854CWbaITZyegfXimvd7s16cO0h";

export const IMG_INITIATIVE_D20 =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJE7476GLfKL5D7TAFe29bymSaPCIQ846MdzGg.webp";
export const IMG_BATTLEFIELD_TOMBSTONE =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVVIq2fF2veAXohUuE59nTQHRJIYjtiG18aF4.webp";
export const IMG_BATTLEFIELD_STAR =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuGvcEjCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b.webp";

export const MUSIC_WELCOME_TO_SEICHI =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmJDFBGHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap";
export const MUSIC_SHIROHANA_THEME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4vI0KulYIif5CL8BKvMsOh2ZnmS7yHt0jTD3";
export const MUSIC_TSUKIMORI_THEME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJE9b6CNLfKL5D7TAFe29bymSaPCIQ846MdzGg";
export const MUSIC_AKIKAZE_THEME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8Aqzvwkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q";
export const MUSIC_AKASUMI_THEME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTvL90a5IU29dZYJPoOKSh5vmlqatMub3EigH";
export const MUSIC_SYNDICATE_THEME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxrcAPUWZsq9k0Von5rUfP6OgQ2TyptCKHS4u";
export const MUSIC_HYORIN_THEME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJe1hBMMyV3OvUJQExAi0bGoIZDF74LqSnHRdp";
export const MUSIC_HORIZON_THEME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ7dGr02BXKPBOUWGyFuM4DlL1v5HNTZhkte0z";
export const MUSIC_FREEDOM_STATE_THEME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJeMdhutyV3OvUJQExAi0bGoIZDF74LqSnHRdp";
export const MUSIC_HALLOWEEN_THEME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJX2KBuGqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv";
export const MUSIC_WINTER_THEME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJMIfxyadtsO4cexqW2RDgkE3zZbNXSFGitmna";
export const MUSIC_ANOTHER_DAY_ANOTHER_BATTLEFIELD =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmK3DnyHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap";
export const MUSIC_HEAVENLY_SONATA_THEME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoak58fbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75";
export const MUSIC_BLUE_BLADE_THEME =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIvdW2M4xfOewksxBoS1HQCihpL7c42Ky9uUF";
/** Cartoon, Musical, Success, Fanfare (Epidemic Sound a7890bad-75d0-415f-b721-e31c7b87fd6f). */
export const CONFETTI_SFX_URL =
  "https://uploadthing.b-cdn.net/f/confetti-success-fanfare-b859237a-db7f-425e-9228-3465d2152e6b.mp3";
/** Share of the player's sound effect volume the fanfare plays at, so it sits under the game's other sounds. */
export const CONFETTI_SFX_VOLUME = 0.1;
/** Xevan's attack notification sound, played for background battle admissions. */
export const BATTLE_ALERT_SFX_URL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEETUvSLfKL5D7TAFe29bymSaPCIQ846MdzGg";
export const BUTTON_CLICK_SFX_URLS = [
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSiIRUn3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH",
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDaZRDSzEwoh0WXMnscL279N8ayVQUCbRzS3p",
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDTV5J0zEwoh0WXMnscL279N8ayVQUCbRzS3p",
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPB6OtxpKeUGyX2kj6u45AOQiSa1zYH0mqZoc",
] as const;

export const HomeTypes = [
  "NONE",
  "STUDIO_APARTMENT",
  "ONE_BED_APARTMENT",
  "TWO_BED_HOUSE",
  "TOWN_HOUSE",
  "MANSION",
  "PALACE",
  "MARSHMALLOWOPOLIS",
] as const;
export type HomeType = (typeof HomeTypes)[number];

export const HomeTypeDetails = {
  NONE: { regen: 0, storage: 15, cost: 0, name: "Tent" },
  STUDIO_APARTMENT: { regen: 20, storage: 25, cost: 3000000, name: "Studio Apartment" },
  ONE_BED_APARTMENT: {
    regen: 50,
    storage: 30,
    cost: 10000000,
    name: "One Bedroom Apartment",
  },
  TWO_BED_HOUSE: { regen: 70, storage: 35, cost: 20000000, name: "Two Bedroom House" },
  TOWN_HOUSE: { regen: 100, storage: 40, cost: 35000000, name: "Town House" },
  MANSION: { regen: 200, storage: 60, cost: 100000000, name: "Mansion" },
  PALACE: { regen: 300, storage: 80, cost: 300000000, name: "Palace" },
  MARSHMALLOWOPOLIS: {
    regen: 400,
    storage: 100,
    cost: 500000000,
    name: "Marshmallowopolis",
  },
} as const;
export type HomeTypeDetails = (typeof HomeTypeDetails)[keyof typeof HomeTypeDetails];
/** Share of the price difference returned when moving to a cheaper home. */
export const HOME_DOWNGRADE_REFUND_PERCENT = 75;

/** Furniture definitions choose only existing home actions; a null action is decorative. */
export const HomeFurnitureActions = ["sleep", "storage", "kitchen", "farm"] as const;
export type HomeFurnitureAction = (typeof HomeFurnitureActions)[number];

/** Alpha at or below which a pixel of a generated cutout counts as transparent. */
export const CUTOUT_ALPHA_THRESHOLD = 16;

/** Placement stores clockwise quarter turns; each direction uses separately painted art. */
export const HOME_FURNITURE_ROTATIONS = [0, 1, 2, 3] as const;
export type HomeFurnitureRotation = (typeof HOME_FURNITURE_ROTATIONS)[number];
export const HOME_FURNITURE_ROTATION_DEGREES = { 0: 0, 1: 90, 2: 180, 3: 270 } as const;

/** Every character starts with four movable fixtures, owned through ordinary inventory rows. */
export const HOME_FURNITURE_STARTERS = [
  { itemId: "home-bed", x: 22, y: 15.15 },
  { itemId: "home-armory", x: 75, y: 15.15 },
  { itemId: "home-kitchen", x: 76, y: 57.58 },
  { itemId: "home-garden", x: 86, y: 90.91 },
] as const;

/** Measured floors can extend beyond the historical room frame; geometry validates usable ground. */
export const HOME_FURNITURE_POSITION_MIN = -1000;
export const HOME_FURNITURE_POSITION_MAX = 1000;
export const HOME_FURNITURE_MIN_WIDTH = 6;
export const HOME_FURNITURE_MAX_WIDTH = 40;
export const HOME_FURNITURE_MAX_PLACEMENTS = 50;
export const HOME_ROOM_IDS = [
  "main",
  "room-1",
  "room-2",
  "room-3",
  "room-4",
  "room-5",
  "room-6",
  "room-7",
  "room-8",
  "room-9",
  "yard",
] as const;
/** A property's room limit includes its yard; room identities remain stable across tiers. */
export const HOME_MAX_ROOMS = HOME_ROOM_IDS.length;
export const HOME_MAX_INVITATIONS = 100;
/** Pending home invitations follow the request cleaner’s one-day retention. */
export const HOME_INVITATION_EXPIRY_SECONDS = 24 * 3600;
/** Persist palette keys so editor choices and rendered wall finishes share one source. */
export const HOME_WALL_PAINTS = {
  ivory: "#ddd0ac",
  sage: "#a9ba9a",
  indigo: "#8b96b7",
  rose: "#cfaaa3",
  charcoal: "#777b80",
} as const;
/** Complete property paintings share their source with every foreground depth mask. */
export const IMG_HOME_PROPERTIES = {
  NONE: {
    ground: "https://ui0arpl8sm.ufs.sh/f/Teveo0f5yUTysHpT9iBly.webp",
    dessert: "https://ui0arpl8sm.ufs.sh/f/IhUIzHX0Yulu0zXkaD0cI.webp",
    snow: "https://ui0arpl8sm.ufs.sh/f/5c-DiCzFxZit_rAadfaPm.webp",
  },
  STUDIO_APARTMENT: {
    ground: "https://ui0arpl8sm.ufs.sh/f/p9CC-MXfVyXHpVtdNgAMP.webp",
    dessert: "https://ui0arpl8sm.ufs.sh/f/xPtQG6LSY7aOO9H02Dujf.webp",
    snow: "https://ui0arpl8sm.ufs.sh/f/S6X_DL27oVSK30TlbeQSz.webp",
  },
  ONE_BED_APARTMENT: {
    ground: "https://ui0arpl8sm.ufs.sh/f/zZgQZUapi3Ic_z0ttTlNx.webp",
    dessert: "https://ui0arpl8sm.ufs.sh/f/zHXXqoq5X3zD-BEZ-s0BS.webp",
    snow: "https://ui0arpl8sm.ufs.sh/f/1NgeNXBMkNb03ft4SKgX8.webp",
  },
  TWO_BED_HOUSE: {
    ground: "https://ui0arpl8sm.ufs.sh/f/UjeXrQdLH7IwmUew8CLNV.webp",
    dessert: "https://ui0arpl8sm.ufs.sh/f/snPYLB1NrLCbtS8K7aBF2.webp",
    snow: "https://ui0arpl8sm.ufs.sh/f/9ceuDm_w3Wg4h6vIOjISb.webp",
  },
  TOWN_HOUSE: {
    ground: "https://ui0arpl8sm.ufs.sh/f/C2Iyp7Ajrm6J3oHLKyrML.webp",
    dessert: "https://ui0arpl8sm.ufs.sh/f/G4fWN1hShhXwwjr4iifNc.webp",
    snow: "https://ui0arpl8sm.ufs.sh/f/yB-Q_45IMvxLjRM_G4Xzl.webp",
  },
  MANSION: {
    ground:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHezDBLQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
    dessert: "https://uploadthing.b-cdn.net/f/N15VuvdnfDnk6D-Y7XQ6F.webp",
    snow: "https://uploadthing.b-cdn.net/f/PGX8lUT9xCDqtVNfkvrYx.webp",
  },
  PALACE: {
    ground:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVlImyxF2veAXohUuE59nTQHRJIYjtiG18aF4",
    dessert: "https://uploadthing.b-cdn.net/f/1G2_ZRwT_Ga0hEz-WEATu.webp",
    snow: "https://uploadthing.b-cdn.net/f/obq3x6kpj32siJee-a76a.webp",
  },
  MARSHMALLOWOPOLIS: {
    ground:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJVlImyxF2veAXohUuE59nTQHRJIYjtiG18aF4",
    dessert: "https://uploadthing.b-cdn.net/f/1G2_ZRwT_Ga0hEz-WEATu.webp",
    snow: "https://uploadthing.b-cdn.net/f/obq3x6kpj32siJee-a76a.webp",
  },
} as const satisfies Record<HomeType, Record<"ground" | "dessert" | "snow", string>>;
/** Original retains the authored floor; other finishes use measured room surface masks. */
export const HOME_FLOOR_TILES = {
  original: null,
  cedar: "https://ui0arpl8sm.ufs.sh/f/tSoM_Rq-bCEP3dJJvUfiC.webp",
  oak: "https://ui0arpl8sm.ufs.sh/f/yozmhQoEyur_AuQnabpAW.webp",
  slate: "https://ui0arpl8sm.ufs.sh/f/2-DXtElMITFF--JiIW8Pk.webp",
  terracotta: "https://ui0arpl8sm.ufs.sh/f/v2dMX-jt0CGomn1vHS12x.webp",
} as const;
/** Furniture storage is independent of item storage and can hold every room's display capacity. */
export const HOME_FURNITURE_STORAGE_CAPACITY =
  HOME_FURNITURE_MAX_PLACEMENTS * HOME_MAX_ROOMS;

/** The fixed room camera foreshortens furniture facing along the front-to-back floor axis. */
export const HOME_FURNITURE_FLOOR_DEPTH_RATIO = 0.7;

// Auction system constants
export const AUCTION_LISTING_STATES = [
  "ACTIVE",
  "SOLD",
  "EXPIRED",
  "CANCELLED",
] as const;
export type AuctionListingState = (typeof AUCTION_LISTING_STATES)[number];

export const AUCTION_LISTING_TYPES = ["AUCTION", "DIRECT"] as const;
export const AUCTION_SALES_TAX_PERCENT = 5;
export type AuctionListingType = (typeof AUCTION_LISTING_TYPES)[number];

export const AUCTION_OFFER_TYPES = ["REQUEST", "TRADE"] as const;
export const AUCTION_OFFER_MAX_RYO = 4_294_967_295;

/** Allowed bidder character level range for open auctions (absolute bounds). */
export const AUCTION_BIDDER_LEVEL_MIN = 1;
export const AUCTION_BIDDER_LEVEL_MAX = MAX_PLAYER_LEVEL;

export const AUCTION_BID_STATES = ["ACTIVE", "REFUNDED", "WON"] as const;

// Bounty system constants
export const BOUNTY_STATUSES = ["OPEN", "CLAIMED", "EXPIRED", "CANCELLED"] as const;
export type BountyStatus = (typeof BOUNTY_STATUSES)[number];
export const BOUNTY_MAX_HUNTERS = 3;
export const BOUNTY_MIN_AMOUNT = 1000000;

// Skill system constants
export const MAX_SKILL_POINTS = 100; // Total skill-point cap across leveling and quest rewards

// Support System Settings
export const SupportTicketCategories = [
  "BUG_REPORT",
  "FEATURE_REQUEST",
  "ACCOUNT_ISSUE",
  "GAMEPLAY_QUESTION",
  "PAYMENT_ISSUE",
  "TECHNICAL_SUPPORT",
  "MODERATION_SUPPORT",
  "OTHER",
] as const;
export type SupportTicketCategory = (typeof SupportTicketCategories)[number];

export const SupportTicketPriorities = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type SupportTicketPriority = (typeof SupportTicketPriorities)[number];

export const SupportTicketStatuses = [
  "OPEN",
  "IN_PROGRESS",
  "WAITING_FOR_USER",
  "WAITING_FOR_STAFF",
  "RESOLVED",
  "CLOSED",
] as const;
export type SupportTicketStatus = (typeof SupportTicketStatuses)[number];

export const SupportTicketActivityActions = [
  "CREATED",
  "UPDATED",
  "ASSIGNED",
  "UNASSIGNED",
  "STATUS_CHANGED",
  "PRIORITY_CHANGED",
  "CATEGORY_CHANGED",
  "TAGGED",
  "UNTAGGED",
  "MERGED",
  "ESCALATED_TO_GITHUB",
  "COMMENTED",
  "CLOSED",
  "REOPENED",
] as const;
export type SupportTicketActivityAction = (typeof SupportTicketActivityActions)[number];

// Support Ticket Limits
export const SUPPORT_TICKET_LIMITS = {
  TITLE_MIN_LENGTH: 10,
  TITLE_MAX_LENGTH: 255,
  DESCRIPTION_MIN_LENGTH: 50,
  DESCRIPTION_MAX_LENGTH: 5000,
  MAX_TAGS: 20,
} as const;

// Support Ticket Status Transitions
export const SUPPORT_TICKET_STATUS_TRANSITIONS: Record<
  SupportTicketStatus,
  SupportTicketStatus[]
> = {
  OPEN: ["IN_PROGRESS", "WAITING_FOR_USER", "RESOLVED", "CLOSED", "OPEN"],
  IN_PROGRESS: [
    "WAITING_FOR_USER",
    "WAITING_FOR_STAFF",
    "RESOLVED",
    "CLOSED",
    "IN_PROGRESS",
  ],
  WAITING_FOR_USER: [
    "IN_PROGRESS",
    "WAITING_FOR_STAFF",
    "RESOLVED",
    "CLOSED",
    "WAITING_FOR_USER",
  ],
  WAITING_FOR_STAFF: ["IN_PROGRESS", "RESOLVED", "CLOSED", "WAITING_FOR_STAFF"],
  RESOLVED: ["CLOSED", "OPEN", "RESOLVED"],
  CLOSED: ["OPEN", "CLOSED"],
};

// Support Ticket Color Schemes
export const SUPPORT_TICKET_COLORS = {
  CATEGORY: {
    BUG_REPORT: "bg-red-100 text-red-800",
    FEATURE_REQUEST: "bg-blue-100 text-blue-800",
    ACCOUNT_ISSUE: "bg-yellow-100 text-yellow-800",
    GAMEPLAY_QUESTION: "bg-green-100 text-green-800",
    PAYMENT_ISSUE: "bg-purple-100 text-purple-800",
    TECHNICAL_SUPPORT: "bg-gray-100 text-gray-800",
    MODERATION_SUPPORT: "bg-orange-100 text-orange-800",
    OTHER: "bg-indigo-100 text-indigo-800",
  },
  PRIORITY: {
    LOW: "bg-gray-100 text-gray-800",
    MEDIUM: "bg-blue-100 text-blue-800",
    HIGH: "bg-orange-100 text-orange-800",
    URGENT: "bg-red-100 text-red-800",
  },
  STATUS: {
    OPEN: "bg-green-100 text-green-800",
    IN_PROGRESS: "bg-yellow-100 text-yellow-800",
    WAITING_FOR_USER: "bg-blue-100 text-blue-800",
    WAITING_FOR_STAFF: "bg-purple-100 text-purple-800",
    RESOLVED: "bg-teal-100 text-teal-800",
    CLOSED: "bg-gray-100 text-gray-800",
  },
} satisfies {
  CATEGORY: Record<SupportTicketCategory, string>;
  PRIORITY: Record<SupportTicketPriority, string>;
  STATUS: Record<SupportTicketStatus, string>;
};

// Category descriptions to help users choose the right category
export const SUPPORT_TICKET_CATEGORY_DESCRIPTIONS: Record<
  SupportTicketCategory,
  string
> = {
  BUG_REPORT: "Report a bug or technical issue with the game",
  FEATURE_REQUEST: "Suggest a new feature or improvement",
  ACCOUNT_ISSUE: "Problems with your account, login, or profile",
  GAMEPLAY_QUESTION: "Questions about game mechanics, rules, or strategies",
  PAYMENT_ISSUE: "Problems with purchases, subscriptions, or payments",
  TECHNICAL_SUPPORT: "Technical problems or performance issues",
  MODERATION_SUPPORT: "Moderation-related issues or questions",
  OTHER: "Any other questions or concerns",
} as const;

// Priority descriptions
export const SUPPORT_TICKET_PRIORITY_DESCRIPTIONS: Record<
  SupportTicketPriority,
  string
> = {
  LOW: "Minor issue that doesn't affect gameplay",
  MEDIUM: "Standard issue that may affect gameplay",
  HIGH: "Important issue that significantly affects gameplay",
  URGENT: "Critical issue that prevents gameplay",
} as const;

// Carried inventory config
export const INVENTORY_BASE_SLOTS = 20;

// Materials inventory config
export const MATERIALS_BASE_SLOTS = 25;
export const FED_MATERIALS_SLOTS: Record<FederalStatus, number> = {
  NONE: 0,
  NORMAL: 5,
  SILVER: 10,
  GOLD: 15,
  DIAMOND: 20,
};

// Kessen card collection: one stack per card, so this bounds distinct cards owned
export const CARDS_BASE_SLOTS = 200;

// Cooking inventory config (mirrors materials)
export const COOKING_BASE_SLOTS = 25;
export const FED_COOKING_SLOTS: Record<FederalStatus, number> = {
  NONE: 0,
  NORMAL: 5,
  SILVER: 10,
  GOLD: 15,
  DIAMOND: 20,
};

/**
 * Return rank-specific caps, or global ceilings when no rank is available.
 * @param rank - the user's rank
 * @returns caps object with stats_cap, gens_cap, and lvl_cap
 */
export function getUserCaps(rank?: UserRank | null) {
  const caps = rank ? USER_CAPS[rank] : undefined;
  if (!caps)
    return {
      stats_cap: MAX_STATS_CAP,
      gens_cap: MAX_GENS_CAP,
      lvl_cap: MAX_PLAYER_LEVEL,
    };
  return {
    stats_cap: caps.STATS_CAP,
    gens_cap: caps.GENS_CAP,
    lvl_cap: caps.LVL_CAP,
  };
}

/** Offence and defence stop at the stats cap, the four generals at the generals cap. */
export const getCombatStatCap = (
  caps: { stats_cap: number; gens_cap: number },
  stat: CombatStatName,
) => (stat === "offence" || stat === "defence" ? caps.stats_cap : caps.gens_cap);

// ============================================
// Tower Defense Constants
// ============================================
// Game balance lives in `libs/towerDefense/content.ts` and `balance.ts`.

/** Waves one run must clear past its start wave to fulfil the daily Guard Hall duty. */
export const TD_DAILY_WAVES = 10;
/** Latest wave a quest's tower defense challenge may start from. */
export const TD_CHALLENGE_MAX_START_WAVE = 1000;
/** Most waves a quest's tower defense challenge may ask the player to clear. */
export const TD_CHALLENGE_MAX_WAVES = 100;
/** Bounds, in percent of a normal run, of a challenge's enemy health and damage. */
export const TD_CHALLENGE_MIN_STRENGTH = 10;
export const TD_CHALLENGE_MAX_STRENGTH = 1000;
/**
 * Chakra Storm's regions with a set difficulty, from the gentlest to the hardest. A quest's
 * challenge picks one of these: its survival time is the goal, so it has no use for
 * Undercover's endless climb.
 */
export const CHAKRA_STORM_CHALLENGE_STAGES = [
  "horizon",
  "akasumi",
  "akikaze",
  "hyorin",
  "mei",
] as const;
/** Every Chakra Storm region: those above, then Undercover, the endless leaderboard region. */
export const CHAKRA_STORM_STAGES = [
  ...CHAKRA_STORM_CHALLENGE_STAGES,
  "undercover",
] as const;
/** Chakra Storm's region names, shown wherever a region is picked or described. */
export const CHAKRA_STORM_STAGE_NAMES: Record<
  (typeof CHAKRA_STORM_STAGES)[number],
  string
> = {
  horizon: "Horizon Outskirts",
  akasumi: "Akasumi Spirit Forest",
  akikaze: "Akikaze Storm Canyon",
  hyorin: "Hyorin Alpine Pass",
  mei: "City of Mei",
  undercover: "Undercover",
};
/** Longest a quest's Chakra Storm challenge may ask the player to survive, in minutes. */
export const CS_CHALLENGE_MAX_MINUTES = 15;
/** Ryo per character level paid for the daily Guard Hall duty. */
export const TD_DAILY_RYO_PER_LEVEL = 250;
/** Village prestige paid for the daily Guard Hall duty. */
export const TD_DAILY_PRESTIGE = 150;
/** Tokens the player's village receives for their daily Guard Hall duty. */
export const TD_DAILY_VILLAGE_TOKENS = 200;

/** Game sound effects tower defense plays for its events, by cue. */
export const TD_SFX = {
  throw: "epidemic-d3593d0f-2899-40d7-8e8a-68c5b750e274",
  impact: "epidemic-794a5a51-0ffb-45f8-b217-54016709d7ed",
  explosion: "epidemic-0f59bf72-207b-4520-b726-ff9fdd819406",
  fire: "9-b8hbTXA019dgn8yyr3j",
  lightning: "eJCEtS5_P_pW_VPc6ttRh",
  ice: "epidemic-a5eb85fd-2f54-4162-8b4f-5c2ff2387d9f",
  earth: "XBlRonNjvwAZx1_HFpHdM",
  seal: "epidemic-0f5c3008-dbfa-474c-b766-2342235a0b3c",
  smoke: "epidemic-a5a3d70f-6d32-47b5-9de2-1283c35d29c0",
  heal: "4iG_WpgEmPGUzHn8z129r",
  charge: "epidemic-69cbda71-a90d-45e2-b92c-58e387bdebd2",
  shimmer: "epidemic-239a7e92-b7a1-4c77-823d-d38aa245e3c2",
  clash: "PFY2oXpwIpNwUOx327WCm",
  log: "epidemic-2b0734c4-3f2a-4d54-ac33-3d3920176882",
  hurt: "874ccOJkc8HPAzQgmzgQ8",
  roar: "epidemic-a807ef2d-c3a8-4fbd-9252-1d9c4310dc42",
  coin: "ybPf-N-KEPTxK_eMHlXTa",
  chime: "epidemic-0b39de3a-2a4e-4300-ad63-317f24a2680e",
  pulse: "RDyKFpl-FPTyAhGXg4QeY",
  whoosh: "epidemic-fc2ead45-3357-4bd3-9ed3-239aa6d94b71",
} as const;
export type TdSfx = keyof typeof TD_SFX;

/**
 * Game sound effects Chakra Storm plays, by cue: tower defense's shuriken, element and
 * fanfare sounds, plus library sounds for its wind, water and ice jutsu, blade crits,
 * crowd kills and chakra crystals.
 */
export const CS_SFX = {
  throw: TD_SFX.throw,
  impact: TD_SFX.impact,
  explosion: TD_SFX.explosion,
  fire: TD_SFX.fire,
  lightning: TD_SFX.lightning,
  ice: TD_SFX.ice,
  earth: TD_SFX.earth,
  seal: TD_SFX.seal,
  heal: TD_SFX.heal,
  charge: TD_SFX.charge,
  shimmer: TD_SFX.shimmer,
  hurt: TD_SFX.hurt,
  roar: TD_SFX.roar,
  chime: TD_SFX.chime,
  pulse: TD_SFX.pulse,
  whoosh: TD_SFX.whoosh,
  wind: "oDdj-mBmiWTswFi_NkOqc",
  splash: "NThXOSKNDXPwNnGxDtH0Z",
  shatter: "epidemic-f83db7db-c74f-49ed-919c-0b0c4d3b99f6",
  slash: "muq1tu3xvolOsUHm-NqBr",
  scrape: "RP8T6vyPbbb3M2EUm91Wt",
  dash: "gR2880EZVlWV4eam-ufei",
  release: "mOSkDnYv4hchkPbhdpTDd",
  sparkle: "epidemic-3f7b2696-7045-48d9-ba86-93e13bd8456d",
  crystal: "3Oqg2QPzBNI7KqSRCTHLi",
  airy: "epidemic-07381e8f-01ad-41cf-8dd7-8a84a34e2976",
  zap: "lOMOeSF9w5t1j8oIbj2U6",
  puff: "9sHx08bCI4_d_pfD7JEaZ",
  heavy: "byBIocUZ7zV_WdcFOD2I0",
} as const;
export type CsSfx = keyof typeof CS_SFX;

// ============================================
// Silent Blade Constants
// ============================================
// Game balance lives in `libs/silentBlade/content.ts`; level layouts in `level.ts`.

/** Silent Blade's regions, from the gentlest camps to the Syndicate's own market. */
export const SILENT_BLADE_REGIONS = [
  "horizon",
  "akasumi",
  "akikaze",
  "hyorin",
  "mei",
] as const;
/** Silent Blade's region names, shown wherever a region is picked or described. */
export const SILENT_BLADE_REGION_NAMES: Record<
  (typeof SILENT_BLADE_REGIONS)[number],
  string
> = {
  horizon: "Horizon Farmsteads",
  akasumi: "Akasumi Shrine Woods",
  akikaze: "Akikaze Quarry",
  hyorin: "Hyorin Frost Camp",
  mei: "Mei Dune Bazaar",
};
/** Contracts in each Silent Blade region; the last one is its captain's. */
export const SB_CONTRACTS_PER_REGION = 8;

/**
 * Game sound effects Silent Blade plays, by cue: blades, thrown kunai, smoke and alarms
 * from the shared library, with a chime for a cleared contract.
 */
export const SB_SFX = {
  slash: CS_SFX.slash,
  thud: CS_SFX.heavy,
  throw: TD_SFX.throw,
  hurt: TD_SFX.hurt,
  clash: TD_SFX.clash,
  smoke: TD_SFX.smoke,
  log: TD_SFX.log,
  splash: CS_SFX.splash,
  rustle: "TXZ5gDPzre5DKVPfNEXW5",
  suspect: TD_SFX.pulse,
  alert: TD_SFX.charge,
  growl: TD_SFX.roar,
  coin: TD_SFX.coin,
  chime: TD_SFX.chime,
  dash: CS_SFX.dash,
  whoosh: TD_SFX.whoosh,
  seal: TD_SFX.seal,
} as const;
export type SbSfx = keyof typeof SB_SFX;

/** Silent Blade artwork: title logo, key art, the share card and the hub's square card. */
export const SB_LOGO_URL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOH7eAVHevxIThUauQkGJEBY3D2cPqy8f5spz";
export const SB_KEYART_URL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmYFmStHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap";
export const SB_CARD_URL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJUvN1QjILCIhwPniJ69VxpvAbTDWkOyGzS8rM";
export const SB_OG_IMAGE_URL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJr1uu96huJPmdY8zI2ptZXAoEj1c6BMKvrQOx";
/** Painting of each Silent Blade region, for its card in the lobby. */
export const SB_REGION_IMAGE_URLS: Record<
  (typeof SILENT_BLADE_REGIONS)[number],
  string
> = {
  horizon:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjrW30Uu4XzPI8f1v96qBot0Q3wsUp2nxu7SM",
  akasumi:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEczJ7KLfKL5D7TAFe29bymSaPCIQ846MdzGg",
  akikaze:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnMHGt9mojJ0EqeDCvBrNmZaXVdY97gSpOWiA",
  hyorin:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJPOmzWipKeUGyX2kj6u45AOQiSa1zYH0mqZoc",
  mei: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJdN6aXsP62PI3ciLaYzgVX8FopBADxSrGmvQl",
};
/** Shadow Den technique icons. */
export const SB_ICON_URLS = {
  swiftness:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJIb7WsMxfOewksxBoS1HQCihpL7c42Ky9uUFv",
  blend:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2aRyGZnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8",
  vitality:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HUSlFznMXlcRpYmJ5do0zKw4Qx6PVEtBa9b",
  smoke:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ6Tnf9yDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH",
  reach:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxLejdGWZsq9k0Von5rUfP6OgQ2TyptCKHS4u",
  substitution:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEnYjtvLfKL5D7TAFe29bymSaPCIQ846MdzGg",
} as const;

/** Camp scenery artwork with its pixel size, which sets each sprite's aspect. */
export const SB_PROP_ART = {
  "hut-ground-wide": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmVt36oHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap",
    width: 256,
    height: 156,
  },
  "hut-ground-tall": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTNvDnG5IU29dZYJPoOKSh5vmlqatMub3EigH",
    width: 118,
    height: 256,
  },
  "hut-desert-wide": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn4xbu2mojJ0EqeDCvBrNmZaXVdY97gSpOWiA",
    width: 256,
    height: 127,
  },
  "hut-desert-tall": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzm1GDHemvaQu94EYJs8HpxVzofny6iPtbgCZ",
    width: 131,
    height: 256,
  },
  "hut-snow-wide": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJU2ZZ6FILCIhwPniJ69VxpvAbTDWkOyGzS8rM",
    width: 256,
    height: 109,
  },
  "hut-snow-tall": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8OG4fwkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q",
    width: 130,
    height: 256,
  },
  crate: {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOGBEAOUVHevxIThUauQkGJEBY3D2cPqy8f5s",
    width: 146,
    height: 160,
  },
  "crates-wide": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg32JbWwcU9cpECTimBdjaqbNn7vQsxGR1wLk",
    width: 160,
    height: 66,
  },
  "bush-ground": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJq72nJmdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn",
    width: 160,
    height: 108,
  },
  "bush-snow": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJndIJt0mojJ0EqeDCvBrNmZaXVdY97gSpOWiA",
    width: 160,
    height: 115,
  },
  "bush-desert": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtLDnYAUYJDfpFXWm3nrcPluEtIZqyLkaSV1j",
    width: 160,
    height: 110,
  },
  pouch: {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ61C1UvDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH",
    width: 160,
    height: 159,
  },
  campfire: {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnBe7egmojJ0EqeDCvBrNmZaXVdY97gSpOWiA",
    width: 133,
    height: 160,
  },
  "lantern-post": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbPWJCSAtYUndMi56GkX19q0A4PzyeIloBrEa",
    width: 63,
    height: 160,
  },
  "hound-stand": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJutr5N1CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b",
    width: 160,
    height: 121,
  },
  "hound-run1": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJSbkwrG3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH",
    width: 160,
    height: 121,
  },
  "hound-run2": {
    url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJYEqgnROMAlNnPZ41ev6fCGcFK3hmjX9I8W7d",
    width: 160,
    height: 121,
  },
} satisfies Record<string, { url: string; width: number; height: number }>;
/** Silent Blade's camp scenery and pickups, by name. */
export type SbPropArtName = keyof typeof SB_PROP_ART;

/** Painted backdrop of each tower defense stage, keyed by stage name. */
export const TD_STAGE_IMAGE_URLS = {
  Dawn: "https://uploadthing.b-cdn.net/f/td-stage-dawn-89331f2390bb603c.webp",
  Midday: "https://uploadthing.b-cdn.net/f/td-stage-midday-e7d885c115500dc4.webp",
  Dusk: "https://uploadthing.b-cdn.net/f/td-stage-dusk-0be3f4ac51bf94a4.webp",
  "Blood Moon":
    "https://uploadthing.b-cdn.net/f/td-stage-blood-moon-05708bf422bbdd2b.webp",
  Eclipse: "https://uploadthing.b-cdn.net/f/td-stage-eclipse-0ec19822dfcd4ada.webp",
  Void: "https://uploadthing.b-cdn.net/f/td-stage-void-92c2fa30e8a890cc.webp",
  Cosmic: "https://uploadthing.b-cdn.net/f/td-stage-cosmic-e42e0c0d5f962c89.webp",
  "Infinite Dream":
    "https://uploadthing.b-cdn.net/f/td-stage-infinite-dream-3f0f4ae37c289f9f.webp",
} as const;

/** Title logo of Shuriken Siege, the tower defense minigame and its standalone build. */
export const SHURIKEN_SIEGE_LOGO_URL =
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJDUtFWrzEwoh0WXMnscL279N8ayVQUCbRzS3p";

/** Chakra Storm artwork: title logo, key art, the share card and each stage's painting. */
export const CS_LOGO_URL =
  "https://uploadthing.b-cdn.net/f/chakra-storm-logo-a7d169b1378e0ea2.webp";
export const CS_KEYART_URL =
  "https://uploadthing.b-cdn.net/f/chakra-storm-keyart-80b435bc5c42875b.webp";
/** Square card art for the minigames hub, matching the other square game cards. */
export const CS_CARD_URL =
  "https://uploadthing.b-cdn.net/f/chakra-storm-card-8168670a8ce4fbf6.webp";
export const CS_OG_IMAGE_URL =
  "https://uploadthing.b-cdn.net/f/chakra-storm-og-da58616a96c8cc4f.jpg";
export const CS_STAGE_IMAGE_URLS = {
  horizon:
    "https://uploadthing.b-cdn.net/f/chakra-storm-stage-horizon-3e805a78bc08a5d7.webp",
  akasumi:
    "https://uploadthing.b-cdn.net/f/chakra-storm-stage-akasumi-7217e63d459c2cdf.webp",
  akikaze:
    "https://uploadthing.b-cdn.net/f/chakra-storm-stage-akikaze-80817814d236d2f3.webp",
  hyorin:
    "https://uploadthing.b-cdn.net/f/chakra-storm-stage-hyorin-f5903ec987fecbbc.webp",
  mei: "https://uploadthing.b-cdn.net/f/chakra-storm-stage-mei-9ff8ebbd1ab81f47.webp",
  undercover:
    "https://uploadthing.b-cdn.net/f/chakra-storm-stage-undercover-7f9753af73cc8d4c.webp",
} as const;

/** Chakra Storm pickups: chakra crystals by value, onigiri, scrolls and gust talismans. */
export const CS_PICKUP_URLS = {
  chakraBlue:
    "https://uploadthing.b-cdn.net/f/chakra-storm-pickup-chakra-blue-ad309c241bd97344.webp",
  chakraGreen:
    "https://uploadthing.b-cdn.net/f/chakra-storm-pickup-chakra-green-6ce8168d3c69f62d.webp",
  chakraPurple:
    "https://uploadthing.b-cdn.net/f/chakra-storm-pickup-chakra-purple-1c8e8e0184eb9703.webp",
  chakraGold:
    "https://uploadthing.b-cdn.net/f/chakra-storm-pickup-chakra-gold-05be32171036162b.webp",
  onigiri:
    "https://uploadthing.b-cdn.net/f/chakra-storm-pickup-onigiri-bc0b59e152370b3a.webp",
  scroll:
    "https://uploadthing.b-cdn.net/f/chakra-storm-pickup-scroll-f176658f49e1994d.webp",
  talisman:
    "https://uploadthing.b-cdn.net/f/chakra-storm-pickup-talisman-78b1f8c08f3b5b47.webp",
} as const;

/** Chakra Storm icons for each jutsu and passive art. */
export const CS_ICON_URLS = {
  shuriken:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-shuriken-ad674ecdf09b4c43.webp",
  ember:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-ember-89b764d79ecdccd6.webp",
  gale: "https://uploadthing.b-cdn.net/f/chakra-storm-icon-gale-62b4185fc0bb0a4f.webp",
  thunder:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-thunder-4796b78f3ecac85e.webp",
  tidal:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-tidal-e17cd251ad7183c2.webp",
  stonefang:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-stonefang-6994adcb2c7fe69c.webp",
  frost:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-frost-f81289564a95b90f.webp",
  wisps:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-wisps-bf2b99b1909ebd31.webp",
  swiftFeet:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-swiftFeet-b8652c85ca189ed7.webp",
  ironBody:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-ironBody-40c7f458e6e3bdde.webp",
  chakraControl:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-chakraControl-ae1a06128ccbb1b0.webp",
  battleFocus:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-battleFocus-78aee2b44d4b06b2.webp",
  magnetSeal:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-magnetSeal-33ae1ff63d443cfb.webp",
  expansion:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-expansion-807cfbba5953af85.webp",
  echoSeal:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-echoSeal-534698170fbf8bf9.webp",
  fortune:
    "https://uploadthing.b-cdn.net/f/chakra-storm-icon-fortune-f04182f09654530d.webp",
} as const;

/** Shuriken sprite thrown by the hero, shadow clones and kunai turrets. */
export const TD_SHURIKEN_IMAGE_URL =
  "https://uploadthing.b-cdn.net/f/4a3100e5-97c6-4e5a-96e2-1c3520838179-gwm3dh.svg";

/** Sentry artwork packed in one strip: a frame per sentry type as [x, y, width, height]. */
export const TD_SENTRY_ATLAS = {
  url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpoOgZxqbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75",
  /** What stands on each post; kunai turrets and tag mortars keep only their fixed base. */
  bodies: {
    kunai: [2, 2, 116, 80],
    mortar: [120, 2, 144, 70],
    rod: [266, 2, 75, 158],
    frost: [343, 2, 103, 156],
    sensor: [448, 2, 107, 154],
  },
  /**
   * The aiming tops of kunai turrets and tag mortars. `frames` are the painted headings;
   * `headings` picks a frame, and whether to mirror it, for each of eight directions
   * counterclockwise from east; `mount` is where a top's bottom centre sits on its base,
   * in base-frame pixels.
   */
  tops: {
    kunai: {
      mount: [57.4, 6],
      frames: [
        [2, 162, 99, 81],
        [103, 162, 99, 89],
        [204, 162, 80, 89],
        [286, 162, 103, 91],
        [391, 162, 104, 83],
      ],
      headings: [
        [2, false],
        [3, false],
        [4, false],
        [3, true],
        [2, true],
        [1, false],
        [0, false],
        [1, true],
      ],
    },
    mortar: {
      mount: [72.7, 29.2],
      frames: [
        [2, 255, 132, 148],
        [136, 255, 124, 148],
        [262, 255, 124, 148],
        [388, 255, 129, 152],
        [2, 409, 126, 153],
      ],
      headings: [
        [2, false],
        [3, false],
        [4, false],
        [3, true],
        [2, true],
        [1, true],
        [0, false],
        [1, false],
      ],
    },
  },
  /** Kunai turret darts (pointing right) and tag mortar shells. */
  projectiles: {
    kunai: [130, 409, 40, 13],
    bomb: [172, 409, 34, 28],
  },
} as const;

/** Sentry effects, one column of square frames each: rod hits, the rod's tip, frost chills. */
export const TD_SENTRY_EFFECTS = {
  spark: {
    image:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJlMhaeXtrWYxAsuC7ofQn9pM45OD0ERqkdBXJ",
    frames: 15,
    speed: 40,
  },
  rodTip: {
    image:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmeW7bJHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap",
    frames: 10,
    speed: 45,
  },
  frost: {
    image:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJjBzFKI4XzPI8f1v96qBot0Q3wsUp2nxu7SMb",
    frames: 16,
    speed: 40,
  },
} as const;

/** Ground blast where an explosive tag or a bomber goes off: one column of square frames. */
export const TD_BLAST_ANIMATION = {
  image:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1YnVZt6bo95WClq4K0wxZUmJcvThgdVenO3P",
  frames: 13,
  speed: 50,
} as const;

// ============================================
// Stealth & Sensory System Constants
// ============================================
export const STEALTH_SENSORY_CAP = 20000;
export const STEALTH_SENSORY_DEFAULT = 1000;
export const STEALTH_BASE_DURATION_SECONDS = 60; // 1 minute base
export const STEALTH_DURATION_PER_1000_POINTS = 60; // +1 minute per 1000 points
export const STEALTH_MAX_DURATION_SECONDS = 1200; // 20 minutes cap
export const STEALTH_BASE_KEEP_CHANCE_PERC = 5; // 5% base chance to keep stealth on action
export const STEALTH_KEEP_CHANCE_PER_1000_POINTS = 2.75; // +2.75% per 1000 points
export const STEALTH_POST_COMBAT_COOLDOWN_SECONDS = 20; // 20 second cooldown after combat
export const SENSORY_BASE_DETECT_CHANCE_PERC = 5; // 5% base detection chance
export const SENSORY_DETECT_CHANCE_PER_1000_POINTS = 2.75; // +2.75% per 1000 points
export const SENSORY_MAX_DETECT_CHANCE_PERC = 60; // 60% max detection chance
export const SENSORY_BASE_COOLDOWN_SECONDS = 120; // 2 minute base cooldown
export const SENSORY_COOLDOWN_REDUCTION_PER_1000_POINTS = 5; // -5 seconds per 1000 points
export const SENSORY_MIN_COOLDOWN_SECONDS = 30;
export const STEALTH_TRAIN_GAIN_PER_MINUTE = 50; // Training gain per minute

// Covert training types enum
export const CovertTrainingTypes = ["stealth", "sensory"] as const;
export type CovertTrainingType = (typeof CovertTrainingTypes)[number];

/** Enmity awarded per point of opposing combatant HP lost after mitigation. */
export const COMBAT_ENMITY_PER_DAMAGE = 1;

// Damage formula constants
export const DMG_STATS_SCALING = 1;
export const DMG_BASE_HITS = 10; // Target time-to-kill in hits
export const DMG_CURVE = 1.6; // Advantage curve sharpness
export const DMG_AMPLITUDE = 0.75; // Advantage scaling amplitude
export const DMG_EP_NORMALIZATION = 40; // Standard EP for normalization
export const DMG_GEN_WEIGHT = 2.0; // Weight multiplier for general stats in advantage calc
export const DMG_ADVANTAGE_MIN = 0.01; // Minimum advantage modifier (prevents zero damage)
export const DMG_ADVANTAGE_MAX = 10.0; // Maximum advantage modifier (prevents extreme damage spikes)
export const DMG_REDUCTION_CAP = 0.9; // Max fraction damage can be reduced by (90% cap, so 10% always gets through)
export const OUT_OF_COMBAT_BASE_DAMAGE_INCREASE = 60; // Percentage points added to pre-battle damage increase pool
export const PARRY_MAX_PERCENTAGE = 100;
export const DIFFUSE_MAX_PERCENTAGE = 99;
export const DIFFUSE_DEFAULT_DELAY_ROUNDS = 3;
export const TEMPORAL_AP_DELTA = 10; // AP added or removed by time compression / dilation
export const ELEMENTAL_SEAL_AP_COST = 60; // AP cost of the elemental jutsu Elemental Seal blocks
export const OUT_OF_COMBAT_BASE_DAMAGE_REDUCTION = 50; // Percentage points added to pre-battle DR pool

/** Armor/accessory folded into early pre-battle inc/DR pools in the damage pipeline. */
export const preBattleGearFromTypes = ["armor", "accessory"] as const;
export type PreBattleGearFromType = (typeof preBattleGearFromTypes)[number];

/** Keystone % damage mods are consolidated at battle start but applied pre-bloodline. */
export const preBattleKeystoneFromTypes = ["keystone"] as const;
export type PreBattleKeystoneFromType = (typeof preBattleKeystoneFromTypes)[number];

export const isPreBattleGearFromType = (
  fromType?: string,
): fromType is PreBattleGearFromType =>
  fromType !== undefined &&
  (preBattleGearFromTypes as readonly string[]).includes(fromType);

export const isPreBattleKeystoneFromType = (
  fromType?: string,
): fromType is PreBattleKeystoneFromType =>
  fromType !== undefined &&
  (preBattleKeystoneFromTypes as readonly string[]).includes(fromType);

/**
 * Maximum number of effects the `copy` / `mirror` tags may transfer. This is a
 * PERSISTENT, per-caster ceiling: at most this many copied effects may be active
 * on the caster (mirrored on the target) at once, across any number of casts.
 */
export const COPY_MAX_TAGS = 4;
export const MIRROR_MAX_TAGS = 4;

/**
 * Commitment-priority tiers for the `copy` tag (opponent buffs -> self), highest
 * commitment first. The array index of a tier IS its rank. Same-tier types are
 * independent slots, tie-broken by effect power.
 *
 * NOTE: This is unrelated to `sortEffects` round-application ordering. These tiers
 * only govern copy/mirror *selection* — which effects are eligible and which win
 * the capped slots.
 */
export const COPY_PRIORITY_TIERS: readonly (readonly string[])[] = [
  ["increasedamagegiven", "decreasedamagetaken"],
  ["lifesteal"],
  ["absorb", "reflect"],
  ["shield"], // Static HP must not compete with percentage-based absorb/reflect power.
  ["increaseheal"],
  ["increasestat"],
];

/**
 * Commitment-priority tiers for the `mirror` tag (own debuffs -> target). Only the
 * named types are ranked; any other mirror-eligible negative type falls to a tail
 * rank (supplied by the caller) and is tie-broken by power.
 */
export const MIRROR_PRIORITY_TIERS: readonly (readonly string[])[] = [
  ["increasedamagetaken", "decreasedamagegiven"],
  ["afterburn"],
  ["poison", "increasepoolcost"],
  ["wound"],
];

/** Effect types the `copy` tag may transfer (flattened copy priority tiers). */
export const COPYABLE_EFFECT_TYPES: ReadonlySet<string> = new Set(
  COPY_PRIORITY_TIERS.flat(),
);

/** Sources (`fromType`) granted before battle; they resolve in damage-modifier stage 1. */
export const PRE_BATTLE_SOURCE_TYPES: readonly string[] = [
  ...preBattleGearFromTypes,
  ...preBattleKeystoneFromTypes,
  "skill",
  "village",
  "ranked",
  "elementalMastery",
];

/** Sources `clear` / `cleanse` never strip. Sage buffs and exhaustion are both protected. */
export const PERSISTENT_EFFECT_SOURCE_TYPES: ReadonlySet<string> = new Set([
  ...PRE_BATTLE_SOURCE_TYPES,
  "bloodline",
  "sageMode",
  "sageModeAfter",
]);

/**
 * Source (`fromType`) origins that copy/mirror never transfer — passive/gear
 * effects are not stealable/reflectable. Shared by both tags.
 */
export const TRANSFER_EXCLUDED_SOURCE_TYPES: ReadonlySet<string> = new Set([
  ...PERSISTENT_EFFECT_SOURCE_TYPES,
  "item",
]);

/**
 * Negative effect TYPES the `mirror` tag never reflects onto the target (raw damage,
 * hard control, and non-transferable mechanics). This is the effect-type axis
 * (`e.type`) — distinct from `TRANSFER_EXCLUDED_SOURCE_TYPES`, which excludes by
 * source origin (`e.fromType`); the two lists are not interchangeable.
 * `wound` is intentionally NOT here — it is mirror-eligible.
 */
export const MIRROR_EXCLUDED_EFFECT_TYPES: ReadonlySet<string> = new Set([
  "damage",
  "pierce",
  "clear",
  "buffprevent",
  "cleanseprevent",
  "moveprevent",
  "healprevent",
  "puppet",
  "stun",
  "timecompression",
]);

/** Build a `type -> rank` lookup (lower rank = higher priority) from tier arrays. */
const buildTagPriorityRank = (
  tiers: readonly (readonly string[])[],
): ReadonlyMap<string, number> =>
  new Map(tiers.flatMap((tier, index) => tier.map((type) => [type, index] as const)));

export const COPY_PRIORITY_RANK = buildTagPriorityRank(COPY_PRIORITY_TIERS);
export const MIRROR_PRIORITY_RANK = buildTagPriorityRank(MIRROR_PRIORITY_TIERS);

// Map of DMG setting names to their default values (for gameSetting table storage)
export const DMG_SETTING_DEFAULTS = {
  DMG_STATS_SCALING,
  DMG_BASE_HITS,
  DMG_CURVE,
  DMG_AMPLITUDE,
  DMG_EP_NORMALIZATION,
  DMG_GEN_WEIGHT,
  DMG_ADVANTAGE_MIN,
  DMG_ADVANTAGE_MAX,
};
export type DmgSettingName = keyof typeof DMG_SETTING_DEFAULTS;
export const DMG_SETTING_NAMES = Object.keys(DMG_SETTING_DEFAULTS) as DmgSettingName[];

// ---------------------------------------------------------------------------
// Native apps (iOS / Android)
// ---------------------------------------------------------------------------

/** Platforms a push token can belong to. `web` is reserved for a future Web Push transport. */
export const PUSH_PLATFORMS = ["ios", "android", "web"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

/**
 * Notification categories the player can mute individually. Each maps to an Android
 * notification channel and an APNs `thread-id`, so adding one here means adding a
 * channel in the native shell too.
 */
export const PUSH_CATEGORIES = [
  "combat",
  "recovery",
  "training",
  "war",
  "clan",
  "trade",
  "social",
  "system",
] as const;
export type PushCategory = (typeof PUSH_CATEGORIES)[number];

/** Live Activity kinds the iOS shell knows how to render. */
export const LIVE_ACTIVITY_KINDS = ["hospital", "training", "war"] as const;
export type LiveActivityKind = (typeof LIVE_ACTIVITY_KINDS)[number];

/** Longest a device token is allowed to stay in the table without being seen again. */
export const PUSH_TOKEN_STALE_DAYS = 90;

/** Devices a single account may register before the oldest are evicted. */
export const PUSH_MAX_DEVICES_PER_USER = 10;

/**
 * Live Activities of one kind a single account may hold before the oldest are evicted.
 * A device shows at most one activity per kind, so this matches the device cap, and an
 * update fans out to no more APNs requests per account than this.
 */
export const LIVE_ACTIVITY_MAX_PER_KIND = PUSH_MAX_DEVICES_PER_USER;

/**
 * Oldest shell build the site still supports. Raise it when a release depends on a plugin
 * or a native behaviour an older binary cannot provide; anything below is shown an update
 * wall instead of a half-working game.
 */
export const MIN_NATIVE_APP_VERSION = "1.0.0";

/**
 * Marker appended to the WebView user agent by the native shell, e.g.
 * `... TNR-Native/1.0.0 (ios)`. The server branches on this to hide web-only
 * purchase flows that would breach App Store guideline 3.1.1.
 */
export const NATIVE_UA_MARKER = "TNR-Native/";

// ---------------------------------------------------------------------------
// In-app purchases (App Store / Play Billing)
// ---------------------------------------------------------------------------

/** Which store a purchase came through. */
export const STORE_PLATFORMS = ["APPLE", "GOOGLE"] as const;
export type StorePlatform = (typeof STORE_PLATFORMS)[number];

/**
 * Consumable reputation bundles.
 *
 * Store purchases need fixed price points, so these replace the web's free-form amount.
 * The rep totals are `dollars2reps(usd)` at the current web rate, which means in-app and
 * web buy the same reputation for the same dollars and the store's cut is absorbed rather
 * than passed on. A test asserts they stay in step; change `usd` and the test tells you
 * the new rep figure. Product ids must match App Store Connect and the Play Console.
 */
export const STORE_REP_PRODUCTS = [
  { productId: "tnr_reps_tier1", usd: 4.99, reputationPoints: 8 },
  { productId: "tnr_reps_tier2", usd: 9.99, reputationPoints: 20 },
  { productId: "tnr_reps_tier3", usd: 19.99, reputationPoints: 49 },
  { productId: "tnr_reps_tier4", usd: 49.99, reputationPoints: 164 },
  { productId: "tnr_reps_tier5", usd: 99.99, reputationPoints: 407 },
] as const;

/**
 * Federal status subscriptions. On Apple these belong to one subscription group so
 * upgrades and downgrades are handled by the system. Play uses a separate subscription
 * for each benefit tier, each with a monthly base plan.
 */
export const STORE_FEDERAL_PRODUCTS = [
  {
    productId: "tnr_federal_normal",
    androidProductId: "tnr_federal_normal:monthly",
    federalStatus: "NORMAL",
  },
  {
    productId: "tnr_federal_silver",
    androidProductId: "tnr_federal_silver:monthly",
    federalStatus: "SILVER",
  },
  {
    productId: "tnr_federal_gold",
    androidProductId: "tnr_federal_gold:monthly",
    federalStatus: "GOLD",
  },
  {
    productId: "tnr_federal_diamond",
    androidProductId: "tnr_federal_diamond:monthly",
    federalStatus: "DIAMOND",
  },
] as const;

/** Tax-inclusive USD monthly prices shared by Stripe validation and federal support UI. */
export const FEDERAL_MONTHLY_USD_CENTS = {
  NORMAL: 500,
  SILVER: 1000,
  GOLD: 1500,
  DIAMOND: 2500,
} as const satisfies Record<Exclude<FederalStatus, "NONE">, number>;
/** Highest tier a skill tree entry can sit on. */
export const SKILL_TREE_MAX_TIER = 10;
export const MAX_BLOODRIGHT_OPTIONS = 5;

/** Defaults are snapshotted when an objective village war is approved. */
export const OBJECTIVE_WAR_DEFAULTS = {
  enabled: false,
  townhallHp: 10000,
  shrineHp: 5000,
  declarationCost: 500000,
  noticeHours: 24,
  durationDays: 7,
  dailyDecay: 300,
  guardianDamage: 350,
  objectiveDamage: 1500,
  campDamage: 300,
  /** Hours between one war event closing and the next one opening. */
  campIntervalHours: 4,
  campDurationHours: 1,
  cypherHuntDurationHours: 1,
  cypherHuntTarget: 30,
  cypherHuntPointsRegular: 1,
  cypherHuntPointsAnbu: 2,
  cypherHuntPointsLeader: 3,
  cypherHuntHealPercRegular: 1,
  cypherHuntHealPercAnbu: 2,
  cypherHuntHealPercLeader: 3,
  cypherHuntDamage: 300,
  cypherHuntHealing: 150,
  cypherHuntLobbySeconds: 60,
  cypherHuntMaxPlayers: 3,
  cypherHuntMaxConcurrentTeams: 5,
  regularDamage: 10,
  regularRecovery: 7,
  anbuDamage: 15,
  anbuRecovery: 10,
  assassinDamage: 15,
  assassinRecovery: 10,
  elderDamage: 20,
  elderRecovery: 15,
  coleaderDamage: 20,
  coleaderRecovery: 15,
  leaderDamage: 40,
  leaderRecovery: 30,
} as const;
export const WAR_ESPIONAGE_TARGET = 100;
export const WAR_PVP_ESPIONAGE_POINTS = 3;
export const WAR_OBJECTIVES_PER_SIDE = 2;
/** Camp score belongs to the village; personal points count only actual townhall damage. */
export const WAR_CAMP_SCORE_PER_WIN = 10;
export const WAR_POINT_PRESTIGE_RATE = 10;
export const WAR_POINT_CONVERSION_DAYS = 3;
export const WAR_RESERVE_LOCKOUT_DAYS = 7;
/** Objective wars use separate attacker/defender cooldowns and temporary defeat penalties. */
export const OBJECTIVE_WAR_ATTACKER_COOLDOWN_DAYS = 2;
export const OBJECTIVE_WAR_DEFENDER_COOLDOWN_DAYS = 4;
export const OBJECTIVE_WAR_DEFEAT_PENALTY_LEVELS = 2;
export const OBJECTIVE_WAR_DEFEAT_PENALTY_DAYS = 3;
export const WAR_DRAW_PENALTY_LEVELS = 1;

/** World War defaults; staff-configurable in Battle Config and frozen at trigger time. */
export const WORLD_WAR_TOWNHALL_HP = 20_000;
export const WORLD_WAR_SHRINES_PER_SIDE = 10;
export const WORLD_WAR_DAILY_DECAY = 400;
export const WORLD_WAR_DAILY_INACTIVITY_DECAY = 3_000;
export const WORLD_WAR_DAILY_KILL_QUOTA = 10;
export const WORLD_WAR_REWARD_MULTIPLIER = 2;
export const WORLD_WAR_DEFEAT_LEVEL_CAP = 1;
export const WORLD_WAR_DEFAULTS = {
  townhallHp: WORLD_WAR_TOWNHALL_HP,
  shrineHp: OBJECTIVE_WAR_DEFAULTS.shrineHp,
  dailyDecay: WORLD_WAR_DAILY_DECAY,
  dailyInactivityDecay: WORLD_WAR_DAILY_INACTIVITY_DECAY,
  dailyKillQuota: WORLD_WAR_DAILY_KILL_QUOTA,
  rewardMultiplier: WORLD_WAR_REWARD_MULTIPLIER,
  defeatPenaltyLevelCap: WORLD_WAR_DEFEAT_LEVEL_CAP,
  defeatPenaltyDays: OBJECTIVE_WAR_DEFEAT_PENALTY_DAYS,
  defeatCooldownDays: OBJECTIVE_WAR_DEFENDER_COOLDOWN_DAYS,
  winnerCooldownDays: WAR_WINNING_COOLDOWN_DAYS,
  guardianDamage: OBJECTIVE_WAR_DEFAULTS.guardianDamage,
  objectiveDamage: Math.floor(OBJECTIVE_WAR_DEFAULTS.objectiveDamage / 2),
  campDamage: OBJECTIVE_WAR_DEFAULTS.campDamage,
  campIntervalHours: OBJECTIVE_WAR_DEFAULTS.campIntervalHours,
  campDurationHours: OBJECTIVE_WAR_DEFAULTS.campDurationHours,
  cypherHuntDurationHours: OBJECTIVE_WAR_DEFAULTS.cypherHuntDurationHours,
  cypherHuntTarget: OBJECTIVE_WAR_DEFAULTS.cypherHuntTarget,
  cypherHuntPointsRegular: OBJECTIVE_WAR_DEFAULTS.cypherHuntPointsRegular,
  cypherHuntPointsAnbu: OBJECTIVE_WAR_DEFAULTS.cypherHuntPointsAnbu,
  cypherHuntPointsLeader: OBJECTIVE_WAR_DEFAULTS.cypherHuntPointsLeader,
  cypherHuntHealPercRegular: OBJECTIVE_WAR_DEFAULTS.cypherHuntHealPercRegular,
  cypherHuntHealPercAnbu: OBJECTIVE_WAR_DEFAULTS.cypherHuntHealPercAnbu,
  cypherHuntHealPercLeader: OBJECTIVE_WAR_DEFAULTS.cypherHuntHealPercLeader,
  cypherHuntDamage: OBJECTIVE_WAR_DEFAULTS.cypherHuntDamage,
  cypherHuntHealing: OBJECTIVE_WAR_DEFAULTS.cypherHuntHealing,
  cypherHuntLobbySeconds: OBJECTIVE_WAR_DEFAULTS.cypherHuntLobbySeconds,
  cypherHuntMaxPlayers: OBJECTIVE_WAR_DEFAULTS.cypherHuntMaxPlayers,
  cypherHuntMaxConcurrentTeams: OBJECTIVE_WAR_DEFAULTS.cypherHuntMaxConcurrentTeams,
  regularDamage: OBJECTIVE_WAR_DEFAULTS.regularDamage,
  regularRecovery: OBJECTIVE_WAR_DEFAULTS.regularRecovery,
  anbuDamage: OBJECTIVE_WAR_DEFAULTS.anbuDamage,
  anbuRecovery: OBJECTIVE_WAR_DEFAULTS.anbuRecovery,
  assassinDamage: OBJECTIVE_WAR_DEFAULTS.assassinDamage,
  assassinRecovery: OBJECTIVE_WAR_DEFAULTS.assassinRecovery,
  elderDamage: OBJECTIVE_WAR_DEFAULTS.elderDamage,
  elderRecovery: OBJECTIVE_WAR_DEFAULTS.elderRecovery,
  coleaderDamage: OBJECTIVE_WAR_DEFAULTS.coleaderDamage,
  coleaderRecovery: OBJECTIVE_WAR_DEFAULTS.coleaderRecovery,
  leaderDamage: OBJECTIVE_WAR_DEFAULTS.leaderDamage,
  leaderRecovery: OBJECTIVE_WAR_DEFAULTS.leaderRecovery,
} as const;

// Staff tournament limits, ready checks, inter-game preparation and history retention.
export const EVENT_TOURNAMENT_READY_SECONDS = 5 * 60;
export const EVENT_TOURNAMENT_GAME_DELAY_SECONDS = 30;
export const EVENT_TOURNAMENT_RETENTION_DAYS = 30;
export const EVENT_TOURNAMENT_MAX_CAPACITY = 64;
export const EVENT_TOURNAMENT_MIN_CAPACITY = 8;
export const EVENT_TOURNAMENT_LAUNCH_RECOVERY_SECONDS = 120;

/** Weighted-cache probabilities use integer basis points (100 units = 1%). */
export const CACHE_PROBABILITY_TOTAL = 10_000;
export const CACHE_MAX_ROLLS = 20;
export const CACHE_MAX_TIERS = 20;
export const CACHE_MAX_ENTRIES = 50;
export const CACHE_MAX_BUNDLE_ITEMS = 10;
export const CACHE_MAX_QUANTITY = 100;
export const CACHE_MAX_GRANTED_ITEMS = 2_000;

// Kage defenses use UTC game time and Monday calendar weeks.
export const KAGE_DEFENSE_WINDOW_HOURS = 2;
export const KAGE_DEFENSE_MIN_DAYS = 2;
export const KAGE_DEFENSE_SLOT_MINUTES = 60;
export const KAGE_DEFENSE_NOTICE_HOURS = 24;
export const KAGE_DEFENSE_SETUP_HOURS = 24;
/** The incumbent's schedule reminder turns urgent this close to the publication deadline. */
export const KAGE_DEFENSE_REMINDER_HOURS = 12;
export const KAGE_DEFENSE_CHECK_IN_MINUTES = 5;
export const KAGE_DEFENSE_GRACE_MINUTES = 5;
/** Optional early-fight invitations expire independently of scheduled attendance. */
export const KAGE_DEFENSE_INSTANT_REQUEST_MINUTES = 5;
export const KAGE_DEFENSE_MAX_NO_SHOWS = 3;
export const KAGE_DEFENSE_PUBLIC_SYNC_SECONDS = 30;
export const KAGE_CHALLENGER_DAILY_LIMIT = 1;
export const KAGE_CHALLENGER_WEEKLY_LIMIT = 3;
export const KAGE_REMOVAL_COOLDOWN_DAYS = 7;
export const KAGE_MATCH_STATUSES = [
  "QUEUED",
  "SCHEDULED",
  "STARTING",
  "BATTLE",
  "COMPLETED",
  "CANCELLED",
  "FORFEITED",
] as const;

/** Compressed environment paintings for the selectable game layouts. */
export const IMG_LAYOUT_THEME_ART = {
  "3-sakura-courtyard": "https://ui0arpl8sm.ufs.sh/f/Y0Q-1HeBSKsPlYBadbMF8.webp",
  "17-obsidian-council": "https://ui0arpl8sm.ufs.sh/f/Y2FQDnymspxiAsgd1Sz9F.webp",
  "20-eclipse-observatory": "https://ui0arpl8sm.ufs.sh/f/DChv6QwC43mEy6HAEWuq_.webp",
} as const;

// War mercenary contracts use village tokens and pay the player in Ryo.
export const WAR_MERCENARY_LIMIT = 3;
export const WAR_MERCENARY_RYO_PER_TOKEN = 1000;
export const WAR_MERCENARY_MAX_TOKENS = 1_000_000;

/** Web checkout limits and quick selections; prices use the shared reputation curve. */
export const WEB_REP_MIN = 5;
export const WEB_REP_MAX = 1000;
export const WEB_REP_PRESETS = [20, 50, 100, 250, 500] as const;
export const STORE_BUNDLE_MAX_ITEMS = 20;
export const STORE_BUNDLE_MAX_QUANTITY = 100;
export const STORE_BUNDLE_MAX_RYO = 10000000;
export const STORE_BUNDLE_MIN_PRICE_CENTS = 100;
export const STORE_BUNDLE_MAX_PRICE_CENTS = 100000;
/** Upper bound for staff-configured lifetime purchase limits; zero is unlimited. */
export const STORE_BUNDLE_MAX_PURCHASE_LIMIT = 1000000;
/**
 * How long an unstarted checkout holds a bundle slot or monthly allowance. Closing the
 * PayPal window releases it at once; a capture after expiry rechecks limits under lock.
 */
export const STORE_ORDER_RESERVATION_MINUTES = 10;

/**
 * Discord account linking (see docs/DiscordLinking.md). A Discord account must be at least
 * this old, measured from its snowflake id, before it can be linked.
 */
export const DISCORD_MIN_ACCOUNT_AGE_DAYS = 7;
/** Characters one Discord account may be linked to (game rules: two accounts per person). */
export const DISCORD_MAX_CHARACTERS_PER_ACCOUNT = 2;
/**
 * After an unlink, the character cannot link a different Discord account until this passes,
 * and the Discord account keeps counting the character toward its limit for as long.
 */
export const DISCORD_UNLINK_COOLDOWN_DAYS = 30;
/**
 * A ban or silence imposed for at least this long counts as indefinite and bans the linked
 * Discord account from the server until it ends. Staff impose indefinite sanctions as the
 * longest available duration, so anything of a year or more is treated as one.
 */
export const DISCORD_INDEFINITE_SANCTION_DAYS = 365;
/** Discord rejects guild nicknames longer than this. */
export const DISCORD_NICKNAME_MAX_LENGTH = 32;
/** Linked accounts reconciled per run of the Discord sync cron. */
export const DISCORD_SYNC_BATCH_SIZE = 100;
/** Linked accounts are fully re-applied at least this often, even without changes. */
export const DISCORD_SYNC_REFRESH_DAYS = 7;
/** Why a Discord link ended; kept in DiscordLinkHistory for cooldowns and staff review. */
export const DiscordUnlinkReasons = ["USER", "STAFF", "ACCOUNT_DELETED"] as const;
export type DiscordUnlinkReason = (typeof DiscordUnlinkReasons)[number];
/**
 * Where a link's Discord token comes from. OAUTH links store their own encrypted token pair
 * from the consent flow; CLERK links reuse the token of the player's Discord sign-in, which
 * Clerk stores and refreshes, so nothing is stored and each use asks Clerk for it.
 */
export const DiscordTokenSources = ["OAUTH", "CLERK"] as const;
export type DiscordTokenSource = (typeof DiscordTokenSources)[number];

// Global competition; the next event opens after the preceding event has ended.
export const TERRITORY_WAR_INTERVAL_HOURS = 5;
export const TERRITORY_WAR_DURATION_MINUTES = 60;
export const TERRITORY_WAR_TARGET_POINTS = 400;
export const TERRITORY_WAR_AI_POINTS = 5;
export const TERRITORY_WAR_PVP_POINTS = 3;
export const TERRITORY_WAR_TEAM_SIZE = 3;
export const TERRITORY_WAR_TOKEN_REWARD = 300_000;
export const TERRITORY_WAR_BOOST_PERCENT = 15;
export const TERRITORY_WAR_BOOST_HOURS = 1;
/** Per-effect and total percentage cap after eligible passive sources stack additively. */
export const MAX_ACTIVITY_REDUCTION_PERCENT = 60;
/** Per-effect and total extra units per successful hunting material, without changing drop chances. */
export const MAX_HUNTING_BONUS_QUANTITY = 20;
/** Per-effect and total extra units per successful gathering material. */
export const MAX_GATHERING_BONUS_QUANTITY = 20;

/**
 * Consent recorded with a Google Ads click ID: the visitor accepted marketing cookies, or
 * never answered the consent dialog outside the regions where Google requires consent.
 */
export const AdClickConsents = ["granted", "unanswered"] as const;
export type AdClickConsent = (typeof AdClickConsents)[number];

/** Google Ads click identifiers: gclid, or gbraid/wbraid where iOS limits tracking. */
export const AdClickIdTypes = ["gclid", "gbraid", "wbraid"] as const;
export type AdClickIdType = (typeof AdClickIdTypes)[number];

/** Google Ads conversions the server reports for a linked ad click. */
export const AdConversionActions = ["register", "tutorialComplete"] as const;
export type AdConversionAction = (typeof AdConversionActions)[number];

/** Profession turn-ins reset at midnight UTC across all occupations. */
export const PROFESSION_TASK_QUANTITY = {
  CRAFTING: [10, 30],
  GATHERING: [50, 100],
  HUNTER: [50, 100],
} as const;
export const PROFESSION_TASK_SILVER = 2;
export const PROFESSION_TASK_PAYOUT_PERCENT = 60;
export const SUPPLY_REQUEST_DAILY_LIMIT = 3;
export const SUPPLY_REQUEST_BUNDLE_SIZE = 100;
export const SUPPLY_REQUEST_EXPERIENCE = 2000;
export const SUPPLY_REQUEST_PAYOUT_PERCENT = 60;

// ============================================
// Village Warehouse, trade routes and caravans
// ============================================
/** Village tokens (clan points in faction settlements) to construct the Warehouse at level 1. */
export const WAREHOUSE_CONSTRUCTION_COST = 500_000;
/** Funds for each Warehouse level above 1. */
export const WAREHOUSE_UPGRADE_COST = 150_000;
/** Production bonus per Warehouse level, in percent. */
export const WAREHOUSE_PRODUCTION_BONUS_PER_LEVEL = 1;
/** Bonus stock added to each deposit per Warehouse level, in percent. */
export const WAREHOUSE_DEPOSIT_BONUS_PER_LEVEL = 2;
/** Items the Kage can select for production at once. */
export const WAREHOUSE_MAX_PRODUCTION_ITEMS = 5;
/** Shared production cycle of every selected item. */
export const WAREHOUSE_PRODUCTION_INTERVAL_HOURS = 6;
/** Units of each selected item produced per cycle before the level bonus. */
export const WAREHOUSE_PRODUCTION_BASE_QUANTITY = 100;
/** Cycles that accumulate while nobody settles production; older cycles are forfeited. */
export const WAREHOUSE_PRODUCTION_MAX_CYCLES = 4;
/** Fewest units a single deposit can contain. */
export const WAREHOUSE_MIN_DEPOSIT = 50;
/** A player cannot deposit the same item again within this period. */
export const WAREHOUSE_DEPOSIT_COOLDOWN_HOURS = 2;
/** Item types players can store in a Warehouse; only stackable copies are accepted. */
export const WAREHOUSE_ITEM_TYPES = [
  "MATERIAL",
  "COOKING",
  "MEAL",
  "CONSUMABLE",
] as const;
/** Daily withdrawal allowance (UTC day), shared by every item and Warehouse. */
export const WAREHOUSE_DAILY_ALLOWANCE = 30;
export const WAREHOUSE_ANBU_DAILY_ALLOWANCE = 40;
export const WAREHOUSE_APPROVED_DAILY_ALLOWANCE = 50;
/** Extra daily allowance after this many continuous days in the village. */
export const WAREHOUSE_LOYALTY_DAYS = 60;
export const WAREHOUSE_LOYALTY_BONUS = 5;
/** Percent of unreserved stock destroyed when a faction raid on the Warehouse succeeds. */
export const WAREHOUSE_RAID_STOCK_LOSS_PERCENT = 25;
/** History rows shown per page. */
export const WAREHOUSE_HISTORY_PAGE_SIZE = 20;
export const WAREHOUSE_LOG_TYPES = [
  "DEPOSIT",
  "WITHDRAW",
  "PRODUCTION",
  "RESERVE",
  "RELEASE",
  "DISPATCH",
  "DELIVERY",
] as const;
export type WarehouseLogType = (typeof WAREHOUSE_LOG_TYPES)[number];

export const TRADE_ROUTE_STATUSES = ["PROPOSED", "ACTIVE", "CLOSED"] as const;
export type TradeRouteStatus = (typeof TRADE_ROUTE_STATUSES)[number];
/** Caravan travel time on a level 1 trade route. */
export const TRADE_ROUTE_BASE_TRAVEL_MINUTES = 120;
/** Travel time removed by each trade route level above 1, in percent. */
export const TRADE_ROUTE_TRAVEL_REDUCTION_PER_LEVEL = 5;
export const TRADE_ROUTE_MAX_LEVEL = 10;
/** Village tokens for each trade route upgrade. */
export const TRADE_ROUTE_UPGRADE_COST = 100_000;
/** Concurrent outgoing caravans each active trade route allows its villages. */
export const CARAVANS_PER_TRADE_ROUTE = 1;
/** Hidden markers placed on the sectors a route passes through. */
export const TRADE_ROUTE_MIN_MARKERS = 1;
export const TRADE_ROUTE_MAX_MARKERS = 4;
/** One marker per this many sectors of a route's path. */
export const TRADE_ROUTE_SECTORS_PER_MARKER = 6;
/** Control a marker has; every won assault removes TRADE_ROUTE_MARKER_ASSAULT_DAMAGE. */
export const TRADE_ROUTE_MARKER_MAX_CONTROL = 100;
export const TRADE_ROUTE_MARKER_ASSAULT_DAMAGE = 25;
/** NPC guards defending a trade route marker against an assault. */
export const TRADE_ROUTE_MARKER_GUARDS = 2;
/** How long a sector search keeps the found markers revealed to the searcher's village. */
export const TRADE_ROUTE_MARKER_DISCOVERY_HOURS = 24;

export const CARAVAN_STATUSES = [
  "PREPARING",
  "TRAVELLING",
  "DELIVERED",
  "CANCELLED",
] as const;
export type CaravanStatus = (typeof CARAVAN_STATUSES)[number];
export const CARAVAN_ROLES = ["GUARD", "ENEMY", "BANDIT"] as const;
export type CaravanRole = (typeof CARAVAN_ROLES)[number];
/** Escort slots of each caravan. */
export const CARAVAN_GUARD_SLOTS = 3;
/** Distinct items and units one caravan can carry. */
export const CARAVAN_MIN_CARGO_UNITS = 100;
export const CARAVAN_MAX_CARGO_ITEMS = 5;
export const CARAVAN_MAX_CARGO_UNITS = 2_000;
/** Escort checkpoints along every journey; each one can roll an NPC bandit ambush. */
export const CARAVAN_CHECKPOINTS = 4;
/** Finished caravans a village's caravan list shows. */
export const CARAVAN_HISTORY_SIZE = 10;
/** Default chance per checkpoint of an NPC bandit ambush; staff tune it in game settings. */
export const CARAVAN_DEFAULT_ENCOUNTER_RATE = 25;
/** Game setting holding the staff-tuned ambush chance, in percent. */
export const CARAVAN_ENCOUNTER_RATE_SETTING = "caravanEncounterRate";
/** Time guards have to answer an NPC ambush before it resolves against the caravan. */
export const CARAVAN_AMBUSH_RESPONSE_MINUTES = 10;
/** Shares of the original cargo, in basis points. */
export const CARAVAN_AMBUSH_LOSS_BP = 500;
export const CARAVAN_ENEMY_ATTACK_LOSS_BP = 1_000;
/** Total cargo a journey can lose to every ambush, attack and robbery together. */
export const CARAVAN_MAX_LOSS_BP = 5_000;
/** Extra travel time of one successful delay and the journey's total cap. */
export const CARAVAN_DELAY_MINUTES = 10;
export const CARAVAN_MAX_DELAY_MINUTES = 30;
/** A successful disruption removes one NPC guard from encounters for this long. */
export const CARAVAN_DISRUPTION_MINUTES = 30;
/** Duration of disrupt and delay operations, during which guards can intervene. */
export const CARAVAN_SABOTAGE_MINUTES = 5;
/** Duration of an enemy shinobi's investigation and sector search. */
export const CARAVAN_ENEMY_SCOUT_MINUTES = 5;
/** How long an investigation or a sighting stays known. */
export const CARAVAN_DISCOVERY_MINUTES = 30;
/** Wait between two tracking refreshes of the same caravan. */
export const CARAVAN_TRACK_COOLDOWN_SECONDS = 120;
/** Covert success chance of enemy shinobi: base plus a bonus per 1000 stealth, capped. */
export const CARAVAN_STEALTH_BASE_CHANCE = 20;
export const CARAVAN_STEALTH_CHANCE_PER_1000 = 2;
export const CARAVAN_STEALTH_MAX_CHANCE = 60;
/** Interception group sizes. Bandits ride in groups; enemy shinobi may strike alone. */
export const CARAVAN_BANDIT_MIN_GROUP = 2;
export const CARAVAN_ENEMY_MIN_GROUP = 1;
export const CARAVAN_MAX_GROUP = 3;
/** Rewards. Guards are paid on delivery for each completed objective. */
export const CARAVAN_GUARD_DELIVERY_RYO = 5_000;
export const CARAVAN_GUARD_OBJECTIVE_RYO = 2_500;
/** Objectives a guard is paid for per journey: every checkpoint and a few defences. */
export const CARAVAN_MAX_GUARD_OBJECTIVES = 7;
export const CARAVAN_ENEMY_VICTORY_RYO = 5_000;
/**
 * An encounter whose battle vanished, or sat untouched this long, is released. Idle turns
 * time out every COMBAT_SECONDS while anyone has the battle open, so only an abandoned
 * battle goes this long without an update.
 */
export const CARAVAN_ENCOUNTER_STALE_MINUTES = 30;
export const CARAVAN_ENCOUNTER_TYPES = [
  "AMBUSH",
  "INTERCEPTION",
  "INTERVENTION",
  "MARKER_ASSAULT",
] as const;
export type CaravanEncounterType = (typeof CARAVAN_ENCOUNTER_TYPES)[number];
export const CARAVAN_ENCOUNTER_STATUSES = [
  "PENDING",
  "STARTING",
  "FIGHTING",
  "RESOLVED",
] as const;
export const CARAVAN_OPERATION_TYPES = [
  "INVESTIGATE",
  "SEARCH",
  "DISRUPT",
  "DELAY",
] as const;
export type CaravanOperationType = (typeof CARAVAN_OPERATION_TYPES)[number];
export const CARAVAN_OPERATION_STATUSES = [
  "ACTIVE",
  "RESOLVED",
  "INTERRUPTED",
] as const;
/** A player's latest operations the caravan controls list. */
export const CARAVAN_OPERATION_HISTORY_SIZE = 5;
export const CARAVAN_DISCOVERY_KINDS = ["ROUTE", "LOCATION"] as const;
export type CaravanDiscoveryKind = (typeof CARAVAN_DISCOVERY_KINDS)[number];

/** Outlaw-only profession held alongside the regular occupation. */
export const BANDIT_RANKS = ["HIGHWAYMAN", "MARAUDER", "BANDIT CHIEF"] as const;
export type BanditRank = (typeof BANDIT_RANKS)[number];
export const BANDIT_REQUIRED_EXP: Record<BanditRank, number> = {
  HIGHWAYMAN: 0,
  MARAUDER: 100_000,
  "BANDIT CHIEF": 600_000,
};
export const BANDIT_RANK_LABELS: Record<BanditRank, string> = {
  HIGHWAYMAN: "Highwayman",
  MARAUDER: "Marauder",
  "BANDIT CHIEF": "Bandit Chief",
};
/** Success chance of every bandit operation, in percent. */
export const BANDIT_SUCCESS_CHANCE: Record<BanditRank, number> = {
  HIGHWAYMAN: 20,
  MARAUDER: 30,
  "BANDIT CHIEF": 40,
};
/** Minutes an investigation or sector search takes. */
export const BANDIT_SCOUT_MINUTES: Record<BanditRank, number> = {
  HIGHWAYMAN: 10,
  MARAUDER: 5,
  "BANDIT CHIEF": 3,
};
/** Share of the original cargo a successful robbery steals, in basis points. */
export const BANDIT_STEAL_BP: Record<BanditRank, number> = {
  HIGHWAYMAN: 500,
  MARAUDER: 1_000,
  "BANDIT CHIEF": 2_000,
};
/** Bandit experience of every successful operation and robbery. */
export const BANDIT_OPERATION_EXP = 500;

/** Per-tag Fortify progression and per-attempt prices. */
export const FORTIFY_MAX_LEVEL = 5;
export const FORTIFY_BASE_COST = 1_000_000;
export const FORTIFY_LEVEL_COST = 200_000;
export const FORTIFY_FAILURE_BONUS = 3;
export const FORTIFY_CHANCES = [100, 70, 40, 20, 12] as const;
export const FORTIFY_CRAFTER_CHANCES = [100, 75, 50, 35, 20] as const;
export const FORTIFY_ITEM_TYPES = ["WEAPON", "ARMOR", "ACCESSORY", "KEYSTONE"] as const;

// Kessen card game economy. Every ryo amount is multiplied by KESSEN_RYO_SCALE, the one
// calibration knob that keeps card prices and payouts in proportion to the ryo players hold
// and to the income of daily quests and errands.
export const KESSEN_RYO_SCALE = 5;

/** Opponent difficulty tiers of Kessen NPC matches. */
export const KessenTiers = ["GENIN", "CHUNIN", "JONIN", "KAGE"] as const;
export type KessenTier = (typeof KessenTiers)[number];

/**
 * Safe map coordinates in percent, leaving room for each pin's portrait above its
 * anchor and its name plate below.
 */
export const KESSEN_CIRCUIT_PIN_BOUNDS = {
  x: { min: 9, max: 91 },
  y: { min: 13, max: 79 },
} as const;

/**
 * The Kessen Circuit's NPC opponents, by key, with the names players see. Their decks,
 * rules and rewards live in `libs/kessen/npcs.ts`; quest objectives name them from here.
 */
export const KESSEN_NPC_NAMES = {
  lemu: "Lemu",
  kazehiko: "Kazehiko",
  hisame: "Hisame",
  junko: "Junko",
  kimiko: "Kimiko",
  "crowned-captain": "The Crowned Captain",
  "kaze-no-seirei": "Kaze no Seirei",
  ravena: "Ravena Bloodsilk",
  "anbu-chief": "Anbu Chief",
  momo: "Momo",
  shishi: "Shishi",
  unmeishi: "Unmeishi",
} as const;
export const KESSEN_NPC_KEYS = Object.keys(KESSEN_NPC_NAMES) as [
  keyof typeof KESSEN_NPC_NAMES,
  ...(keyof typeof KESSEN_NPC_NAMES)[],
];

/** Lifecycle of a Kessen match; only ACTIVE matches accept actions. */
export const KessenMatchStatuses = [
  "ACTIVE",
  "FINISHED",
  "EXPIRED",
  "CONCEDED",
] as const;
export type KessenMatchStatus = (typeof KessenMatchStatuses)[number];

/** Who sits in seat 1 of a Kessen match: a Circuit NPC, or a player in a friendly or ranked duel. */
export const KessenMatchKinds = ["NPC", "FRIENDLY", "RANKED"] as const;
export type KessenMatchKind = (typeof KessenMatchKinds)[number];

/** Copies of one card a single inventory stack holds. */
export const KESSEN_CARD_STACK_SIZE = 99;
/** Saved decks per player. */
export const KESSEN_MAX_DECKS = 5;
export const KESSEN_DECK_NAME_MAX_LENGTH = 40;
/** Copies of one card a deck may hold, and the copies beyond which owned cards count as surplus. */
export const KESSEN_COPY_LIMITS: Record<ItemRarity, number> = {
  COMMON: 3,
  RARE: 2,
  EPIC: 1,
  LEGENDARY: 1,
};
/** Keyword abilities a deck card may print; leaders are exempt. */
export const KESSEN_MAX_KEYWORDS: Record<ItemRarity, number> = {
  COMMON: 1,
  RARE: 1,
  EPIC: 2,
  LEGENDARY: 2,
};

/** Ryo paid for a finished rewarded match, before diminishing returns. */
export const KESSEN_MATCH_WIN_RYO: Record<KessenTier, number> = {
  GENIN: 400 * KESSEN_RYO_SCALE,
  CHUNIN: 800 * KESSEN_RYO_SCALE,
  JONIN: 1_500 * KESSEN_RYO_SCALE,
  KAGE: 2_500 * KESSEN_RYO_SCALE,
};
export const KESSEN_MATCH_LOSS_RYO: Record<KessenTier, number> = {
  GENIN: 100 * KESSEN_RYO_SCALE,
  CHUNIN: 200 * KESSEN_RYO_SCALE,
  JONIN: 375 * KESSEN_RYO_SCALE,
  KAGE: 625 * KESSEN_RYO_SCALE,
};
/** Rewarded matches per server day; later matches are unrewarded practice. */
export const KESSEN_DAILY_REWARDED_MATCHES = 12;
/** Rewarded wins per server day that roll the opponent's drop table. */
export const KESSEN_DAILY_DROP_ROLLS = 5;
/** Wins against one NPC per day that pay full ryo, then half ryo, then none. */
export const KESSEN_NPC_FULL_PAY_WINS = 4;
export const KESSEN_NPC_HALF_PAY_WINS = 6;
/** Eligibility of a match for any reward. */
export const KESSEN_MIN_MATCH_SECONDS = 90;
export const KESSEN_MIN_TOTAL_PLAYS = 8;
export const KESSEN_MIN_LOSER_PLAYS = 4;
/** An NPC match left idle this long expires without a reward; duels end by their clock. */
export const KESSEN_MATCH_IDLE_EXPIRY_HOURS = 24;

/**
 * Live player-versus-player duels. Every decision has a turn clock; a seat whose clock runs
 * out keeps its hand (mulligan) or passes the round (play), and the seat that times out
 * `KESSEN_PVP_MAX_TIMEOUTS` times in one match forfeits it.
 */
export const KESSEN_PVP_TURN_SECONDS = 60;
export const KESSEN_PVP_MULLIGAN_SECONDS = 45;
export const KESSEN_PVP_MAX_TIMEOUTS = 3;
/** The hourly sweep resolves only clocks this long overdue; live clients resolve the rest. */
export const KESSEN_PVP_SWEEP_GRACE_SECONDS = 120;
/** Overdue duels one sweep resolves, and pending settlements it resumes. */
export const KESSEN_PVP_SWEEP_BATCH = 100;
/** The sweep resumes pending settlements of duels that ended within this many hours. */
export const KESSEN_PVP_SETTLEMENT_SWEEP_HOURS = 24;
/** A friendly challenge waits this long for an answer. */
export const KESSEN_CHALLENGE_EXPIRY_SECONDS = 5 * 60;
/** Pending challenges one player may have sent at a time. */
export const KESSEN_CHALLENGE_MAX_PENDING = 3;
/** Challenges one player may send per hour. */
export const KESSEN_CHALLENGE_HOURLY_LIMIT = 15;
/** Elo rating of the ranked Kessen ladder. */
export const KESSEN_RANKED_START_RATING = 1_000;
export const KESSEN_RANKED_RATING_FLOOR = 100;
export const KESSEN_RANKED_K_FACTOR = 24;
/** K-factor of a player's first `KESSEN_RANKED_PROVISIONAL_MATCHES` rated matches. */
export const KESSEN_RANKED_PROVISIONAL_K_FACTOR = 40;
export const KESSEN_RANKED_PROVISIONAL_MATCHES = 10;
/** Rated matches between the same two players per server day; later ones are unrated. */
export const KESSEN_RANKED_PAIR_DAILY_RATED = 3;
/** Ryo for a rewarded ranked win, and the rewarded wins per server day. */
export const KESSEN_RANKED_WIN_RYO = 800 * KESSEN_RYO_SCALE;
export const KESSEN_RANKED_DAILY_REWARDED_WINS = 5;
/** The rewarded ranked win that reaches this count in a week also grants a Paper Bundle. */
export const KESSEN_RANKED_WEEKLY_PACK_WINS = 5;
/** Matchmaking: the rating radius grows by a step every few seconds, then anyone matches. */
export const KESSEN_RANKED_RADIUS_STEP = 50;
export const KESSEN_RANKED_RADIUS_STEP_SECONDS = 10;
export const KESSEN_RANKED_RADIUS_MAX = 400;
export const KESSEN_RANKED_QUEUE_MAX_WAIT_SECONDS = 120;
/** A queued player who stops polling for this long is not matched and is dropped. */
export const KESSEN_RANKED_QUEUE_HEARTBEAT_SECONDS = 30;
/** A queue claim whose match never appeared is released after this long. */
export const KESSEN_RANKED_CLAIM_TIMEOUT_SECONDS = 30;
export const KESSEN_RANKED_LEADERBOARD_SIZE = 50;

/** Pity counters shared by every card pack. */
export const KESSEN_EPIC_PITY_PACKS = 6;
export const KESSEN_LEGENDARY_PITY_PACKS = 80;

/** Card Master stall bundle prices and purchase limits. */
export const KESSEN_PAPER_BUNDLE_PRICE = 4_000 * KESSEN_RYO_SCALE;
export const KESSEN_PAPER_BUNDLE_DAILY_LIMIT = 1;
export const KESSEN_VILLAGE_BUNDLE_PRICE = 6_500 * KESSEN_RYO_SCALE;
export const KESSEN_VILLAGE_BUNDLE_WEEKLY_LIMIT = 1;

/** Item id prefix of every Kessen card pack; packs are sold only at the Card Master stall. */
export const KESSEN_PACK_ID_PREFIX = "kessen-pack-";
/** The untradeable, unsellable pack granted with the starter deck. */
export const KESSEN_FIRST_BUNDLE_ITEM_ID = `${KESSEN_PACK_ID_PREFIX}first`;
/** Ryo paid once per Kessen Academy lesson, on its first completion. */
export const KESSEN_ACADEMY_LESSON_RYO = 250 * KESSEN_RYO_SCALE;
/** The pack granted once, when the last Academy lesson is completed. */
export const KESSEN_ACADEMY_GRADUATION_PACK_ID = `${KESSEN_PACK_ID_PREFIX}lacquer`;

/**
 * Ryo a surplus copy sells for through the normal sell flow, independent of `Item.cost`
 * (the stall price) and of shop discounts. Leaders and Forbidden variants never sell.
 */
export const KESSEN_CARD_SELL_VALUES: Record<ItemRarity, number> = {
  COMMON: 50 * KESSEN_RYO_SCALE,
  RARE: 200 * KESSEN_RYO_SCALE,
  EPIC: 1_000 * KESSEN_RYO_SCALE,
  LEGENDARY: 5_000 * KESSEN_RYO_SCALE,
};
/**
 * Auction floors of tradeable cards, set near the ryo a player spends on packs to pull one;
 * commons, rares and leaders cannot be traded.
 */
export const KESSEN_AUCTION_FLOORS: Partial<Record<ItemRarity, number>> = {
  EPIC: 12_000 * KESSEN_RYO_SCALE,
  LEGENDARY: 80_000 * KESSEN_RYO_SCALE,
};
export const KESSEN_FORBIDDEN_AUCTION_FLOOR = 600_000 * KESSEN_RYO_SCALE;
/** Rarities whose cards may carry `canBeTraded`. */
export const KESSEN_TRADEABLE_RARITIES = [
  "EPIC",
  "LEGENDARY",
] as const satisfies readonly ItemRarity[];

/** Tiers a card pack slot rolls, in basis points of CACHE_PROBABILITY_TOTAL. */
export type KessenPackTier = ItemRarity | "FORBIDDEN";
export const KESSEN_PACK_SLOT_WEIGHTS: Record<KessenPackTier, number> = {
  COMMON: 7_644,
  RARE: 1_940,
  EPIC: 400,
  LEGENDARY: 15,
  FORBIDDEN: 1,
};
/** The fifth (Rare+) slot of Paper and Village Bundles. */
export const KESSEN_PACK_RARE_SLOT_WEIGHTS: Record<KessenPackTier, number> = {
  COMMON: 0,
  RARE: 8_447,
  EPIC: 1_500,
  LEGENDARY: 49,
  FORBIDDEN: 4,
};
/** The fifth slot of the earned-only Lacquer Case. */
export const KESSEN_LACQUER_RARE_SLOT_WEIGHTS: Record<KessenPackTier, number> = {
  COMMON: 0,
  RARE: 0,
  EPIC: 9_700,
  LEGENDARY: 290,
  FORBIDDEN: 10,
};
export const KESSEN_PACK_NORMAL_SLOTS = 4;

/** Anonymous survey response scale and authoring limits. */
export const SURVEY_SCORE_MIN = 1;
export const SURVEY_SCORE_MAX = 5;
export const SURVEY_MAX_REPUTATION_REWARD = 10000;
export const SURVEY_DESCRIPTION_MAX_LENGTH = 10000;
