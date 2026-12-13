import { expect, it, mock } from "bun:test";
import { SITE_URL } from "@/drizzle/constants";
import {
  refreshGuideReferenceTables,
  renderGuideReferenceTable,
} from "@/libs/guide/referenceTables";
import type { DrizzleClient } from "@/server/db";
import { fetchGuideReferenceTables } from "@/server/utils/guideReferences";
import sanitize from "@/utils/sanitize";

it.each([
  "/manual/jutsu/probe#effects",
  `${SITE_URL}/manual/jutsu/probe?tab=effects#effects`,
  `${SITE_URL.replace("www.", "")}/manual/jutsu/probe#effects`,
])("keeps current definitions selected by a saved authored link %s", async (href) => {
  const findMany = mock(() =>
    Promise.resolve([
      {
        id: "probe",
        name: "Current technique",
        actionCostPerc: 23,
        cooldown: 2,
        effects: [],
      },
    ]),
  );
  const client = { query: { jutsu: { findMany } } } as unknown as DrizzleClient;
  const snapshot = renderGuideReferenceTable({
    key: "jutsu-effects",
    title: "Current jutsu definitions",
    columns: ["Jutsu"],
    rows: [[{ text: "Old technique", href: "/manual/jutsu/old" }]],
  });
  const content = sanitize(`<p><a href="${href}">Staff choice</a></p>${snapshot}`);
  const tables = await fetchGuideReferenceTables(client, {
    slug: "custom-strategy",
    content,
    relatedBloodlineId: null,
  });
  expect(findMany).toHaveBeenCalledTimes(1);
  expect(tables).toHaveLength(1);
  expect(tables[0]?.rows).toEqual([
    [{ text: "Current technique", href: "/manual/jutsu/probe" }, 23, 2, ""],
  ]);
  const refreshed = refreshGuideReferenceTables(content, tables);
  expect(refreshed).toContain(content.slice(0, content.indexOf("<h2")));
  expect(refreshed).toContain("Current technique");
  expect(refreshed).not.toContain("Old technique");
});

it("empties a saved jutsu snapshot after its selectors are cleared without reading definitions", async () => {
  const findMany = mock(() => Promise.resolve([]));
  const client = { query: { jutsu: { findMany } } } as unknown as DrizzleClient;
  const prose = "<p>Staff strategy</p>";
  const comparison =
    "<h2>Staff comparison</h2><table><tr><td>Keep this</td></tr></table>";
  const snapshot = renderGuideReferenceTable({
    key: "jutsu-effects",
    title: "Current jutsu definitions",
    columns: ["Jutsu", "Base AP", "Effects"],
    rows: [[{ text: "Now hidden", href: "/manual/jutsu/hidden" }, 47, "damage: 137"]],
  });
  const article = {
    slug: "custom-strategy",
    content: `${snapshot.replace("</h2>", `</h2>${prose}`)}${comparison}`,
    relatedBloodlineId: null,
  };

  const tables = await fetchGuideReferenceTables(client, article);
  expect(tables).toHaveLength(1);
  expect(tables[0]?.rows).toEqual([]);
  const refreshed = refreshGuideReferenceTables(article.content, tables);
  expect(refreshed).not.toContain("Now hidden");
  expect(refreshed).not.toContain("/manual/jutsu/hidden");
  expect(refreshed).not.toContain("47");
  expect(refreshed).not.toContain("damage: 137");
  expect(refreshed).toContain(prose);
  expect(refreshed).toContain(comparison);
  expect(
    refreshGuideReferenceTables(
      refreshed,
      await fetchGuideReferenceTables(client, { ...article, content: refreshed }),
    ),
  ).toBe(refreshed);
  expect(findMany).not.toHaveBeenCalled();
});

it.each([
  "<p>Staff strategy</p><table><tr><td>Comparison</td></tr></table>",
  '<h2 id="guide-reference-jutsu-effects">Staff strategy</h2><p>Keep this</p><h3>Comparison</h3><table><tr><td>Authored</td></tr></table>',
])("leaves selector-free prose and authored tables untouched (%j)", async (content) => {
  const findMany = mock(() => Promise.resolve([]));
  const client = { query: { jutsu: { findMany } } } as unknown as DrizzleClient;
  const tables = await fetchGuideReferenceTables(client, {
    slug: "custom-strategy",
    content,
    relatedBloodlineId: null,
  });
  expect(tables).toEqual([]);
  expect(refreshGuideReferenceTables(content, tables)).toBe(content);
  expect(findMany).not.toHaveBeenCalled();
});
