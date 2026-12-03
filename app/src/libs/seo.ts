import type { Metadata } from "next";
import { SITE_URL } from "@/drizzle/constants";
import { htmlToPlainText } from "@/utils/sanitize";

export { SITE_URL };
export const SITE_NAME = "TheNinja-RPG";

/** Route of the generated 1200x630 social card (app/opengraph-image.tsx). */
export const OG_IMAGE_PATH = "/opengraph-image";

export const SITE_TITLE = "TheNinja-RPG | Free Ninja Browser RPG & Online Battles";
export const SITE_DESCRIPTION =
  "Play TheNinja-RPG, a free ninja browser RPG. Master jutsu, join a village and battle other players in tactical combat. No download required.";

/**
 * absoluteUrl
 * - Resolves a site-relative path against the canonical origin
 * @param path - Path beginning with a slash, or an already absolute URL
 */
export const absoluteUrl = (path: string) => {
  if (path.startsWith("http")) return path;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
};

/**
 * Brand tokens a title may already carry, and the connectors that can join them to the
 * rest of the title. Only the edges are matched, so a title that merely mentions the
 * game mid-sentence is left alone.
 */
const SITE_NAME_TOKENS = "TheNinja-RPG|The Ninja RPG|The Ninja-RPG|TNR";
const SITE_NAME_JOINERS = "[|:\\-–—]|\\b(?:in|of|for|on|from|to|at|with|about)\\b";
const SITE_NAME_LEADING = new RegExp(
  `^(?:${SITE_NAME_TOKENS})\\b\\s*(?:[|:\\-–—]\\s*)?`,
  "i",
);
const SITE_NAME_TRAILING = new RegExp(
  `\\s*(?:${SITE_NAME_JOINERS})?\\s*\\b(?:${SITE_NAME_TOKENS})$`,
  "i",
);

/**
 * stripSiteName
 * - Removes the brand from the start or end of a page title so buildMetadata can append
 *   it exactly once. Guide articles store an seoTitle written as the whole browser-tab
 *   title ("Aerathiel TheNinja-RPG", "Bloodlines in TheNinja-RPG"), and a template that
 *   appends the brand would print it twice ("Aerathiel TheNinja-RPG | TheNinja-RPG"). A
 *   joining preposition goes with the brand -- "Bloodlines in TheNinja-RPG" becomes
 *   "Bloodlines", which the suffix then completes -- because "Bloodlines in |
 *   TheNinja-RPG" is worse than either.
 * @param title - Page title that may or may not already carry the brand
 */
export const stripSiteName = (title: string) => {
  const stripped = title
    .replace(SITE_NAME_LEADING, "")
    .replace(SITE_NAME_TRAILING, "")
    .trim();
  return stripped.length > 0 ? stripped : title.trim();
};

/**
 * metaDescription
 * - Turns stored content descriptions, which may contain HTML and long prose, into a
 *   readable single-line snippet bounded to 160 characters.
 * @param text - Raw description text
 * @param prefix - Optional lead-in placed before the description
 */
export const metaDescription = (text: string, prefix?: string) => {
  const clean = htmlToPlainText(text);
  return boundDescription(prefix ? `${prefix} ${clean}` : clean);
};

/** Bound plain text without treating decoded angle brackets or entities as HTML again. */
const boundDescription = (text: string) => {
  const full = text.replace(/\s+/g, " ").trim();
  if (full.length <= 160) return full;
  let snippet = full.slice(0, 157);
  const wordBoundary = snippet.lastIndexOf(" ");
  if (/\S/.test(full[157] ?? "") && wordBoundary > 0) {
    snippet = snippet.slice(0, wordBoundary);
  }
  return `${snippet.replace(/[\s.,;:!?…]+$/u, "")}...`;
};

/** Fit a search title around its brand and optional identifying context. */
export const metaTitle = (title: string, context?: string) => {
  const suffix = ` | ${SITE_NAME}`;
  const clean = stripSiteName(title).replace(/\s+/g, " ").trim();
  // Context survives truncation so recurring topics retain their publication context.
  const detail = context
    ? ` · ${context.replace(/\s+/g, " ").trim().slice(0, 30)}`
    : "";
  const budget = 70 - suffix.length - detail.length;
  let heading = clean;
  if (heading.length > budget) {
    heading = heading.slice(0, budget - 1).trimEnd();
    const boundary = heading.lastIndexOf(" ");
    if (boundary > budget / 2) heading = heading.slice(0, boundary);
    heading = `${heading.replace(/[\s.,;:!?…–—-]+$/u, "")}…`;
  }
  return `${heading}${detail}${suffix}`;
};

