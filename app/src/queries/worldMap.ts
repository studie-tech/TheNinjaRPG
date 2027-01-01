/**
 * Database access for world map; authorization and transaction scopes stay in callers.
 */
import { and, eq, inArray, lt, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { nanoid } from "nanoid";
import {
  POST_DIALOGUE_QUEST_TYPES,
  VILLAGE_ENCOUNTER_QUEST_TYPES,
} from "@/drizzle/constants";
import {
  actionLog,
  dungeon,
  mapAsset,
  overworldAiPlacement,
  quest,
  sectorMap,
  village,
  villageStructure,
} from "@/drizzle/schema";
import { mergeTerrainSpecs } from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap, SectorBuilding } from "@/libs/sector-map/types";
import type { DrizzleClient } from "@/server/db";

/** Build the `quest` listing for `fetchPublicQuestLocations`, using predicates on `publicLocations` and `hidden`. */
export const listQuestForFetchPublicQuestLocations = (
  client: Pick<DrizzleClient, "query">,
) =>
  client.query.quest.findMany({
    columns: { id: true, content: true, hidden: true, startsAt: true, endsAt: true },
    where: and(eq(quest.publicLocations, true), eq(quest.hidden, false)),
  });

/** Build the `mapAsset` listing for `validateQuestStructures`, selecting only `id`, using predicates on `id`. */
export const listMapAssetForValidateQuestStructures = (
  client: Pick<DrizzleClient, "query">,
  ids: string[],
) =>
  client.query.mapAsset.findMany({
    columns: { id: true },
    where: inArray(mapAsset.id, ids),
  });

/** Build the `overworldAiPlacement` listing for `validateQuestStructures`, using predicates on `id`. */
export const listOverworldAiPlacementForValidateQuestStructures = (
  client: Pick<DrizzleClient, "query">,
  placementIds: string[],
) =>
  client.query.overworldAiPlacement.findMany({
    where: inArray(overworldAiPlacement.id, placementIds),
  });

/** Build the `quest` lookup for `isStructureAssetUsed`, selecting only `id`, using predicates on `content`. */
export const findQuestForIsStructureAssetUsed = (
  client: Pick<DrizzleClient, "query">,
  assetId: string,
) =>
  client.query.quest.findFirst({
    columns: { id: true },
    where: sql`JSON_CONTAINS(JSON_EXTRACT(${quest.content}, '$.objectives[*].structureAssetId'), JSON_QUOTE(${assetId})) = 1`,
  });

/** Build the `dungeon` lookup for `isStructureAssetUsed`, selecting only `id`, using predicates on `content`. */
export const findDungeonForIsStructureAssetUsed = (
  client: Pick<DrizzleClient, "query">,
  assetId: string,
) =>
  client.query.dungeon.findFirst({
    columns: { id: true },
    where: sql`JSON_UNQUOTE(JSON_EXTRACT(${dungeon.content}, '$.structureAssetId')) = ${assetId}`,
  });

/**
 * Build the `sectorMap` listing for `fetchPublishedSectorMaps`, selecting only the
 * `sector`, `version` and `id` of published rows.
 */
export const listSectorMapForFetchPublishedSectorMaps = (
  client: Pick<DrizzleClient, "query">,
  sectors: number[],
) =>
  client.query.sectorMap.findMany({
    columns: { id: true, sector: true, version: true },
    where: and(inArray(sectorMap.sector, sectors), eq(sectorMap.status, "PUBLISHED")),
  });

const published = alias(sectorMap, "published");

/** Publication precedes archival. Claims and posts must use the highest published version. */
export const matchesPublishedSectorMap = (
  mapId: string | typeof sectorMap.id,
  sector: number | typeof sectorMap.sector,
) =>
  sql`${mapId} = (
    SELECT ${published.id} FROM ${sectorMap} AS published
    WHERE ${published.sector} = ${sector} AND ${published.status} = 'PUBLISHED'
    ORDER BY ${published.version} DESC LIMIT 1
  )`;

