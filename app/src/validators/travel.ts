import { z } from "zod";
import {
  MAP_SECTOR_ID_MAX,
  MAP_SECTOR_ID_MIN,
  MAX_TRAVEL_PIN_LABEL_LENGTH,
  MAX_TRAVEL_PINS,
  SECTOR_HEIGHT,
  SECTOR_MAP_MAX_DIMENSION,
  SECTOR_WIDTH,
} from "@/drizzle/constants";
import { isValidSectorId } from "@/libs/sector-map/sector-ids";

export const sectorIdSchema = z.coerce
  .number()
  .int()
  .min(MAP_SECTOR_ID_MIN)
  .max(MAP_SECTOR_ID_MAX);

/** Authored maps vary in size. The published map determines the actual bounds. */
const sectorMapCoordinate = (error?: string) =>
  z.int({ error }).nonnegative(error).lt(SECTOR_MAP_MAX_DIMENSION, error);
export const sectorMapCoordinateSchema = sectorMapCoordinate();

/** Walking routes and speakers use the same tile bounds in the editor and save summary. */
const sectorError = `Sector must be a whole number from ${MAP_SECTOR_ID_MIN} to ${MAP_SECTOR_ID_MAX}.`;
export const questStop = z.strictObject({
  sector: z.int({ error: sectorError }).refine(isValidSectorId, sectorError),
  longitude: sectorMapCoordinate(
    `Longitude must be a whole number from 0 to ${SECTOR_MAP_MAX_DIMENSION - 1}.`,
  ),
  latitude: sectorMapCoordinate(
    `Latitude must be a whole number from 0 to ${SECTOR_MAP_MAX_DIMENSION - 1}.`,
  ),
});

/** A tile column inside a sector. */
export const sectorLongitudeSchema = z
  .int()
  .min(0)
  .max(SECTOR_WIDTH - 1);
/** A tile row inside a sector. */
export const sectorLatitudeSchema = z
  .int()
  .min(0)
  .max(SECTOR_HEIGHT - 1);

/** Accept the departure hint while deriving departure and landing from server state. */
export const startGlobalMoveSchema = z
  .strictObject({ sector: sectorIdSchema, curSector: sectorIdSchema.optional() })
  .transform(({ sector }) => ({ sector }));

/** Sector picker shared by the quick-travel and find-sector forms. */
export const sectorFormSchema = z.object({ sector: sectorIdSchema });
export type SectorFormInput = z.input<typeof sectorFormSchema>;
export type SectorForm = z.infer<typeof sectorFormSchema>;

/** Coordinates in an authored sector; map bounds and walkability are checked on arrival. */
export const travelLocationSchema = z.object({
  sector: sectorIdSchema,
  longitude: z.coerce.number().int().nonnegative().optional(),
  latitude: z.coerce.number().int().nonnegative().optional(),
});
/** A trip asked for on the travel page; `confirmed` when the control that asked named it. */
export const travelRequestSchema = travelLocationSchema.extend({
  readerQuestId: z.string().min(1).max(64).optional(),
});
export type TravelRequest = z.infer<typeof travelRequestSchema> & {
  confirmed?: boolean;
};

/**
 * The travel page's link to a place. The page asks before setting out unless the control
 * that followed it recorded it in `confirmedTravelHrefAtom`.
 */
export const getTravelHref = (location: {
  sector?: number;
  longitude?: number;
  latitude?: number;
  readerQuestId?: string;
}) => {
  if (location.sector === undefined) return "/travel";
  const params = new URLSearchParams({ sector: String(location.sector) });
  if (location.longitude !== undefined && location.latitude !== undefined) {
    params.set("longitude", String(location.longitude));
    params.set("latitude", String(location.latitude));
    if (location.readerQuestId) params.set("reader", location.readerQuestId);
  }
  return `/travel?${params}`;
};

export const travelPinSchema = travelLocationSchema.extend({
  longitude: z.number().int().nonnegative(),
  latitude: z.number().int().nonnegative(),
  label: z.string().trim().min(1).max(MAX_TRAVEL_PIN_LABEL_LENGTH),
});
export type TravelPin = z.infer<typeof travelPinSchema>;

/** Browser presentation metadata; the matching profile deadline remains authoritative. */
export const globeJourneySchema = z.object({
  userId: z.string().min(1),
  fromSector: sectorIdSchema,
  toSector: sectorIdSchema,
  finishAt: z.number().int().positive(),
  durationMs: z.number().int().nonnegative(),
});
export type GlobeJourney = z.infer<typeof globeJourneySchema>;

/** Reads stored pins one by one, so a single stale or invalid pin does not drop the rest. */
export const parseTravelPins = (stored: unknown): TravelPin[] =>
  (Array.isArray(stored) ? stored : [])
    .flatMap((entry) => {
      const parsed = travelPinSchema.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    })
    .slice(0, MAX_TRAVEL_PINS);
