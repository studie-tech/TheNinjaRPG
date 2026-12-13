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
    const marker = new RegExp(
      `<h2\\b[^>]*\\bid=["']guide-reference-${table.key}["'][^>]*>[\\s\\S]*?<\\/h2>\\s*<table\\b[^>]*>[\\s\\S]*?<\\/table>`,
      "gi",
    );
    html = marker.test(html)
      ? html.replace(marker, () => snapshot)
      : `${html}${snapshot}`;
  }
  return html;
};