/** Publication identity for entries posted seconds apart with the same authored title. */
export const metadataPublicationTime = (date: Date) =>
  `${date.toISOString().slice(0, 19).replace("T", " ")} UTC`;

interface BuildMetadataInput {
  /** Page title; the shared formatter appends the site name within a 70-character budget. */
  title: string;
  /** Identifying context retained when a long title is shortened. */
  titleContext?: string;
  /** Plain-text meta description; convert stored HTML with metaDescription at its source. */
  description: string;
  /** Site-relative canonical path, e.g. "/manual/bloodline". */
  path: string;
  /** Absolute image URL for OpenGraph/Twitter cards. Defaults to the site logo. */
  image?: string;
  /** Set for staff tooling and other pages that should never appear in search. */
  noindex?: boolean;
  /** OpenGraph type; articles use "article" so news posts get richer treatment. */
  type?: "website" | "article";
}

/**
 * Robots policy of every noindex page: index only. These pages link onward to URLs the
 * sitemap does advertise, and `follow: false` would tell Google to ignore those links --
 * a good way to strand the very pages that should get indexed.
 */
const NOINDEX_ROBOTS: Metadata["robots"] = { index: false };

/**
 * buildMetadata
 * - Builds a Next.js Metadata object with a self-referencing canonical plus matching
 *   OpenGraph and Twitter tags. Pages that skip this inherit the root metadata, which
 *   makes them look like duplicates of the homepage to search engines.
 * @param input - Page title, description, canonical path and optional overrides
 */
export const buildMetadata = ({
  title,
  titleContext,
  description,
  path,
  image,
  noindex,
  type = "website",
}: BuildMetadataInput): Metadata => {
  const url = absoluteUrl(path);
  // Declaring an openGraph object replaces the image Next would otherwise inject from
  // app/opengraph-image.tsx, so the generated card is referenced explicitly here.
  const images = image
    ? [image]
    : [{ url: absoluteUrl(OG_IMAGE_PATH), width: 1200, height: 630, alt: SITE_NAME }];
  // Built with `absolute` rather than relying on the root title.template: a segment
  // layout that sets a plain string title (e.g. /manual) replaces the template for all
  // of its children, which would drop the brand suffix from nested pages.
  const fullTitle = metaTitle(title, titleContext);
  const snippet = boundDescription(description);
  return {
    title: { absolute: fullTitle },
    description: snippet,
    // A noindex page must not name a canonical: see noindexMetadata below for why.
    alternates: { canonical: noindex ? null : url },
    ...(noindex ? { robots: NOINDEX_ROBOTS } : {}),
    openGraph: {
      title: fullTitle,
      description: snippet,
      url,
      siteName: SITE_NAME,
      images,
      locale: "en_US",
      type,
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description: snippet,
      images,
    },
  };
};

/**
 * noindexMetadata
 * - Convenience wrapper for staff-only and utility routes that must stay out of the
 *   index but still need a sensible title in the browser tab.
 *
 * Uses `absolute` for the same reason buildMetadata does: these are segment layouts, and
 * a plain string title here would replace the root template for every nested route that
 * does not set its own.
 * @param title - Page title
 */
export const noindexMetadata = (title: string): Metadata => ({
  title: { absolute: metaTitle(title) },
  robots: NOINDEX_ROBOTS,
  // Next resolves each metadata key against the nearest ancestor that declares it, so
  // omitting `alternates` here does not mean "no canonical" -- it means the parent
  // segment's canonical is inherited. A staff route under /manual would then answer
  // `noindex` while naming an indexable page as its canonical (e.g. /manual/logs naming
  // /manual), the one combination Google asks you not to ship: the noindex can be
  // consolidated onto the canonical target.
  // Declaring the key with a null value replaces the inherited one and emits no tag.
  alternates: { canonical: null },
});
