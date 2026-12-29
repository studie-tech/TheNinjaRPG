import alea from "alea";
import { MAP_WORLD_COLUMNS, OverworldHabitats } from "@/drizzle/constants";
import type { Quest, questHistory, UserData } from "@/drizzle/schema";
import {
  fieldObjective,
  type ResourceSite,
  resourceProfile,
} from "@/libs/fieldResources";
import { isValidSectorId } from "@/libs/sector-map/sector-ids";
import { sectorGridPosition } from "@/libs/sector-map/world-grid";
import { listSectorMapForFetchPublishedSectorMaps } from "@/queries/worldMap";
import type { DrizzleClient } from "@/server/db";
import { habitatSectorPool } from "@/server/utils/sectorMap";
import { canPlayHiddenQuests, getContentRole } from "@/utils/permissions";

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

/** Give Jobs a nearest published sector per material. Only read publication metadata
 * here. The arrival map resolves the exact personal pocket on its current terrain. */
export const findResourceDestinations = async (
  client: DrizzleClient,
  user: Parameters<typeof resourceSectors>[1],
  quests: readonly (Quest & { previousCompletes?: number | null })[],
) => {
  const choices = new Map<string, number[]>();
  const targets = new Set<number>();
  for (const q of quests) {
    const sectors = resourceSectors(q, user, q.previousCompletes ?? 0);
    if (!sectors.length) continue;
    choices.set(q.id, sectors);
    for (const sector of sectors) targets.add(sector);
  }
  const destinations = new Map<string, number>();
  const origin = sectorGridPosition(user.sector);
  if (!origin || !targets.size) return destinations;
  const published = await listSectorMapForFetchPublishedSectorMaps(client, [
    ...targets,
  ]);
  const distances = new Map<number, number>();
  for (const { sector } of published) {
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
