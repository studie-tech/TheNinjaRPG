import { absoluteUrl, SITE_URL } from "@/libs/seo";

interface MiniGameStructuredDataProps {
  path: string;
  name: string;
  description: string;
  image?: string;
  genre: string[];
  faq: readonly { question: string; answer: string }[];
}

/**
 * A free minigame and its FAQ as schema.org data. Kept as a server component so crawlers
 * see it in the prerendered HTML.
 */
export const MiniGameStructuredData: React.FC<MiniGameStructuredDataProps> = ({
  path,
  name,
  description,
  image,
  genre,
  faq,
}) => {
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "VideoGame",
        "@id": `${absoluteUrl(path)}#game`,
        name,
        url: absoluteUrl(path),
        description,
        ...(image ? { image } : {}),
        genre,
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
        mainEntity: faq.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: { "@type": "Answer", text: item.answer },
        })),
      },
    ],
  }).replace(/</g, "\\u003c");

  return (
    <script
      type="application/ld+json"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD is escaped so `<` cannot close the script tag.
      dangerouslySetInnerHTML={{ __html: jsonLd }}
    />
  );
};
