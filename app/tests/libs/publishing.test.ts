import { describe, expect, it } from "bun:test";
import { matchingArticleTitles, reviewArticle } from "@/libs/publishing";

describe("article writing review", () => {
  it("counts visible text and headings without script, style or empty-editor content", () => {
    const result = reviewArticle(
      "<script><h2>Fake section</h2></script><style>.x {color:red}</style><p>&nbsp;</p><h2>Prepare <strong>your ninja</strong></h2><p>Use &lt;target&gt; &amp; practice.</p>",
    );
    expect(result.words).toBe(7);
    expect(result.headings).toEqual([{ level: 2, text: "Prepare your ninja" }]);
    expect(reviewArticle("<p><br></p>").words).toBe(0);
  });

  it("distinguishes missing image descriptions from deliberately decorative images", () => {
    const result = reviewArticle(
      '<img src="/one.webp"><img src="/two.webp" alt=""><img src="/three.webp" alt="A map of the village">',
    );
    expect(result.images).toBe(3);
    expect(result.missingAlt).toBe(1);
  });

  it("identifies known redirect links only on this site's parsed hostname", () => {
    const result = reviewArticle(
      '<a href="/profile/edit">Edit</a><a href="https://www.theninja-rpg.com/guide/browser-rpg">Start</a><a href="https://theninja-rpg.com/guide/great-fireball">Jutsu</a><a href="https://www.theninja-rpg.com.evil.example/profile/edit">Other site</a><a href="/profile/edit">Repeated</a><a href="#steps">Steps</a>',
    );
    expect(result.links).toHaveLength(5);
    expect(result.outdatedLinks).toEqual([
      { href: "/profile/edit", replacement: "/profile?tab=edit" },
      {
        href: "https://www.theninja-rpg.com/guide/browser-rpg",
        replacement: "/guide/getting-started",
      },
      {
        href: "https://theninja-rpg.com/guide/great-fireball",
        replacement: "/manual/jutsu/jwXvmSztaK81u2k98Hc1Z",
      },
    ]);
  });
});

describe("existing article titles", () => {
  const articles = [
    { title: "TheNinja-RPG Beginner’s Guide", id: "existing" },
    { title: "Training", id: "training" },
  ];
  it("finds the existing article despite branding, punctuation and case differences", () => {
    expect(matchingArticleTitles("BEGINNER'S GUIDE", articles)).toEqual([articles[0]!]);
    expect(matchingArticleTitles("Training | TheNinja-RPG", articles)).toEqual([
      articles[1]!,
    ]);
    expect(matchingArticleTitles("", articles)).toEqual([]);
    expect(matchingArticleTitles("Advanced training techniques", articles)).toEqual([]);
  });
});
