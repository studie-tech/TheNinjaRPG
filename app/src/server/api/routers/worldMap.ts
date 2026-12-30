import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { getPublishedVillageUpdate } from "@/deltas/worldMap";
import {
  COMBAT_BIOMES,
  SECTOR_MAP_MAX_DIMENSION,
  SECTOR_MAP_VERSION,
  SectorMapStatuses,
} from "@/drizzle/constants";
import { sectorMap } from "@/drizzle/schema";
import {
  huntingSignProblem,
  missingHuntTrail,
  removedHuntTrails,
} from "@/libs/hunting/trails";
import { buildingProblem, villageBuildings } from "@/libs/sector-map/buildings";
import { packSectorMap } from "@/libs/sector-map/packing";
import { resourcePinProblem } from "@/libs/sector-map/resources";
import { SECTOR_MAP_OBJECT_TYPES, SECTOR_MAP_ZONES } from "@/libs/sector-map/types";
import { validateNormalizedSectorMap } from "@/libs/sector-map/validation";
import { findHuntUsingRemovedTrail, listHuntingHabitats } from "@/queries/hunting";
import { fetchUser } from "@/queries/profile";
import {
  archiveOlderPublishedSectorMaps,
  fetchTerrainRegistry,
  findSectorBuildings,
  findSectorMapForGetNextSectorMapVersion,
  findSectorMapForGetSectorMapById,
  insertSectorMapVersion,
  listSectorMapForListSectorMaps,
  logVillageLayout,
  publishVillageMap,
  snapshotMissingBuildings,
  updateSectorMapForArchiveSectorMap,
} from "@/queries/worldMap";
import {
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  serverError,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import {
  fetchPublicQuestLocations,
  validateMapLocationTiles,
} from "@/server/utils/mapLocations";
import { isMysqlDuplicateKeyError } from "@/server/utils/mysqlErrors";
import {
  buildSectorWindowLayout,
  fetchPublishedMapRevision,
  fetchSectorWindowEntries,
  getSectorNeighborIds,
  hashSectorMap,
  invalidatePublishedMapCache,
} from "@/server/utils/sectorMap";
import { publishedVillagePosts, villageRoutes } from "@/server/utils/villageEncounters";
import { isFirstPartyMediaUrl } from "@/utils/image";
import { canChangeContent } from "@/utils/permissions";
import {
  homeGreetings,
  missingFieldPost,
  missingPost,
  usesEncounterPosts,
  villagePost,
} from "@/validators/encounter";
import { sectorIdSchema as sectorSchema } from "@/validators/travel";

const cell = { x: z.int().nonnegative(), y: z.int().nonnegative() };
const key = z.string().trim().min(1).max(191);
const assetKey = z
  .string()
  .max(512)
  .refine(
    (value) => /^[a-zA-Z0-9._-]+$/.test(value) || isFirstPartyMediaUrl(value),
    "Choose a map asset from the library",
  )
  .optional();
const maxTiles = SECTOR_MAP_MAX_DIMENSION ** 2;
const mapSchema = z.object({
  formatVersion: z.literal(SECTOR_MAP_VERSION),
  sector: sectorSchema,
  name: key,
  width: z.int().positive().max(SECTOR_MAP_MAX_DIMENSION),
  height: z.int().positive().max(SECTOR_MAP_MAX_DIMENSION),
  buildings: z
    .array(
      z.object({
        ...cell,
        id: z.string().min(1).max(191),
        rotation: z.int().min(0).max(345).multipleOf(15).optional(),
      }),
    )
    .max(maxTiles)
    .optional(),
  tiles: z
    .array(
      z.object({
        ...cell,
        terrain: key,
        zone: z.enum(SECTOR_MAP_ZONES),
        battleBiome: z.enum(COMBAT_BIOMES),
        walkCost: z.number().nonnegative(),
        blocked: z.boolean(),
        assetKey,
        decoration: z.boolean().optional(),
      }),
    )
    .max(maxTiles),
  objects: z
    .array(
      z.object({
        ...cell,
        id: key,
        type: z.enum(SECTOR_MAP_OBJECT_TYPES),
        assetKey,
        anchorKey: key.optional(),
        route: z
          .string()
          .regex(/^\/(?![/\\])[^\\]*$/)
          .max(512)
          .optional(),
        scale: z.number().positive().max(10).optional(),
        offsetX: z.number().min(-1).max(1).optional(),
        offsetY: z.number().min(-1).max(1).optional(),
      }),
    )
    .max(maxTiles * 2),
  anchors: z
    .array(z.object({ ...cell, key, post: villagePost.optional() }))
    .max(maxTiles),
  exits: z
    .array(
      z.object({
        fromAnchor: key,
        targetSector: sectorSchema,
        targetAnchor: key,
        travelCost: z.number().nonnegative().optional(),
      }),
    )
    .max(maxTiles),
});
const sectorMapStatusSchema = z.enum(SectorMapStatuses);

export const worldMapRouter = createTRPCRouter({
  /**
   * List sector map rows for the editor (content staff only). Returns metadata
   * columns only — the map contents are deliberately excluded to
   * keep the listing light. Optional sector/status filters run in SQL against
   * the SectorMap_sector_status_idx index.
   */
  encounterPosts: protectedProcedure
    .input(z.object({ sectors: z.array(sectorSchema) }).optional())
    .query(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (user.isBanned || !canChangeContent(user.role))
        throw serverError("FORBIDDEN", "Not allowed");
      const [posts, routes] = await Promise.all([
        publishedVillagePosts(ctx.drizzle, input?.sectors),
        villageRoutes(ctx.drizzle),
      ]);
      return {
        ...posts,
        routes: routes.map((r) => ({
          name: r.name,
          requiredVillage: r.requiredVillage,
          anchors: [
            ...new Set([
              ...(r.route.briefing?.anchor ? [r.route.briefing.anchor] : []),
              ...(r.route.briefing?.boardAnchor ? [r.route.briefing.boardAnchor] : []),
              ...("steps" in r.route ? r.route.steps : homeGreetings(r.route)).map(
                (s) => s.anchor,
              ),
            ]),
          ],
        })),
      };
    }),

  listSectorMaps: protectedProcedure
    .input(
      z
        .object({
          sector: sectorSchema.optional(),
          status: sectorMapStatusSchema.optional(),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      // Conditions come only from input, so the metadata-only listing runs in
      // parallel with the auth guard.
      const conditions = [
        input?.sector !== undefined ? eq(sectorMap.sector, input.sector) : undefined,
        input?.status ? eq(sectorMap.status, input.status) : undefined,
      ].filter((condition) => condition !== undefined);
      // Query + guard (parallel: the user fetch and the metadata listing)
      const [user, rows] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        listSectorMapForListSectorMaps(ctx.drizzle, conditions),
      ]);
      if (user.isBanned) throw serverError("FORBIDDEN", "You are banned");
      if (!canChangeContent(user.role)) throw serverError("FORBIDDEN", "Not allowed");
      return rows;
    }),

  /**
   * Player-facing 3x3 sector window: published maps (packed, see
   * libs/sector-map/packing) and village structures for the center sector plus
   * its neighbors. The asset/terrain libraries do NOT ride along (fetch them
   * once per session via mapAsset.getAll and mapTerrain.getAll); instead the
   * response carries windowLayouts — the pure topology of the center's and each
   * cardinal neighbor's window — so the client can assemble crossed-into
   * windows locally from per-sector data (getPackedSectorEntries) without
   * re-downloading maps it already holds.
   * Throws only when the CENTER sector lacks a published map; missing neighbors
   * and diagonals are silently omitted from the response.
   */
  getPackedSectorWindow: protectedProcedure
    .input(z.object({ sector: sectorSchema }))
    .query(async ({ ctx, input }) => {
      // Derived: the 3x3 window around the sector (dx/dy grid offsets + seam
      // rotations); see buildSectorWindowLayout for the layout semantics
      const windowLayouts = buildWindowLayoutBundle(input.sector);
      const layout = windowLayouts[0]?.entries ?? [];
      // Query
      const entries = await fetchSectorWindowEntries(
        ctx.drizzle,
        layout.map((entry) => entry.sector),
      );
      return {
        center: input.sector,
        windowLayouts,
        sectors: layout.flatMap((entry) => {
          const data = entries.get(entry.sector);
          if (!data) {
            // The center must always have a published map. A missing neighbor or
            // diagonal just renders as an empty edge — a published map can
            // briefly lag during a publish, and cube-edge windows already omit
            // off-grid sectors — so skip it instead of failing the whole window
            // and soft-bricking travel for the sector the player stands on.
            if (entry.sector === input.sector) {
              throw serverError(
                "NOT_FOUND",
                `No published sector map for sector ${entry.sector}`,
              );
            }
            return [];
          }
          return [{ ...entry, ...data, map: packSectorMap(data.map) }];
        }),
      };
    }),

  /**
   * Warm-up fetch for the sectors surrounding the player's current window:
   * returns per-sector map data (maps packed as in getPackedSectorWindow) for
   * every sector in the center's and its cardinal neighbors' windows that the
   * client does not already hold (`known`), plus the window layouts needed to
   * assemble those neighbor windows client-side after a border crossing. Sectors without a published
   * map are echoed in missingSectors so the client caches the absence instead
   * of re-requesting them on every crossing.
   */
  getPackedSectorEntries: protectedProcedure
    .input(
      z.object({
        center: sectorSchema,
        known: z.array(sectorSchema).max(64).default([]),
      }),
    )
    .query(async ({ ctx, input }) => {
      // Derived: union of the center's + cardinal neighbors' window sectors,
      // minus everything the client already holds
      const windowLayouts = buildWindowLayoutBundle(input.center);
      const known = new Set(input.known);
      const wanted = [
        ...new Set(
          windowLayouts.flatMap((window) => window.entries.map((e) => e.sector)),
        ),
      ].filter((sector) => !known.has(sector));
      // Query
      const entries =
        wanted.length > 0
          ? await fetchSectorWindowEntries(ctx.drizzle, wanted)
          : new Map<number, never>();
      return {
        center: input.center,
        windowLayouts,
        entries: [...entries.values()].map((entry) => ({
          ...entry,
          map: packSectorMap(entry.map),
        })),
        missingSectors: wanted.filter((sector) => !entries.has(sector)),
      };
    }),

  /**
   * Load one immutable sector revision for content staff.
   */
  getSectorMapById: protectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      // Guard (kept before the query: the row carries a full scene we don't want to fetch for an unauthorized caller)
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (user.isBanned) throw serverError("FORBIDDEN", "You are banned");
      if (!canChangeContent(user.role)) throw serverError("FORBIDDEN", "Not allowed");
      // Query
      const map = await findSectorMapForGetSectorMapById(ctx.drizzle, input);
      if (!map) throw serverError("NOT_FOUND", "Map does not exist");
      return map;
    }),

  /** Saving, publishing and restoring all append a revision. A stale editor cannot replace a newer map. */
  saveSectorMap: protectedProcedure
    .input(
      z.object({
        map: mapSchema,
        latestVersion: z.int().nonnegative(),
        publish: z.boolean(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { map, publish } = input;
      const [user, registry, version, village, locations, routes, habitats, live] =
        await Promise.all([
          fetchUser(ctx.drizzle, ctx.userId),
          fetchTerrainRegistry(ctx.drizzle),
          getNextSectorMapVersion(ctx.drizzle, map.sector),
          findSectorBuildings(ctx.drizzle, map.sector),
          publish
            ? fetchPublicQuestLocations(ctx.drizzle, {
                fresh: true,
                includeScheduled: true,
              })
            : [],
          publish ? villageRoutes(ctx.drizzle) : [],
          publish ? listHuntingHabitats(ctx.drizzle) : [],
          publish ? fetchPublishedMapRevision(ctx.drizzle, map.sector) : undefined,
        ]);
      if (user.isBanned) return errorResponse("You are banned");
      if (!canChangeContent(user.role)) return errorResponse("Not allowed");
      const conflict =
        "Someone saved a newer version. Open History and review it before saving.";
      if (version !== input.latestVersion + 1) return errorResponse(conflict);
      const before = villageBuildings(village?.structures ?? []);
      const issue = buildingProblem(map, before, village?.type);
      if (issue) return errorResponse(issue);
      const validation = validateNormalizedSectorMap(map, registry);
      if (!validation.success)
        return errorResponse(validation.errors[0] ?? "Invalid sector map");
      const pinProblem = resourcePinProblem(map) ?? huntingSignProblem(map);
      if (pinProblem) return errorResponse(pinProblem);
      for (const { content } of habitats) {
        const lost = missingHuntTrail(map, content, live?.map);
        if (lost)
          return errorResponse(
            `Keep a reachable hunting sign for ${lost.name} in sector ${map.sector}, or disable the contract first.`,
          );
      }
      const removed = removedHuntTrails(live?.map, map);
      if (removed.length) {
        // A disabled or relocated offer keeps its habitat ID. If the contract
        // itself was removed, only its saved session still identifies the habitat.
        const missing = new Set(removed);
        const affected = new Set<string>();
        for (const { id, content } of habitats)
          for (const contract of content.contracts)
            if (missing.delete(contract.id)) affected.add(id);
        const owners = missing.size ? habitats.map((h) => h.id) : [...affected];
        if (await findHuntUsingRemovedTrail(ctx.drizzle, map.sector, owners, removed))
          return errorResponse(
            "An active hunt still needs this trail. Keep a reachable sign until the hunt ends.",
          );
      }
      for (const { route, name, requiredVillage, fields } of routes) {
        const problem =
          missingFieldPost(route, map.anchors, map.sector, fields) ??
          (village && usesEncounterPosts(requiredVillage, route, village)
            ? missingPost(route, map.anchors, village.id, fields)
            : undefined);
        if (problem) return errorResponse(`${name}: ${problem}`);
      }
      const problem = validateMapLocationTiles(
        locations.filter((location) => location.sector === map.sector),
        new Map([[map.sector, map]]),
      );
      if (problem) return errorResponse(problem);
      const id = nanoid();
      const now = new Date();
      try {
        await insertSectorMapVersion(
          ctx.drizzle,
          id,
          map,
          version,
          hashSectorMap(map),
          now,
          publish && !before.length ? ctx.userId : null,
        );
      } catch (error) {
        if (!isMysqlDuplicateKeyError(error)) throw error;
        return errorResponse(conflict);
      }
      // Stage a village revision as a draft until its entrances can go live with it.
      const moves = publish
        ? (map.buildings ?? []).flatMap((b) => {
            const prior = village?.structures.find((s) => s.id === b.id);
            return prior && (prior.longitude !== b.x || prior.latitude !== b.y)
              ? [{ ...prior, ...b }]
              : [];
          })
        : [];
      if (publish && village && before.length) {
        if (moves.length)
          await snapshotMissingBuildings(ctx.drizzle, map.sector, version, before);
        const result = await publishVillageMap(
          ctx.drizzle,
          id,
          village.id,
          ctx.userId,
          now,
          map.sector,
          before,
        );
        if (!result.rowsAffected)
          return errorResponse(
            "Village or version changed. Saved as a draft instead. Reopen it from History.",
          );
      }
      if (publish)
        await Promise.all([
          archiveOlderPublishedMaps(ctx.drizzle, now, map, version),
          village && moves.length
            ? logVillageLayout(ctx.drizzle, ctx.userId, village.name, moves)
            : undefined,
        ]);
      return {
        success: true,
        message: publish ? "Map published" : "Draft saved",
        ...getPublishedVillageUpdate(user.villageId, village?.id, moves),
        id,
        version,
      };
    }),

  /** Retire an unused draft without ever unpublishing a playable sector. */
  archiveSectorMap: protectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      // Guards
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (user.isBanned) return errorResponse("You are banned");
      if (!canChangeContent(user.role)) return errorResponse("Not allowed");

      // Mutation (rowsAffected doubles as the existence check)
      const result = await updateSectorMapForArchiveSectorMap(ctx.drizzle, input);
      if (result.rowsAffected === 0)
        return errorResponse("Only drafts can be archived");
      return { success: true, message: "Map archived" };
    }),
});

