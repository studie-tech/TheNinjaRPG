import type { Metadata } from "next";
import { buildMetadata } from "@/libs/seo";

export const metadata: Metadata = buildMetadata({
  title: "Opinions",
  description:
    "Share anonymous game feedback through owner surveys and staff reviews in TheNinja-RPG, the free browser-based ninja MMORPG.",
  path: "/manual/opinions",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
