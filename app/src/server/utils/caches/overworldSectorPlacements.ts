import { selectActiveSectorPlacements } from "@/queries/overworldAi";
import { createRuntimeCache } from "@/server/utils/caches/runtimeCache";

// Every sector poll draws the active placements around the viewer. Staff edits and
// daily repositioning invalidate the cache. The TTL bounds any other changes.
const overworldSectorPlacements = createRuntimeCache({
  name: "overworld-sector-placements",
  ttlSeconds: 5 * 60,
  load: selectActiveSectorPlacements,
});

/** Every active placement with its AI template, ordered by id. */
export const fetchOverworldSectorPlacements = overworldSectorPlacements.read;

/**
 * Make every instance read the sector placements again; await after writes to a placement,
 * an AI template's sector fields, quest pool or quest visibility.
 */
export const invalidateOverworldSectorPlacements = overworldSectorPlacements.invalidate;
