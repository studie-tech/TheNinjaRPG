import type { NormalizedSectorAnchor } from "@/libs/sector-map/types";
import {
  listFieldPosts,
  listVillageEncounters,
  listVillagePosts,
} from "@/queries/worldMap";
import type { DrizzleClient } from "@/server/db";
import {
  fieldBattles,
  type PostDialogue,
  type VillageEncounter,
} from "@/validators/encounter";

const withPosts = <T extends { anchors: string | null }>({ anchors, ...row }: T) => ({
  ...row,
  anchors: (anchors ? (JSON.parse(anchors) as NormalizedSectorAnchor[]) : []).filter(
    (a) => a.post,
  ),
});

/** The editor and publication checks read only the fields listed in this quest. */
export async function publishedVillagePosts(
  client: DrizzleClient,
  sectors: number[] = [],
) {
  const [villages, fields] = await Promise.all([
    listVillagePosts(client),
    sectors.length ? listFieldPosts(client, sectors) : [],
  ]);
  return {
    villages: villages.map(withPosts),
    fields: fields.map((row) => withPosts(row)),
  };
}

/** Read the compact JSON projection once per editor request, never on a movement tick. */
export async function villageRoutes(client: DrizzleClient) {
  const rows = await listVillageEncounters(client);
  return rows.flatMap((r) =>
    r.route
      ? [
          {
            ...r,
            route: JSON.parse(r.route) as VillageEncounter | PostDialogue,
            fields: r.patrol ? fieldBattles(JSON.parse(r.patrol)) : [],
          },
        ]
      : [],
  );
}
