import { notFound } from "next/navigation";
import {
  AUCTION_HOUSE_MIN_LEVEL,
  MAX_PLAYER_LEVEL,
  PET_TASK_MIN_RANK,
} from "@/drizzle/constants";
import ContentDetail from "@/layout/ContentDetail";
import Link from "@/layout/Link";
import { fetchGuideForContent } from "@/queries/guide";
import { getItem } from "@/screens/manual/item/ItemDetailScreen.metadata";
import { drizzleDB } from "@/server/db";
import { findManualResourceSources } from "@/server/utils/fieldResources";

/** Render the manual item screen independently of its route adapter. */
export async function ItemDetailScreen(props: Props) {
  const { itemid } = props.params;
  const definition = getItem(itemid);
  const [item, guide, sources] = await Promise.all([
    definition,
    fetchGuideForContent(drizzleDB, "item", itemid),
    definition.then((item) => (item ? findManualResourceSources(drizzleDB, item) : [])),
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
    >
      {sources.length > 0 && (
        <section className="mt-4 space-y-2 border-t pt-3">
          <h3 className="font-bold">Where to gather</h3>
          <p>
            As a Gatherer, open{" "}
            <Link className="font-bold underline" href="/occupation">
              Jobs
            </Link>{" "}
            and choose a destination. Follow Resources on the sector map and stay on the
            tile until you select Collect.
          </p>
          {sources.map((source) => (
            <p key={source.id}>
              <strong>{source.name}</strong> · Minimum Gathering rank {source.rank[0]}
              {source.village && <> · {source.village}</>}
              {(source.minLevel > 1 || source.maxLevel < MAX_PLAYER_LEVEL) && (
                <>
                  {" "}
                  · Levels {source.minLevel}–{source.maxLevel}
                </>
              )}
              <br />
              {source.dispatchRank ? (
                <>
                  An eligible rank {PET_TASK_MIN_RANK}+ companion may bring this back
                  {source.dispatchRank !== source.rank && (
                    <> from Gathering rank {source.dispatchRank[0]}</>
                  )}
                  .
                </>
              ) : (
                <>Collect this material in person on this quest.</>
              )}
            </p>
          ))}
          {item.canBeTraded && (
            <p>
              From level {AUCTION_HOUSE_MIN_LEVEL}, check the{" "}
              <Link className="font-bold underline" href="/auctionhouse">
                Auction House
              </Link>{" "}
              for sellers, even without a job.
            </p>
          )}
        </section>
      )}
    </ContentDetail>
  );
}

type Props = { params: { itemid: string } };
