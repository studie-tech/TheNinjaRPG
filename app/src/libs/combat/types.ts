import type { CombatCacheSnapshot, CombatProfileUpdate } from "@/deltas/combat";
import type {
  AttackMethod,
  AttackTarget,
  BattleOutcome,
  BattleType,
  CombatBiome,
  ElementName,
  GeneralType,
  MasteryName,
  MasteryType,
  PoolType,
  StatType,
} from "@/drizzle/constants";
import type {
  AiProfile,
  AnbuSquad,
  Bloodline,
  BloodlineReskin,
  BloodrightOption,
  Bounty,
  BountySignup,
  Clan,
  GameSetting,
  Item,
  ItemSlot,
  ItemVariant,
  Jutsu,
  JutsuReskin,
  Quest,
  SageMode,
  SkillTree,
  SpriteAnimation,
  UserData,
  UserItem,
  UserItemImbuement,
  UserJutsu,
  UserQuest,
  UserRaidBuff,
  UserSkill,
  UserTitle,
  Village,
  VillageAlliance,
  VillageStructure,
  War,
  WarCamp,
} from "@/drizzle/schema";
import type { CaravanBattleState } from "@/libs/caravan";
import type { SpriteUser } from "@/libs/characterSprites/appearance";
import type { BattleItem, BattleJutsu, BattleVillage } from "@/libs/combat/catalog";
import type {
  GenNames,
  HP_DAMAGE_KEYS,
  publicState,
  StatNames,
} from "@/libs/combat/constants";
import type { CreatorTrialState } from "@/libs/combat/creatorTrial";
import type { EncounterWaveState } from "@/libs/combat/encounters";
import type { DungeonBattleState } from "@/libs/dungeon";
import type { Fortification } from "@/libs/fortify";
import type { TerrainHex } from "@/libs/hexgrid";
import type { WarParticipantLike } from "@/libs/objectiveWar";
import type {
  CharacterAnimations,
  SpriteAnimationEvent,
} from "@/libs/spriteAnimations";
import type { TerritoryBattleState } from "@/libs/territoryWar";
import type { RegenerationPeriod } from "@/libs/timedBuffs";
import type { ActivityCompletions } from "@/server/utils/achievementObjectives";
import type { BloodrightAppliedChange } from "@/validators/bloodright";
import type {
  SpriteAction,
  SpriteAppearance,
  SpriteLayer,
} from "@/validators/characterSprites";
import type { EffectType, ZodAllTags } from "@/validators/combat";
import type { BossArrival } from "@/validators/coop";
import type { CoordinateTargeting } from "@/validators/coordinateTargeting";
import type { HuntingBattleState, HuntingReceipt } from "@/validators/hunting";
import type { MethodSize } from "@/validators/methodSize";
import type { CombatLesson, QuestTrackerType } from "@/validators/objectives";
import type { WarObjectiveState } from "@/validators/war";
import type { DmgConfig } from "./constants";

export type BattleWar = War & {
  mercenaryWarIds?: Record<string, string>;
  warMercenaries?: { userId: string; sideVillageId: string }[];
  warAllies: { villageId: string; supportVillageId: string }[];
  participants?: WarParticipantLike[];
  warObjectives?: WarObjectiveState[];
  /** Open hunt at PvP initiation. Settlement rechecks the window in its guarded write. */
  warCypherHunts?: { id: string }[];
  attackerVillage: { name: string; sector?: number } | null;
  defenderVillage: { name: string; sector?: number } | null;
};

/**
 * CombatQueryUserItem - Item type from DB query with relations
 */
export type CombatQueryUserItem = UserItem & {
  item: Item & { variants?: ItemVariant[] };
  imbuements: (UserItemImbuement & { item: Item })[];
  /** Real UserItem row backing a synthetic forced-loadout entry (XP is credited to it). */
  progressionRowId?: string | null;
  /** Effects of this row's imbuements, carried when it is rebuilt from battle state. */
  imbuementEffects?: UserEffect[];
  fortification?: Fortification;
};

/**
 * CombatQueryUserJutsu - Jutsu type from DB query with relations
 * Note: activeReskin is optional because not all queries include it
 */
export type CombatQueryUserJutsu = UserJutsu & {
  jutsu: Jutsu;
  linkedReskin?: Jutsu | null;
  activeReskin?: JutsuReskin | null;
};

/**
 * CombatQueryVillage - Village type from DB query with relations
 */
export type CombatQueryVillage = Village & {
  structures?: VillageStructure[];
  sectors?: { sector: number; shrineLevel?: number; boostLockedUntil?: Date | null }[];
};

/**
 * CombatQueryUserSkill - Skill type from DB query with relations
 */
export type CombatQueryUserSkill = UserSkill & { skill: SkillTree };

/**
 * Partial bounty type matching the combat query columns select
 */
export type CombatQueryBounty = Pick<Bounty, "id" | "status" | "amountRyo">;

/**
 * Partial bounty signup type matching the combat query columns select
 */
export type CombatQueryBountySignup = Pick<BountySignup, "id" | "bountyId">;

