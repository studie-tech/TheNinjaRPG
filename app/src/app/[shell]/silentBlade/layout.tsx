import type { Metadata } from "next";
import { SB_OG_IMAGE_URL } from "@/drizzle/constants";
import { absoluteUrl, buildMetadata, SITE_URL } from "@/libs/seo";
import {
  SB_LANDING_DESCRIPTION,
  SB_LANDING_FAQ,
  SB_LANDING_TITLE,
} from "@/libs/silentBlade/landing";

export const metadata: Metadata = buildMetadata({
  title: SB_LANDING_TITLE,
  description: SB_LANDING_DESCRIPTION,
  path: "/silentBlade",
  image: SB_OG_IMAGE_URL,
});

/** The minigame and its FAQ as schema.org data, in the prerendered HTML crawlers read. */
const JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "VideoGame",
      "@id": `${absoluteUrl("/silentBlade")}#game`,
      name: "Silent Blade",
      url: absoluteUrl("/silentBlade"),
      description: SB_LANDING_DESCRIPTION,
      image: SB_OG_IMAGE_URL,
      genre: ["Stealth", "Action", "Puzzle"],
      gamePlatform: ["Web browser"],
      applicationCategory: "Game",
      operatingSystem: "Any (browser-based)",
      playMode: "SinglePlayer",
      inLanguage: "en",
      isPartOf: { "@id": `${SITE_URL}/#game` },
      publisher: { "@id": `${SITE_URL}/#organization` },
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
      },
    },
    {
      "@type": "FAQPage",
      mainEntity: SB_LANDING_FAQ.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: { "@type": "Answer", text: item.answer },
      })),
    },
  ],
}).replace(/</g, "\\u003c");

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD is escaped so `<` cannot close the script tag.
        dangerouslySetInnerHTML={{ __html: JSON_LD }}
      />
      {children}
    </>
  );
}
