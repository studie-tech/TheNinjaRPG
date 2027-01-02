import {
  type BattleType,
  FARM_CROPS_PER_EXTRACTOR,
  FARM_GOLD_FED_TIME_REDUCTION_PERCENT,
  FARM_GROWTH_STAGES,
  FARM_LEVEL_EXTRACTOR_CAP,
  FARM_MAX_PLOTS,
  FARM_PLOT_PURCHASE_LEVEL_INTERVAL,
  FARM_PLOT_PURCHASE_MIN_LEVEL,
  FARM_PVP_LOSS_TIME_REDUCTION_SECONDS,
  FARM_PVP_WIN_TIME_REDUCTION_SECONDS,
  FARM_SEED_EXTRACTION_SECONDS_PER_CROP,
  FARM_STARTING_PLOTS,
  FARM_WATER_TIME_REDUCTION_SECONDS,
  FARMING_MAX_LEVEL,
  type LetterRank,
  type QuestType,
  WORLD_CYCLE_SECONDS,
} from "@/drizzle/constants";
import type { FarmPlot, Item, UserData } from "@/drizzle/schema";
import { getWorldDayCycleIndex } from "@/libs/dayNight";
import type { NavBarDropdownLink } from "@/libs/menus";
import { calcLevelRequirements } from "@/libs/profile";
import { calculatePercent } from "@/utils/math";
import { getUserFederalStatus, hasGoldPerks } from "@/utils/paypal";
import { reduceActivitySeconds } from "@/utils/time";
import type { FarmPlotState } from "@/validators/farming";

export {
  getWorldCycleBrightness as getFarmCycleBrightness,
  getWorldCycleState as getFarmCycleState,
  getWorldDayCycleIndex as getFarmDayCycleIndex,
} from "@/libs/dayNight";

const FARMING_LEVEL_XP_THRESHOLDS = Array.from(
  { length: FARMING_MAX_LEVEL - 1 },
  (_, index) => calcLevelRequirements(index + 1),
);

export const getFarmingLevel = (experience: number) => {
  const normalizedExperience = Number.isFinite(experience)
    ? Math.max(0, experience)
    : 0;
  const nextLevelIndex = FARMING_LEVEL_XP_THRESHOLDS.findIndex(
    (requiredExperience) => normalizedExperience < requiredExperience,
  );
  return nextLevelIndex === -1 ? FARMING_MAX_LEVEL : nextLevelIndex + 1;
};

export const getFarmingLevelProgress = (experience: number) => {
  const level = getFarmingLevel(experience);
  if (level >= FARMING_MAX_LEVEL) {
    return {
      level,
      progress: 100,
      expForCurrentLevel: calcLevelRequirements(FARMING_MAX_LEVEL - 1),
      expForNextLevel: null,
      experienceIntoLevel: 0,
      experienceNeededForLevel: null,
    };
  }
  const expForCurrentLevel = level === 1 ? 0 : calcLevelRequirements(level - 1);
  const expForNextLevel = calcLevelRequirements(level);
  const experienceNeededForLevel = expForNextLevel - expForCurrentLevel;
  const experienceIntoLevel = Math.max(
    0,
    Math.min(experienceNeededForLevel, experience - expForCurrentLevel),
  );
  return {
    level,
    progress: calculatePercent(experienceIntoLevel, experienceNeededForLevel),
    expForCurrentLevel,
    expForNextLevel,
    experienceIntoLevel,
    experienceNeededForLevel,
  };
};

const getCapForLevel = (
  tiers: { level: number; max: number }[],
  farmingLevel: number,
) => {
  let cap = 0;
  for (const tier of tiers) {
    if (farmingLevel >= tier.level) {
      cap = tier.max;
    }
  }
  return cap;
};

