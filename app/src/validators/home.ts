import { z } from "zod";
import {
  HOME_FLOOR_TILES,
  HOME_FURNITURE_MAX_PLACEMENTS,
  HOME_FURNITURE_POSITION_MAX,
  HOME_FURNITURE_POSITION_MIN,
  HOME_FURNITURE_ROTATIONS,
  HOME_MAX_ROOMS,
  HOME_ROOM_IDS,
  HOME_ROOM_NAME_MAX_LENGTH,
  HOME_WALL_PAINTS,
  HomeTypes,
} from "@/drizzle/constants";
import { objectKeys } from "@/utils/typeutils";

/**
 * Characters nobody sees go first, so that what is left can be trimmed. Those that hold one
 * emoji together stay: a joiner between two, and the letters behind the flag of a region.
 */
const cleanHomeRoomName = (name: string) =>
  name
    .replace(
      /(\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*\u200D(?=\p{Extended_Pictographic})|\u{1F3F4}[\u{E0061}-\u{E007A}]{5}\u{E007F})|[\p{Cc}\p{Cf}]/gu,
      "$1",
    )
    .trim();
/** What a player sees as one character: a flag, an emoji of several, a letter with its marks. */
const SEEN_CHARACTERS =
  /\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\p{M}\p{Emoji_Modifier}\u{E0061}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}[\p{M}\p{Emoji_Modifier}]*)*|.\p{M}*/gsu;
/**
 * A cleaned name as long as the schema takes it, which counts code points. A field can count
 * whole emoji instead. What does not fit goes as a whole character.
 */
export const fitHomeRoomName = (name: string) => {
  let fitting = "";
  for (const character of cleanHomeRoomName(name).match(SEEN_CHARACTERS) ?? []) {
    if ([...fitting, ...character].length > HOME_ROOM_NAME_MAX_LENGTH) break;
    fitting += character;
  }
  return fitting.trim();
};
/**
 * A name still being typed, as long as the schema takes it. What does not fit goes before the
 * caret, where it was typed, as whole characters. Null when everything fits.
 */
export const cutTypedRoomName = (name: string, caret: number) => {
  const after = name.slice(caret);
  const before: string[] = name.slice(0, caret).match(SEEN_CHARACTERS) ?? [];
  const isTooLong = () =>
    [...before.join(""), ...after].length > HOME_ROOM_NAME_MAX_LENGTH;
  if (!isTooLong()) return null;
  while (before.length && isTooLong()) before.pop();
  const kept = before.join("");
  return { name: kept + after, caret: kept.length };
};
const homeRoomNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(HOME_ROOM_NAME_MAX_LENGTH)
  .refine(
    (name) => cleanHomeRoomName(name) === name,
    "Room names cannot contain control characters.",
  );

/** Placement belongs to one UserItem row, so multiple copies of the same content item remain independent. */
export const homePlacementSchema = z.strictObject({
  id: z.string().min(1).max(191),
  x: z.number().min(HOME_FURNITURE_POSITION_MIN).max(HOME_FURNITURE_POSITION_MAX),
  y: z.number().min(HOME_FURNITURE_POSITION_MIN).max(HOME_FURNITURE_POSITION_MAX),
  /** Clockwise quarter turns select content-authored views, rather than transforming a sprite. */
  rotation: z.union(HOME_FURNITURE_ROTATIONS.map((rotation) => z.literal(rotation))),
  /** Omitted room IDs use the main room so existing saved coordinates keep their meaning. */
  room: z.enum(HOME_ROOM_IDS).optional(),
});
export type HomePlacement = z.infer<typeof homePlacementSchema>;

/** Inventory ownership and geometry are checked against the server snapshot. */
export const homeLayoutSchema = z
  .array(homePlacementSchema)
  .max(HOME_FURNITURE_MAX_PLACEMENTS * HOME_MAX_ROOMS)
  .refine(
    (placements) =>
      HOME_ROOM_IDS.every(
        (room) =>
          placements.filter((placement) => (placement.room ?? "main") === room)
            .length <= HOME_FURNITURE_MAX_PLACEMENTS,
      ),
    "Each room has reached its furniture display limit",
  )
  .refine(
    (placements) =>
      new Set(placements.map((placement) => placement.id)).size === placements.length,
    "Each furniture instance can only be placed once",
  );

/** Layout and finishes share the home tier and revision guard; omitted styles preserve saved finishes. */
export const homeFurnitureSaveInputSchema = z.strictObject({
  homeType: z.enum(HomeTypes),
  revision: z.int().nonnegative(),
  placements: homeLayoutSchema,
  styles: z
    .array(
      z.strictObject({
        room: z.enum(HOME_ROOM_IDS),
        /** Omitted while the walls keep the colour of the painting. */
        paint: z.enum(objectKeys(HOME_WALL_PAINTS)).optional(),
        floor: z.enum(objectKeys(HOME_FLOOR_TILES)),
        /** The player's own name for the room; only its owner sees it. */
        name: homeRoomNameSchema.optional(),
      }),
    )
    .max(HOME_MAX_ROOMS)
    .optional(),
});
/** Paint and flooring belong to a stable room identity independently of its placed furniture. */
export type HomeRoomStyle = NonNullable<
  z.infer<typeof homeFurnitureSaveInputSchema>["styles"]
>[number];
export const homeUpgradeInputSchema = z.object({ homeType: z.enum(HomeTypes) });
