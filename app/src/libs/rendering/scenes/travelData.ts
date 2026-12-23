import type { TravelWindowEntry } from "@/libs/rendering/scenes/travel";
import type { MapLocation } from "@/validators/mapLocation";

// The window store replaces immutable maps on publication. Keep the token
// unique across scenes because they share a generation worker. Neither a
// full map nor the asset catalogue needs to be serialized into every key.
const revisions = new WeakMap<
  TravelWindowEntry["map"],
  { library: string; id: number }
>();
let nextRevision = 0;

/** Window position and generated structure timestamps do not change sector artwork. */
export const travelSectorKey = (
  entry: TravelWindowEntry,
  libraryVersion: string,
  lightLayout: boolean,
  locations: MapLocation[],
  foundations?: ReadonlySet<string>,
) => {
  let revision = revisions.get(entry.map);
  if (!revision || revision.library !== libraryVersion) {
    revision = { library: libraryVersion, id: ++nextRevision };
    revisions.set(entry.map, revision);
  }
  return JSON.stringify([
    entry.sector,
    revision.id,
    entry.villageType,
    entry.globalTileType,
    entry.structures.map((structure) => [
      structure.id,
      structure.image,
      structure.route,
      structure.worldArt,
      structure.longitude,
      structure.latitude,
      structure.hasPage,
    ]),
    lightLayout,
    locations,
    foundations ? [...foundations].sort() : [],
  ]);
};
