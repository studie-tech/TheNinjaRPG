/** Categories shared by the audit filters and the existing-record timeline. */
export const STAFF_AUDIT_KINDS = [
  "ACTION_LOG",
  "BANK_TRANSFER",
  "REPUTATION_TRADE",
  "AUCTION_LISTING",
  "AUCTION_OFFER",
  "AUCTION_BID",
  "WAREHOUSE",
  "USER_REWARD",
  "RECRUITMENT",
  "PAYMENT",
] as const;

export const STAFF_AUDIT_SOURCES = [
  "ActionLog",
  "BankTransfers",
  "RyoTrade",
  "AuctionListing",
  "AuctionOffer",
  "WarehouseLog",
  "UserRewards",
  "RecruitmentRewards",
  "RecruitRankMilestone",
  "StripePayment",
  "PaypalTransaction",
  "StorePurchase",
  "StorePurchaseTransfer",
  "WebStoreOrder",
  "PaypalSubscription",
  "AuctionBid",
] as const;
export type StaffAuditSource = (typeof STAFF_AUDIT_SOURCES)[number];
export type StaffAuditKind = (typeof STAFF_AUDIT_KINDS)[number];
export type StaffAuditCursor = { at: string; source: StaffAuditSource; id: string };
export type StaffAuditEvent = {
  id: string;
  source: StaffAuditSource;
  sourceId: string;
  at: Date;
  kind: StaffAuditKind;
  status: string;
  summary: string;
  actorId: string | null;
  targetId: string | null;
  actorName: string | null;
  targetName: string | null;
  details: { label: string; value: string }[];
};
