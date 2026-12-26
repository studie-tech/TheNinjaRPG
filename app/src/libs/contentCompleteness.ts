import { NonBattleItemTypes } from "@/drizzle/constants";
import type { GameAsset } from "@/drizzle/schema";
import type { ZodAllTags } from "@/validators/combat";

/** Item-level battle exclusion; such items need no effects or effect assets. */
export const isNonBattleItem = (item: {
  preventBattleUsage?: boolean | null;
  itemType?: string | null;
}) =>
  !!item.preventBattleUsage ||
  (NonBattleItemTypes as readonly (string | null | undefined)[]).includes(
    item.itemType,
  );

/** Whether any effect has a visual configured. */
export const hasEffectGraphics = (effects: ZodAllTags[]) =>
  effects.some(
    (e) =>
      e.appearAnimation ||
      e.projectileAnimation ||
      e.disappearAnimation ||
      e.staticAnimation ||
      e.staticAssetPath,
  );

/** Index playable sounds in the visible asset list once for the whole table. */
export const effectSfxIds = (
  assets: readonly Pick<GameAsset, "id" | "type" | "url">[] | undefined,
) => {
  if (!assets) return undefined;
  const ids = new Set<string>();
  for (const asset of assets) {
    if (asset.type === "SFX" && asset.url.trim()) ids.add(asset.id);
  }
  return ids;
};

/** Require one sound overall and resolve every configured cue once the list loads. */
export const hasEffectSfx = (
  effects: ZodAllTags[],
  available: ReadonlySet<string> | undefined,
) => {
  let configured = false;
  for (const effect of effects) {
    for (const id of [effect.appearSfx, effect.disappearSfx]) {
      if (!id) continue;
      if (available && !available.has(id)) return false;
      configured = true;
    }
  }
  return configured;
};

/** Whether any effect references a visual asset id missing from `assetIds`. */
export const hasInvalidEffectAssets = (
  effects: ZodAllTags[],
  assetIds: ReadonlySet<string>,
) =>
  effects.some((e) =>
    [
      e.appearAnimation,
      e.projectileAnimation,
      e.disappearAnimation,
      e.staticAnimation,
      e.staticAssetPath,
    ].some((v) => !!v && !assetIds.has(v)),
  );

/** Rows per key in first-seen order; rows without a key count as "N/A". */
export const countBy = <T>(
  rows: readonly T[] | undefined,
  keyOf: (row: T) => string | null | undefined,
) =>
  rows?.reduce<Record<string, number>>((acc, row) => {
    const key = keyOf(row) || "N/A";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

/** Effects per type and calculation, with the most used effect type first. */
export const countEffectCalculations = (
  rows: readonly { effects: ZodAllTags[] }[] | undefined,
) => {
  if (!rows) return undefined;
  const counts: Record<string, Record<string, number>> = {};
  for (const { effects } of rows) {
    for (const effect of effects) {
      const calculation = effect.calculation || "static";
      const calculations = counts[effect.type] ?? {};
      counts[effect.type] = calculations;
      calculations[calculation] = (calculations[calculation] || 0) + 1;
    }
  }
  return Object.fromEntries(
    Object.entries(counts)
      .map(([effectType, calculations]) => ({
        effectType,
        calculations,
        total: Object.values(calculations).reduce((sum, count) => sum + count, 0),
      }))
      .sort((a, b) => b.total - a.total)
      .map(({ effectType, calculations }) => [effectType, calculations]),
  );
};
