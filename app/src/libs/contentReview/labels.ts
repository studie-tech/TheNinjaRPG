import type {
  ContentProposalCategory,
  ContentProposalEntityType,
  ContentProposalRejectReason,
  ContentProposalSource,
  ContentProposalStatus,
} from "@/drizzle/constants";

/** Display name of each content type, in server messages and on the review desk. */
export const ENTITY_LABELS: Record<ContentProposalEntityType, string> = {
  JUTSU: "Jutsu",
  ITEM: "Item",
  BLOODLINE: "Bloodline",
  QUEST: "Quest",
  BADGE: "Badge",
  TITLE: "Title",
  SPLASH: "Welcome board",
  GAME_ASSET: "Asset",
  AI: "AI",
};

/** AI forms load the schema-backed validator only through the AI editor. */
export const suggestionHref = (
  type: ContentProposalEntityType,
  options: { itemType?: string; rejectedId?: string } = {},
) => {
  const path = type === "AI" ? "/manual/ai/edit/new" : "/manual/review/new";
  const params = new URLSearchParams({ type });
  if (options.itemType) params.set("itemType", options.itemType);
  if (options.rejectedId) params.set("rejectedId", options.rejectedId);
  return path + "?" + params.toString();
};

/** Display name of each suggestion source, on the review desk and its statistics. */
export const SOURCE_LABELS: Record<ContentProposalSource, string> = {
  AGENT: "Content audit",
  STAFF: "Staff",
};

/** Display name of each suggestion category, on the review desk and the suggest dialog. */
export const CATEGORY_LABELS: Record<ContentProposalCategory, string> = {
  GRAMMAR: "Grammar",
  BALANCE: "Balance",
  SOUND: "Sound",
  ANIMATION: "Animation",
  VISUAL: "Visual",
  CONSISTENCY: "Consistency",
  NEW_CONTENT: "New content",
};

/** Display name of each suggestion status. */
export const STATUS_LABELS: Record<ContentProposalStatus, string> = {
  PENDING: "Pending",
  APPLIED: "Applied",
  REJECTED: "Rejected",
  OUTDATED: "Outdated",
  REVERTED: "Reverted",
};

/** Reasons a reviewer can give for rejecting a suggestion, as the review desk offers them. */
export const REJECT_REASON_LABELS: Record<ContentProposalRejectReason, string> = {
  NOT_AN_IMPROVEMENT: "Not an improvement",
  FACTUALLY_WRONG: "Factually wrong",
  STYLE_MISMATCH: "Doesn't fit the game's style",
  WRONG_CHANGE: "Right idea, wrong change",
  OTHER: "Other",
};