/**
 * Partial completed quest type matching the combat query columns select.
 * Note: completed is always defined when queried (not undefined) because the column has a default.
 */
export type CombatQueryCompletedQuest = {
  id: string;
  questId: string;
  completed: number;
  questType?: Quest["questType"];
  previousCompletes?: number;
};

/**
 * CombatQueryUser - The exact shape of user data returned from the combat DB query.
 * This type matches the `client.query.userData.findMany` with combat relations.
 * Some fields are optional as they're not included in all combat queries (e.g., summons).
 */
export type CombatQueryUser = {
  cosmeticSlots?: SpriteUser["cosmeticSlots"];
} & UserData &
  ActivityCompletions & {
    /** An AI-controlled copy retains its owner's loadout gates throughout combat. */
    isVillageDutyCopy?: true;
    /** Retained when an already frozen combatant is processed again. */
    hasBasicAttackReplacement?: boolean;
    attributes?: { attribute: string }[];
    /** Retained when lobby/loadout processing receives an already frozen combatant. */
    spriteAnimations?: CharacterAnimations;
    /** Initiation-only relation; stripped after projecting rendering metadata into battle state. */
    spriteAnimationBindings?: {
      actionKey: string;
      animation: SpriteAnimation | null;
    }[];
    titles?: UserTitle[];
    /** Loaded at initiation and realized into battle effects; never fetched during an action. */
    raidBuffs?: UserRaidBuff[];
    /** Completion receipts loaded only for settlement before entering combat. */
    cookingJobs?: { id: string; experience: number; finishesAt: Date }[];
    bloodline:
      | (Bloodline & {
          bloodrightOptions?: (BloodrightOption & { jutsu: Jutsu | null })[];
        })
      | null;
    activeReskin?: BloodlineReskin | null; // For bloodline reskinning
    sageMode?: SageMode | null; // Sage mode (must be manually activated)
    // Present when processUsersForBattle is re-run from live BattleUserState
    sageModeActivated?: boolean;
    sageModeActivatedRound?: number | null;
    sageModeExpiresRound?: number | null;
    sageModeUsedThisBattle?: boolean;
    village: CombatQueryVillage | null;
    loadout?: { jutsuIds: string[] } | null;
    clan?: Clan | null;
    anbuSquad?: AnbuSquad | null;
    items: CombatQueryUserItem[];
    jutsus: CombatQueryUserJutsu[];
    userSkills: CombatQueryUserSkill[];
    userQuests?: UserQuest[]; // Full UserQuest with quest relation
    completedQuests?: CombatQueryCompletedQuest[];
    aiProfile: AiProfile | null;
    bounties?: CombatQueryBounty[];
    bountySignups?: CombatQueryBountySignup[];
  };

/**
 * ProcessedJutsu - Jutsu with processing fields added
 */
export type ProcessedJutsu = CombatQueryUserJutsu & {
  lastUsedRound: number;
  originalCooldown: number;
};

/**
 * ProcessedItem - Item with processing fields added
 */
export type ProcessedItem = CombatQueryUserItem & {
  lastUsedRound: number;
  originalCooldown: number;
};

/**
 * Combat-specific fields added to users during battle processing.
 * Shared between ProcessingBattleUser and BattleUserState.
 */
