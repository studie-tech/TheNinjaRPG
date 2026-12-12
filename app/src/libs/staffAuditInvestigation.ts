import { getUtcDayKey } from "@/utils/time";
import type { StaffAuditEvent } from "@/validators/staffAudit";

export const AUDIT_CATEGORIES = {
  edits: "Edits & adjustments",
  currency: "Currency",
  inventory: "Items & jutsu",
  bloodline: "Bloodlines",
  privileges: "Roles & privileges",
  trade: "Trading & transfers",
  payment: "Payments",
  other: "Other activity",
} as const;
export const AUDIT_UNITS = ["Ryo", "Reputation", "Seichi silver", "Prestige"] as const;
export type AuditUnit = (typeof AUDIT_UNITS)[number];
export type AuditCategory = keyof typeof AUDIT_CATEGORIES;

/** Describe only redacted, recorded facts; a logged edit is not proof of delivery. */
export function describeAuditEvent(event: StaffAuditEvent) {
  const fact = (label: string) => event.details.find((x) => x.label === label)?.value;
  const text = event.details.map((x) => `${x.label} ${x.value}`).join(" ");
  const categories: AuditCategory[] = [];
  if (event.source === "ActionLog") categories.push("edits");
  if (
    /money|bank|reputation|silver|prestige|ryo/i.test(text) ||
    ["BANK_TRANSFER", "USER_REWARD", "RECRUITMENT"].includes(event.kind)
  )
    categories.push("currency");
  if (
    /items?[.\s:]|jutsu|inventory|owned copy|equipment/i.test(text) ||
    event.kind === "WAREHOUSE"
  )
    categories.push("inventory");
  if (/bloodline|bloodright/i.test(text)) categories.push("bloodline");
  if (
    /\b(role|staffAccount|isElder|isKage|forumPermissions|warehouseAccess|rank)\b/.test(
      text,
    )
  )
    categories.push("privileges");
  if (
    [
      "BANK_TRANSFER",
      "REPUTATION_TRADE",
      "AUCTION_LISTING",
      "AUCTION_OFFER",
      "AUCTION_BID",
    ].includes(event.kind)
  )
    categories.push("trade");
  if (event.kind === "PAYMENT") categories.push("payment");
  if (!categories.length) categories.push("other");
  const amounts: { unit: AuditUnit; amount: number }[] = [];
  const add = (unit: AuditUnit, label: string, multiplier = 1) => {
    const raw = fact(label);
    if (!raw || !/^-?\d+(?:\.\d+)?$/.test(raw)) return;
    const amount = Number(raw) * multiplier;
    if (Number.isFinite(amount) && amount !== 0) amounts.push({ unit, amount });
  };
  if (
    event.source === "BankTransfers" &&
    ["bank", "sensei"].includes(fact("Type") ?? "")
  )
    add("Ryo", "Amount", auditRecordCount(event));
  if (event.source === "UserRewards") {
    add("Ryo", "Money");
    add("Reputation", "Reputation");
  }
  if (event.source === "RecruitmentRewards") {
    const unit = { MONEY: "Ryo", REPUTATION: "Reputation", PRESTIGE: "Prestige" }[
      fact("Type") ?? ""
    ];
    if (unit) add(unit as AuditUnit, "Amount");
  }
  if (event.source === "RecruitRankMilestone") add("Reputation", "Reputation");
  // This exact action is emitted by the silver adjustment producer. Prices and balances
  // are deliberately not mixed into amounts, nor are unconfirmed payment entitlements.
  const silver = fact("Recorded action")?.match(
    /^Adjusted Seichi Silver by (-?\d+(?:\.\d+)?)$/,
  );
  if (silver && Number.isFinite(Number(silver[1])) && Number(silver[1]) !== 0)
    amounts.push({ unit: "Seichi silver", amount: Number(silver[1]) });
  const title =
    fact("Recorded action") ??
    (event.source === "ActionLog"
      ? categories.includes("inventory")
        ? "Inventory edit logged"
        : categories.includes("privileges")
          ? "Privilege edit logged"
          : fact("Entity")
            ? `Content edit: ${fact("Entity")}`
            : "Recorded account change"
      : event.summary);
  const evidence =
    event.source === "ActionLog"
      ? "change"
      : event.source === "BankTransfers"
        ? "transfer"
        : [
              "AuctionListing",
              "AuctionOffer",
              "AuctionBid",
              "RyoTrade",
              "PaypalSubscription",
            ].includes(event.source)
          ? "state"
          : event.status === "GRANTED"
            ? "delivery"
            : "record";
  return { categories, amounts, title, evidence };
}

/** Identical bank rows represent multiple retained records, not invented unique IDs. */
export function auditRecordCount(event: StaffAuditEvent) {
  const value = Number(
    event.details.find((x) => x.label === "Identical records")?.value,
  );
  return event.source === "BankTransfers" && Number.isSafeInteger(value) && value > 0
    ? value
    : 1;
}

