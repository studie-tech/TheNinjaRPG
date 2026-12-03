"use client";

import { ArrowLeft, ArrowRight, BookOpenText, Database, Pencil } from "lucide-react";
import { GUIDE_CATEGORY_LABELS, type GuideCategory } from "@/drizzle/constants";
import type { GuideArticle } from "@/drizzle/schema";
import ContentBox from "@/layout/ContentBox";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import { prepareGuideHtml } from "@/libs/guide/html";
import { parseHtml } from "@/utils/parse";
import { canChangeContent } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";

interface NeighborGuide {
  slug: string;
  title: string;
  excerpt?: string | null;
  image?: string | null;
}

interface GuideArticleViewProps {
  article: GuideArticle;
  previous?: NeighborGuide;
  next?: NeighborGuide;
  related: NeighborGuide[];
  /** Server-rendered table for a hub page; see GuideCatalog. */
  catalog?: React.ReactNode;
}

export const GuideArticleView: React.FC<GuideArticleViewProps> = ({
  article,
  previous,
  next,
  related,
  catalog,
}) => {
  const { data: userData } = useUserDataSelector((u) => ({ role: u.role }));
  const isStaff = Boolean(userData && canChangeContent(userData.role));
  const { html, headings } = prepareGuideHtml(article.content);
  const categoryLabel = GUIDE_CATEGORY_LABELS[article.category as GuideCategory];
  const dataHref = relatedManualHref(article);
  const hasKeepReading = Boolean(previous || next || related.length > 0);

  return (
    <>
      <ContentBox
        title={article.title}
        subtitle={article.subtitle || categoryLabel}
        defaultBackHref="/guide"
        topRightContent={
          isStaff ? (
            <Link
              href={`/guide/edit/${article.id}`}
              className="flex items-center gap-1 font-bold text-orange-500 hover:text-orange-700"
            >
              <Pencil className="h-4 w-4" />
              Edit
            </Link>
          ) : undefined
        }
      >
        <p className="text-muted-foreground mb-3 text-sm">
          Updated{" "}
          <time dateTime={new Date(article.updatedAt).toISOString()}>
            {new Date(article.updatedAt).toISOString().slice(0, 10)}
          </time>
        </p>
        {article.image && (
          <Image
            src={article.image}
            alt={article.title}
            width={768}
            height={384}
            loading="eager"
            fetchPriority="high"
            className="mb-4 max-h-72 w-full rounded-md object-cover"
          />
        )}
        {headings.length > 1 && (
          <details className="mb-4 rounded-md border bg-popover p-3 shadow-sm lg:hidden">
            <summary className="cursor-pointer font-bold text-muted-foreground text-xs uppercase tracking-[0.14em]">
              On this page
            </summary>
            <GuideToc headings={headings} />
          </details>
        )}
        <div className="lg:grid lg:grid-cols-[1fr_13rem] lg:items-start lg:gap-6">
          <article
            data-reading-text
            className="min-w-0 space-y-3 [&_a]:font-bold [&_a]:text-orange-500 [&_a]:hover:text-orange-700 [&_h2]:mt-5 [&_h2]:scroll-mt-24 [&_h2]:font-bold [&_h2]:text-xl [&_h3]:mt-4 [&_h3]:scroll-mt-24 [&_h3]:font-semibold [&_h3]:text-lg [&_ul]:ml-5 [&_ul]:list-disc"
          >
            {parseHtml(html)}
          </article>
          {headings.length > 1 && (
            <nav
              className="sticky top-24 hidden h-fit rounded-md border bg-popover p-3 shadow-sm lg:block"
              aria-label="On this page"
            >
              <p className="mb-2 font-bold text-muted-foreground text-xs uppercase tracking-[0.14em]">
                On this page
              </p>
              <GuideToc headings={headings} />
            </nav>
          )}
        </div>
        {catalog}
        <GuideFaq faq={article.faq ?? []} />
        {dataHref && (
          <p className="mt-6">
            <Link
              href={dataHref}
              className="inline-flex items-center gap-1 font-bold text-orange-500 hover:text-orange-700"
            >
              <Database className="h-4 w-4" />
              View in game data
            </Link>
          </p>
        )}
      </ContentBox>

      {hasKeepReading && (
        <ContentBox
          title="Keep reading"
          subtitle={`More ${categoryLabel.toLowerCase()} guides`}
          initialBreak={true}
          alreadyHasH1={true}
        >
          {(previous || next) && (
            <div
              className={`grid grid-cols-1 gap-3 ${
                previous && next ? "sm:grid-cols-2" : ""
              }`}
            >
              {previous && <GuideNavCard article={previous} direction="previous" />}
              {next && <GuideNavCard article={next} direction="next" />}
            </div>
          )}
          {related.length > 0 && (
            <div className={previous || next ? "mt-4" : undefined}>
              <p className="mb-2 font-bold text-sm text-muted-foreground">
                Also in this section
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {related.map((item) => (
                  <GuideNavCard key={item.slug} article={item} />
                ))}
              </div>
            </div>
          )}
        </ContentBox>
      )}
    </>
  );
};

