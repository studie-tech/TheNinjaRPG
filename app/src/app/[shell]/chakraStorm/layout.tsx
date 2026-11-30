import type { Metadata } from "next";
import { CS_OG_IMAGE_URL } from "@/drizzle/constants";
import { MiniGameStructuredData } from "@/layout/MiniGameStructuredData";
import {
  CS_LANDING_DESCRIPTION,
  CS_LANDING_FAQ,
  CS_LANDING_TITLE,
} from "@/libs/chakraStorm/landing";
import { buildMetadata } from "@/libs/seo";

export const metadata: Metadata = buildMetadata({
  title: CS_LANDING_TITLE,
  description: CS_LANDING_DESCRIPTION,
  path: "/chakraStorm",
  image: CS_OG_IMAGE_URL,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <MiniGameStructuredData
        path="/chakraStorm"
        name="Chakra Storm"
        description={CS_LANDING_DESCRIPTION}
        image={CS_OG_IMAGE_URL}
        genre={["Survivors-like", "Action", "Roguelite"]}
        faq={CS_LANDING_FAQ}
      />
      {children}
    </>
  );
}