/** Find the other explicitly recorded account; never infer a missing recipient or alternate. */
export function auditCounterparty(event: StaffAuditEvent, subjectId: string) {
  if (event.actorId && event.actorId !== subjectId)
    return { id: event.actorId, name: event.actorName ?? "Unknown account" };
  if (event.targetId && event.targetId !== subjectId)
    return { id: event.targetId, name: event.targetName ?? "Unknown account" };
  return null;
}

/** Filter the visible, loaded evidence without issuing another database query. */
export function filterAuditEvidence(
  events: StaffAuditEvent[],
  subjectId: string,
  filter: AuditEvidenceFilter,
) {
  const text = filter.text?.trim().toLowerCase();
  return events.filter((event) => {
    const info = describeAuditEvent(event);
    if (
      filter.bankOnly &&
      (event.source !== "BankTransfers" ||
        event.details.find((x) => x.label === "Type")?.value !== "bank" ||
        !info.amounts.some((amount) => amount.unit === "Ryo" && amount.amount > 0))
    )
      return false;
    if (filter.category && !info.categories.includes(filter.category as AuditCategory))
      return false;
    if (
      filter.counterparty &&
      auditCounterparty(event, subjectId)?.id !== filter.counterparty
    )
      return false;
    if (filter.day && !getUtcDayKey(event.at).startsWith(filter.day)) return false;
    if (filter.relationship === "acted" && event.actorId !== subjectId) return false;
    if (filter.relationship === "received" && event.targetId !== subjectId)
      return false;
    if (
      filter.relationship === "self" &&
      !(event.actorId === subjectId && event.targetId === subjectId)
    )
      return false;
    if (filter.relationship === "unknown" && event.actorId && event.targetId)
      return false;
    if (filter.evidence && info.evidence !== filter.evidence) return false;
    if (filter.unit) {
      const amount = info.amounts.find((x) => x.unit === filter.unit);
      if (!amount || Math.abs(amount.amount) < (filter.minimum ?? 0)) return false;
    }
    if (
      text &&
      ![
        event.actorName,
        event.targetName,
        event.source,
        event.sourceId,
        info.title,
        ...event.details.flatMap((x) => [x.label, x.value]),
      ].some((value) => value?.toLowerCase().includes(text))
    )
      return false;
    return true;
  });
}

/** Summarize the loaded window; counts are source records, never a misconduct score. */
export function summarizeAuditEvidence(events: StaffAuditEvent[], subjectId: string) {
  const categories = new Map<AuditCategory, number>();
  const connections = new Map<
    string,
    {
      id: string;
      name: string;
      records: number;
      acted: number;
      received: number;
      ryoIn: number;
      ryoOut: number;
    }
  >();
  const days = new Map<string, number>();
  let self = 0;
  let unknown = 0;
  for (const event of events) {
    const count = auditRecordCount(event);
    const info = describeAuditEvent(event);
    for (const category of info.categories)
      categories.set(category, (categories.get(category) ?? 0) + count);
    // Daily bins for recent windows and monthly bins for long histories keep dates legible.
    const day = getUtcDayKey(event.at);
    days.set(day, (days.get(day) ?? 0) + count);
    if (event.actorId === subjectId && event.targetId === subjectId) self += count;
    if (!event.actorId || !event.targetId) unknown += count;
    if (!event.actorId || !event.targetId) continue;
    const other = auditCounterparty(event, subjectId);
    if (!other) continue;
    const row = connections.get(other.id) ?? {
      ...other,
      records: 0,
      acted: 0,
      received: 0,
      ryoIn: 0,
      ryoOut: 0,
    };
    row.records += count;
    if (event.actorId === subjectId) row.acted += count;
    if (event.targetId === subjectId) row.received += count;
    if (
      event.source === "BankTransfers" &&
      event.details.find((x) => x.label === "Type")?.value === "bank"
    ) {
      const amount = info.amounts.find((x) => x.unit === "Ryo")?.amount ?? 0;
      if (amount > 0 && event.actorId === subjectId) row.ryoOut += amount;
      if (amount > 0 && event.targetId === subjectId) row.ryoIn += amount;
    }
    connections.set(other.id, row);
  }
  const dates = [...days.keys()].sort();
  const monthly =
    dates.length > 0 &&
    +new Date(dates.at(-1) ?? "") - +new Date(dates[0] ?? "") > 31 * 86400000;
  const bins = new Map<string, number>();
  for (const [date, count] of days) {
    const key = monthly ? date.slice(0, 7) : date;
    bins.set(key, (bins.get(key) ?? 0) + count);
  }
  return {
    records: events.reduce((n, event) => n + auditRecordCount(event), 0),
    self,
    unknown,
    categories,
    connections: [...connections.values()].sort(
      (a, b) => b.records - a.records || a.id.localeCompare(b.id),
    ),
    activity: [...bins]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, count]) => ({ date, count })),
    interval: monthly ? "active month" : "active day",
  };
}

export type AuditEvidenceFilter = {
  bankOnly?: boolean;
  text?: string;
  category?: string;
  counterparty?: string;
  day?: string;
  relationship?: string;
  evidence?: string;
  unit?: string;
  minimum?: number;
};
