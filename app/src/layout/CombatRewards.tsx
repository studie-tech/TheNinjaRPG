import { type ReactNode, useId } from "react";
import { ItemArt } from "@/layout/items/ItemArt";
import {
  ITEM_BROKEN_NOTICE,
  ITEM_DURABILITY_CRITICAL_NOTICE,
  ITEM_DURABILITY_NOTICE,
  SHRINE_CAPTURED_NOTICE,
  SHRINE_RECAPTURED_NOTICE,
} from "@/libs/combat/constants";
import type { CombatResult, DroppedItem } from "@/libs/combat/types";
import { getHuntingRank } from "@/libs/hunting";
import { harvestDetail } from "@/libs/hunting/quarry";
import { cn } from "@/libs/shadui";
import { parseHtml } from "@/utils/parse";
import { capitalizeFirstLetter, formatAmount, formatQuantity } from "@/utils/string";
import type { HuntingReceipt } from "@/validators/hunting";

/** Present settled combat rewards using the art included with the drops. */
export function CombatRewards({
  result,
  isOutlaw,
  showPvpEnergy,
  countsForPvpKillQuests = true,
}: {
  result: CombatResult;
  isOutlaw: boolean;
  showPvpEnergy: boolean;
  /** False when this battle type does not advance `pvp_kills` quest objectives. */
  countsForPvpKillQuests?: boolean;
}) {
  const gains: [string, number][] = [
    ["Experience Points", result.experience],
    ["Unassigned Experience", result.earnedExperience],
    ["Offence", result.offence],
    ["Defence", result.defence],
    ...Object.entries(result.masteryGains ?? {}).map(
      ([mastery, gain]): [string, number] => [
        `${capitalizeFirstLetter(mastery.replace("Mastery", ""))} Mastery`,
        gain,
      ],
    ),
    ["Intelligence", result.intelligence],
    ["Strength", result.strength],
    ["Willpower", result.willpower],
    ["Speed", result.speed],
  ];
  const changes: [string, number][] = [
    [isOutlaw ? "Notoriety" : "Village Prestige", result.villagePrestige],
    ["Village Tokens", result.villageTokens],
    ["Clan points", result.clanPoints],
    [result.money < 0 ? "Money lost" : "Money gained", result.money],
  ];
  const territoryChanges: [string, number][] = [
    ...Object.entries(result.warHealthInfo ?? {}).map(
      ([name, change]): [string, number] => [`${name} War HP`, change],
    ),
    ...Object.entries(result.shrineInfo ?? {}).map(
      ([sector, change]): [string, number] => [`Shrine HP in sector ${sector}`, change],
    ),
    ...Object.entries(result.villageWarShrineDisplay ?? {}).map(
      ([name, change]): [string, number] => [`War Shrine HP (${name})`, change],
    ),
  ].filter(([, change]) => change !== 0);
  const rewards = [
    ...gains.filter(([, value]) => value > 0),
    ...changes.filter(([, value]) => value !== 0),
  ];
  const droppedItems = result.droppedItems ?? [];
  const hasRewards = !!(
    rewards.length ||
    territoryChanges.length ||
    result.lpDiff ||
    (result.pvpExperience ?? 0) > 0 ||
    (result.weeklyPvpKills ?? 0) > 0 ||
    result.seichiSilver > 0 ||
    result.bountiesClaimed.length ||
    droppedItems.length ||
    showPvpEnergy
  );
  // Hunting already has its own receipt summary; retain any additional combat rewards.
  if (result.hunting && !hasRewards) return null;
  return (
    <RewardSummary title="Battle rewards" label="Combat rewards">
      {rewards.map(([label, value]) => (
        <p key={label}>
          {label}: <strong>{formatGain(value)}</strong>
        </p>
      ))}
      {result.lpDiff !== 0 && (
        <p>
          Ranked PvP LP:{" "}
          <strong>
            {result.lpDiff > 0 ? "+" : ""}
            {result.lpDiff.toFixed(2)}
          </strong>
        </p>
      )}
      {(result.pvpExperience ?? 0) > 0 && (
        <p>
          PvP Experience: <strong>+{result.pvpExperience?.toFixed(2)}</strong>
        </p>
      )}
      {(result.weeklyPvpKills ?? 0) > 0 && (
        <p>
          Weekly PvP kills: <strong>+{result.weeklyPvpKills}</strong>
        </p>
      )}
      {(result.weeklyPvpKills ?? 0) > 0 && !countsForPvpKillQuests && (
        <p className="text-muted-foreground text-sm sm:col-span-2">
          This win counts for the weekly PvP ranking, but not for PvP kill quests or
          village missions. Only open-world PvP wins count there.
        </p>
      )}
      {result.seichiSilver > 0 && (
        <p>
          Seichi Silver: <strong>{result.seichiSilver}</strong>
        </p>
      )}
      {territoryChanges.map(([label, change]) => (
        <p
          key={label}
          className={
            change > 0
              ? "text-green-700 dark:text-green-400"
              : "text-red-700 dark:text-red-400"
          }
        >
          {label}:{" "}
          <strong>
            {change > 0 ? "+" : ""}
            {change.toFixed(2)}
          </strong>
        </p>
      ))}
      {showPvpEnergy && (
        <p>
          PvP Energy reward: <strong>{result.energyReward ?? 0}</strong>
          {(result.energyReward ?? 0) > 0 && " (restored up to capacity)"}
        </p>
      )}
      {result.bountiesClaimed.map((bounty) => (
        <p key={bounty.bountyId}>
          Bounty claimed: <strong>{formatAmount(bounty.amountRyo)} Ryo</strong>
        </p>
      ))}
      <ReceivedItems
        title="Looted"
        items={droppedItems.map((drop) => ({ ...drop, quantity: 1 }))}
      />
      {!hasRewards && <p>No battle rewards.</p>}
    </RewardSummary>
  );
}

