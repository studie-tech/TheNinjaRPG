import { selectActiveSectorPlacements } from "@/queries/overworldAi";
import { createRuntimeCache } from "@/server/utils/caches/runtimeCache";

// Every sector poll draws the active placements around the viewer. Staff edits and
// daily repositioning invalidate the cache. The TTL bounds any other changes.
const overworldSectorPlacements = createRuntimeCache({
  name: "overworld-sector-placements",
  ttlSeconds: 5 * 60,
  // Sector polls filter into a new array and derive appearances without editing
  // the templates, so they can skip cloning equipment for the entire world.
  cloneReads: false,
  load: selectActiveSectorPlacements,
});

/** Active placements ordered by id. Treat the shared rows and their AI templates as read-only. */
export const fetchOverworldSectorPlacements = overworldSectorPlacements.read;

/**
 * Make every instance read the sector placements again; await after writes to a placement,
 * an AI template's sector fields, quest pool or quest visibility.
 */
export const invalidateOverworldSectorPlacements = overworldSectorPlacements.invalidate;
