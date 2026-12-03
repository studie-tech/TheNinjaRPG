import type { Metadata } from "next";
import { noindexMetadata } from "@/libs/seo";

// The reward ledger is a player utility, not a public game reference.
export const metadata: Metadata = noindexMetadata("User Rewards");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
