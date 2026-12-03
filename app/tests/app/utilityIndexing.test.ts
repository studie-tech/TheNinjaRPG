import { expect, it } from "bun:test";
import { metadata } from "@/app/[shell]/manual/awards/layout";
import { SITE_URL } from "@/libs/seo";
import { SITEMAP_SECTION_LOADERS } from "@/libs/sitemap";

it("keeps the user reward ledger crawlable but out of the index and sitemap", async () => {
  expect(metadata.robots).toEqual({ index: false });
  expect(metadata.alternates).toEqual({ canonical: null });
  const pages = await SITEMAP_SECTION_LOADERS.pages();
  expect(pages.some((page) => page.url === `${SITE_URL}/manual/awards`)).toBe(false);
});
