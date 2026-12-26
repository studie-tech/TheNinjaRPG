import { getTableColumns, SQL, type Table } from "drizzle-orm";
import { z } from "zod";
import type { ContentProposalEntityType, ItemType } from "@/drizzle/constants";
import {
  badge,
  bloodline,
  gameAsset,
  item,
  jutsu,
  quest,
  title,
  userData,
} from "@/drizzle/schema";
import { splashSchema } from "@/validators/splash";
import {
  newBadgeValues,
  newBloodlineValues,
  newGameAssetValues,
  newItemValues,
  newJutsuValues,
  newQuestValues,
  newTitleValues,
  newUserDataValues,
} from "./defaults";

/** Mirror static column defaults without executing SQL or creating an editor placeholder.
 * Generated timestamps and IDs are never included in the editable proposal fields. */
const draftRow = <T extends Table>(table: T, values: T["$inferInsert"]) => {
  const defaults = Object.entries(getTableColumns(table)).map(([key, column]) => {
    const value = column.default;
    if (value instanceof SQL)
      return [
        key,
        column.dataType === "date"
          ? new Date()
          : column.dataType === "json"
            ? []
            : null,
      ];
    return [key, value ?? null];
  });
  return { ...Object.fromEntries(defaults), ...values } as T["$inferSelect"];
};

/** Empty IDs denote an unsaved form and are converted to null at the proposal boundary. */
export function newContentDraft(
  type: ContentProposalEntityType,
  itemType: ItemType,
  userId: string,
  revision?: { entityId: string | null; fields: Record<string, unknown> },
) {
  const id = revision?.entityId ?? "";
  const fields = revision?.fields ?? {};
  switch (type) {
    case "JUTSU":
      return {
        type: type as typeof type,
        row: draftRow(jutsu, { ...newJutsuValues(""), name: "", ...fields, id }),
      };
    case "ITEM":
      return {
        type: type as typeof type,
        row: {
          ...draftRow(item, {
            ...newItemValues("", { type: itemType }),
            name: "",
            battleDescription: "",
            ...fields,
            id,
          }),
          craftingRequirements: relationRows
            .parse(fields.craftingRequirements)
            .flatMap(({ ids, number }) =>
              ids.map((requirementItemId) => ({ requirementItemId, quantity: number })),
            ),
        },
      };
    case "QUEST":
      return {
        type: type as typeof type,
        row: draftRow(quest, { ...newQuestValues(""), name: "", ...fields, id }),
      };
    case "BLOODLINE":
      return {
        type: type as typeof type,
        row: draftRow(bloodline, {
          ...newBloodlineValues(""),
          name: "",
          ...fields,
          id,
        }),
      };
    case "BADGE":
      return {
        type: type as typeof type,
        row: draftRow(badge, { ...newBadgeValues(""), name: "", ...fields, id }),
      };
    case "TITLE":
      return {
        type: type as typeof type,
        row: draftRow(title, { ...newTitleValues(""), name: "", ...fields, id }),
      };
    case "GAME_ASSET":
      return {
        type: type as typeof type,
        row: draftRow(gameAsset, {
          ...newGameAssetValues("", { userId }),
          name: "",
          ...fields,
          id,
        }),
      };
    case "AI":
      return {
        type: type as typeof type,
        row: {
          ...draftRow(userData, {
            ...newUserDataValues(""),
            username: "",
            ...fields,
            userId: id,
          }),
          items: relationRows
            .parse(fields.items)
            .flatMap(({ ids, number }) =>
              ids.map((itemId) => ({ itemId, dropChancePerc: number })),
            ),
          jutsus: z
            .array(z.string())
            .default([])
            .parse(fields.jutsus)
            .map((jutsuId) => ({ jutsuId })),
        },
      };
    case "SPLASH": {
      const result = splashSchema.safeParse(fields);
      return result.success
        ? {
            type: type as typeof type,
            row: result.data,
            entityId: revision?.entityId ?? null,
          }
        : null;
    }
  }
}

/** Item recipes and AI drops use grouped IDs in a proposal and one row per ID in the editors. */
const relationRows = z
  .array(z.object({ ids: z.array(z.string()), number: z.number() }))
  .default([]);
