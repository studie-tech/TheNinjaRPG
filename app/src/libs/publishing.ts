import { SITE_URL, stripSiteName } from "@/libs/seo";
import sanitize, { htmlToPlainText } from "@/utils/sanitize";

/** Review rendered writing without counting markup, scripts or empty editor paragraphs. */
export const reviewArticle = (content: string) => {
  const links: string[] = [];
  let images = 0;
  let missingAlt = 0;
  const cleaned = sanitize(content, {
    onOpenTag: (tag, attributes) => {
      if (tag === "a" && attributes.href) links.push(attributes.href);
      if (tag === "img" && attributes.src) {
        images++;
        if (attributes.alt === undefined) missingAlt++;
      }
    },
  });
  const text = htmlToPlainText(cleaned);
  const headings = Array.from(
    cleaned.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi),
    (match) => ({ level: Number(match[1]), text: htmlToPlainText(match[2] ?? "") }),
  );
  return {
    words: text.split(/\s+/).filter(Boolean).length,
    headings,
    images,
    missingAlt,
    links: [...new Set(links)],
    outdatedLinks: [...new Set(links)].flatMap((href) => {
      try {
        const url = new URL(href, SITE_URL);
        if (
          ![
            new URL(SITE_URL).hostname,
            new URL(SITE_URL).hostname.replace(/^www\./, ""),
          ].includes(url.hostname)
        )
          return [];
        const replacement = DIRECT_ARTICLE_LINKS[url.pathname];
        return replacement ? [{ href, replacement }] : [];
      } catch {
        return [];
      }
    }),
  };
};

/** Match authored titles despite site branding, punctuation and case differences. */
export const matchingArticleTitles = <T extends { title: string }>(
  title: string,
  articles: readonly T[],
) => {
  const target = normalizeTitle(title);
  return target
    ? articles.filter((article) => normalizeTitle(article.title) === target)
    : [];
};

const normalizeTitle = (title: string) =>
  stripSiteName(title)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

// Recommend the maintained destinations of retired guide URLs and the profile editor.
const DIRECT_ARTICLE_LINKS: Record<string, string> = {
  "/profile/edit": "/profile?tab=edit",
  "/guide/browser-rpg": "/guide/getting-started",
  "/guide/great-fireball": "/manual/jutsu/jwXvmSztaK81u2k98Hc1Z",
  "/guide/senbon-needles": "/manual/item/R_xTf5Fy8EDcrJrRCwAcf",
};