export type CombatUserFields = {
  /** Slot visuals captured at initiation for in-memory loadout recomposition. */
  cosmeticSlots?: SpriteUser["cosmeticSlots"];
  /** An AI-controlled village defender uses player loadout and action requirements. */
  isVillageDutyCopy?: true;
  /** A clone keeps the player's AI restrictions even if its caster expires first. */
  isPlayerRuleClone?: true;
  /** Equipped healing-stack references retained across combat action eligibility filtering. */
  preparedHealingStacks?: PreparedHealingStack[];
  /** Replacement ownership captured before battle usage and loadout gates filter jutsu. */
  hasBasicAttackReplacement?: boolean;
  /** Private creation/clothing snapshot captured at initiation and retained across loadout edits. */
  spriteBaseAppearance?: SpriteAppearance;
  /** Private item-instance lookup permits in-memory recomposition after consumption or breakage. */
  spriteEquipment?: Record<string, SpriteLayer>;
  /** Public resolved artwork, replaced with a uniform when identity is masked. */
  spriteAppearance?: SpriteAppearance;
  /** Public presentation cue, distinct from the authoritative action/content identifier. */
  spriteAction?: SpriteAction;
  /** Identity masking captured with the combatant's battle snapshot. */
  isMasked?: boolean;
  /** Rendering-only snapshots remain stable when staff change the AI's live assignments. */
  spriteAnimations?: CharacterAnimations;
  /** Latest delivered action ID/key; clients deduplicate it and queue assigned one-shots. */
  spriteAnimationEvent?: SpriteAnimationEvent;
  /** Public cue: this fighter rose in place of a defeated form. */
  transformation?: BossArrival & { id: string; fromUserId: string };
  /** Public: another form follows this one, so it stands until replaced instead of falling. */
  risesAgain?: boolean;
  /** Damage already deferred by Diffuse; survives the granting effect's expiry. */
  diffuseDamage?: {
    attackerId: string;
    /** Original damage actor; absent for recoil. */
    enmityUserId?: string;
    /** Actual caster, retained separately from controller quest credit. */
    sourceUserId: string;
    /** Full-source mitigation is prorated to this debt, so flat DR applies only once. */
    reduction?: { snapshot: DamageReductionSnapshot; originalDamage: number };
    remainingDamage: number;
    remainingTurns: number;
    lastAppliedRound: number;
    creditDamage: boolean;
    /** Whether deferred repayment can generate Consume shields (defaults to true). */
    creditConsume?: boolean;
    /** Whether deferred repayment can generate Siphon shields (defaults to true). */
    creditSiphon?: boolean;
  }[];
  controllerId: string;
  /** Fixed battle team, assigned at initiation and inherited by summons/clones. */
  direction: "left" | "right";
  isAggressor: boolean;
  highestGenerals: (typeof GenNames)[number][];
  round: number;
  iAmHere: boolean;
  originalLevel: number;
  originalLongitude: number;
  originalLatitude: number;
  actionPoints: number;
  isOriginal: boolean;
  usedGenerals: Record<(typeof GenNames)[number], number>;
  usedMasteries?: Partial<Record<MasteryName, number>>;
  usedStats: Record<(typeof StatNames)[number], number>;
  leftBattle: boolean;
  fledBattle: boolean;
  /** This participant reserved the village/side's PvP mission credit at settlement. */
  villageMissionPvpCredited?: boolean;
  /** Damage reserved on an early raid exit. Zero also removes this fighter from later splits. */
  raidDamageShare?: number;
  moneyStolen: number;
  allyVillage: boolean;
  /** One entry per successful action, including repeated casts; serialized for end-of-battle quest progress. */
  usedActions: {
    id: string;
    type: "jutsu" | "item" | "basic" | "bloodline";
    /** Catalog disciplines captured at cast time so settlement needs no content query. */
    masteryTypes?: MasteryType[];
  }[];
  /** Distinct tag types the user applied this battle (for tag_usage_win tracker). Array not Set — serializes to JSON. */
  usedTagTypes: EffectType[];
  /** Enemy-targeted skill sources applied passively at battle start and on wave arrivals. */
  enemySkillIds?: string[];
  pvpBoostPercent?: number;
  /** Activated skills captured at initiation for use gates, including injected jutsu. */
  activeSkillIds?: string[];
  /** Catalog jutsu blocked by skill requirements for the controller's action prediction. */
  skillLockedJutsuIds?: string[];
  /** Total damage this user dealt to opponents this battle (for damage_dealt tracker). */
  damageDealt: number;
  /** Battle-wide threat score used by authored AI targeting rules. */
  enmity?: number;
  initiative: number;
  basicActions: BattleBasicAction[];
  /**
   * Running global cooldowns by shared tag, as applyActionCooldowns started them, so an
   * action granted later in the battle (an injected jutsu) starts under the same lock.
   */
  sharedCooldownLocks?: Record<string, SharedCooldownLock>;
  hex?: TerrainHex;
  hidden?: boolean;
  keystoneName?: string | null;
  /**
   * Transient: true only while a human player is piloting this summon (set in summon()).
   * isAi deliberately stays true so reward attribution, drop tables, and AI-path action
   * processing keep working — isPiloted is strictly a turn-routing / UI signal, never an
   * accounting/identity reclassification.
   */
  isPiloted?: boolean;
  /**
   * True while this human player has handed their turns to their own AI profile
   * (auto combat). The mirror image of isPiloted: isAi stays false so rewards,
   * result calculation, and DB write-back treat them as a normal player —
   * strictly a turn-routing / UI signal.
   */
  isAutoCombat?: boolean;
  /**
   * True while auto combat was started for this player because they were attacked and never
   * showed up. Their AI then leaves items alone; taking control back clears it.
   */
  isAwayTakeover?: boolean;
  /**
   * The player did something in this battle: acted, changed their loadout or chose who
   * fights. Unlike iAmHere it neither starts the battle early nor locks the lobby.
   */
  isPresent?: boolean;
  /** Restarts of this away player's unused turn, counted within one round. */
  awayTurnRestarts?: { round: number; count: number };
  /** Transient: true only for the hidden clone-source summon template. Set at
   *  load, cleared on spawn/clone. Server-internal — not in publicState. */
  isSummonTemplate?: boolean;
  /** Transient: the aiId of the creature this summon was spawned from. Set at
   *  spawn, because the spawn rebinds controllerId to its summoner and would
   *  otherwise lose all trace of which creature it is. Server-internal. */
  summonSourceId?: string;
  /** Persistent identity of an owned pet; the battlefield userId remains transient. */
  petId?: string;
  /** Frozen species identity for validating companion jutsu, including injected actions. */
  petSpeciesId?: string;
  // Reference IDs to static data in extraState
  relationIds: string[];
  /** Base stat values used for additive percentage modifier calculations (e.g., increaseStat, decreaseStat) */
  baseStatsForModifiers?: {
    offence?: number;
    defence?: number;
    ninjutsuMastery?: number;
    genjutsuMastery?: number;
    taijutsuMastery?: number;
    bukijutsuMastery?: number;
    bloodlineMastery?: number;
    sageMastery?: number;
    strength?: number;
    speed?: number;
    intelligence?: number;
    willpower?: number;
  };
  // Internal tracking for pool adjustment deltas (set/cleared by applyPoolAdjustmentsToBase)
  _prevHealthAdj?: number;
  _prevChakraAdj?: number;
  _prevStaminaAdj?: number;
  // Sage mode (battle-only; mirrored on BattleUserState)
  sageModeActivated?: boolean;
  sageModeActivatedRound?: number | null;
  sageModeExpiresRound?: number | null;
  /** Set when sage mode has been entered this battle; never cleared until battle ends */
  sageModeUsedThisBattle?: boolean;
};