/** Build the `sectorMap` lookup for `fetchUncachedPublishedMaps`, using the configured predicates. */
export const findSectorMapForFetchUncachedPublishedMaps = (
  client: Pick<DrizzleClient, "query">,
  columns: PublishedMapColumns,
  where: undefined | SQL<unknown>,
) =>
  client.query.sectorMap.findFirst({
    columns,
    where,
    orderBy: (table, { desc }) => [desc(table.version)],
  });

/** Build the `sectorMap` listing for `fetchUncachedPublishedMaps`, using the configured predicates. */
export const listSectorMapForFetchUncachedPublishedMaps = (
  client: Pick<DrizzleClient, "query">,
  columns: PublishedMapColumns,
  where: undefined | SQL<unknown>,
) => client.query.sectorMap.findMany({ columns, where });

/** The full terrain registry (built-ins overlaid with the MapTerrain library) */
export const fetchTerrainRegistry = async (client: DrizzleClient) => {
  const rows = await client.query.mapTerrain.findMany({
    columns: {
      key: true,
      name: true,
      colors: true,
      textureUrl: true,
      swatchColor: true,
      battleBiome: true,
      isWater: true,
      depression: true,
      defaultWalkCost: true,
    },
  });
  return mergeTerrainSpecs(rows);
};

/** Build the `sectorMap` listing for `listSectorMaps`, using the configured predicates. */
export const listSectorMapForListSectorMaps = (
  client: Pick<DrizzleClient, "query">,
  conditions: SQL<unknown>[],
) =>
  client.query.sectorMap.findMany({
    columns: {
      id: true,
      sector: true,
      name: true,
      width: true,
      height: true,
      status: true,
      version: true,
      sourceHash: true,
      publishedAt: true,
      publishedByUserId: true,
      createdAt: true,
      updatedAt: true,
    },
    with: {
      publishedBy: {
        columns: {
          userId: true,
          username: true,
        },
      },
    },
    where: conditions.length > 0 ? and(...conditions) : undefined,
    orderBy: (table, { desc }) => [desc(table.version)],
  });

/** Build the `sectorMap` lookup for `getSectorMapById`, using predicates on `id`. */
export const findSectorMapForGetSectorMapById = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.sectorMap.findFirst({
    where: eq(sectorMap.id, input.id),
  });

/** Append a complete revision. The sector/version key serializes concurrent saves. */
export const insertSectorMapVersion = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
  map: NormalizedSectorMap,
  version: number,
  sourceHash: string,
  now: Date,
  publisher: string | null,
) =>
  client.insert(sectorMap).values({
    id,
    sector: map.sector,
    name: map.name,
    width: map.width,
    height: map.height,
    status: publisher ? "PUBLISHED" : "DRAFT",
    version,
    sourceHash,
    normalizedJson: map,
    publishedAt: publisher ? now : null,
    publishedByUserId: publisher,
    createdAt: now,
    updatedAt: now,
  });

/** Build the update archiving a sector's published maps below `version`. */
export const archiveOlderPublishedSectorMaps = (
  client: Pick<DrizzleClient, "update">,
  now: Date,
  input: { sector: number },
  version: number,
) =>
  client
    .update(sectorMap)
    .set({ status: "ARCHIVED", updatedAt: now })
    .where(
      and(
        eq(sectorMap.sector, input.sector),
        eq(sectorMap.status, "PUBLISHED"),
        lt(sectorMap.version, version),
      ),
    );

/** Build the `sectorMap` update for `archiveSectorMap`, setting `status` and `updatedAt`, using predicates on `id`. */
export const updateSectorMapForArchiveSectorMap = (
  client: Pick<DrizzleClient, "update">,
  input: { id: string },
) =>
  client
    .update(sectorMap)
    .set({ status: "ARCHIVED", updatedAt: new Date() })
    .where(and(eq(sectorMap.id, input.id), eq(sectorMap.status, "DRAFT")));

