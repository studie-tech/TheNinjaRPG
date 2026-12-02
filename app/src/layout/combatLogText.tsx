import { Fragment, type ReactNode } from "react";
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

/** Preserves stat colors and marks effect terms; text stays plain React text, never HTML. */
export const CombatLogEffect = ({
  text,
  colorStats = true,
}: {
  text: string;
  colorStats?: boolean;
}) => (
  <span data-log-effect>
    {text
      .split(
        /(\b(?:damage|heal(?:s|ed|ing)?|poison(?:ed)?|bleed(?:ing)?|stun(?:ned)?|seal(?:ed)?|shield|absorb|reflect|barrier|chakra|stamina|health|immunity|cooldown|curse)\b)/gi,
      )
      .map((part, index) =>
        EFFECT_TERM.test(part) ? (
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

const EFFECT_TERM =
  /^(?:damage|heal(?:s|ed|ing)?|poison(?:ed)?|bleed(?:ing)?|stun(?:ned)?|seal(?:ed)?|shield|absorb|reflect|barrier|chakra|stamina|health|immunity|cooldown|curse)$/i;

const STAT_COLORS: Record<string, string> = {
  Highest: "gray",
  Taijutsu: "green",
  Bukijutsu: "red",
  Ninjutsu: "blue",
  Genjutsu: "purple",
  Strength: "blue",
  Intelligence: "green",
  Willpower: "orange",
  Speed: "blue",
};

/** Stat words a battle log effect highlights wherever they appear. */
const STAT_KEYWORD_HIGHLIGHTS: Record<string, ReactNode> = Object.fromEntries(
  Object.entries({
    Highest: "text-stone-500 group-data-[theme=dark]/combat-log:text-stone-400",
    Taijutsu: "text-green-700 group-data-[theme=dark]/combat-log:text-green-400",
    Bukijutsu: "text-red-600 group-data-[theme=dark]/combat-log:text-red-400",
    Ninjutsu: "text-blue-600 group-data-[theme=dark]/combat-log:text-blue-400",
    Genjutsu: "text-purple-600 group-data-[theme=dark]/combat-log:text-purple-400",
    Strength: "text-blue-800 group-data-[theme=dark]/combat-log:text-blue-300",
    Intelligence: "text-teal-700 group-data-[theme=dark]/combat-log:text-teal-300",
    Willpower: "text-orange-700 group-data-[theme=dark]/combat-log:text-orange-400",
    Speed: "text-cyan-700 group-data-[theme=dark]/combat-log:text-cyan-300",
  }).map(([word, className]) => [
    word,
    <span
      key={word}
      data-combat-keyword
      data-log-color={STAT_COLORS[word]}
      className={className}
    >
      {word}
    </span>,
  ]),
);

/** Timeline badges own their foreground color, so stats inherit it there. */
const STAT_KEYWORDS = Object.fromEntries(
  Object.keys(STAT_COLORS).map((word) => [
    word,
    <span key={word} data-combat-keyword>
      {word}
    </span>,
  ]),
);
