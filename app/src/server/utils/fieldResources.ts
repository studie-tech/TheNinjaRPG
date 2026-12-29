import alea from "alea";
import { OverworldHabitats } from "@/drizzle/constants";
import type { Quest } from "@/drizzle/schema";
import { fieldObjective, resourceProfile } from "@/libs/fieldResources";
import { isValidSectorId } from "@/libs/sector-map/sector-ids";
import { habitatSectorPool } from "@/server/utils/sectorMap";

/**
 * Random collections form personal seams across suitable land. A completed receipt
 * advances the entire seam. Travel, abandoning work and reopening the map never reroll it.
 */
export const resourceSectors = (
  quest: Quest,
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
