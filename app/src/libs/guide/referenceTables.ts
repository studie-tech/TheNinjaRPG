import { escapeUTF8 } from "entities";
import { SITE_URL } from "@/drizzle/constants";

export interface GuideReferenceTable {
  key: string;
  title: string;
  columns: string[];
  rows: (string | number | { text: string; href: string })[][];
}

/** Render an escaped reference snapshot that remains readable before live hydration. */
export const renderGuideReferenceTable = (table: GuideReferenceTable) => {
  const cell = (value: GuideReferenceTable["rows"][number][number]) => {
    if (typeof value === "object")
      return `<a href="${escapeUTF8(value.href)}">${escapeUTF8(value.text)}</a>`;
    return escapeUTF8(
      typeof value === "number" ? value.toLocaleString("en-US") : value,
    );
  };
  return `<h2 id="guide-reference-${table.key}">${escapeUTF8(table.title)}</h2><table><thead><tr>${table.columns.map((label) => `<th scope="col">${escapeUTF8(label)}</th>`).join("")}</tr></thead><tbody>${table.rows.map((row) => `<tr>${row.map((value) => `<td>${cell(value)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
};

/** Replace only managed tables, preserving surrounding staff prose and unrelated tables. */
export const refreshGuideReferenceTables = (
  content: string,
  tables: GuideReferenceTable[],
) => {
  let html = content;
  for (const table of tables) {
    const snapshot = renderGuideReferenceTable(table);
    const marker = guideReferenceTablePattern(table.key);
    html = marker.test(html)
      ? html.replace(marker, (_match, staffProse: string) =>
          snapshot.replace("</h2>", () => `</h2>${staffProse}`),
        )
      : `${html}${snapshot}`;
    // Retained staff headings must not steal the live snapshot's fragment anchor.
    const managedHeadings = new Set(
      [...html.matchAll(marker)].map((match) => match.index),
    );
    html = html.replace(
      new RegExp(guideReferenceHeadingPattern(table.key), "gi"),
      (heading: string, offset: number) =>
        managedHeadings.has(offset)
          ? heading
          : heading.replace(/\s+id=["'][^"']*["']/i, ""),
    );
  }
  return html;
};

/** Resolve authored jutsu links without treating the live reference snapshot as an editorial choice. */
export const getGuideAuthoredJutsuIds = (content: string) => {
  const authored = content.replace(
    guideReferenceTablePattern("jutsu-effects"),
    (section: string, _staffProse: string, table: string) =>
      section.slice(0, -table.length),
  );
  const siteHostname = new URL(SITE_URL).hostname.replace(/^www\./, "");
  return [
    ...new Set(
      [...authored.matchAll(/href=["']([^"']*)["']/g)].flatMap((match) => {
        try {
          const url = new URL(match[1] ?? "", SITE_URL);
          if (
            !["http:", "https:"].includes(url.protocol) ||
            url.hostname.replace(/^www\./, "") !== siteHostname
          )
            return [];
          const id = /^\/manual\/jutsu\/([\w-]+)$/.exec(url.pathname)?.[1];
          return id ? [id] : [];
        } catch {
          return [];
        }
      }),
    ),
  ];
};

/** Detect a managed snapshot without claiming orphan headings or unrelated staff tables. */
export const hasGuideReferenceTable = (content: string, key: string) =>
  guideReferenceTablePattern(key).test(content);

const guideReferenceHeadingPattern = (key: string) =>
  `<h2\\b[^>]*\\sid=["']guide-reference-${key}["'][^>]*>`;

/** Bound snapshots at headings and tables so authored sections remain independent. */
const guideReferenceTablePattern = (key: string) =>
  new RegExp(
    `${guideReferenceHeadingPattern(key)}(?:(?!<\\/h2>)[\\s\\S])*<\\/h2>` +
      `((?:(?!<\\/?h[1-6]\\b|<table\\b)[\\s\\S])*)` +
      `(<table\\b[^>]*>(?:(?!<\\/?(?:h[1-6]|table)\\b)[\\s\\S])*<\\/table>)`,
    "gi",
  );