/**
 * What the battle's end changed beyond its rewards (quest progress, worn equipment,
 * shrines changing hands), read on the result screen once the fight has played out.
 */
export function CombatNotices({
  notices,
  compactQuest,
}: {
  notices: string[];
  compactQuest?: boolean;
}) {
  // Multiple opponents can report the same objective outcome in one battle.
  const messages = [...new Set(notices)];
  const groups = NOTICE_GROUPS.map((group) => ({
    ...group,
    notices: messages.filter((notice) => getNoticeKind(notice) === group.kind),
  })).filter((group) => group.notices.length > 0);
  return groups.map((group) => {
    const compact = compactQuest && group.kind === "quest";
    const Section = compact ? "details" : "section";
    const Heading = compact ? "summary" : "h3";
    return (
      <Section
        key={group.kind}
        className="min-w-0 space-y-2 rounded border bg-muted/30 p-3 text-left"
        aria-label={group.title}
      >
        <Heading
          className={cn("font-semibold break-words", compact && "cursor-pointer")}
        >
          {group.title}
        </Heading>
        {group.notices.map((notice) => (
          <p
            key={notice}
            data-reading-text
            className={cn(
              "break-words",
              notice.includes(ITEM_BROKEN_NOTICE) && "text-red-700 dark:text-red-400",
              (notice.includes(ITEM_DURABILITY_NOTICE) ||
                notice.includes(ITEM_DURABILITY_CRITICAL_NOTICE)) &&
                "text-amber-700 dark:text-amber-400",
            )}
          >
            {parseHtml(notice)}
          </p>
        ))}
      </Section>
    );
  });
}

/** Reuse the combat summary for persisted hunting receipts, including failed encounters. */
export function HuntingRewards({
  receipt,
  materialArt,
  inBattleResult = false,
}: {
  receipt: HuntingReceipt;
  materialArt?: Record<string, DroppedItem["art"]>;
  inBattleResult?: boolean;
}) {
  const rank = getHuntingRank(receipt.totalExperience);
  const harvest = receipt.outcome === "Won" && harvestDetail(receipt.materials);
  const promoted =
    inBattleResult &&
    rank !== getHuntingRank(receipt.totalExperience - receipt.experience);
  return (
    <RewardSummary
      title={`${receipt.outcome === "Won" ? "Victory Settled" : receipt.outcome} · ${receipt.contractName}`}
      label="Hunting result"
    >
      {receipt.outcome === "Won" ? (
        <>
          {harvest && <p className="italic sm:col-span-2">{harvest}</p>}
          <ReceivedItems
            title="Materials"
            items={receipt.materials.map((material) => ({
              ...material,
              art: materialArt?.[material.itemId],
            }))}
          />
          <p>
            +{receipt.experience.toLocaleString()} hunting experience · {rank}
          </p>
          <p>
            {receipt.remaining} successful {receipt.remaining === 1 ? "hunt" : "hunts"}{" "}
            remaining
          </p>
          {promoted && (
            <p className="font-semibold sm:col-span-2">
              New hunting rank. Check Profile → Achievements.
            </p>
          )}
          {receipt.cooldownUntil && (
            <p className="sm:col-span-2">
              Contract cooldown until {new Date(receipt.cooldownUntil).toLocaleString()}
            </p>
          )}
        </>
      ) : (
        <p className="sm:col-span-2">
          No completion rewards. Your hunt allowance and preparation are preserved;
          recover and retry.
        </p>
      )}
    </RewardSummary>
  );
}

