import type { NormalizedSectorAnchor } from "@/libs/sector-map/types";
import { listVillageEncounters, listVillagePosts } from "@/queries/worldMap";
import type { DrizzleClient } from "@/server/db";
import type { VillageEncounter } from "@/validators/encounter";

/** The editor and the publish guard use the same inventory of live village anchors. */
export async function publishedVillagePosts(client: DrizzleClient) {
  const villages = await listVillagePosts(client);
  return villages.map((v) => ({
    ...v,
    anchors: (v.anchors
      ? (JSON.parse(v.anchors) as NormalizedSectorAnchor[])
      : []
    ).filter((a) => a.post),
  }));
}

/** Read the compact JSON projection once per editor request, never on a movement tick. */
export async function villageRoutes(client: DrizzleClient) {
  const rows = await listVillageEncounters(client);
  return rows.flatMap((r) =>
    r.route ? [{ ...r, route: JSON.parse(r.route) as VillageEncounter }] : [],
  );
}
