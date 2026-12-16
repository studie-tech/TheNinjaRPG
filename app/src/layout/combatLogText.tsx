import { Fragment, type ReactNode } from "react";
import { humanizeTagNames } from "@/libs/combat/tagLabels";
import { parseHtml } from "@/utils/parse";
import { insertComponentsIntoText } from "@/utils/string";

/** Marks the action-name prefix in both saved and live descriptions without changing their text. */
export const CombatLogDescription = ({ description }: { description: string }) => {
  const prefix = /^([^<>:\n]+):/.exec(description)?.[1];
  if (!prefix) return parseHtml(description);
  return (
    <>
      <span data-combat-keyword>{parseHtml(prefix)}</span>
      {parseHtml(description.slice(prefix.length))}
    </>
  );
};

/**
 * Preserves stat colors and marks effect terms; text stays plain React text, never HTML.
 * Joined tag identifiers read as words ("increase damage taken").
 */
export const CombatLogEffect = ({
  text,
  colorStats = true,
}: {
  text: string;
  colorStats?: boolean;
}) => (
  <span data-log-effect>
    {humanizeTagNames(text)
      .split(
        /(\b(?:damage|heal(?:s|ed|ing)?|poison(?:ed)?|bleed(?:ing)?|stun(?:ned)?|seal(?:ed)?|shield|absorb|reflect|barrier|chakra|stamina|health|immunity|cooldown|curse)\b)/gi,
      )
      .map((part, index) =>
        // The split's single capture places matched effect terms at odd indexes.
        index % 2 === 1 ? (
          <span key={index} data-combat-keyword>
            {part}
          </span>
        ) : (
          <Fragment key={index}>
            {insertComponentsIntoText(
              part,
              colorStats ? STAT_KEYWORD_HIGHLIGHTS : STAT_KEYWORDS,
            )}
          </Fragment>
        ),
      )}
  </span>
);

const STAT_STYLES = {
  Highest: {
    color: "gray",
    className: "text-stone-500 group-data-[theme=dark]/combat-log:text-stone-400",
  },
  Taijutsu: {
    color: "green",
    className: "text-green-700 group-data-[theme=dark]/combat-log:text-green-400",
  },
  Bukijutsu: {
    color: "red",
    className: "text-red-600 group-data-[theme=dark]/combat-log:text-red-400",
  },
  Ninjutsu: {
    color: "blue",
    className: "text-blue-600 group-data-[theme=dark]/combat-log:text-blue-400",
  },
  Genjutsu: {
    color: "purple",
    className: "text-purple-600 group-data-[theme=dark]/combat-log:text-purple-400",
  },
  Strength: {
    color: "blue",
    className: "text-blue-800 group-data-[theme=dark]/combat-log:text-blue-300",
  },
  Intelligence: {
    color: "green",
    className: "text-teal-700 group-data-[theme=dark]/combat-log:text-teal-300",
  },
  Willpower: {
    color: "orange",
    className: "text-orange-700 group-data-[theme=dark]/combat-log:text-orange-400",
  },
  Speed: {
    color: "blue",
    className: "text-cyan-700 group-data-[theme=dark]/combat-log:text-cyan-300",
  },
};

/** Stat words a battle log effect highlights wherever they appear. */
const STAT_KEYWORD_HIGHLIGHTS: Record<string, ReactNode> = Object.fromEntries(
  Object.entries(STAT_STYLES).map(([word, { color, className }]) => [
    word,
    <span key={word} data-combat-keyword data-log-color={color} className={className}>
      {word}
    </span>,
  ]),
);

/** Timeline badges own their foreground color, so stats inherit it there. */
const STAT_KEYWORDS = Object.fromEntries(
  Object.keys(STAT_STYLES).map((word) => [
    word,
    <span key={word} data-combat-keyword>
      {word}
    </span>,
  ]),
);