/** Only mapped entrances participate in a sector revision. */
export const findSectorBuildings = (client: DrizzleClient, sector: number) =>
  client.query.village.findFirst({
    where: eq(village.sector, sector),
    columns: { id: true, name: true, type: true },
    with: {
      structures: {
        columns: {
          id: true,
          name: true,
          hasPage: true,
          longitude: true,
          latitude: true,
          image: true,
        },
      },
    },
  });

/** Freeze the shared starting positions once, before the first change to live coordinates. */
export const snapshotMissingBuildings = (
  client: DrizzleClient,
  sector: number,
  version: number,
  buildings: SectorBuilding[],
) =>
  client
    .update(sectorMap)
    .set({
      normalizedJson: sql`JSON_SET(${sectorMap.normalizedJson}, '$.buildings', CAST(${JSON.stringify(buildings)} AS JSON))`,
    })
    .where(
      and(
        eq(sectorMap.sector, sector),
        lt(sectorMap.version, version),
        sql`JSON_CONTAINS_PATH(${sectorMap.normalizedJson}, 'one', '$.buildings') = 0`,
      ),
    );

/** Promote the draft and move its service entrances in one statement. The roster
 * check rejects a relocated village or stale coordinates without moving a subset.
 * A newer publication must never be overwritten by a delayed publisher. */
export const publishVillageMap = (
  client: DrizzleClient,
  id: string,
  villageId: string,
  publisher: string,
  now: Date,
  sector: number,
  before: SectorBuilding[],
) =>
  client.execute(sql`
 UPDATE ${sectorMap} AS revision
 JOIN ${village} AS v ON v.sector = revision.sector AND v.id = ${villageId}
 JOIN ${villageStructure} AS b ON b.villageId = v.id
 JOIN JSON_TABLE(revision.normalizedJson, '$.buildings[*]' COLUMNS(
   buildingId VARCHAR(191) PATH '$.id', x INT PATH '$.x', y INT PATH '$.y'
 )) AS layout ON BINARY layout.buildingId = BINARY b.id
 SET revision.status = 'PUBLISHED', revision.publishedAt = ${now}, revision.publishedByUserId = ${publisher},
     b.longitude = layout.x, b.latitude = layout.y
 WHERE revision.id = ${id} AND revision.status = 'DRAFT'
 AND revision.version = (SELECT latest.n FROM (
   SELECT MAX(version) AS n FROM ${sectorMap} WHERE sector = ${sector}
 ) AS latest)
 AND ${before.length} = (SELECT roster.n FROM (
   SELECT COUNT(*) AS n FROM ${villageStructure}
   WHERE villageId = ${villageId} AND hasPage=1 AND longitude>=0 AND latitude>=0
   HAVING SUM((id,longitude,latitude) IN (${sql.join(
     before.map((b) => sql`(${b.id},${b.x},${b.y})`),
     sql`,`,
   )})) = ${before.length}
 ) AS roster)
`);

/** Keep the per-building staff audit trail for a published village layout. */
export const logVillageLayout = (
  client: DrizzleClient,
  userId: string,
  villageName: string,
  changes: {
    id: string;
    name: string;
    image: string;
    longitude: number;
    latitude: number;
    x: number;
    y: number;
  }[],
) =>
  client.insert(actionLog).values(
    changes.map((b) => ({
      id: nanoid(),
      userId,
      tableName: "villageStructure",
      changes: [
        `Moved ${b.name} of ${villageName} from (${b.longitude}, ${b.latitude}) to (${b.x}, ${b.y})`,
      ],
      relatedId: b.id,
      relatedMsg: `Move: ${b.name}`,
      relatedImage: b.image,
    })),
  );

/** Build the `sectorMap` lookup for `getNextSectorMapVersion`, selecting only `version`, using predicates on `sector`. */
export const findSectorMapForGetNextSectorMapVersion = (
  client: Pick<DrizzleClient, "query">,
  sector: number,
) =>
  client.query.sectorMap.findFirst({
    columns: { version: true },
    where: eq(sectorMap.sector, sector),
    orderBy: (table, { desc }) => [desc(table.version)],
  });