export const getMaxPurchasablePlots = (farmingLevel: number) => {
  if (farmingLevel < FARM_PLOT_PURCHASE_MIN_LEVEL) return 0;
  const unlockedPlots =
    Math.floor(
      (farmingLevel - FARM_PLOT_PURCHASE_MIN_LEVEL) / FARM_PLOT_PURCHASE_LEVEL_INTERVAL,
    ) + 1;
  return Math.min(FARM_MAX_PLOTS - FARM_STARTING_PLOTS, unlockedPlots);
};

export const getMaxExtractors = (farmingLevel: number) =>
  getCapForLevel(FARM_LEVEL_EXTRACTOR_CAP, farmingLevel);

export const getExtractorCropCapacity = (extractorsOwned: number) =>
  Math.max(0, Math.floor(extractorsOwned)) * FARM_CROPS_PER_EXTRACTOR;

export const getSeedExtractionDurationSeconds = (cropQuantity: number) =>
  Math.max(0, Math.floor(cropQuantity)) * FARM_SEED_EXTRACTION_SECONDS_PER_CROP;

export const getTotalFarmPlots = (farmPlotsPurchased: number) =>
  Math.min(FARM_STARTING_PLOTS + farmPlotsPurchased, FARM_MAX_PLOTS);

/** Round Federal-adjusted seconds before applying the passive percentage captured at planting. */
export const getFarmGrowTimeSeconds = (
  baseGrowTimeSeconds: number,
  user: Pick<UserData, "staffAccount" | "federalStatus">,
  farmingReductionPercent = 0,
) => {
  const multiplier = hasGoldPerks(getUserFederalStatus(user))
    ? 1 - FARM_GOLD_FED_TIME_REDUCTION_PERCENT / 100
    : 1;
  return reduceActivitySeconds(
    Math.max(1, Math.ceil(baseGrowTimeSeconds * multiplier)),
    farmingReductionPercent,
  );
};

export const qualifiesForFarmActivityReward = (
  questType: QuestType,
  questRank?: LetterRank | null,
) => {
  if (["errand", "medical", "pvp", "war"].includes(questType)) return true;
  if (!["mission", "crime"].includes(questType)) return false;
  return (["D", "C", "B", "A", "S"] as const).some((rank) => rank === questRank);
};

export const getPvpFarmActivityReductionSeconds = (
  battleType: BattleType,
  outcome: "Won" | "Lost" | "Draw" | "Fled",
  hasHumanOpponent: boolean,
) => {
  if (
    !hasHumanOpponent ||
    !["COMBAT", "QUICK_PVP", "RANKED_PVP"].includes(battleType)
  ) {
    return 0;
  }
  if (outcome === "Won") return FARM_PVP_WIN_TIME_REDUCTION_SECONDS;
  if (["Lost", "Draw"].includes(outcome)) {
    return FARM_PVP_LOSS_TIME_REDUCTION_SECONDS;
  }
  return 0;
};

export const getNextWateringAt = (
  lastWateredAt: Date | null | undefined,
  now = new Date(),
) => {
  if (!lastWateredAt) return null;
  if (canWaterPlot(lastWateredAt, now)) return null;
  return new Date(
    (getWorldDayCycleIndex(lastWateredAt) + 1) * WORLD_CYCLE_SECONDS * 1000,
  );
};

export const canWaterPlot = (
  lastWateredAt: Date | null | undefined,
  now = new Date(),
) => {
  if (!lastWateredAt) return true;
  return getWorldDayCycleIndex(now) > getWorldDayCycleIndex(lastWateredAt);
};

export const isPlotReady = (finishAt: Date | null | undefined, now = new Date()) =>
  !!finishAt && finishAt.getTime() <= now.getTime();

export const getPlotGrowthProgress = (
  plantedAt: Date | null | undefined,
  finishAt: Date | null | undefined,
  now = new Date(),
) => {
  if (!plantedAt || !finishAt) return 0;
  const total = finishAt.getTime() - plantedAt.getTime();
  if (total <= 0) return 100;
  const elapsed = now.getTime() - plantedAt.getTime();
  return calculatePercent(elapsed, total);
};

