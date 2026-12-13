import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { item, jutsu } from "@/drizzle/schema";
import { refreshGuideReferenceTables } from "@/libs/guide/referenceTables";
import { fetchGuideAuctionCatalog, fetchGuideJutsuCatalog } from "@/queries/guide";
import { fetchGuideReferenceTables } from "@/server/utils/guideReferences";
import { insertItems, insertJutsus } from "../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../setup/testDatabase";

describeWithDatabase("guide references follow published definitions", () => {
  beforeEach(async () => {
    await resetTables(item, jutsu);
  });
  it("reflects edited prices, names and trading status without serving hidden or QA items", async () => {
    await insertItems([
      {
        id: "public",
        name: "Material",
        canBeGathered: true,
        auctionMinPrice: 10,
        auctionMaxPrice: 20,
      },
      { id: "hidden", name: "Secret", canBeGathered: true, hidden: true },
      { id: "qa", name: "QA Fixture", canBeGathered: true },
    ]);
    const db = await getTestDatabase();
    expect((await fetchGuideAuctionCatalog(db)).map((r) => r.id)).toEqual(["public"]);
    await db
      .update(item)
      .set({ name: "Renamed", auctionMinPrice: 50, canBeTraded: true })
      .where(eq(item.id, "public"));
    const table = (
      await fetchGuideReferenceTables(db, {
        slug: "auction-house-pricing-list",
        content: "",
        relatedBloodlineId: null,
      })
    )[0];
    expect(table?.rows[0]).toEqual([
      { text: "Renamed", href: "/manual/item/public" },
      "COMMON",
      50,
      20,
      "Yes",
    ]);
  });
  it("follows a linked jutsu through renames and rebalances, and excludes hidden definitions", async () => {
    await insertJutsus([
      { id: "linked", name: "Support", hidden: false },
      { id: "secret", name: "Secret", hidden: true },
    ]);
    const db = await getTestDatabase();
    await db
      .update(jutsu)
      .set({ name: "New name", actionCostPerc: 60 })
      .where(eq(jutsu.id, "linked"));
    const rows = await fetchGuideJutsuCatalog(db, null, ["linked", "secret"]);
    expect(rows.map((r) => [r.name, r.actionCostPerc])).toEqual([["New name", 60]]);
  });
  it("drops a moved jutsu from a saved kit while keeping authored support links", async () => {
    await insertJutsus([
      { id: "moved", name: "Moved kit", bloodlineId: "line-a", hidden: false },
      { id: "current", name: "Current kit", bloodlineId: "line-a", hidden: false },
      { id: "support", name: "Support", bloodlineId: "line-b", hidden: false },
    ]);
    const db = await getTestDatabase();
    const article = { slug: "line-a", content: "", relatedBloodlineId: "line-a" };
    const saved = refreshGuideReferenceTables(
      "",
      await fetchGuideReferenceTables(db, article),
    );
    expect(saved).toContain("/manual/jutsu/moved");
    const support = '<p>Consider <a href="/manual/jutsu/support">Support</a>.</p>';
    article.content = saved.replace("</h2>", `</h2>${support}`);
    await db.update(jutsu).set({ bloodlineId: "line-b" }).where(eq(jutsu.id, "moved"));

    const tables = await fetchGuideReferenceTables(db, article);
    expect(tables[0]?.rows.map((row) => row[0])).toEqual([
      { text: "Current kit", href: "/manual/jutsu/current" },
      { text: "Support", href: "/manual/jutsu/support" },
    ]);
    const refreshed = refreshGuideReferenceTables(article.content, tables);
    expect(refreshed).toContain(support);
    expect(refreshed).not.toContain("/manual/jutsu/moved");
    const nextTables = await fetchGuideReferenceTables(db, {
      ...article,
      content: refreshed,
    });
    expect(nextTables).toEqual(tables);
    expect(refreshGuideReferenceTables(refreshed, nextTables)).toBe(refreshed);
  });
  it.each(["bloodline", "authored link"])(
    "clears the saved snapshot after removing its last %s selector",
    async (selector) => {
      await insertJutsus([
        {
          id: "removed",
          name: "Removed jutsu",
          bloodlineId: "line-a",
          actionCostPerc: 47,
          hidden: false,
        },
      ]);
      const db = await getTestDatabase();
      const link = '<p><a href="/manual/jutsu/removed">Support</a></p>';
      const article = {
        slug: "custom-strategy",
        content: selector === "authored link" ? link : "",
        relatedBloodlineId: selector === "bloodline" ? "line-a" : null,
      };
      const saved = refreshGuideReferenceTables(
        article.content,
        await fetchGuideReferenceTables(db, article),
      );
      expect(saved).toContain("Removed jutsu");
      expect(saved).toContain(">47</td>");
      await db.update(jutsu).set({ hidden: true }).where(eq(jutsu.id, "removed"));

      article.content = saved.replace(link, "");
      article.relatedBloodlineId = null;
      const { result: tables, statements } = await recordQueries(() =>
        fetchGuideReferenceTables(db, article),
      );
      expect(statements).toEqual([]);
      expect(tables[0]?.rows).toEqual([]);
      const refreshed = refreshGuideReferenceTables(article.content, tables);
      expect(refreshed).not.toContain("Removed jutsu");
      expect(refreshed).not.toContain("/manual/jutsu/removed");
      expect(refreshed).not.toContain(">47</td>");
      expect(refreshGuideReferenceTables(refreshed, tables)).toBe(refreshed);
    },
  );
});