export const GuideToc: React.FC<{
  headings: { id: string; text: string; level: 2 | 3 }[];
}> = ({ headings }) => (
  <ol className="mt-2 space-y-0.5 border-l pl-3 text-sm">
    {headings.map((heading) => (
      <li key={heading.id} className={heading.level === 3 ? "ml-3" : undefined}>
        <a
          href={`#${heading.id}`}
          className="block rounded-sm py-0.5 text-orange-600 hover:text-orange-800"
        >
          {heading.text}
        </a>
      </li>
    ))}
  </ol>
);

/** Visible FAQ answers shared by published articles and their editor preview. */
export const GuideFaq = ({ faq }: { faq: NonNullable<GuideArticle["faq"]> }) =>
  faq.length ? (
    <section className="mt-6">
      <h2 className="text-xl font-bold">Frequently asked questions</h2>
      <dl className="mt-3 space-y-3">
        {faq.map((item, index) => (
          <div key={`${index}-${item.question}`}>
            <dt className="font-bold">{item.question}</dt>
            <dd className="mt-1">{item.answer}</dd>
          </div>
        ))}
      </dl>
    </section>
  ) : null;

const GuideNavCard: React.FC<{
  article: NeighborGuide;
  direction?: "previous" | "next";
}> = ({ article, direction }) => {
  const isNext = direction === "next";
  return (
    <Link
      href={`/guide/${article.slug}`}
      className={`group flex gap-3 rounded-lg border p-3 transition-colors hover:border-orange-500 hover:bg-orange-500/5 ${
        isNext ? "sm:flex-row-reverse sm:text-right" : ""
      }`}
    >
      <GuideThumb src={article.image} alt={article.title} />
      <div className="min-w-0 grow">
        {direction && (
          <p className="flex items-center gap-1 font-bold text-muted-foreground text-xs uppercase tracking-wide">
            {isNext ? (
              <>
                Next
                <ArrowRight className="h-3 w-3" />
              </>
            ) : (
              <>
                <ArrowLeft className="h-3 w-3" />
                Previous
              </>
            )}
          </p>
        )}
        <p
          className={`font-bold leading-tight group-hover:text-orange-600 ${direction ? "mt-1" : ""}`}
        >
          {article.title}
        </p>
        {article.excerpt && (
          <p className="mt-1 line-clamp-2 text-sm">{article.excerpt}</p>
        )}
      </div>
    </Link>
  );
};

const GuideThumb: React.FC<{ src?: string | null; alt: string }> = ({ src, alt }) =>
  src ? (
    <Image
      src={src}
      alt={alt}
      width={256}
      height={128}
      className="h-20 w-32 shrink-0 rounded-md border object-cover"
    />
  ) : (
    <div className="flex h-20 w-32 shrink-0 items-center justify-center rounded-md border bg-muted">
      <BookOpenText className="h-7 w-7 text-orange-500" />
    </div>
  );

const relatedManualHref = (article: GuideArticle) => {
  if (article.relatedBloodlineId) {
    return `/manual/bloodline/${article.relatedBloodlineId}`;
  }
  if (article.relatedItemId) return `/manual/item/${article.relatedItemId}`;
  if (article.relatedJutsuId) return `/manual/jutsu/${article.relatedJutsuId}`;
  return null;
};