export const getPlotGrowthStage = (
  plantedAt: Date | null | undefined,
  finishAt: Date | null | undefined,
  now = new Date(),
) => {
  if (!plantedAt || !finishAt) return 0;
  if (isPlotReady(finishAt, now)) return FARM_GROWTH_STAGES;
  const progress = getPlotGrowthProgress(plantedAt, finishAt, now);
  const stage = Math.ceil((progress / 100) * FARM_GROWTH_STAGES);
  return Math.max(1, Math.min(FARM_GROWTH_STAGES, stage));
};

export type FarmPlotStatus = "empty" | "growing" | "ready";

export const getFarmPlotStatus = (
  plot: Pick<FarmPlotState, "seedItemId" | "finishAt">,
  now = new Date(),
): FarmPlotStatus => {
  if (!plot.seedItemId) return "empty";
  return isPlotReady(plot.finishAt, now) ? "ready" : "growing";
};

/** Count confirmed and elapsed plot states for farm controls and navigation notices. */
export const summarizeFarmPlots = (plots: FarmPlotState[], now = new Date()) => {
  const summary = { ready: 0, growing: 0, empty: 0, waterable: 0, fertilizable: 0 };
  for (const plot of plots) {
    // A confirmed crop stays ready when client clock calibration lags its completion.
    const status =
      plot.seedItemId && plot.isReady ? "ready" : getFarmPlotStatus(plot, now);
    summary[status] += 1;
    if (status === "growing") {
      if (canWaterPlot(plot.lastWateredAt, now)) summary.waterable += 1;
      if (!plot.fertilizerApplied) summary.fertilizable += 1;
    }
  }
  return summary;
};

/** Navigation notices for crops ready to harvest and plants waiting for water. */
export const getFarmNotifications = (
  ready: number,
  waterable: number,
): NavBarDropdownLink[] => [
  ...(ready > 0
    ? [
        {
          href: "/farm",
          name:
            ready === 1
              ? "1 farm crop is ready to harvest"
              : `${ready} farm crops are ready to harvest`,
          color: "green" as const,
          farmPlots: { state: "ripe" as const, count: ready },
        },
      ]
    : []),
  ...(waterable > 0
    ? [
        {
          href: "/farm",
          name:
            waterable === 1
              ? "1 farm plant is ready to water"
              : `${waterable} farm plants are ready to water`,
          color: "blue" as const,
          farmPlots: { state: "thirsty" as const, count: waterable },
        },
      ]
    : []),
];

/** What waits on the farm: crops to harvest and plants to water. */
export type FarmTasks = { ripe: number; thirsty: number };

/** Read the farm's tasks back from the profile's notices. */
export const getFarmTasks = (notifications: NavBarDropdownLink[] = []): FarmTasks => {
  const count = (state: keyof FarmTasks) =>
    notifications.find(({ farmPlots }) => farmPlots?.state === state)?.farmPlots
      ?.count ?? 0;
  return { ripe: count("ripe"), thirsty: count("thirsty") };
};

/** Earliest harvest and pre-harvest watering times across growing plots; null when none. */
export const getNextFarmEvents = (plots: FarmPlotState[], now = new Date()) => {
  let nextHarvestAt: Date | null = null;
  let nextWateringAt: Date | null = null;
  for (const plot of plots) {
    if (getFarmPlotStatus(plot, now) !== "growing") continue;
    if (plot.finishAt && (!nextHarvestAt || plot.finishAt < nextHarvestAt)) {
      nextHarvestAt = plot.finishAt;
    }
    const wateringAt = getNextWateringAt(plot.lastWateredAt, now);
    if (
      wateringAt &&
      plot.finishAt &&
      wateringAt < plot.finishAt &&
      (!nextWateringAt || wateringAt < nextWateringAt)
    ) {
      nextWateringAt = wateringAt;
    }
  }
  return { nextHarvestAt, nextWateringAt };
};

