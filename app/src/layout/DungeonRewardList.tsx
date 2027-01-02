import type { DungeonContent } from "@/validators/dungeon";

/**
 * Completion rewards of a published dungeon: currencies, then every possible drop with
 * its quantity, chance and once-per-player limit. Shared by the entrance and the manual.
 */
export const DungeonRewardList = ({
  rewards,
  headingLevel = 3,
}: {
  rewards: DungeonRewardSummary;
  headingLevel?: 3 | 4;
}) => {
  const Heading = headingLevel === 3 ? "h3" : "h4";
  const currencies = [
    { label: "Ryo", value: rewards.money },
    { label: "Experience", value: rewards.experience },
    { label: "Tokens", value: rewards.tokens },
    { label: "Prestige", value: rewards.prestige },
  ].filter((currency) => currency.value > 0);
  return (
    <section aria-label="Completion rewards" className="@container space-y-2">
      <Heading className="font-semibold text-sm">Completion rewards</Heading>
      {currencies.length > 0 && (
        <dl className="grid grid-cols-2 gap-2 @sm:grid-cols-4">
          {currencies.map((currency) => (
            <div
              key={currency.label}
              className="rounded-md border bg-background/60 px-2.5 py-1.5"
            >
              <dt className="text-muted-foreground text-xs">{currency.label}</dt>
              <dd className="font-medium text-sm tabular-nums">
                {currency.value.toLocaleString()}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {rewards.drops.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {currencies.length === 0 ? "No completion rewards." : "No additional drops."}
        </p>
      ) : (
        <>
          <table className="w-full text-sm">
            <caption className="sr-only">
              Possible drops with quantities and chances
            </caption>
            <thead>
              <tr className="border-b text-left text-muted-foreground text-xs">
                <th scope="col" className="py-1.5 font-medium">
                  Possible drop
                </th>
                <th scope="col" className="px-2 text-right font-medium">
                  Qty
                </th>
                <th scope="col" className="text-right font-medium">
                  Chance
                </th>
              </tr>
            </thead>
            <tbody>
              {rewards.drops.map((drop, index) => (
                <tr key={`${drop.type}-${drop.id}-${index}`} className="border-b">
                  <td className="break-words py-1.5">
                    {drop.name}
                    {drop.onlyOnce && (
                      <span className="block text-muted-foreground text-xs">
                        Once per player per dungeon
                      </span>
                    )}
                  </td>
                  <td className="px-2 text-right align-top tabular-nums py-1.5">
                    {drop.quantity}
                  </td>
                  <td className="text-right align-top tabular-nums py-1.5">
                    {drop.chance}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-muted-foreground text-xs">
            Each drop rolls independently per member when claiming a completion reward.
            Chances do not need to total 100%. Packages and caches may contain
            additional random rewards.
          </p>
        </>
      )}
    </section>
  );
};

/**
 * Attach display names to a dungeon's configured drops. Names come from the public
 * catalogue entry of the same dungeon, whose drops keep the configured order; a drop
 * without one shows its reward type until the catalogue loads.
 */
export const nameDungeonDrops = (
  rewards: DungeonContent["rewards"],
  named?: DungeonRewardSummary,
): DungeonRewardSummary => ({
  money: rewards.money,
  experience: rewards.experience,
  tokens: rewards.tokens,
  prestige: rewards.prestige,
  drops: rewards.drops.map((drop, index) => {
    const match = named?.drops[index];
    return {
      type: drop.type,
      id: drop.id,
      name:
        match?.type === drop.type && match.id === drop.id
          ? match.name
          : dropTypeLabels[drop.type],
      quantity: drop.quantity ?? 1,
      chance: drop.chance,
      onlyOnce: drop.onlyOnce ?? false,
    };
  }),
});

const dropTypeLabels: Record<
  DungeonContent["rewards"]["drops"][number]["type"],
  string
> = {
  item: "Item",
  jutsu: "Jutsu",
  cache: "Cache",
  package: "Reward package",
};

/** Player-facing reward data, as returned by the public dungeon catalogue. */
export type DungeonRewardSummary = {
  money: number;
  experience: number;
  tokens: number;
  prestige: number;
  drops: {
    type: string;
    id: string;
    name: string;
    quantity: number;
    chance: number;
    onlyOnce: boolean;
  }[];
};