/**
 * ProcessingBattleUser - Intermediate type during battle processing.
 * Has full relation objects for processing, converted to BattleUserState at end.
 */
export type ProcessingBattleUser = Omit<CombatQueryUser, "jutsus" | "items"> &
  Omit<CombatUserFields, "basicActions"> & {
    // Full objects needed during processing (not in final BattleUserState)
    relations?: VillageAlliance[];
    keystoneItem?: Item | null;
    // Processed jutsus/items with full Jutsu/Item objects
    jutsus: ProcessedJutsu[];
    items: ProcessedItem[];
    // Full basic actions during processing (converted to BattleBasicAction[] in final state)
    basicActions: CombatAction[];
  };

/**
 * BattleUserJutsu - Reference type stored in BattleUserState.
 * Contains only dynamic combat state. Static jutsu data is in extraState.jutsus.
 * Use lookup functions to get full jutsu data.
 */
export type BattleUserJutsu = {
  id: string; // userJutsu.id
  jutsuId: string; // Reference to extraState.jutsus[jutsuId]
  level: number;
  equipped: boolean;
  experience: number;
  reskinId?: string | null; // Reference to extraState.jutsuReskins[reskinId]
  linkedReskinId?: string | null; // Cosmetic variant in extraState.jutsus
  lastUsedRound: number;
  originalCooldown: number;
  origin?: "user" | "bloodline" | "injected";
};

/**
 * BattleUserItem - Reference type stored in BattleUserState.
 * Contains only dynamic combat state. Static item data is in extraState.items.
 * Use lookup functions to get full item data.
 */
export type BattleUserItem = {
  id: string; // userItem.id (synthetic for forced loadouts)
  itemId: string; // Reference to extraState.items[itemId]
  /** Real UserItem row for forced-loadout entries; XP grants target this id. */
  progressionRowId?: string | null;
  quantity: number;
  level: number;
  experience: number;
  equipped: ItemSlot;
  durability: number;
  dropChancePerc: number;
  lastUsedRound: number;
  originalCooldown: number;
  /**
   * Effects of this row's own imbuements. Kept per user item because
   * extraState.items is shared by every participant wearing the same template.
   */
  imbuementEffects?: UserEffect[];
  fortification?: Fortification;
  activeVariantId?: string | null; // which variant is active (if any)
  variantBattleDescription?: string | null; // pre-resolved from variant at battle init
  variantImage?: string | null; // pre-resolved from variant at battle init
  variantName?: string | null; // pre-resolved from variant at battle init
};

/** Identity and slot of an equipped healing stack when combat starts. */
export type PreparedHealingStack = Pick<BattleUserItem, "id" | "itemId" | "equipped">;

/**
 * BattleBasicAction - Minimal tracking data for basic actions.
 * Full action definitions are regenerated via getDefaultBasicActions().
 * Only stores per-user dynamic state.
 */
export type BattleBasicAction = {
  id: string; // basicAttack, offensiveStance, defensiveStance, basicHeal, meditate, move, replacementTechnique, cleanse, clear, flee
  lastUsedRound: number;
  cooldown?: number; // Optional GCD override (only set when GCD is applied)
};

/** A global cooldown started in `round`, locking its tag for `rounds` rounds. */
export type SharedCooldownLock = { round: number; rounds: number };

/**
 * BattleUserState - The user state stored in battle.usersState.
 * Contains ONLY references to static data, not full objects.
 * Use lookup functions (getJutsu, getItem, getVillage, etc.) to access full data.
 *
 * Based on UserData plus combat-specific fields.
 * Full relation objects (village, clan, bloodline, etc.) are stored in extraState and referenced by ID.
 */
export type BattleUserState = Omit<UserData, "questData"> &
  ActivityCompletions &
  CombatUserFields & {
    // Reference jutsus/items (static data in extraState)
    jutsus: BattleUserJutsu[];
    items: BattleUserItem[];
    // Additional reference IDs to static data
    aiProfileId?: string | null; // Reference to extraState.aiProfiles[id]
    keystoneItemId?: string | null; // Reference to extraState.keystoneItems[id]
  };