/** COMMON QUERIES WHICH ARE REUSED */

/**
 * Window layouts (pure topology, no DB) for a center sector and each of its
 * on-grid cardinal neighbors — the windows a player standing in `sector` can
 * see now or cross into next. The CENTER's layout is always first.
 */
const buildWindowLayoutBundle = (sector: number) => {
  const cardinals = getSectorNeighborIds(sector);
  return [sector, cardinals.north, cardinals.east, cardinals.south, cardinals.west]
    .filter((center) => center >= 0)
    .map((center) => ({ center, entries: buildSectorWindowLayout(center) }));
};

/**
 * Retire a sector's published maps below a version that has just gone live. Publishing
 * writes the new highest version first, so a failed write leaves the existing map live
 * and readers (fetchPublishedSectorMaps) pick the highest version while two overlap.
 * Only strictly-older rows are archived, so concurrent publishes never archive each
 * other: the highest published row survives and the sector always keeps a map.
 */
const archiveOlderPublishedMaps = async (
  client: DrizzleClient,
  now: Date,
  map: { sector: number },
  version: number,
) => {
  await archiveOlderPublishedSectorMaps(client, now, map, version);
  invalidatePublishedMapCache(map.sector);
};

/**
 * Next candidate version for a sector: max(version) + 1. The read and subsequent
 * write are separate; the unique (sector, version) index rejects a same-version
 * race, which callers report as a retryable conflict.
 */
const getNextSectorMapVersion = async (client: DrizzleClient, sector: number) => {
  const latest = await findSectorMapForGetNextSectorMapVersion(client, sector);
  return (latest?.version ?? 0) + 1;
};
