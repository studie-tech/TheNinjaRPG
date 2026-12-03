import type { Metadata } from "next";
import { cache } from "react";
import { buildMetadata, metaDescription, noindexMetadata } from "@/libs/seo";
import { fetchItem } from "@/queries/item";
import { drizzleDB } from "@/server/db";
import { capitalizeFirstLetter, indefiniteArticle } from "@/utils/string";

type Props = { params: Promise<{ itemid: string }> };

/**
 * Shared between generateMetadata and the render so each request hits the DB once.
 * Hidden entries are treated as missing: `hidden` gates unreleased content to staff,
 * and this route is public, so serving one would disclose it to anyone with the id.
 */
export const getItem = cache(async (id: string) => {
  const item = await fetchItem(drizzleDB, id);
  return item && !item.hidden ? item : undefined;
});

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { itemid } = await props.params;
  const item = await getItem(itemid);
  if (!item) return noindexMetadata("Item Not Found");
  const name = item.name.trim();
  const type = capitalizeFirstLetter(item.itemType);
  const rarity = capitalizeFirstLetter(item.rarity);
  const label =
    item.itemType === "COOKING"
      ? "cooking ingredient"
      : item.itemType === "OTHER"
        ? "item"
        : type.toLowerCase();
  const description = metaDescription(
    item.description,
    `${name} is ${indefiniteArticle(rarity)} ${rarity.toLowerCase()} ${label} in TheNinja-RPG.`,
  );
  return buildMetadata({
    title: `${name} - Item`,
    description:
      description.length < 50
        ? `${description} View requirements and effects in the item reference.`
        : description,
    path: `/manual/item/${itemid}`,
    image: item.image || undefined,
    type: "article",
  });
}
