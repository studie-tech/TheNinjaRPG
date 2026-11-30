import type { Metadata } from "next";
import { SB_OG_IMAGE_URL } from "@/drizzle/constants";
import { MiniGameStructuredData } from "@/layout/MiniGameStructuredData";
import { buildMetadata } from "@/libs/seo";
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

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <MiniGameStructuredData
        path="/silentBlade"
        name="Silent Blade"
        description={SB_LANDING_DESCRIPTION}
        image={SB_OG_IMAGE_URL}
        genre={["Stealth", "Action", "Puzzle"]}
        faq={SB_LANDING_FAQ}
      />
      {children}
    </>
  );
}
