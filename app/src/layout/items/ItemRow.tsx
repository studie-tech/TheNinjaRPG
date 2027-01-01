import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import type { ItemRarity } from "@/drizzle/constants";
import { type ArtBadgeProps, ArtBadges } from "@/layout/items/ArtBadges";
import { CHOSEN } from "@/layout/items/controls";
import { ItemArt, rarityLabel } from "@/layout/items/ItemCard";
import { StatTone } from "@/layout/items/StatTone";
import type { ComparedStat, EffectRow } from "@/libs/itemStats";
import { shortDifferences } from "@/libs/itemStats";
import { cn } from "@/libs/shadui";

/**
 * One item of a list: its art, name and kind, then lines about it (notes, `ItemChanges` or
 * `ItemEffects`), the reason when it cannot be used, and its button. With `onOpen` the art
 * and the lines are a button of their own; `isOpen` marks the row whose item is shown.
 */
export function ItemRow({
  item,
  kind,
  level,
  quantity,
  wear,
  children,
  reason,
  action,
  onOpen,
  isOpen = false,
  artClassName,
}: ItemRowProps) {
  const content = (
    <>
      <ItemArt
        image={item.image}
        alt=""
        rarity={item.rarity}
        className={cn("isolate h-[60px] w-[60px] rounded-[12px]", artClassName)}
      >
        <ArtBadges level={level} quantity={quantity} wear={wear} />
      </ItemArt>
      <span className="text-scaled-12/15 flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-center gap-x-[6px]">
          <span className="text-scaled-13.5/17 font-bold wrap-break-word">
            {item.name}
          </span>
          {item.rarity && (
            <span className="sr-only">
              {rarityLabel[item.rarity]}
              {kind ? " " : ""}
            </span>
          )}
          {kind && <span className="text-muted-foreground">{kind}</span>}
        </span>
        {children}
        {reason && (
          <span className="text-destructive font-semibold dark:text-red-400">
            {reason}
          </span>
        )}
      </span>
    </>
  );
  const className =
    "flex min-w-0 flex-1 items-center gap-[12px] rounded-[10px] py-[8px] text-left";
  return (
    <div
      className={cn(
        // The mark reaches past the row, whose text keeps its column.
        "-mx-[8px] flex items-center gap-[10px] rounded-[12px] px-[8px]",
        isOpen && CHOSEN,
      )}
    >
      {onOpen ? (
        <button
          type="button"
          aria-current={isOpen ? "true" : undefined}
          onClick={onOpen}
          className={cn(
            className,
            "hover:bg-foreground/[0.04] focus-visible:ring-ring cursor-pointer outline-none focus-visible:ring-2",
          )}
        >
          {content}
        </button>
      ) : (
        <div className={className}>{content}</div>
      )}
      {action}
    </div>
  );
}

/** What an item changes about the worn one, up to three lines and how many are left. */
export function ItemChanges({ stats }: { stats: ComparedStat[] }) {
  const { shown, more } = shortDifferences(stats, MAX_LINES);
  if (shown.length === 0)
    return <span className="text-muted-foreground">The same stats</span>;
  return (
    <>
      {shown.map((stat) => (
        <span key={stat.key}>
          {stat.change === "changed" ? (
            <>
              {stat.label} <span className="text-muted-foreground">{stat.worn}</span>
              <ArrowRight
                className="mx-[3px] inline h-[11px] w-[11px] align-[-1px]"
                aria-hidden
              />
              <span className="sr-only"> to </span>
              <StatTone tone={stat.tone}>{stat.value}</StatTone>
            </>
          ) : (
            <StatTone tone={stat.tone}>{changeText(stat)}</StatTone>
          )}
        </span>
      ))}
      {more > 0 && (
        <span className="text-muted-foreground">
          {more === 1 ? "1 more change" : `${more} more changes`}
        </span>
      )}
    </>
  );
}

/** What an item does by itself, up to three lines and how many are left. */
export function ItemEffects({ rows }: { rows: EffectRow[] }) {
  const more = rows.length - MAX_LINES;
  return (
    <>
      {rows.slice(0, MAX_LINES).map((row) => (
        <span key={row.key}>{statText(row.stat, row.value)}</span>
      ))}
      {more > 0 && (
        <span className="text-muted-foreground">
          {more === 1 ? "1 more effect" : `${more} more effects`}
        </span>
      )}
    </>
  );
}

const MAX_LINES = 3;

/** "Damage 27 Fire"; an effect without an amount is only named. */
const statText = (label: string, value: string | null) =>
  !value || value === "Yes" ? label : `${label} ${value}`;

/**
 * An effect only one of the two items has: "Loses pool cost +60%", "Adds afterburn 15%". A
 * gained one whose amount is itself a change says enough alone: "Damage taken −5%".
 */
const changeText = ({ change, label, value, worn }: ComparedStat) => {
  if (change === "gained" && /^[+−-]/.test(value ?? "")) return statText(label, value);
  return `${change === "gained" ? "Adds" : "Loses"} ${statText(lowerFirst(label), value ?? worn)}`;
};

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

interface ItemRowProps extends Omit<ArtBadgeProps, "isLarge"> {
  item: { name: string; image: string | null | undefined; rarity?: ItemRarity };
  /** The item's kind, beside its name: "Dagger". */
  kind?: string;
  /** Lines under the name. */
  children?: ReactNode;
  /** Why the item cannot be used here. */
  reason?: string | null;
  /** The row's button. */
  action?: ReactNode;
  /** Shows the item's details. */
  onOpen?: () => void;
  isOpen?: boolean;
  /** Replaces the art's size, such as for a single item with room around it. */
  artClassName?: string;
}
