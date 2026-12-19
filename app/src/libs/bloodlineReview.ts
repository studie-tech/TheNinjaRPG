import { SUPPORT_TICKET_LIMITS } from "@/drizzle/constants";
export const reviewTag = "bloodline-review";
/** Prepare a private request without replacing an existing draft or dropping tags. */
export const prepareBloodlineReview = (tags: string[], title?: string) => {
  if (!tags.includes(reviewTag) && tags.length >= SUPPORT_TICKET_LIMITS.MAX_TAGS)
    return null;
  return {
    title: title?.trim() ? title : "Bloodline change review",
    tags: tags.includes(reviewTag) ? tags : [...tags, reviewTag],
    isPublic: false,
  };
};
