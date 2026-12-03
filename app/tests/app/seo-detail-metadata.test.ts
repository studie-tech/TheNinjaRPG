import { afterEach, describe, expect, it, vi } from "bun:test";
import { generateMetadata as forumMetadata } from "@/app/[shell]/forum/[boardid]/[threadid]/layout";
import * as artQueries from "@/queries/conceptart";
import * as forumQueries from "@/queries/forum";
import * as itemQueries from "@/queries/item";
import * as jutsuQueries from "@/queries/jutsu";
import { generateMetadata as artMetadata } from "@/screens/conceptart/ConceptArtImageScreen.metadata";
import * as forumData from "@/screens/forum/pageData";
import { generateMetadata as itemMetadata } from "@/screens/manual/item/ItemDetailScreen.metadata";
import { generateMetadata as jutsuMetadata } from "@/screens/manual/jutsu/JutsuDetailScreen.metadata";

afterEach(() => vi.restoreAllMocks());

const titleOf = (metadata: Awaited<ReturnType<typeof forumMetadata>>) =>
  (metadata.title as { absolute: string }).absolute;

describe("forum search metadata", () => {
  it("keeps empty archives available without search indexing or a canonical", async () => {
    vi.spyOn(forumData, "getPageForumContext").mockResolvedValue({
      boards: [{ id: "news", name: "News", permissions: { read: true } }],
    } as never);
    vi.spyOn(forumQueries, "fetchThread").mockResolvedValue({
      title: "<h2>Archived announcement</h2>",
      boardId: "news",
      isApproved: true,
      deletedAt: null,
      nPosts: 0,
    } as never);
    const metadata = await forumMetadata({
      params: Promise.resolve({ boardid: "news", threadid: "empty" }),
    });
    expect(metadata.robots).toEqual({ index: false });
    expect(metadata.alternates?.canonical).toBeNull();
    expect(titleOf(metadata)).toContain("Archived announcement");
    expect(titleOf(metadata)).not.toContain("<h2>");
  });

  it("uses readable legacy announcement titles in every search snippet", async () => {
    vi.spyOn(forumData, "getPageForumContext").mockResolvedValue({
      boards: [{ id: "news", name: "News", permissions: { read: true } }],
    } as never);
    vi.spyOn(forumQueries, "fetchThread").mockResolvedValue({
      title: "<p><strong>Heavenly &amp; Earthly</strong></p>",
      boardId: "news",
      createdAt: new Date("2026-12-03T18:00:00Z"),
      isApproved: true,
      deletedAt: null,
      nPosts: 2,
    } as never);
    const metadata = await forumMetadata({
      params: Promise.resolve({ boardid: "news", threadid: "topic" }),
    });
    expect(titleOf(metadata)).toContain("Heavenly & Earthly");
    expect(titleOf(metadata)).not.toContain("<");
    expect(metadata.description).toContain("Heavenly & Earthly");
    expect(metadata.openGraph?.title).toBe(titleOf(metadata));
    expect(metadata.twitter?.title).toBe(titleOf(metadata));
  });

  it("distinguishes recurring announcements while retaining canonical board identity", async () => {
    vi.spyOn(forumData, "getPageForumContext").mockResolvedValue({
      boards: [{ id: "news", name: "News", permissions: { read: true } }],
    } as never);
    const thread = vi.spyOn(forumQueries, "fetchThread");
    const generate = async (date: string) => {
      thread.mockResolvedValue({
        title: "Weekend Plans",
        boardId: "news",
        createdAt: new Date(date),
        isApproved: true,
        deletedAt: null,
        nPosts: 2,
      } as never);
      return forumMetadata({
        params: Promise.resolve({ boardid: "wrong", threadid: "topic" }),
      });
    };
    const first = await generate("2026-12-03T18:00:01Z");
    const second = await generate("2026-12-03T18:00:00Z");
    expect(titleOf(first)).not.toBe(titleOf(second));
    expect(first.description).not.toBe(second.description);
    expect(first.alternates?.canonical).toEndWith("/forum/news/topic");
    expect(titleOf(second)).toContain("Weekend Plans");
    expect(titleOf(second)).toContain("2026-12-03");
    expect(titleOf(second).length).toBeLessThanOrEqual(70);
  });
});

describe("concept art search metadata", () => {
  it("gives empty prompts meaningful titles and identifies their creators", async () => {
    const art = vi.spyOn(artQueries, "findIndexableConceptImageMetadata");
    const generate = async (username: string) => {
      art.mockResolvedValue({
        prompt: "",
        createdAt: new Date("2026-12-03T12:00:00Z"),
        user: { username },
      } as never);
      return artMetadata({ params: Promise.resolve({ imageid: username }) });
    };
    const first = await generate("Isamu");
    const second = await generate("Aeternalis");
    expect(titleOf(first)).not.toBe(titleOf(second));
    expect(first.description).not.toBe(second.description);
    expect(titleOf(first)).toContain("Isamu");
    expect(first.description!.length).toBeGreaterThan(50);
    expect(first.openGraph?.images).toEqual([
      expect.objectContaining({
        url: expect.stringContaining("/conceptart/Isamu/opengraph-image"),
        width: 1200,
        height: 630,
      }),
    ]);
  });

  it("bounds prompts after adding publication context and the brand", async () => {
    vi.spyOn(artQueries, "findIndexableConceptImageMetadata").mockResolvedValue({
      prompt: "A shinobi crossing a moonlit mountain pass. ".repeat(60),
      createdAt: new Date("2026-12-03T12:00:00Z"),
      user: { username: "Isamu" },
    } as never);
    const metadata = await artMetadata({
      params: Promise.resolve({ imageid: "artwork" }),
    });
    expect(titleOf(metadata).length).toBeLessThanOrEqual(70);
    expect(metadata.description).toContain("Isamu");
    expect(metadata.description!.length).toBeLessThanOrEqual(160);
    expect(metadata.twitter?.description).toBe(metadata.description);
  });
});

describe("manual reference snippets", () => {
  it("keeps long technique names readable and supplements empty AI descriptions", async () => {
    const query = vi.spyOn(jutsuQueries, "fetchJutsu");
    const name = "Earth Release: Seven Heavenly Pillars";
    query.mockResolvedValue({
      name,
      description: "",
      jutsuType: "NORMAL",
      jutsuRank: "C",
      hidden: false,
    } as never);
    const longName = await jutsuMetadata({
      params: Promise.resolve({ jutsuid: "earth" }),
    });
    expect(titleOf(longName)).toContain(name);
    expect(titleOf(longName).length).toBeLessThanOrEqual(70);
    query.mockResolvedValue({
      name: "Clear",
      description: "",
      jutsuType: "AI",
      jutsuRank: "D",
      hidden: false,
    } as never);
    const empty = await jutsuMetadata({
      params: Promise.resolve({ jutsuid: "clear" }),
    });
    expect(empty.description!.length).toBeGreaterThan(50);
    expect(empty.description).toContain("D-rank AI jutsu");
  });

  it("describes cooking ingredients and gives short item entries useful reference context", async () => {
    vi.spyOn(itemQueries, "fetchItem").mockResolvedValue({
      name: "Corn",
      itemType: "COOKING",
      rarity: "COMMON",
      description: "A Corn!",
      hidden: false,
    } as never);
    const metadata = await itemMetadata({
      params: Promise.resolve({ itemid: "corn" }),
    });
    expect(metadata.description).toContain("common cooking ingredient");
    expect(metadata.description!.length).toBeGreaterThan(50);
    expect(metadata.alternates?.canonical).toEndWith("/manual/item/corn");
  });
});
