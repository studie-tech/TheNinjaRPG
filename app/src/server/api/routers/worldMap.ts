import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { getMoveStructureUserUpdate } from "@/deltas/worldMap";
import {
  COMBAT_BIOMES,
  SECTOR_MAP_MAX_DIMENSION,
  SECTOR_MAP_VERSION,
  SectorMapStatuses,
} from "@/drizzle/constants";
import { sectorMap } from "@/drizzle/schema";
import { packSectorMap } from "@/libs/sector-map/packing";
import { SECTOR_MAP_OBJECT_TYPES, SECTOR_MAP_ZONES } from "@/libs/sector-map/types";
import { validateNormalizedSectorMap } from "@/libs/sector-map/validation";
import {
  isVillageStructurePlacementAllowed,
  usesVillageWalls,
} from "@/libs/sector-map/village-walls";
import { fetchUser } from "@/queries/profile";
import {
  archiveOlderPublishedSectorMaps,
  fetchTerrainRegistry,
  findSectorMapForGetNextSectorMapVersion,
  findSectorMapForGetSectorMapById,
  findVillageStructureForMoveStructure,
  insertActionLogForMoveStructure,
  insertSectorMapVersion,
  listSectorMapForListSectorMaps,
  updateSectorMapForArchiveSectorMap,
  updateVillageStructureForMoveStructure,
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
  fetchPublishedSectorMaps,
  fetchSectorWindowEntries,
  getSectorNeighborIds,
  hashSectorMap,
  invalidatePublishedMapCache,
} from "@/server/utils/sectorMap";
import { isFirstPartyMediaUrl } from "@/utils/image";
import { canChangeContent } from "@/utils/permissions";
import { sectorIdSchema as sectorSchema } from "@/validators/travel";
import { userDeltaResponseSchema } from "@/validators/userCache";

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
  anchors: z.array(z.object({ ...cell, key })).max(maxTiles),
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
      const [user, registry, version, locations] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchTerrainRegistry(ctx.drizzle),
        getNextSectorMapVersion(ctx.drizzle, map.sector),
        publish
          ? fetchPublicQuestLocations(ctx.drizzle, {
              fresh: true,
              includeScheduled: true,
            })
          : [],
      ]);
      if (user.isBanned) return errorResponse("You are banned");
      if (!canChangeContent(user.role)) return errorResponse("Not allowed");
      const conflict =
        "Someone saved a newer version. Open History and review it before saving.";
      if (version !== input.latestVersion + 1) return errorResponse(conflict);
      const validation = validateNormalizedSectorMap(map, registry);
      if (!validation.success)
        return errorResponse(validation.errors[0] ?? "Invalid sector map");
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
          publish ? ctx.userId : null,
        );
      } catch (error) {
        if (!isMysqlDuplicateKeyError(error)) throw error;
        return errorResponse(conflict);
      }
      if (publish) await archiveOlderPublishedMaps(ctx.drizzle, now, map, version);
      return {
        success: true,
        message: publish ? "Map published" : "Draft saved",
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

  /**
   * Admin drag-and-drop relocation of a village structure. Validates the
   * target tile is inside the sector's published map bounds and unoccupied,
   * then guards the UPDATE on the structure's previously-read position
   * (compare-and-swap) to reject stale moves, and only writes the actionLog
   * audit entry if the move actually happened.
   */
  moveStructure: protectedProcedure
    .input(
      z.object({
        structureId: z.string().min(1),
        longitude: z.number().int().min(0),
        latitude: z.number().int().min(0),
      }),
    )
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Query + guard (parallel: the user fetch and the structure lookup keyed
      // on input.structureId — no dependency between them)
      const [user, structure] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findVillageStructureForMoveStructure(ctx.drizzle, input),
      ]);
      if (user.isBanned) return errorResponse("You are banned");
      if (!canChangeContent(user.role)) return errorResponse("Not allowed");
      if (!structure?.village) return errorResponse("Structure not found");

      // Guards: the target tile must be inside the sector's published map bounds
      // and not already occupied by another structure (the map read depends on
      // the structure's sector)
      const maps = await fetchPublishedSectorMaps(ctx.drizzle, [
        structure.village.sector,
      ]);
      const map = maps.get(structure.village.sector);
      if (!map) return errorResponse("The village sector has no published map");
      if (input.longitude >= map.width || input.latitude >= map.height) {
        return errorResponse(
          `Target tile is outside the ${map.width}x${map.height} sector map`,
        );
      }
      if (
        usesVillageWalls(structure.village.type) &&
        !isVillageStructurePlacementAllowed(map, {
          x: input.longitude,
          y: input.latitude,
        })
      ) {
        return errorResponse(
          "Structures must stay at least three hexes away from the sector border",
        );
      }
      const occupant = structure.village.structures.find(
        (candidate) =>
          candidate.id !== structure.id &&
          candidate.longitude === input.longitude &&
          candidate.latitude === input.latitude,
      );
      if (occupant) {
        return errorResponse(`That tile is already occupied by ${occupant.name}`);
      }

      const from = `(${structure.longitude}, ${structure.latitude})`;
      const to = `(${input.longitude}, ${input.latitude})`;
      // CAS on the previously-read position rejects a stale move: if the row was
      // deleted or moved since we read it, the update matches nothing and we skip
      // the audit log rather than record a move that never happened.
      const moved = await updateVillageStructureForMoveStructure(
        ctx.drizzle,
        input,
        structure,
      );
      if (moved.rowsAffected === 0) {
        return errorResponse(
          "The structure changed since you loaded it; reload and try again",
        );
      }
      await insertActionLogForMoveStructure(ctx.drizzle, ctx, structure, from, to);
      return {
        success: true,
        message: `${structure.name} moved to ${to}`,
        ...getMoveStructureUserUpdate({
          userVillageId: user.villageId,
          structureVillageId: structure.villageId,
          structureId: structure.id,
          inputLongitude: input.longitude,
          inputLatitude: input.latitude,
        }),
      };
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
