import alea from "alea";
import {
  GATHERING_ITEM_DROP_CHANCES,
  GATHERING_RANKS,
  MAP_WORLD_COLUMNS,
  OverworldHabitats,
  USER_RANK_ORDER,
} from "@/drizzle/constants";
import type { Item, Quest, questHistory, UserData } from "@/drizzle/schema";
import {
  fieldObjective,
  type ResourceSite,
  resourcePockets,
  resourceProfile,
} from "@/libs/fieldResources";
import { getGatheringRank } from "@/libs/gathering";
import { nativeTracking } from "@/libs/hunting/quarry";
import { hasFieldTrail } from "@/libs/hunting/trails";
import { isPetTaskContract } from "@/libs/pets/tasks";
import { getQuestMaxLevel } from "@/libs/quest/availability";
import { isQuestRankAllowed } from "@/libs/quest/missionHall";
import { collapseRewards } from "@/libs/rewards";
import { isValidSectorId } from "@/libs/sector-map/sector-ids";
import { sectorGridPosition } from "@/libs/sector-map/world-grid";
import {
  listManualResourceQuests,
  listResourceMapSectors,
} from "@/queries/fieldResources";
import { listManualHuntingHabitats } from "@/queries/hunting";
import type { DrizzleClient } from "@/server/db";
import {
  fetchPublishedSectorMaps,
  getSectorTileType,
  habitatSectorPool,
  probePublishedSectorMaps,
} from "@/server/utils/sectorMap";
import { canPlayHiddenQuests, getContentRole } from "@/utils/permissions";
import { rewardPayloads } from "@/validators/rewardPackages";

/**
 * Random collections form personal seams across suitable land. A completed receipt
 * advances the entire seam. Travel, abandoning work and reopening the map never reroll it.
 */
export const resourceSectors = (
  quest: Parameters<typeof fieldObjective>[0],
  user: { userId: string; sector: number; village?: { sector: number } | null },
  generation: number,
): number[] => {
  const objective = fieldObjective(quest);
  if (!objective) return [];
  switch (objective.sectorType) {
    case "user_village":
      return [user.village?.sector ?? user.sector];
    case "specific":
      return [objective.sector];
    case "from_list":
      return objective.sectorList.map(Number).filter(isValidSectorId);
    case "random": {
      const biome = resourceProfile(quest)?.biome;
      const pool = habitatSectorPool(biome ? [biome] : OverworldHabitats);
      if (!pool.length) return [];
      const stride = Math.min(
        pool.length,
        objective.resourceSpread === "common"
          ? 4
          : objective.resourceSpread === "sparse"
            ? 24
            : 12,
      );
      const offset = Math.floor(alea(`${user.userId}:${quest.id}`)() * stride);
      const sectors: number[] = [];
      for (let i = (offset + generation) % stride; i < pool.length; i += stride) {
        const sector = pool[i];
        if (sector !== undefined) sectors.push(sector);
      }
      return sectors;
    }
    default:
      return [];
  }
};

/** Only replace a Jobs contract with directions when the nearest open map has a site. */
export const findResourceDestinations = async (
  client: DrizzleClient,
  user: Parameters<typeof resourceSectors>[1] &
    Pick<UserData, "role" | "playsAsPlayer" | "villageId">,
  quests: readonly (Quest & { previousCompletes?: number | null })[],
  catalog: Quest[],
) => {
  const choices = new Map<string, number[]>();
  const targets = new Set<number>();
  for (const q of quests) {
    // The fallback sector for a player without a village may be open water.
    if (
      !user.village &&
      getSectorTileType(user.sector) === 0 &&
      fieldObjective(q)?.sectorType === "user_village"
    )
      continue;
    const sectors = resourceSectors(q, user, q.previousCompletes ?? 0);
    if (!sectors.length) continue;
    choices.set(q.id, sectors);
    for (const sector of sectors) targets.add(sector);
  }
  const destinations = new Map<string, number>();
  const origin = sectorGridPosition(user.sector);
  if (!origin || !targets.size) return destinations;
  const probe = await probePublishedSectorMaps(() =>
    listResourceMapSectors(client, [...targets], user.sector),
  );
  const distances = new Map<number, number>();
  for (const sector of probe.published.keys()) {
    const target = sectorGridPosition(sector);
    if (!target) continue;
    const dx = Math.abs(target.column - origin.column);
    distances.set(
      sector,
      Math.min(dx, MAP_WORLD_COLUMNS - dx) + Math.abs(target.row - origin.row),
    );
  }
  for (const [id, sectors] of choices) {
    let best = Infinity;
    for (const sector of sectors) {
      const distance = distances.get(sector);
      if (distance !== undefined && distance < best) {
        best = distance;
        destinations.set(id, sector);
      }
    }
  }
  // Check only the distinct nearest maps in one batch. If a map has no usable
  // ground for this species, keep the contract instead of scanning the whole seam.
  const nearest = [...new Set(destinations.values())];
  if (!nearest.length) return destinations;
  const maps = await fetchPublishedSectorMaps(client, nearest, { probe });
  const sites = new Map<number, ReturnType<typeof resourcePockets>>();
  for (const [sector, map] of maps) {
    const species = visibleResourceDefinitions(catalog, { ...user, sector });
    sites.set(sector, resourcePockets(map, species));
  }
  for (const [id, sector] of destinations) {
    if (!sites.get(sector)?.get(id)?.length) destinations.delete(id);
  }
  return destinations;
};

