import type { Metadata } from "next";
import { MiniGameStructuredData } from "@/layout/MiniGameStructuredData";
import { buildMetadata } from "@/libs/seo";
import {
  TD_GAME_NAME,
  TD_LANDING_DESCRIPTION,
  TD_LANDING_FAQ,
  TD_LANDING_TITLE,
} from "@/libs/towerDefense/landing";

export const metadata: Metadata = buildMetadata({
  title: TD_LANDING_TITLE,
  description: TD_LANDING_DESCRIPTION,
  path: "/towerDefense",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <MiniGameStructuredData
        path="/towerDefense"
        name={TD_GAME_NAME}
        description={TD_LANDING_DESCRIPTION}
        genre={["Tower defense", "Strategy"]}
        faq={TD_LANDING_FAQ}
      />
      {children}
    </>
  );
}
