import type { Metadata } from "next";
import { cache } from "react";
import {
  absoluteUrl,
  buildMetadata,
  metadataPublicationTime,
  noindexMetadata,
} from "@/libs/seo";
import { findIndexableConceptImageMetadata } from "@/queries/conceptart";
import { drizzleDB } from "@/server/db";

type Props = { params: Promise<{ imageid: string }> };

/**
 * The card is the generated one from opengraph-image.tsx in this folder, named by its
 * public path. Left to Next, the tag would carry the path the page was rendered under,
 * which is the internal shell variant rather than the URL a crawler is meant to fetch.
 */
const cardFor = (id: string) => ({
  url: absoluteUrl(`/conceptart/${id}/opengraph-image`),
  width: 1200,
  height: 630,
  alt: "TheNinja-RPG Concept Art",
});

// Metadata and the server-rendered preview share one lookup for this artwork.
export const fetchArt = cache(async (id: string) => {
  return await findIndexableConceptImageMetadata(drizzleDB, id);
});

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params;
  const id = params.imageid;
  const image = await fetchArt(id);
  if (!image) {
    // Also the page a user watches their own generation on, so it keeps its card.
    return {
      ...noindexMetadata("Concept Art Not Found"),
      openGraph: { images: [cardFor(id)] },
    };
  }
  const prompt = image.prompt.trim().replace(/\s+/g, " ");
  const creator = image.user?.username || "Community artist";
  const date = metadataPublicationTime(image.createdAt);
  const metadata = buildMetadata({
    title: prompt ? `Concept Art: ${prompt}` : `Concept Art by ${creator}`,
    titleContext: date,
    description: `Concept art by ${creator}, created ${date} in TheNinja-RPG. ${
      prompt || "View this player's artwork and explore the community gallery."
    }`,
    path: `/conceptart/${id}`,
    type: "article",
  });
  return {
    ...metadata,
    openGraph: {
      ...metadata.openGraph,
      images: [cardFor(id)],
    },
    twitter: {
      ...metadata.twitter,
      images: [cardFor(id)],
    },
  };
}