type FarmBulkToolAvailabilityInput = {
  selectedSeedId: string;
  selectedFertilizerId: string;
  emptyCount: number;
  waterableCount: number;
  fertilizableCount: number;
  readyCount: number;
  pending: boolean;
};

export const getFarmBulkToolAvailability = ({
  selectedSeedId,
  selectedFertilizerId,
  emptyCount,
  waterableCount,
  fertilizableCount,
  readyCount,
  pending,
}: FarmBulkToolAvailabilityInput) => ({
  canPlantAll: !pending && !!selectedSeedId && emptyCount > 0,
  canWaterAll: !pending && waterableCount > 0,
  canFertilizeAll: !pending && !!selectedFertilizerId && fertilizableCount > 0,
  canHarvestAll: !pending && readyCount > 0,
});

export type FarmPrimaryAction = "plant" | "water" | "fertilize" | "harvest";

export const getFarmPrimaryAction = (
  plot: FarmPlotState,
  hasFertilizer: boolean,
  now = new Date(),
): FarmPrimaryAction => {
  const status = getFarmPlotStatus(plot, now);
  if (status === "empty") return "plant";
  if (status === "ready") return "harvest";
  if (canWaterPlot(plot.lastWateredAt, now)) return "water";
  if (!plot.fertilizerApplied && hasFertilizer) return "fertilize";
  return "water";
};

/** A cleared quantity stepper reports NaN, which is not a valid quantity. */
export const isValidFarmQuantity = (quantity: number) =>
  Number.isInteger(quantity) && quantity >= 1;

export const getFarmQuantityPrice = (unitPrice: number, quantity: number) => {
  if (!isValidFarmQuantity(quantity)) return 0;
  return unitPrice * quantity;
};

/** True when the farm market sells this item as a seed, priced in farm coins. */
export const isFarmMarketSeed = (
  seed: Pick<Item, "isFarmSeed" | "inShop" | "hidden" | "farmSellValue">,
) => seed.isFarmSeed && !seed.inShop && !seed.hidden && seed.farmSellValue > 0;

/**
 * Farm coins only come from selling crops, and crops only from planting seeds, so a player
 * who throws away their seeds without the coins to buy one back can never farm again. A
 * market seed may only be dropped while the player could afford to replace one of it.
 */
export const canDropFarmSeed = (
  seed: Pick<Item, "isFarmSeed" | "inShop" | "hidden" | "farmSellValue">,
  farmCurrency: number,
) => !isFarmMarketSeed(seed) || farmCurrency >= seed.farmSellValue;

export const patchFarmPlot = (plots: FarmPlotState[], updatedPlot: FarmPlotState) =>
  plots.map((plot) => (plot.id === updatedPlot.id ? updatedPlot : plot));

export const applyFertilizerReduction = (
  finishAt: Date,
  reductionSeconds: number,
  now = new Date(),
) => new Date(Math.max(now.getTime(), finishAt.getTime() - reductionSeconds * 1000));

/** Shorten the remaining grow time by the configured watering reduction without moving it before now. */
export const applyWaterReduction = (finishAt: Date, now = new Date()) =>
  applyFertilizerReduction(finishAt, FARM_WATER_TIME_REDUCTION_SECONDS, now);

export type FarmPlotWithSeed = FarmPlot & {
  seedItem?: Item | null;
  yieldItem?: Item | null;
};

/** The plot fields that change with the clock alone, between two server responses. */
export const getLivePlotTiming = (
  plot: Pick<FarmPlot, "seedItemId" | "plantedAt" | "finishAt" | "lastWateredAt">,
  now = new Date(),
) => {
  const { plantedAt, finishAt, lastWateredAt } = plot;
  const isActive = !!plot.seedItemId && !!plantedAt && !!finishAt;
  const isReady = isActive && isPlotReady(finishAt, now);
  const canWater = isActive && !isReady && canWaterPlot(lastWateredAt, now);
  return {
    isReady,
    canWater,
    nextWateringAt: canWater ? null : getNextWateringAt(lastWateredAt, now),
    growthProgress: isActive ? getPlotGrowthProgress(plantedAt, finishAt, now) : 0,
    growthStage: isActive ? getPlotGrowthStage(plantedAt, finishAt, now) : 0,
  };
};

