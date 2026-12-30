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
import {
  findManualHuntingSources,
  findManualResourceSources,
} from "@/server/utils/fieldResources";
import { capitalizeFirstLetter } from "@/utils/string";
import { formatHoursMinutes } from "@/utils/time";

/** Render the manual item screen independently of its route adapter. */
export async function ItemDetailScreen(props: Props) {
  const { itemid } = props.params;
  const definition = getItem(itemid);
  const [item, guide, sources, hunts] = await Promise.all([
    definition,
    fetchGuideForContent(drizzleDB, "item", itemid),
    definition.then((item) => (item ? findManualResourceSources(drizzleDB, item) : [])),
    definition.then((item) => (item ? findManualHuntingSources(drizzleDB, item) : [])),
  ]);
  if (!item) notFound();
  const market = item.canBeTraded && (
    <p>
      From level {AUCTION_HOUSE_MIN_LEVEL}, check the{" "}
      <Link className="font-bold underline" href="/auctionhouse">
        Auction House
      </Link>{" "}
      for sellers, even without a job.
    </p>
  );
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
            and choose a destination. On the sector map, open Resources or tap the
            nearby resource name. Choose Walk, then Gather or Mine. Stay on the tile
            until you can select Collect.
          </p>
          {sources.map((source) => (
            <p key={source.id}>
              <strong>{source.name}</strong> · Minimum Gathering rank {source.rank[0]}
              {source.characterRank && source.characterRank !== "STUDENT" && (
                <> · {capitalizeFirstLetter(source.characterRank)} or higher</>
              )}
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
                <>Collect this material in person at the site.</>
              )}
            </p>
          ))}
          {!hunts.length && market}
        </section>
      )}
      {hunts.length > 0 && (
        <section className="mt-4 space-y-2 border-t pt-3">
          <h3 className="font-bold">Where to hunt</h3>
          <p>
            Choose Hunter in{" "}
            <Link className="font-bold underline" href="/occupation">
              Jobs
            </Link>
            . In the habitat, use Find tracks, then Track. Follow the paw prints with
            Approach and select Hunt to fight.
          </p>
          {hunts.map((hunt) => (
            <p key={hunt.id}>
              <strong>{hunt.name}</strong> · {hunt.habitat}
              {hunt.rank !== "NONE" && <> · Minimum Hunting rank {hunt.rank[0]}</>}
              <br />
              {hunt.sectors.map((sector, i) => (
                <span key={sector}>
                  {i > 0 && ", "}
                  <Link
                    className="font-bold underline"
                    href={`/travel?sector=${sector}`}
                  >
                    Sector {sector}
                  </Link>
                </span>
              ))}
              {" · "}
              {hunt.sign}
              <br />
              Base yield per win ·{" "}
              {hunt.rewards
                .map((r) => `${r.quantity} × ${item.name} (${r.chance}%)`)
                .join(", ")}
              <br />
              Cooldown after {hunt.hunts} {hunt.hunts === 1 ? "win" : "wins"} ·{" "}
              {formatHoursMinutes(hunt.cooldownSeconds)}
            </p>
          ))}
          {market}
        </section>
      )}
    </ContentDetail>
  );
}

type Props = { params: { itemid: string } };