/**
 * Basic actions are the actions that are available to a user by default
 * They are defined in the database, and can be modified by tags
 */
export type BasicActions = {
  basicAttack: CombatAction;
  basicOffensiveStance: CombatAction;
  basicDefensiveStance: CombatAction;
  basicHeal: CombatAction;
  basicMeditate: CombatAction;
  basicMove: CombatAction;
  basicReplacementTechnique: CombatAction;
  basicClear: CombatAction;
  basicCleanse: CombatAction;
  basicFlee: CombatAction;
};

/** Per-user pre-battle armor/accessory/keystone % damage mods (percentage points). */
export type PreBattleGearModifiers = {
  incDamageGivenFromGear: number;
  incDamageTakenFromGear: number;
  drTakenFromGear: number;
  drGivenFromGear: number;
  incDamageGivenFromKeystone: number;
  incDamageTakenFromKeystone: number;
  drTakenFromKeystone: number;
  drGivenFromKeystone: number;
};

/**
 * Extra battle state containing static data and battle settings.
 * Static data is stored once at battle initiation and looked up by ID.
 */
export type ExtraState = {
  /** Server-only timers and payloads keyed by cast tag, then fighter; retained until the last cell disappears. */
  groundEffectTimeTrackers?: Record<string, Record<string, Record<string, number>>>;
  /** Last recorded action key; committed with the battle CAS to detect missing replay rows. */
  replayVersion?: number;
  /** Last recorded frame's clock, committed with replayVersion for timed-effect deltas. */
  replayCapturedAt?: number;
  /** Account progression and starting order, frozen before combat scaling and transformations. */
  balanceParticipants?: Record<
    string,
    { level: number; rank: BattleUserState["rank"]; turnOrder: number }
  >;

  /** Hourly patrol reservation frozen at admission; settlement needs no village read. */
  villageDuty?: {
    villageId: string;
    startedAt: string;
    userId: string;
    actorId?: string;
    slot: number;
  };
  /** UTC silo window captured at admission; settlement performs no eligibility fetch. */
  resourceSiloWindowId?: string;
  hunting?: HuntingBattleState;
  /** Durable scheduled defense and tenure; settlement never needs another fetch. */
  kageMatch?: {
    id: string;
    villageId: string;
    kageId: string;
    tenure: string;
    /** Fixed by both participants' consent at launch; cannot be toggled during the battle. */
    ai: boolean;
  };
  /** Staff-event game identity; combat preloads it so settlement never fetches tournament data. */
  tournamentGameId?: string;
  /** Event AI rules cannot be disabled by participants. */
  tournamentAiOnly?: boolean;
  /** A fight the tutorial teaches by hand: the player's turns have no time limit. */
  tutorialGuided?: boolean;
  combatLesson?: CombatLesson;
  /** Return to the instructor for posted lessons. Replays always return to the Academy. */
  lessonAtPost?: boolean;
  lessonProgress?: { step: number; feedback?: string };
  /** Battle IDs distinguish protected NPCs from copies, summons and opponents. */
  protection?: {
    allyIds: string[];
    waves: number;
    survivalRounds?: number;
    deadlineReached?: boolean;
  };
  /** Preloaded enemy waves shared by authored encounters. */
  encounter?: EncounterWaveState;
  /** The attacked creator's identity for the trial's achievement credit and log. */
  creatorTrial?: CreatorTrialState;
  /** Private run/wave snapshot used by combat actions and atomic party settlement. */
  dungeon?: DungeonBattleState;
  /** Encounter snapshot for strategic settlement without an intermediate combat read. */
  warCamp?: WarCamp;
  /** Fighter who made this War Commander fight private at admission. */
  privateWarCampUserId?: string;
  /**
   * A strategic AI fight in a PvP battle type (War Camp): PvE-only jutsu and items
   * are allowed. Content filtering only; rewards and war scoring ignore it.
   */
  aiEncounter?: true;
  /** Active Cypher Hunt boss snapshot frozen at RAID initiation for persistent HP & race settlement. */
  cypherBoss?: {
    huntId: string;
    warId: string;
    sideVillageId: string;
    isAttacker: boolean;
    isWorldWar?: boolean;
    initialBossHp: number;
    /** The server can close this exact lobby even if publishing the battle ID fails. */
    queueClaim?: { teamId: string; claimId: string };
  };
  /** Private event/competitor snapshot frozen at initiation for write-only strategic settlement. */
  territoryWar?: TerritoryBattleState;
  /** Caravan or trade route marker fight, settled once from this snapshot. */
  caravan?: CaravanBattleState;
  /** Definitions of publicly performed actions, retained after their caster despawns. */
  revealedActions?: { jutsuIds: string[]; itemIds: string[] };
  /** Persisted, unscaled player state for confirmed completion responses; never sent to opponents. */
  profileCacheSnapshots?: Record<string, CombatCacheSnapshot>;
  /** Repeated-opponent eligibility captured before inserting this battle. */
  energyRewardEligible?: boolean;
  /** No Quick PvP match between these players in the hour before initiation. */
  quickPvpMissionEligible?: boolean;
  /** Human shrine PvP XP scales independently of strategic shrine rewards. */
  pvpExperienceScaling?: number;
  energyCapacity?: Record<string, number>;
  energyRegeneration?: Record<string, number>;
  /** Preloaded timed bonuses for fractional Energy settlement and the matching client cache. */
  energyRegenerationPeriods?: Record<string, RegenerationPeriod[]>;
  /** Accompanying pet identities frozen at initiation, including pets that later retreat. */
  petIdsByOwner?: Record<string, string>;
  // Static data - never changes during battle (looked up by ID)
  bloodrightChanges?: Record<string, Record<string, BloodrightAppliedChange[]>>;
  jutsus: Record<string, BattleJutsu>; // jutsuId -> Jutsu (includes user jutsus + injectable jutsus)
  jutsuReskins: Record<string, JutsuReskin>; // reskinId -> Reskin data
  items: Record<string, BattleItem>; // itemId -> Item
  bloodlines: Record<string, Bloodline>; // bloodlineId -> Bloodline
  enemySkills?: Record<string, ZodAllTags[]>; // skillId -> battle-start / wave-arrival enemy skill templates
  sageModes: Record<string, SageMode>; // sageModeId -> SageMode
  villages: Record<string, BattleVillage>; // villageId -> Village
  anbuSquads: Record<string, AnbuSquad>; // anbuId -> AnbuSquad
  keystoneItems: Record<string, Item>; // itemId -> Item
  wars: Record<string, BattleWar>; // warId -> War
  aiProfiles: Record<string, AiProfile>; // aiProfileId or "Default" -> AiProfile
  relations: Record<string, VillageAlliance>; // relationId -> VillageAlliance
  clans: Record<string, Clan>; // clanId -> Clan
  // User-specific static data (keyed by controllerId)
  userQuests: Record<string, UserQuest[]>; // controllerId -> combat-relevant quest definitions
  completedQuests: Record<string, CombatQueryCompletedQuest[]>; // controllerId -> array of completed quest refs
  questData: Record<string, QuestTrackerType[]>; // controllerId -> all trackers, including omitted quests
  bounties: Record<string, CombatQueryBounty[]>; // controllerId -> array of bounties on this user
  bountySignups: Record<string, CombatQueryBountySignup[]>; // controllerId -> array of bounty signups
  // Battle settings
  dmgConfig?: DmgConfig;
  sharedCooldowns?: Record<string, number>;
  /** Per-user pre-battle gear/keystone % mods folded into the damage pipeline at battle start. */
  preBattleGearModifiers?: Record<string, PreBattleGearModifiers>;
  settings?: GameSetting[];
  initialDurability?: Record<string, Record<string, number>>; // userId -> userItemId -> durability
  /** Owning quest/objective; ticketed or versioned runs ignore kills from unrelated battles. */
  questBattleSource?: { questId: string; objectiveId: string };
  // Raid-specific data
  raidQuestId?: string; // The quest ID for raid battles
  raidInitialBossHp?: number; // Initial boss HP at start of raid battle
  raidStartBattleCount?: Record<string, number>; // userId -> battleCount at battle start
  // Exclusive raids for SHRINE_WAR battles (pre-loaded at initiation)
  sectorExclusiveRaids?: Quest[];
  // Ranked PvP: top Legend LP values for Sannin determination (loaded at initiation)
  topPlayersLP?: number[];
};

