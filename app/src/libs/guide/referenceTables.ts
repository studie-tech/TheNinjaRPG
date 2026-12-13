import { escapeUTF8 } from "entities";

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
    // Staff prose may separate the heading and table, but another heading starts its own section.
    const marker = new RegExp(
      `<h2\\b[^>]*\\bid=["']guide-reference-${table.key}["'][^>]*>(?:(?!<\\/h2>)[\\s\\S])*<\\/h2>` +
        `((?:(?!<\\/?h[1-6]\\b|<table\\b)[\\s\\S])*)` +
        `<table\\b[^>]*>(?:(?!<\\/?(?:h[1-6]|table)\\b)[\\s\\S])*<\\/table>`,
      "gi",
    );
    html = marker.test(html)
      ? html.replace(marker, (_match, staffProse: string) =>
          snapshot.replace("</h2>", () => `</h2>${staffProse}`),
        )
      : `${html}${snapshot}`;
  }
  return html;
};