/** Build the village and structure listing for world-map sector windows. */
export const listVillagesForSectorWindow = (
  client: Pick<DrizzleClient, "query">,
  sectors: number[],
) =>
  client.query.village.findMany({
    where: (table, { inArray }) => inArray(table.sector, sectors),
    with: { structures: true },
  });

/** Columns that published-map blob reads select. */
type PublishedMapColumns = {
  id: true;
  sector: true;
  version: true;
  normalizedJson: true;
};

const livePostMap = and(
  eq(sectorMap.status, "PUBLISHED"),
  matchesPublishedSectorMap(sectorMap.id, sectorMap.sector),
);

const postAnchors = sql<string>`CAST(JSON_EXTRACT(${sectorMap.normalizedJson}, '$.anchors') AS CHAR)`;

/** Field battles also use published posts on maps outside village bounds. */
export const listFieldPosts = (client: DrizzleClient, sectors: number[]) =>
  client
    .select({ sector: sectorMap.sector, anchors: postAnchors })
    .from(sectorMap)
    .where(and(inArray(sectorMap.sector, sectors), livePostMap));

/** Only the tower listing needs directions. Keep unrelated posts and dialogue on their maps. */
export const listPyramidContacts = (client: DrizzleClient) =>
  client
    .select({
      questId: sql<string>`contact.questId`,
      name: sql<string>`contact.resident`,
      village: village.name,
      sector: sectorMap.sector,
      longitude: sql<number>`contact.x`.mapWith(Number),
      latitude: sql<number>`contact.y`.mapWith(Number),
    })
    .from(village)
    .innerJoin(sectorMap, and(eq(sectorMap.sector, village.sector), livePostMap))
    .innerJoin(
      sql`JSON_TABLE(${sectorMap.normalizedJson}, '$.anchors[*]' COLUMNS(
      x INT PATH '$.x', y INT PATH '$.y',
      questId VARCHAR(191) PATH '$.post.pyramid.questId',
      resident VARCHAR(100) PATH '$.post.resident.name'
    )) AS contact`,
      sql`contact.questId IS NOT NULL AND contact.resident IS NOT NULL`,
    )
    .where(inArray(village.type, ["VILLAGE", "OUTLAW"]))
    .orderBy(sectorMap.sector);

/** Editor-only inventory. Avoid downloading whole sector maps to check named posts. */
export const listVillagePosts = (client: DrizzleClient) =>
  client
    .select({
      id: village.id,
      name: village.name,
      sector: village.sector,
      type: village.type,
      anchors: postAnchors,
    })
    .from(village)
    .leftJoin(sectorMap, and(eq(sectorMap.sector, village.sector), livePostMap))
    .where(inArray(village.type, ["VILLAGE", "OUTLAW", "SAFEZONE"]));

/** Read the live routes whose posts must survive map publication. */
export const listVillageEncounters = (client: DrizzleClient) =>
  client
    .select({
      name: quest.name,
      requiredVillage: quest.requiredVillage,
      // Only patrols need objective data to guard their outlying maps.
      patrol: sql<
        string | null
      >`IF(JSON_CONTAINS(JSON_EXTRACT(${quest.content}, '$.objectives[*].sectorType'), '"from_list"'), CAST(JSON_EXTRACT(${quest.content}, '$.objectives') AS CHAR), NULL)`,
      route: sql<string>`CAST(COALESCE(JSON_EXTRACT(${quest.content}, '$.encounter'),JSON_EXTRACT(${quest.content}, '$.postDialogue')) AS CHAR)`,
    })
    .from(quest)
    .where(
      and(
        inArray(quest.questType, [
          ...VILLAGE_ENCOUNTER_QUEST_TYPES,
          ...POST_DIALOGUE_QUEST_TYPES,
        ]),
        eq(quest.hidden, false),
        sql`JSON_CONTAINS_PATH(${quest.content},'one','$.encounter','$.postDialogue') = 1`,
      ),
    );
