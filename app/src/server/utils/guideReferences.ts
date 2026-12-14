import type { GuideArticle } from "@/drizzle/schema";
import { SHARED_COOLDOWN_GROUPS } from "@/libs/combat/sharedCooldown";
import { getGuideConstantReferences } from "@/libs/guide/references";
import {
  type GuideReferenceTable,
  getGuideAuthoredJutsuIds,
  hasGuideReferenceTable,
  refreshGuideReferenceTables,
} from "@/libs/guide/referenceTables";
import { WAR_RULE_ENABLED_LABEL, WAR_RULE_GROUPS } from "@/libs/objectiveWar";
import { fetchGuideAuctionCatalog, fetchGuideJutsuCatalog } from "@/queries/guide";
import { fetchJutsuEquipLimits } from "@/queries/jutsuEquipLimit";
import { fetchSharedCooldowns } from "@/queries/sharedCooldown";
import type { DrizzleClient } from "@/server/db";
import { fetchWarRules } from "@/server/utils/objectiveWar";

/** Load only the reference definitions needed by this article; all independent reads start together. */
export const fetchGuideReferenceTables = async (
  client: DrizzleClient,
  article: Pick<GuideArticle, "slug" | "content" | "relatedBloodlineId">,
): Promise<GuideReferenceTable[]> => {
  const linkedIds = getGuideAuthoredJutsuIds(article.content);
  const [prices, cooldowns, limits, rules, jutsus] = await Promise.all([
    article.slug === "auction-house-pricing-list"
      ? fetchGuideAuctionCatalog(client)
      : null,
    article.slug === "global-cooldown" ? fetchSharedCooldowns(client) : null,
    article.slug === "global-cooldown" ? fetchJutsuEquipLimits(client) : null,
    article.slug === "warsystem" ? fetchWarRules(client) : null,
    article.relatedBloodlineId || linkedIds.length
      ? fetchGuideJutsuCatalog(client, article.relatedBloodlineId, linkedIds)
      : null,
  ]);
  const tables = getGuideConstantReferences(article.slug);
  if (prices)
    tables.push({
      key: "auction-prices",
      title: "Current item auction bounds",
      columns: [
        "Item",
        "Rarity",
        "Minimum ryo per item",
        "Maximum ryo per item",
        "Tradable",
      ],
      rows: prices.map((row) => [
        { text: row.name, href: `/manual/item/${row.id}` },
        row.rarity,
        row.auctionMinPrice ?? "Not set",
        row.auctionMaxPrice ?? "Not set",
        row.canBeTraded ? "Yes" : "No",
      ]),
    });
  if (cooldowns)
    tables.push({
      key: "shared-cooldowns",
      title: "Current shared cooldown values",
      columns: ["Tag", "Rounds"],
      rows: cooldowns.map((row) => [row.tag, row.rounds]),
    });
  if (cooldowns)
    tables.push({
      key: "cooldown-groups",
      title: "Tags sharing a cooldown bucket",
      columns: ["Tags"],
      rows: SHARED_COOLDOWN_GROUPS.map((group) => [group.join(" / ")]),
    });
  if (limits)
    tables.push({
      key: "equip-limits",
      title: "Jutsu category equip limits",
      columns: ["Category", "Normal", "Ranked"],
      rows: limits.map((row) => [
        row.category,
        row.unrankedMaxEquipped ?? "No separate cap",
        row.rankedMaxEquipped ?? "No separate cap",
      ]),
    });
  if (rules)
    tables.push({
      key: "war-rules",
      title: "Rules for newly approved objective wars",
      columns: ["Rule", "Value"],
      rows: [
        [WAR_RULE_ENABLED_LABEL, rules.enabled ? "Enabled" : "Disabled"],
        ...WAR_RULE_GROUPS.flatMap((group) =>
          group.fields.map(({ name, label }) => [label, rules[name]]),
        ),
      ],
    });
  if (jutsus || hasGuideReferenceTable(article.content, "jutsu-effects"))
    tables.push({
      key: "jutsu-effects",
      title: "Current jutsu definitions",
      columns: ["Jutsu", "Base AP", "Own cooldown", "Effects before potency modifiers"],
      rows: (jutsus ?? []).map((row) => [
        { text: row.name, href: `/manual/jutsu/${row.id}` },
        row.actionCostPerc,
        row.cooldown,
        row.effects
          .map(
            (effect) =>
              `${effect.type}: ${effect.power} + ${effect.powerPerLevel} per jutsu level; ${effect.calculation}; target ${effect.target}; ${effect.rounds ?? "persistent"} rounds${effect.instant ? "; instant" : ""}`,
          )
          .join(" · "),
      ]),
    });
  return tables;
};

/** Hydrate managed table snapshots without writing over editable prose or changing article dates. */
export const withGuideReferences = async <
  T extends Pick<GuideArticle, "slug" | "content" | "relatedBloodlineId">,
>(
  client: DrizzleClient,
  article: T,
): Promise<T> => ({
  ...article,
  content: refreshGuideReferenceTables(
    article.content,
    await fetchGuideReferenceTables(client, article),
  ),
});
