"use client";
import { MessageSquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ContentProposalEntityType, ItemType } from "@/drizzle/constants";
import Link from "@/layout/Link";
import { ENTITY_LABELS } from "@/libs/contentReview/labels";
import { canSuggestNewContent } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";

/** Open an unsaved editor without running the catalog's create mutation. */
export function SuggestNewContent({
  type,
  itemType,
}: {
  type: Exclude<ContentProposalEntityType, "SPLASH">;
  itemType?: ItemType;
}) {
  const { data: user } = useUserDataSelector((profile) => ({ role: profile.role }));
  if (!user || !canSuggestNewContent(user.role)) return null;
  const label = "Suggest New " + ENTITY_LABELS[type];
  return (
    <Button asChild className="gap-2" hoverText={label}>
      <Link
        aria-label={label}
        href={`/manual/review/new?type=${type}${itemType ? "&itemType=" + itemType : ""}`}
      >
        <MessageSquarePlus className="size-5" />
        <span className="hidden sm:inline">Suggest New</span>
      </Link>
    </Button>
  );
}
