import { notFound } from "next/navigation";
import ContentDetail from "@/layout/ContentDetail";
import { fetchGuideForContent } from "@/queries/guide";
import { getItem } from "@/screens/manual/item/ItemDetailScreen.metadata";
import { drizzleDB } from "@/server/db";

/** Render the manual item screen independently of its route adapter. */
export async function ItemDetailScreen(props: Props) {
  const { itemid } = props.params;
  const [item, guide] = await Promise.all([
    getItem(itemid),
    fetchGuideForContent(drizzleDB, "item", itemid),
  ]);
  if (!item) notFound();
  return (
    <ContentDetail
      item={item}
      title={item.name}
      subtitle={`${item.rarity.toLowerCase()} ${item.itemType.toLowerCase()}`}
      backHref="/manual/item"
      showEdit="item"
      guide={guide ? { href: `/guide/${guide.slug}`, title: guide.title } : undefined}
    />
  );
}

type Props = { params: { itemid: string } };
