import { GUIDE_CATEGORY_LABELS } from "@/drizzle/constants";
import { metaDescription } from "@/libs/seo";

/**
 * The stored seoDescription is written as the whole snippet. The templated lead-in only
 * belongs on the fallback, where the excerpt or body opening needs the framing; on top
 * of a hand-written description it would repeat the title and the brand back to back.
 */
export const guideDescription = (article: {
  title: string;
  category: keyof typeof GUIDE_CATEGORY_LABELS;
  seoDescription: string | null;
  excerpt: string | null;
  content: string;
}) =>
  article.seoDescription
    ? metaDescription(article.seoDescription)
    : metaDescription(
        article.excerpt || article.content,
        `${article.title} is a ${GUIDE_CATEGORY_LABELS[article.category].toLowerCase()} guide for TheNinja-RPG.`,
      );
