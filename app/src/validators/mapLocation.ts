import { z } from "zod";

/** Presentation is independent of quest portraits and objective completion. */
export const mapLocationFields = {
  structureAssetId: z.string().max(191).prefault(""),
  locationName: z.string().trim().max(100).prefault(""),
  locationDescription: z.string().trim().max(2000).prefault(""),
  structureScale: z.coerce.number().min(0.2).max(5).prefault(1),
};

export const STRUCTURE_OBJECTIVE_TASKS = [
  "move_to_location",
  "collect_item",
  "deliver_item",
  "defeat_opponents",
  "win_tower_defense",
  "win_chakra_storm",
  "win_silent_blade",
  "win_kessen_challenge",
  "dialog",
] as const;

/** Only objectives with a location interaction can author structure presentation. */
export const supportsMapStructure = (task: string) =>
  (STRUCTURE_OBJECTIVE_TASKS as readonly string[]).includes(task);

/** Shared refresh cadence for independently cached artwork and public landmarks. */
export const MAP_LOCATION_REFRESH_MS = 10_000;

/**
 * What a map-content broadcast changed, so travel viewers refresh only the matching views.
 * A quest edit names the quest, so only players running it reload their profile.
 */
export type MapContentChange =
  | { kind: "quest"; questId: string; affectsGathering?: boolean }
  | { kind: "dungeon" }
  | { kind: "mapAsset" };

/** The `map-content` channel's `updated` payload; an event without `kind` changed everything. */
export type MapContentEvent = { revision: number } & (
  | MapContentChange
  | { kind?: undefined; questId?: undefined }
);
/** Neutral presentation shared by player and editor rendering, without quest mechanics or progress. */
export interface MapLocation {
  id: string;
  questId?: string;
  objectiveId?: string;
  npcPlacementId?: string;
  sector: number;
  longitude: number;
  latitude: number;
  name: string;
  description: string;
  assetId: string;
  scale: number;
  /** Derived from the viewer's available objective; never granted by the public projection. */
  active?: boolean;
}
