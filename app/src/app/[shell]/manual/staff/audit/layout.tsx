import type { Metadata } from "next";
import { buildMetadata } from "@/libs/seo";

export const metadata: Metadata = buildMetadata({
  title: "Anti-Corruption",
  description: "Staff gameplay grants, benefits and transfers.",
  path: "/manual/staff/audit",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
