import { z } from "zod";
import {
  OBJECTIVE_WAR_DEFAULTS,
  WAR_ALLY_OFFER_MIN,
  WORLD_WAR_DEFAULTS,
} from "@/drizzle/constants";

export const createAllianceOfferSchema = (maxTokens: number) =>
  z.object({
    amount: z.coerce.number().int().positive().min(WAR_ALLY_OFFER_MIN).max(maxTokens),
  });

export type AllianceOfferSchemaInput = z.input<
  ReturnType<typeof createAllianceOfferSchema>
>;
export type AllianceOfferSchema = z.infer<ReturnType<typeof createAllianceOfferSchema>>;

/** Frozen recipients and delivery receipts for a completed war. */
export type WarSettlement = {
  villageIds: string[];
  winningVillageIds: string[];
  warIds: string[];
  notificationContent: string;
  /** Winner settlement ID for N-sided World Wars; absent on 2-sided wars. */
  winnerVillageId?: string | null;
  /** Multiplier applied to victory rewards (2 for World War, 1 for standard wars). */
  rewardMultiplier?: number;
  /** Epoch milliseconds captured by the terminal write; absent on older receipts. */
  cleanupCutoff?: number;
  boostsDelivered: boolean;
  structuresDelivered: boolean;
  /** False until a won raid on a Warehouse destroys its share of the stock; absent on older receipts. */
  warehouseDelivered?: boolean;
  notified: boolean;
};

const positiveRule = z.number().int().min(1).max(100000000);
const roleRule = z.number().int().min(0).max(10000);
const cypherPointRule = z.number().int().min(0).max(1000);
const cypherHealPercRule = z.number().int().min(0).max(100);
const sharedObjectiveRuleFields = {
  townhallHp: positiveRule,
  shrineHp: positiveRule.max(30000),
  dailyDecay: roleRule,
  guardianDamage: roleRule,
  objectiveDamage: roleRule,
  campDamage: roleRule,
  campIntervalHours: positiveRule.max(168),
  campDurationHours: positiveRule.max(24),
  cypherHuntDurationHours: positiveRule.max(24),
  cypherHuntTarget: positiveRule.max(10000),
  cypherHuntPointsRegular: cypherPointRule,
  cypherHuntPointsAnbu: cypherPointRule,
  cypherHuntPointsLeader: cypherPointRule,
  cypherHuntHealPercRegular: cypherHealPercRule,
  cypherHuntHealPercAnbu: cypherHealPercRule,
  cypherHuntHealPercLeader: cypherHealPercRule,
  cypherHuntDamage: roleRule,
  cypherHuntHealing: roleRule,
  cypherHuntLobbySeconds: positiveRule.min(5).max(3600),
  cypherHuntMaxPlayers: positiveRule.max(10),
  cypherHuntMaxConcurrentTeams: positiveRule.max(50),
  regularDamage: roleRule,
  regularRecovery: roleRule,
  anbuDamage: roleRule,
  anbuRecovery: roleRule,
  assassinDamage: roleRule,
  assassinRecovery: roleRule,
  elderDamage: roleRule,
  elderRecovery: roleRule,
  coleaderDamage: roleRule,
  coleaderRecovery: roleRule,
  leaderDamage: roleRule,
  leaderRecovery: roleRule,
};

/** Staff-editable World War rules validated in Battle Config and frozen at trigger time. */
export const worldWarRulesSchema = z.object({
  ...sharedObjectiveRuleFields,
  dailyInactivityDecay: roleRule,
  dailyKillQuota: z.number().int().min(0).max(1000),
  rewardMultiplier: z.number().int().min(1).max(10),
  defeatPenaltyLevelCap: z.number().int().min(1).max(10),
  defeatPenaltyDays: z.number().int().min(1).max(30),
  defeatCooldownDays: z.number().int().min(0).max(30),
  winnerCooldownDays: z.number().int().min(0).max(30),
});
export type WorldWarRules = z.infer<typeof worldWarRulesSchema>;

/** Staff-editable rules validated before saving and frozen at declaration approval. */
export const warRulesSchema = z.object({
  enabled: z.boolean(),
  ...sharedObjectiveRuleFields,
  declarationCost: z.number().int().min(0).max(100000000),
  noticeHours: z.number().int().min(0).max(168),
  durationDays: positiveRule.max(30),
  dailyInactivityDecay: roleRule.optional(),
  dailyKillQuota: z.number().int().min(0).max(1000).optional(),
  rewardMultiplier: z.number().int().min(1).max(10).optional(),
  defeatPenaltyLevelCap: z.number().int().min(1).max(10).optional(),
  defeatPenaltyDays: z.number().int().min(1).max(30).optional(),
  defeatCooldownDays: z.number().int().min(0).max(30).optional(),
  winnerCooldownDays: z.number().int().min(0).max(30).optional(),
});
export type WarRules = z.infer<typeof warRulesSchema>;
/** Default-off settings used when staff have not saved an override. */
export const defaultWarRules: WarRules = { ...OBJECTIVE_WAR_DEFAULTS };
/** Default settings for Battle Config World War rules when staff have not saved an override. */
export const defaultWorldWarRules: WorldWarRules = { ...WORLD_WAR_DEFAULTS };
/** Backfill missing keys with defaults for wars approved before newer rules were added. */
export const resolveWarRules = (rules?: Partial<WarRules> | null): WarRules => ({
  ...defaultWarRules,
  ...rules,
});
/** Backfill missing World War keys with defaults for frozen snapshots. */
export const resolveWorldWarRules = (
  rules?: Partial<WarRules & WorldWarRules> | null,
): WorldWarRules => ({
  ...defaultWorldWarRules,
  ...rules,
});
/** Original defending side stays fixed after capture so receipt indices remain stable. */
export type WarObjectiveState = {
  sector: number;
  villageId: string;
  hp: number;
  maxHp: number;
  isReserve: boolean;
  isTemporary?: boolean;
  destroyed: boolean;
};
/** Shared war progress; location masking removes objectives but retains both counters. */
export type ObjectiveWarState = {
  objectives: WarObjectiveState[];
  attackerEspionage: number;
  defenderEspionage: number;
};
/** Authored mission values and ISO completion time captured independently of quest progress. */
export type WarMissionAttempt = {
  id: string;
  warId: string;
  questId: string;
  objectiveId: string;
  sideVillageId: string;
  villageId: string | null;
  sector: number;
  task: "espionage" | "sabotage";
  value: number;
  endsAt: string;
};