/** A pin sets a pocket within the quest's existing region without relaxing sector gates. */
export const canPinResourceInSector = (
  quest: Parameters<typeof fieldObjective>[0] & Pick<Quest, "requiredVillage">,
  sector: number,
  villageId?: string,
  homeSector = sector,
) => {
  const objective = fieldObjective(quest);
  if (!objective) return false;
  if (objective.sectorType === "user_village")
    return (
      homeSector === sector &&
      (!quest.requiredVillage || quest.requiredVillage === villageId)
    );
  if (objective.sectorType === "random") {
    const biome = resourceProfile(quest)?.biome;
    return habitatSectorPool(biome ? [biome] : OverworldHabitats).includes(sector);
  }
  return resourceSectors(quest, { userId: "", sector }, 0).includes(sector);
};

/** Reserve scarce ground only for species that grow here. Keep rank and completion
 * out of this filter so neither a promotion nor another harvest shifts active work. */
export const visibleResourceDefinitions = <T extends Quest>(
  quests: T[],
  user: Pick<UserData, "role" | "playsAsPlayer" | "sector" | "villageId"> & {
    village?: { sector: number } | null;
  },
) => {
  const hidden = canPlayHiddenQuests(getContentRole(user));
  return quests.filter((quest) => {
    if (quest.hidden && !hidden) return false;
    return canPinResourceInSector(
      quest,
      user.sector,
      user.villageId ?? undefined,
      user.village?.sector,
    );
  });
};

/** Build the same receipt for the first insert and for the confirmed profile projection. */
export const nextFieldAttempt = (
  userId: string,
  site: ResourceSite,
  id: string,
  startedAt: Date,
  previous?: typeof questHistory.$inferSelect,
): typeof questHistory.$inferSelect => ({
  id,
  userId,
  questId: site.questId,
  questType: "gathering",
  startedAt,
  questVersion: new Date(site.revision),
  endAt: null,
  completed: 0,
  entryPaid: false,
  pendingRewardChoice: null,
  isolated: false,
  previousCompletes: site.generation,
  previousAttempts: (previous?.previousAttempts ?? 0) + 1,
  periodCompletes: previous?.periodCompletes ?? 0,
  periodStartAt: previous?.periodStartAt ?? null,
});

/** Public hunting hints use current habitat terms, independent of a hunter's saved session. */
export const findManualHuntingSources = async (
  client: Pick<DrizzleClient, "query">,
  item: Pick<Item, "id" | "canBeHunted" | "hidden">,
) => {
  if (item.hidden || !item.canBeHunted) return [];
  const habitats = await listManualHuntingHabitats(client, item.id);
  return habitats.flatMap(({ content }) =>
    content.contracts.flatMap((contract) => {
      if (!contract.enabled) return [];
      const rewards = contract.rewards.filter((r) => r.itemId === item.id);
      if (!rewards.length) return [];
      // Only authored trails and the species' native range can be followed on foot.
      const native = nativeTracking(contract);
      const tracking = contract.tracking ?? native;
      const sectors = contract.sectors.filter(
        (sector) => content.sectors.includes(sector) && hasFieldTrail(contract, sector),
      );
      if (!tracking || !sectors.length) return [];
      return [
        {
          id: contract.id,
          name: contract.name,
          habitat: content.name,
          rank: contract.rank,
          hunts: contract.hunts,
          cooldownSeconds: contract.cooldownSeconds,
          sign: tracking.sign,
          sectors,
          rewards,
        },
      ];
    }),
  );
};

/** Show the field yield separately from a companion's final reward pool. */
export const findManualResourceSources = async (
  client: Pick<DrizzleClient, "query">,
  item: Pick<Item, "id" | "canBeGathered" | "hidden" | "rarity">,
) => {
  if (item.hidden || !item.canBeGathered) return [];
  const quests = await listManualResourceQuests(client, item.id);
  return quests.flatMap((quest) => {
    if (
      !fieldObjective(quest)?.collectItemIds.includes(item.id) ||
      (quest.requiredVillage && !quest.village)
    )
      return [];
    const rank =
      quest.gatheringRank && quest.gatheringRank !== "NONE"
        ? quest.gatheringRank
        : getGatheringRank(0);
    // The objective's collected items and extra rewards require the player on site.
    const reward = collapseRewards(rewardPayloads(quest.content.reward));
    const direct = reward.reward_items.some(
      (drop) => (drop.number ?? 100) > 0 && drop.ids?.includes(item.id),
    );
    const ids = reward.reward_gathering_items_ids;
    const rolled =
      reward.reward_gathering_items && (!ids.length || ids.includes(item.id));
    const dispatchRank = isPetTaskContract(quest)
      ? GATHERING_RANKS.slice(GATHERING_RANKS.indexOf(rank)).find(
          (candidate) =>
            direct ||
            (rolled && GATHERING_ITEM_DROP_CHANCES[candidate][item.rarity] > 0),
        )
      : undefined;
    return [
      {
        id: quest.id,
        name: quest.name.trim(),
        rank,
        characterRank: USER_RANK_ORDER.find((rank) =>
          isQuestRankAllowed(quest, { rank }),
        ),
        village: quest.village?.name,
        minLevel: quest.requiredLevel,
        maxLevel: getQuestMaxLevel(quest),
        dispatchRank,
      },
    ];
  });
};
