"use client";

import { Button } from "@/components/ui/button";
import type { GuideCategory } from "@/drizzle/constants";
import Link from "@/layout/Link";
import { guideDescription } from "@/libs/guide/snippets";
import { matchingArticleTitles, reviewArticle } from "@/libs/publishing";
import { metaTitle, SITE_NAME, stripSiteName } from "@/libs/seo";

/** Live writing advice shared by guide editors and the opening posts of news and forum guides. */
export const PublishingReview = ({
  content,
  title,
  kind,
  guide,
  relatedArticles = [],
  relatedScope = "the loaded topics on this board",
  relatedError,
  onRetryRelated,
}: PublishingReviewProps) => {
  const review = reviewArticle(content);
  const matches = relatedArticles.filter(
    (article) =>
      matchingArticleTitles(title, [article]).length > 0 ||
      Boolean(
        guide?.seoTitle && matchingArticleTitles(guide.seoTitle, [article]).length > 0,
      ),
  );
  const issues: string[] = [];
  if (!review.words) issues.push("Add written content that explains the topic.");
  if (
    review.words &&
    !review.headings.length &&
    (kind === "guide" || review.words >= 150)
  )
    issues.push(
      "Split the article into short, descriptive sections using Heading 2 or Heading 3.",
    );
  if (review.headings.some((heading) => heading.level === 1))
    issues.push(
      "Use Heading 2 or Heading 3 in the body; the page title supplies Heading 1.",
    );
  if (review.headings.some((heading) => !heading.text.trim()))
    issues.push("Remove empty headings.");
  if (review.headings.some((heading) => heading.text.length > 90))
    issues.push(
      "Shorten headings over 90 characters and move the explanation into a paragraph.",
    );
  if (review.missingAlt)
    issues.push(
      `${review.missingAlt} embedded image${review.missingAlt === 1 ? " needs" : "s need"} an alt attribute. Describe informative images; decorative images can use empty alt text.`,
    );
  const fullTitleLength =
    stripSiteName(guide?.seoTitle || title)
      .replace(/\s+/g, " ")
      .trim().length + ` | ${SITE_NAME}`.length;
  const description = guide ? guideDescription({ ...guide, title, content }) : "";
  if (guide) {
    if (!guide.image?.trim()) issues.push("Choose a cover image for the guide card.");
    if (!guide.excerpt?.trim())
      issues.push("Write an excerpt explaining what the guide helps the player do.");
    if (fullTitleLength > 70)
      issues.push(
        "The search title will be shortened. Put its important words first or shorten the SEO title.",
      );
    if (description.length < 50)
      issues.push(
        "Write a more informative search description in the SEO description field.",
      );
    if ((guide.seoDescription?.trim().length ?? 0) > 160)
      issues.push("Keep the SEO description within 160 characters.");
  }
  return (
    <section
      aria-label="Publishing review"
      className="bg-muted/20 space-y-3 rounded-md border p-3 text-sm"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">Before publishing</h3>
        <span className="text-muted-foreground text-xs">
          {review.words} body words · {review.headings.length} headings ·{" "}
          {review.images} images · {review.links.length} links
        </span>
      </div>
      <p className="text-muted-foreground">
        {guide
          ? "Writing suggestions do not prevent saving. Published guides require written content, an excerpt, a cover and complete FAQ entries."
          : "These writing suggestions do not prevent posting. Review the article’s facts, scope and links before sharing it."}
      </p>
      {issues.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5">
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      ) : (
        <p>
          Structure checks passed. Verify the game facts and link destinations before
          publishing.
        </p>
      )}
      {review.outdatedLinks.length > 0 && (
        <div>
          <p className="font-medium">Link directly to the current page:</p>
          <ul className="list-disc space-y-1 pl-5">
            {review.outdatedLinks.map(({ href, replacement }) => (
              <li key={href}>
                <span className="break-all">{href}</span> →{" "}
                <Link
                  href={replacement}
                  target="_blank"
                  className="break-all underline"
                >
                  {replacement}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {matches.length > 0 && (
        <div>
          <p className="font-medium">
            A matching title exists in {relatedScope}. Check whether to update it or
            make this article’s scope distinct.
          </p>
          <ul className="list-disc pl-5">
            {matches.map((article) => (
              <li key={article.href}>
                <Link href={article.href} target="_blank" className="underline">
                  {article.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {relatedError && (
        <p role="status">
          The guide list could not load.{" "}
          <Button type="button" variant="link" size="sm" onClick={onRetryRelated}>
            Retry title check
          </Button>
        </p>
      )}
      {guide && (
        <fieldset
          className="bg-popover min-w-0 space-y-1 rounded-md border p-3"
          aria-label="Search preview"
        >
          <p className="text-muted-foreground text-xs">
            Search preview · {metaTitle(guide.seoTitle || title).length}/70 title
            characters · {description.length}/160 description characters
          </p>
          <p className="text-xs break-all">/guide/{guide.slug}</p>
          <p className="text-link text-base font-semibold break-words">
            {metaTitle(guide.seoTitle || title)}
          </p>
          <p className="break-words">{description}</p>
          <p className="text-muted-foreground pt-1 text-xs">
            Uses the SEO fields when filled; otherwise the title, excerpt and body
            supply the snippet.
          </p>
        </fieldset>
      )}
      <details>
        <summary className="cursor-pointer font-medium">Editorial checklist</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {kind === "guide" ? (
            <>
              <li>
                Cover the prerequisites, steps, expected result and common problems. Use
                the length the topic needs.
              </li>
              <li>
                Check the{" "}
                <Link href="/guide" target="_blank" className="underline">
                  existing guides
                </Link>{" "}
                before adding another article about the same topic. Use game data for
                individual item and jutsu references.
              </li>
              <li>
                Add FAQs only when they answer useful player questions, and preserve the
                original author’s credit when revising a guide.
              </li>
            </>
          ) : (
            <>
              <li>
                Lead with what changed, who it affects and what players should do.
              </li>
              <li>
                State whether changes are live or planned, with dates when relevant.
              </li>
              <li>
                Check recent news before posting the same announcement again. Link to a
                maintained guide for detailed instructions.
              </li>
            </>
          )}
          <li>
            Check ranks, costs, limits and effects against current game data. Link to
            the relevant reference.
          </li>
          <li>
            Preview the article, check its links and keep long explanations in
            paragraphs.
          </li>
        </ul>
      </details>
    </section>
  );
};

export type PublishingReviewProps = {
  content: string;
  title: string;
  kind: "guide" | "news";
  relatedArticles?: { title: string; href: string }[];
  relatedScope?: string;
  relatedError?: boolean;
  onRetryRelated?: () => void;
  guide?: {
    slug: string;
    category: GuideCategory;
    image: string | null;
    excerpt: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
  };
};
