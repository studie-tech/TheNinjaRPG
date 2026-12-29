import type { TravelSnapshot, TravelWindowEntry } from "@/libs/rendering/scenes/travel";
import { storyActorKey } from "@/libs/storyActors";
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
  ]);
};

/** A visit link may turn toward its private reader once. A manual orbit cancels that request. */
export const createReaderArrival = () => {
  let request: TravelSnapshot["routeTarget"];
  let walking = false;
  return (
    {
      routeTarget,
      sector,
      col,
      row,
    }: Pick<TravelSnapshot, "routeTarget" | "sector" | "col" | "row">,
    manual: boolean,
    ready: boolean,
  ) => {
    if (request !== routeTarget) {
      request = routeTarget;
      walking =
        !!request?.readerQuestId &&
        request.sector === sector &&
        (request.x !== col || request.y !== row);
    }
    if (manual || request?.sector !== sector) walking = false;
    if (
      !walking ||
      !request?.readerQuestId ||
      !ready ||
      request.x !== col ||
      request.y !== row
    )
      return;
    walking = false;
    return storyActorKey(`post:field:${request.readerQuestId}`);
  };
};
