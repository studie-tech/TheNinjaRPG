import type { Metadata } from "next";
import { cache } from "react";
import { guideDescription } from "@/libs/guide/snippets";
import { buildMetadata, noindexMetadata } from "@/libs/seo";
import { fetchGuideBySlug } from "@/queries/guide";
import { drizzleDB } from "@/server/db";

type Props = { params: Promise<{ slug: string }> };

export const getGuide = cache(
  async (slug: string) => await fetchGuideBySlug(drizzleDB, slug),
);

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { slug } = await props.params;
  const article = await getGuide(slug);
  if (!article?.published) return noindexMetadata("Guide Not Found");
  return buildMetadata({
    title: article.seoTitle || article.title,
    description: guideDescription(article),
    path: `/guide/${article.slug}`,
    image: article.image || undefined,
    type: "article",
  });
}