/** Cypher boss identity supplied before the initiating battle reads its starting HP. */
export type CypherBossInput = Omit<
  NonNullable<ExtraState["cypherBoss"]>,
  "initialBossHp" | "queueClaim"
>;

// Create type for battle, which contains information on user current state
export type CompleteBattle = {
  usersState: BattleUserState[];
  usersEffects: UserEffect[];
  groundEffects: GroundEffect[];
  id: string;
  activeUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  roundStartAt: Date;
  background: CombatBiome;
  width: number;
  height: number;
  battleType: BattleType;
  version: number;
  round: number;
  rewardScaling: number;
  forceKeepPools: boolean;
  extraState: ExtraState;
};

/**
 * User state returned is masked to hide confidential information about other players
 */
export type ReturnedUserState = Pick<BattleUserState, (typeof publicState)[number]> &
  Partial<BattleUserState>;

/**
 * A returned battle used on frontend where private information is hidden
 */
export type ReturnedExtraState = Omit<
  ExtraState,
  | "villages"
  | "clans"
  | "dungeon"
  | "encounter"
  | "creatorTrial"
  | "villageDuty"
  | "groundEffectTimeTrackers"
> & {
  encounter?: Pick<EncounterWaveState, "wave">;
  /** Public progress only; authored future enemies and their loadouts stay server-side. */
  dungeon?: Pick<DungeonBattleState, "runId" | "expiresAt">;
  villages: Record<string, Pick<CombatQueryVillage, "id" | "hexColor">>;
  clans: Record<string, Pick<Clan, "id" | "image">>;
  textureAssets?: string[];
  sfxAssets?: string[];
};

