import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { item, jutsu } from "@/drizzle/schema";
import { fetchGuideAuctionCatalog, fetchGuideJutsuCatalog } from "@/queries/guide";
import { fetchGuideReferenceTables } from "@/server/utils/guideReferences";
import { insertItems, insertJutsus } from "../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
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
});