export const mapPlotToState = (
  plot: FarmPlotWithSeed,
  now = new Date(),
): FarmPlotState => {
  const finishAt = plot.finishAt ?? null;
  const plantedAt = plot.plantedAt ?? null;
  return {
    id: plot.id,
    slotIndex: plot.slotIndex,
    seedItemId: plot.seedItemId ?? null,
    seedName: plot.seedItem?.name ?? null,
    cropName: plot.yieldItem?.name ?? plot.seedItem?.name ?? null,
    cropImage: plot.yieldItem?.image ?? plot.seedItem?.image ?? null,
    plantedAt,
    finishAt,
    lastWateredAt: plot.lastWateredAt ?? null,
    fertilizerApplied: plot.fertilizerApplied,
    ...getLivePlotTiming(plot, now),
    // The saved timeline includes planting bonuses and later water/fertilizer reductions.
    // Those reductions may finish at a fractional second; the response requires whole seconds.
    growTimeSeconds:
      plantedAt && finishAt
        ? Math.ceil((finishAt.getTime() - plantedAt.getTime()) / 1000)
        : (plot.seedItem?.farmGrowTimeSeconds ?? 0),
    yieldQuantity: 1,
    plantExperience: plot.seedItem ? getFarmPlantExperience(plot.seedItem) : 0,
    harvestExperience: plot.yieldItem ? getFarmHarvestExperience(plot.yieldItem) : 0,
  };
};

/** Read non-negative planting XP from seed data, including values supplied by item forms. */
export const getFarmPlantExperience = (seedItem: Pick<Item, "farmPlantExperience">) =>
  positiveExperience(seedItem.farmPlantExperience);

/** Read non-negative harvesting XP from yield data, including values supplied by item forms. */
export const getFarmHarvestExperience = (
  yieldItem: Pick<Item, "farmHarvestExperience">,
) => positiveExperience(yieldItem.farmHarvestExperience);

/** Read non-negative application XP from fertilizer data, including values supplied by item forms. */
export const getFertilizerExperience = (
  fertilizerItem: Pick<Item, "farmFertilizerExperience">,
) => positiveExperience(fertilizerItem.farmFertilizerExperience);

/** Item forms pass unvalidated values, so anything but a positive number counts as none. */
const positiveExperience = (value: unknown) => Math.max(0, Number(value) || 0);

/** Columns of a plot with nothing planted on it. */
export const EMPTY_PLOT = {
  seedItemId: null,
  plantedAt: null,
  finishAt: null,
  lastWateredAt: null,
  fertilizerApplied: false,
} as const;

/** A fertilizer the player owns but keeps in home storage, summed over its stacks. */
export type StoredFarmFertilizer = { itemId: string; name: string; quantity: number };

/**
 * Fertilizer kept in home storage, one row per item. The farm only uses carried stacks,
 * so these explain fertilizer that is owned but missing from the farm's pickers.
 */
export const getStoredFarmFertilizers = (
  userItems: {
    itemId: string;
    quantity: number;
    storedAtHome: boolean;
    item: { name: string; isFarmFertilizer: boolean };
  }[],
): StoredFarmFertilizer[] => {
  const byItemId = new Map<string, StoredFarmFertilizer>();
  for (const ui of userItems) {
    if (!ui.storedAtHome || !ui.item.isFarmFertilizer || ui.quantity <= 0) continue;
    const row = byItemId.get(ui.itemId);
    if (row) row.quantity += ui.quantity;
    else
      byItemId.set(ui.itemId, {
        itemId: ui.itemId,
        name: ui.item.name,
        quantity: ui.quantity,
      });
  }
  return [...byItemId.values()];
};