export type ReturnedBattle = Omit<CompleteBattle, "usersState" | "extraState"> & {
  usersState: ReturnedUserState[];
  extraState: ReturnedExtraState;
  /** Actions a response resolved, in order; only the action's own response carries them. */
  playback?: import("@/libs/combat/playback").CombatPlaybackStep[];
};

/** Minimal battle context for per-round effect logic (e.g. castThisRound). */
export type BattleRoundContext = Pick<ReturnedBattle, "round">;

export type DroppedItem = {
  /** Only public items include art. Drops without it display a neutral parcel. */
  art?: Pick<Item, "image" | "rarity">;
  itemId: string;
  name: string;
  userItemId: string;
  fromUserId: string;
};

/**
 * Result type for users when battle is ended
 */
export type CombatResult = {
  /** Post-combat marker confirming the player update succeeded. */
  preparedHealingSettlement?: Date;
  hunting?: HuntingReceipt;
  pvpExperience?: number;
  weeklyPvpKills?: number;
  profileUpdate?: CombatProfileUpdate;
  /** Shared kills reserved by the successful battle version claim. */
  villageMissionPvpKills?: number;
  energyReward?: number;
  masteryGains?: Partial<Record<MasteryName, number>>;
  outcome: BattleOutcome;
  didWin: number;
  eloDiff: number;
  lpDiff: number;
  experience: number;
  earnedExperience: number;
  pvpStreak: number;
  curHealth: number;
  curStamina: number;
  curChakra: number;
  strength: number;
  intelligence: number;
  willpower: number;
  speed: number;
  money: number;
  seichiSilver: number;
  offence: number;
  defence: number;
  villagePrestige: number;
  friendsLeft: number;
  targetsLeft: number;
  villageTokens: number;
  anbuPoints: number;
  warHealthChange: number;
  shrineChangeHp: number;
  warHealthInfo: Record<string, number>;
  shrineInfo: Record<number, number>;
  villageWarShrineInfo: Record<string, { attacker: number; defender: number }>;
  villageWarShrineDisplay: Record<string, number>;
  clanPoints: number;
  notifications: string[];
  bountiesClaimed: { bountyId: string; hunterId: string; amountRyo: number }[];
  droppedItems: DroppedItem[];
};

export type CombatAction = {
  id: string;
  /** Tooltip for a borrowed move without a catalog entry. */
  description?: string;
  /** Owned copy selected for item effects, consumption and durability. */
  userItemId?: string;
  name: string;
  image: string;
  battleDescription: string;
  type: "basic" | "jutsu" | "item";
  target: AttackTarget;
  method: AttackMethod;
  range: number;
  coordinateTargeting?: CoordinateTargeting | null;
  methodSize?: MethodSize | null;
  healthCost: number;
  chakraCost: number;
  staminaCost: number;
  actionCostPerc: number;
  updatedAt: number;
  cooldown: number;
  originalCooldown: number;
  effects: ZodAllTags[];
  /** Authored effect types retained on selected actions before elemental damage resolves. */
  sharedCooldownTags?: ZodAllTags["type"][];
  lastUsedRound?: number;
  data?: BattleJutsu | BattleItem;
  level?: number;
  quantity?: number;
  hidden?: boolean;
  fortification?: Fortification;
  durability?: number;
  maxDurability?: number;
};

export interface BattleState {
  battle?: ReturnedBattle | null | undefined;
  result: CombatResult | null | undefined;
  isPending: boolean;
}

export type EnmityDamageKey = (typeof HP_DAMAGE_KEYS)[number];

/**
 * Ordered reductions for one damage source: gear/keystone are percentage points,
 * stage1/combat/bloodline are remaining-damage multipliers, and static is HP.
 */
export type DamageReductionStages = {
  gear: number;
  stage1: number;
  combat: number;
  static: number;
  keystone: number;
  bloodline: number;
};

/**
 * Frozen offensive stages and outgoing reductions; incoming defenses remain live.
 * baseDamage is HP after stage1/gear/combat boosts, before system or player reductions.
 * staticIncrease is HP; keystoneIncrease and bloodlineIncrease are later-stage multipliers.
 */
export type DamageReductionSnapshot = {
  baseDamage: number;
  staticIncrease: number;
  keystoneIncrease: number;
  bloodlineIncrease: number;
  elements: ElementName[];
  allowBloodlineDamageDecrease: boolean;
  attacker: DamageReductionStages;
};

/**
 * Battle Consequence, i.e. the permanent things that happen to a user as a result of an action
 */
