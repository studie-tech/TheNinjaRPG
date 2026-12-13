import { describe, expect, it } from "bun:test";
import { GUIDE_HUB_CATEGORY_ORDER } from "@/drizzle/constants";
import { SYSTEM_GUIDE_ARTICLES } from "@/libs/guide/articles";
import { generateBloodlineGuide, isGuideworthyEntityName } from "@/libs/guide/generate";
import {
  isReservedGuideSlug,
  prepareGuideHtml,
  slugifyGuideTitle,
} from "@/libs/guide/html";
import { GuideArticleValidator } from "@/validators/guide";

describe("guide hub category order", () => {
  it("lists economy and ranks before bloodlines", () => {
    expect(GUIDE_HUB_CATEGORY_ORDER.indexOf("economy")).toBeLessThan(
      GUIDE_HUB_CATEGORY_ORDER.indexOf("bloodlines"),
    );
    expect(GUIDE_HUB_CATEGORY_ORDER.indexOf("ranks")).toBeLessThan(
      GUIDE_HUB_CATEGORY_ORDER.indexOf("bloodlines"),
    );
  });
});

describe("isGuideworthyEntityName", () => {
  it("skips QA and copy fixtures", () => {
    expect(isGuideworthyEntityName("QA Carrot Seeds")).toBe(false);
    expect(isGuideworthyEntityName("Basic Onion Seeds - copy")).toBe(false);
    expect(isGuideworthyEntityName("Sunroot")).toBe(true);
  });
});

it("keeps complete bloodline lore and directs acquisition to the current rules", () => {
  const lore = `${"A complete sentence about the bloodline. ".repeat(20)}Final sentence.`;
  const article = generateBloodlineGuide({
    id: "line",
    name: " Reptilian ",
    rank: "B",
    description: lore,
  });
  expect(article.title).toBe("Reptilian Bloodline");
  expect(article.content).toContain("Final sentence.");
  expect(article.content).toContain("/guide/bloodlines");
  expect(article.content).toContain("single natural roll");
  expect(article.content).not.toContain("S-rank lines are event-only");
});

describe("slugifyGuideTitle", () => {
  it("builds lowercase hyphenated slugs", () => {
    expect(slugifyGuideTitle("Getting Started")).toBe("getting-started");
    expect(slugifyGuideTitle("PVP Guide: Aerathiel")).toBe("pvp-guide-aerathiel");
  });

  it("reserves edit and new", () => {
    expect(isReservedGuideSlug("edit")).toBe(true);
    expect(isReservedGuideSlug("getting-started")).toBe(false);
  });
});

describe("guide headings", () => {
  it("extracts h2/h3 text and injects stable ids", () => {
    const { html, headings } = prepareGuideHtml(
      "<h2>How to obtain</h2><p>x</p><h3>Prices</h3><h2>How to obtain</h2>",
    );
    expect(headings.map((heading) => heading.id)).toEqual([
      "how-to-obtain",
      "prices",
      "how-to-obtain-2",
    ]);
    expect(html).toContain('id="how-to-obtain"');
    expect(html).toContain('id="how-to-obtain-2"');
  });

  it("reuses an existing heading id so the TOC matches the rendered anchor", () => {
    const { html, headings } = prepareGuideHtml('<h2 id="custom">Combat</h2>');
    expect(html).toContain('id="custom"');
    expect(headings.map((heading) => heading.id)).toEqual(["custom"]);
  });
});

describe("system guide articles", () => {
  it("includes a unique published getting-started page", () => {
    const slugs = SYSTEM_GUIDE_ARTICLES.map((article) => article.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    const start = SYSTEM_GUIDE_ARTICLES.find(
      (article) => article.slug === "getting-started",
    );
    expect(start?.published).toBe(true);
    expect(start?.seoDescription.length).toBeGreaterThan(80);
    expect(start?.seoDescription.length).toBeLessThanOrEqual(160);
  });

  it("keeps SEO titles and descriptions in range", () => {
    for (const article of SYSTEM_GUIDE_ARTICLES) {
      expect(article.seoTitle.length, article.slug).toBeLessThanOrEqual(60);
      expect(article.seoDescription.length, article.slug).toBeGreaterThan(80);
      expect(article.seoDescription.length, article.slug).toBeLessThanOrEqual(160);
    }
  });

  it("states combat and farming numbers from the game constants", () => {
    const article = (slug: string) => {
      const found = SYSTEM_GUIDE_ARTICLES.find((entry) => entry.slug === slug);
      return JSON.stringify(found);
    };
    expect(article("combat")).toContain("guide-reference-combat-rules");
    const farming = article("farming");
    expect(farming).toContain("guide-reference-farm-shop");
    expect(farming).toContain("Farm coins");
    expect(farming).toContain("guide-reference-farm-unlocks");
    expect(farming).not.toContain("250 ryo");
  });
});

describe("guide article validator", () => {
  const base = {
    slug: "training",
    title: "Training",
    category: "getting-started",
    content: "<p>Body</p>",
    sortOrder: 3,
    published: true,
    excerpt: "Train stats with Energy and unlock jutsu with mastery.",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-training-v1.webp",
  };
  const failingPaths = (input: Record<string, unknown>) => {
    const result = GuideArticleValidator.safeParse(input);
    return result.success ? [] : result.error.issues.map((issue) => issue.path[0]);
  };

  it("requires the hub card's excerpt and cover on published guides", () => {
    expect(failingPaths(base)).toEqual([]);
    expect(failingPaths({ ...base, excerpt: "  " })).toEqual(["excerpt"]);
    expect(failingPaths({ ...base, image: "" })).toEqual(["image"]);
  });

  it("rejects empty published markup and incomplete FAQs while retaining them in drafts", () => {
    for (const content of [
      "",
      "<p>&nbsp;<br></p>",
      "<script>not visible</script>",
      '<img src="https://example.com/image.webp">',
    ]) {
      expect(failingPaths({ ...base, content })).toEqual(["content"]);
      expect(failingPaths({ ...base, published: false, content })).toEqual([]);
    }
    const incomplete = [{ question: "Can I cook?", answer: "" }];
    expect(failingPaths({ ...base, faq: incomplete })).toEqual(["faq"]);
    expect(
      failingPaths({ ...base, published: false, content: "", faq: incomplete }),
    ).toEqual([]);
    expect(
      failingPaths({
        ...base,
        faq: [
          {
            question: "Can I cook?",
            answer: "Yes, if you meet the recipe requirements.",
          },
        ],
      }),
    ).toEqual([]);
  });

  it("lets drafts save without an excerpt or cover", () => {
    expect(failingPaths({ ...base, published: false, excerpt: "", image: "" })).toEqual(
      [],
    );
  });
});
