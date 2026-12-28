import type { ItemRarity } from "@/drizzle/constants";

/**
 * How far one group is ticked, among the shown stacks that can be ticked. `all` leaves
 * favorites out, because a group's tick skips them: a player ticks those by hand.
 */
export const tickState = <T extends Tickable>(
  shown: T[],
  selectedIds: string[],
  blockReason: (entry: T) => string | null,
  group: TickGroup,
): { state: "none" | "some" | "all"; ticked: number; total: number } => {
  const isTicked = (entry: T) => selectedIds.includes(entry.id);
  const stacks = shown.filter((entry) => isIn(group)(entry) && !blockReason(entry));
  const ticked = stacks.filter(isTicked).length;
  const others = stacks.filter((entry) => !entry.isFavorite);
  const isAll =
    ticked === stacks.length || (others.length > 0 && others.every(isTicked));
  return {
    state: ticked === 0 ? "none" : isAll ? "all" : "some",
    ticked,
    total: stacks.length,
  };
};

/**
 * Ticks a group's shown stacks in the order shown, leaving out favorites and blocked
 * stacks, until `limit` stacks are ticked in all. A group with nothing left to tick is
 * unticked instead, hand-ticked favorites included.
 */
export const toggleTickGroup = <T extends Tickable>(
  shown: T[],
  selectedIds: string[],
  blockReason: (entry: T) => string | null,
  group: TickGroup,
  limit: number,
): string[] => {
  const stacks = shown.filter(isIn(group));
  const added = stacks
    .filter(
      (entry) =>
        !entry.isFavorite && !blockReason(entry) && !selectedIds.includes(entry.id),
    )
    .slice(0, Math.max(0, limit - selectedIds.length))
    .map((entry) => entry.id);
  if (added.length > 0) return [...selectedIds, ...added];
  const inGroup = new Set(stacks.map((entry) => entry.id));
  return selectedIds.filter((id) => !inGroup.has(id));
};

/** Ticks or unticks one stack; a full selection takes no more. */
export const toggleTick = (selectedIds: string[], id: string, limit: number) =>
  selectedIds.includes(id)
    ? selectedIds.filter((entry) => entry !== id)
    : selectedIds.length < limit
      ? [...selectedIds, id]
      : selectedIds;

const isIn = (group: TickGroup) => (entry: Tickable) =>
  group === "ALL" || entry.item.rarity === group;

/** What one tick of the select panel covers: every stack shown, or those of a rarity. */
export type TickGroup = "ALL" | ItemRarity;

/** A stack as the select panel reads it. */
type Tickable = {
  id: string;
  isFavorite?: boolean | null;
  item: { rarity: ItemRarity };
};