export type Consequence = {
  userId: string;
  targetId: string;
  heal_hp?: number;
  heal_sp?: number;
  heal_cp?: number;
  damage?: number;
  residual?: number;
  /** HP already removed by an instant kill, pending Curse accounting after passive resolution. */
  instantKillDamage?: number;
  /** Base damage value used for additive percentage modifier calculations (e.g., increaseDamageGiven) */
  baseDamageForModifiers?: number;
  /**
   * originalDamage is full-source HP after normal DR, before Parry/Diffuse;
   * repayment uses it to prorate full-source mitigation to the deferred portion.
   */
  damageReduction?: { snapshot: DamageReductionSnapshot; originalDamage: number };
  wound?: number;
  reflect?: number;
  /** Combined eligible Parry percentage, resolved once per direct hit. */
  parryPercentage?: number;
  recoil?: number;
  afterburn?: number;
  /** Post-mitigation source hit before Diffuse, retained for Reflect's cap. */
  preDiffuseDamage?: number;
  /** Immediate damage eligible for defenses after a Diffuse split, before shields. */
  diffuseImmediateDamage?: number;
  diffuseSourceEffectId?: string;
  /** Returned damage normalized onto its recipient after Diffuse; excluded from quest credit. */
  damageSource?: "reflect" | "recoil" | "parry";
  /** Post-defense contributions retained independently of target-level damage aggregation. */
  enmitySources?: Pick<Consequence, "userId" | EnmityDamageKey>[];
  lifesteal_hp?: number;
  vampRatio?: number;
  vampHeal?: number;
  absorb_hp?: number;
  absorb_sp?: number;
  absorb_cp?: number;
  drain_hp?: number;
  drain_cp?: number;
  drain_sp?: number;
  poison?: number;
  preShieldDamage?: number;
  types?: (GeneralType | StatType | ElementName | PoolType | ZodAllTags["type"])[];
};

/** Outgoing Consume and incoming Siphon share conversion and per-action shield HP caps. */
export type ShieldConversionsByUser = Map<
  string,
  {
    ratio: number;
    shields: {
      type: "consume" | "siphon";
      ratio: number;
      hp: number;
      rounds: number;
    }[];
  }
>;

/**
 * Realized tag, i.e. these are the tags that are actually inserted in battle, with
 * reference information added to the tag (i.e. how powerful was the effect)
 */
export type BattleEffect = ZodAllTags & {
  /** Species passives share skill rules but have a distinct source in the fighter panel. */
  isPetSpeciesEffect?: boolean;
  /** Shared cast tag key into extraState.groundEffectTimeTrackers; projects once per fighter. */
  footprintEffectId?: string;
  /** Client replay phase: only the travelling sprite is visible before impact. */
  projectileOnly?: boolean;
  /** Transient visuals retain their originating cast and audio phase. */
  soundOrigin?: {
    actionId: string;
    createdRound: number;
    phase: "appear" | "disappear";
    privateSource?: boolean;
  };
  id: string;
  creatorId: string;
  level: number;
  isNew: boolean;
  castThisRound: boolean;
  createdRound: number;
  villageId?: string | null;
  fromType?:
    | "jutsu"
    | "armor"
    | "accessory"
    | "keystone"
    | "item"
    | "basic"
    | "bloodline"
    | "village"
    | "skill"
    | "ranked"
    | "sageMode"
    | "sageModeAfter"
    | "elementalMastery"
    | "quest";
  targetType?: "user" | "barrier";
  power?: number;
  highestGenerals?: (typeof GenNames)[number][];
  longitude: number;
  latitude: number;
  barrierAbsorb: number;
  actionId: string;
  /**
   * Summon effects only: the in-battle userId of the creature this effect
   * spawned, recorded at spawn so teardown removes exactly that summon. Runtime
   * state, not part of SummonTag — aiId stays pointed at the clone-source
   * template so a re-cast can still find it.
   */
  summonedUserId?: string;
  /**
   * Set on effects realized during a puppeted cast: names the puppeteer whose team
   * defines ally/enemy friendlyFire checks for that cast, without mutating actor.direction.
   */
  puppeteerId?: string;
  /**
   * Allegiance side frozen at cast time when puppeted so subsequent friendlyFire checks
   * keep the puppeteer's team even after the puppeteer despawns from usersState.
   */
  puppeteerDirection?: "left" | "right";
};

export type GroundEffect = BattleEffect;

export type UserEffect = BattleEffect & {
  /** Accumulation belongs to this Curse instance and is consumed on natural expiry. */
  curseState?: {
    storedHealing: number;
    activatedRound: number;
    settled?: boolean;
  };
  /** Per-round puppet AP budget and completion flag for an active `puppet` effect. */
  puppetState?: {
    round: number;
    remainingAp: number;
    finished: boolean;
  };
  /** Absolute expiry in milliseconds; independent of the battle's round counter. */
  timedBuffExpiresAt?: number;
  /** Retain timed-buff provenance in replay frames whose lifetime is already frozen. */
  isTimedBuff?: boolean;
  targetId: string;
  fromEffectId?: string;
  fromGround?: boolean;
  elements?: ElementName[];
};

export type ActionEffect = {
  txt: string;
  color: "red" | "green" | "blue" | "yellow" | "purple" | "orange" | "pink" | "gray";
  types?: (GeneralType | StatType | ElementName | PoolType | ZodAllTags["type"])[];
  /** Health this line reports, negative for damage; only visible whole points enter the public recording. */
  hp?: LoggedHealth;
};

/** One health line of the battle log, as the field's floating numbers show it. */
export type LoggedHealth = { userId: string; amount: number };
