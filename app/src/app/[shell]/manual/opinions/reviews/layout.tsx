import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Staff reviews",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
