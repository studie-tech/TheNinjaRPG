"use client";

import { api } from "@/app/_trpc/client";
import type { Item } from "@/drizzle/schema";
import { KessenPackRules } from "@/layout/ItemWithEffects";
import { cardDetailRows, goodDetailRows, goodUse } from "@/libs/itemStats";
import { cardTextPlain } from "@/libs/kessen/text";
import { cardDataSchema } from "@/validators/itemCard";

/** What a good is for, in a sentence, over what matters for its kind. */
export function GoodDetails({
  item,
  evolutions,
}: {
  item: Item;
  /** Names of the items it can evolve into. */
  evolutions: string[];
}) {
  const { data: itemNames } = api.item.getAllNames.useQuery(undefined, {
    enabled: !!item.farmYieldItemId || !!item.farmExtractSeedItemId,
    staleTime: 5 * 60 * 1000,
  });
  const { data: bloodlines } = api.bloodline.getAllNames.useQuery(undefined, {
    enabled: !!item.bloodlineId,
  });
  const { data: skills } = api.skillTree.getAllNames.useQuery(undefined, {
    enabled: !!item.requiredSkillId,
  });
  const use = goodUse(
    item,
    itemNames?.find(({ id }) => id === item.farmYieldItemId)?.name,
  );
  return (
    <>
      {use && <p className={TEXT}>{use}</p>}
      <DetailRows
        rows={goodDetailRows(item, {
          bloodline: bloodlines?.find(({ id }) => id === item.bloodlineId)?.name,
          skill: skills?.find(({ id }) => id === item.requiredSkillId)?.name,
          extractedSeed: itemNames?.find(({ id }) => id === item.farmExtractSeedItemId)
            ?.name,
          evolutions,
        })}
      />
    </>
  );
}

/** A Kessen card's stats and rules in words, below its face. */
export function CardDetails({ item }: { item: Item }) {
  const card = cardDataSchema.safeParse(item.cardData).data;
  if (!card) return <p className={TEXT}>Card stats are not available.</p>;
  return (
    <>
      <DetailRows rows={cardDetailRows(card, item.canBeTraded)} />
      {/* A leader's description already names and explains its ability. */}
      {card.abilities.length > 0 && card.kind !== "LEADER" && (
        <p className="text-scaled-12.5/17">{cardTextPlain(card)}</p>
      )}
      {card.flavor && card.flavor.trim() !== item.description.trim() && (
        <p className={`${TEXT} italic`}>{card.flavor}</p>
      )}
    </>
  );
}

/** A card pack's guarantees, in the words the Card Hall uses, with the way to its odds. */
export function PackDetails({ item }: { item: Item }) {
  return (
    <KessenPackRules
      packItemId={item.id}
      effects={item.effects}
      className="text-scaled-12.5/17 md:text-scaled-12.5/17 my-0 space-y-[6px] rounded-none bg-transparent p-0"
    />
  );
}

/** Labels with their values in two columns. */
export function DetailRows({ rows }: { rows: { label: string; value: string }[] }) {
  if (rows.length === 0) return null;
  return (
    <dl className="grid grid-cols-2 gap-x-[16px] gap-y-[6px]">
      {rows.map((row) => (
        // An item can have a shop price in more than one currency.
        <div
          key={`${row.label}-${row.value}`}
          className="text-scaled-12.5/17 flex min-w-0 justify-between gap-[6px]"
        >
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="text-right font-bold">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const TEXT = "text-muted-foreground text-scaled-12.5/17";
