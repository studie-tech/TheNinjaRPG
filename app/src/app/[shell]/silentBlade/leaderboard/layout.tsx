import type { Metadata } from "next";
import { SB_OG_IMAGE_URL } from "@/drizzle/constants";
import { buildMetadata } from "@/libs/seo";

export const metadata: Metadata = buildMetadata({
  title: "Silent Blade Leaderboards and Village Standings",
  description:
    "This week's Silent Blade village standings and the best verified clears of the daily and elusive contracts, ranked by stars and then by time.",
  path: "/silentBlade/leaderboard",
  image: SB_OG_IMAGE_URL,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