/**
 * Items won in a fight as a row of pictures with their names. Equal finds share one tile
 * with their total; bonus finds stay apart from guaranteed ones and carry a tag.
 */
function ReceivedItems({ title, items }: { title: string; items: ReceivedItem[] }) {
  const titleId = useId();
  if (items.length === 0) return null;
  return (
    <div className="min-w-0 sm:col-span-2">
      <p id={titleId}>{title}:</p>
      <ul aria-labelledby={titleId} className="mt-[6px] flex flex-wrap gap-[8px]">
        {groupReceivedItems(items).map(([key, item]) => (
          <ReceivedItemTile key={key} item={item} />
        ))}
      </ul>
    </div>
  );
}

/** Keep the same parcel and label for hidden, missing and older drops without art. */
function ReceivedItemTile({ item }: { item: ReceivedItem }) {
  return (
    // Text and tile width follow the text size setting; the picture keeps its size.
    <li className="w-[max(76px,6.3rem)]">
      <ItemArt
        image={item.art?.image}
        // The name stands right below.
        alt=""
        // Rarity alone would show a creation loader for settled loot without art.
        rarity={item.art?.image ? item.art.rarity : undefined}
        isShaded={false}
        className="isolate mx-auto h-[76px] w-[76px] rounded-[12px]"
      >
        {item.bonus && (
          <span className="absolute top-[5px] left-[5px] z-10 rounded-[6px] bg-amber-200 px-[5px] text-[0.92rem]/[1.45] font-bold text-amber-950 dark:bg-amber-900 dark:text-amber-50">
            Bonus
          </span>
        )}
      </ItemArt>{" "}
      <strong className="mt-[5px] block text-center text-base/[1.25] font-semibold break-words hyphens-auto">
        {formatQuantity(item.name || "Unknown item", item.quantity)}
      </strong>
    </li>
  );
}

/** Keep hunting and other combat summaries compact, readable and consistent with the game theme. */
function RewardSummary({
  title,
  label,
  children,
}: {
  title: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <section
      className="min-w-0 space-y-2 rounded border bg-muted/30 p-3 text-left"
      aria-label={label}
    >
      <h3 className="break-words font-semibold">{title}</h3>
      <div className="grid min-w-0 gap-x-4 gap-y-1 break-words sm:grid-cols-2">
        {children}
      </div>
    </section>
  );
}

/** Add up finds of the same item, keeping bonus finds apart, in the order first received. */
const groupReceivedItems = (items: ReceivedItem[]) => {
  const groups = new Map<string, ReceivedItem>();
  for (const item of items) {
    const key = `${item.itemId}:${!!item.bonus}`;
    const group = groups.get(key);
    groups.set(key, {
      ...item,
      quantity: (group?.quantity ?? 0) + item.quantity,
    });
  }
  return [...groups];
};

/**
 * Rewards read as whole numbers ("+40", not "39.99"). Small stat gains keep one decimal,
 * or their first significant digit when one would round to zero, since showing a 0.04
 * Offence gain as zero would hide that the fight paid anything.
 */
const formatGain = (value: number) =>
  Math.abs(value) >= 10 || Number.isInteger(value)
    ? Math.round(value).toLocaleString()
    : Math.abs(value) < 0.05
      ? String(Number(value.toPrecision(1)))
      : value.toFixed(1);

/** The result screen's notice sections, in the order they are read. */
const NOTICE_GROUPS = [
  { kind: "quest", title: "Quest update" },
  { kind: "war", title: "War update" },
  { kind: "equipment", title: "Equipment" },
] as const;

/** Which section a battle notice belongs to; anything not about gear or shrines is quest progress. */
const getNoticeKind = (notice: string): (typeof NOTICE_GROUPS)[number]["kind"] =>
  [ITEM_BROKEN_NOTICE, ITEM_DURABILITY_CRITICAL_NOTICE, ITEM_DURABILITY_NOTICE].some(
    (marker) => notice.includes(marker),
  )
    ? "equipment"
    : [SHRINE_CAPTURED_NOTICE, SHRINE_RECAPTURED_NOTICE].some((marker) =>
          notice.includes(marker),
        )
      ? "war"
      : "quest";

/** An item a fight paid out; `bonus` marks a find beyond the guaranteed ones. */
type ReceivedItem = Pick<DroppedItem, "itemId" | "name" | "art"> & {
  quantity: number;
  bonus?: boolean;
};
