import { expect, it } from "bun:test";
import {
  auditRecordCount,
  describeAuditEvent,
  filterAuditEvidence,
  summarizeAuditEvidence,
} from "@/libs/staffAuditInvestigation";
import type { StaffAuditEvent } from "@/validators/staffAudit";

const event = (extra: Partial<StaffAuditEvent> = {}): StaffAuditEvent => ({
  id: "ActionLog:one",
  sourceId: "one",
  source: "ActionLog",
  kind: "ACTION_LOG",
  at: new Date("2026-12-10T12:00:00Z"),
  actorId: "staff",
  targetId: "player",
  actorName: "Staff",
  targetName: "Player",
  status: "RECORDED",
  summary: "Recorded action; outcome is not independently confirmed",
  details: [{ label: "Recorded action", value: "Adjusted Seichi Silver by 200" }],
  ...extra,
});
const bank = (extra: Partial<StaffAuditEvent> = {}) =>
  event({
    id: "bank",
    source: "BankTransfers",
    kind: "BANK_TRANSFER",
    details: [
      { label: "Amount", value: "1000" },
      { label: "Type", value: "bank" },
      { label: "Identical records", value: "2" },
    ],
    ...extra,
  });

it("leads with the recorded change and extracts only explicit, finite amounts", () => {
  const info = describeAuditEvent(event());
  expect(info.title).toBe("Adjusted Seichi Silver by 200");
  expect(info.categories).toContain("currency");
  expect(info.amounts).toEqual([{ unit: "Seichi silver", amount: 200 }]);
  expect(
    describeAuditEvent(
      event({
        details: [{ label: "Recorded action", value: "Adjusted Seichi Silver by -50" }],
      }),
    ).amounts[0]?.amount,
  ).toBe(-50);
  expect(
    describeAuditEvent(event({ details: [{ label: "Updated: money", value: "1000" }] }))
      .amounts,
  ).toEqual([]);
  expect(
    describeAuditEvent(
      event({
        source: "AuctionListing",
        details: [{ label: "Recorded price", value: "5000" }],
      }),
    ).amounts,
  ).toEqual([]);
  expect(
    describeAuditEvent(
      event({
        source: "WebStoreOrder",
        status: "QUOTE",
        details: [{ label: "Recorded ryo", value: "5000" }],
      }),
    ).amounts,
  ).toEqual([]);
});

it("preserves grouped bank counts and keeps bank ryo separate from grants and other currencies", () => {
  const rows = [
    bank(),
    bank({
      id: "incoming",
      actorId: "player",
      targetId: "staff",
      actorName: "Player",
      targetName: "Staff",
      details: [
        { label: "Amount", value: "500" },
        { label: "Type", value: "bank" },
      ],
    }),
    bank({
      id: "sensei-reward",
      details: [
        { label: "Amount", value: "999" },
        { label: "Type", value: "sensei" },
      ],
    }),
    event(),
    event({
      id: "grant",
      source: "UserRewards",
      details: [{ label: "Money", value: "10000" }],
    }),
  ];
  const summary = summarizeAuditEvidence(rows, "staff");
  expect(summary.records).toBe(6);
  expect(summary.connections[0]).toMatchObject({
    id: "player",
    records: 6,
    acted: 5,
    received: 1,
    ryoIn: 500,
    ryoOut: 2000,
  });
  expect(describeAuditEvent(bank()).amounts).toEqual([{ unit: "Ryo", amount: 2000 }]);
  expect(describeAuditEvent(rows[2]!).amounts).toEqual([{ unit: "Ryo", amount: 999 }]);
  expect(
    filterAuditEvidence(rows, "staff", { unit: "Ryo" }).map((row) => row.id),
  ).toEqual(["bank", "incoming", "sensei-reward", "grant"]);
  expect(
    filterAuditEvidence(rows, "staff", { bankOnly: true }).map((row) => row.id),
  ).toEqual(["bank", "incoming"]);
  for (const value of ["NaN", "Infinity", "-1", "2.5", "0"])
    expect(
      auditRecordCount(bank({ details: [{ label: "Identical records", value }] })),
    ).toBe(1);
});

it("does not turn self or missing-account records into external links", () => {
  const summary = summarizeAuditEvidence(
    [
      event({ targetId: "staff", targetName: "Staff" }),
      event({ targetId: null, targetName: null }),
      event({ actorId: null, actorName: null, targetId: "staff" }),
    ],
    "staff",
  );
  expect(summary.self).toBe(1);
  expect(summary.unknown).toBe(2);
  expect(summary.connections).toEqual([]);
});

it("filters loaded names, changes, categories, directions, evidence, dates and unit-specific magnitudes", () => {
  const rows = [
    event(),
    bank(),
    event({
      id: "self",
      targetId: "staff",
      targetName: "Staff",
      at: new Date("2026-11-01T10:00:00Z"),
      details: [{ label: "Updated: role", value: "CONTENT" }],
    }),
  ];
  expect(
    filterAuditEvidence(rows, "staff", { text: "seichi" }).map((row) => row.id),
  ).toEqual(["ActionLog:one"]);
  expect(filterAuditEvidence(rows, "staff", { text: "player" })).toHaveLength(2);
  expect(
    filterAuditEvidence(rows, "staff", {
      category: "privileges",
      relationship: "self",
    }).map((row) => row.id),
  ).toEqual(["self"]);
  expect(
    filterAuditEvidence(rows, "staff", { unit: "Seichi silver", minimum: 201 }),
  ).toEqual([]);
  expect(
    filterAuditEvidence(rows, "staff", { unit: "Ryo", minimum: 2000 }).map(
      (row) => row.id,
    ),
  ).toEqual(["bank"]);
  expect(filterAuditEvidence(rows, "staff", { unit: "Ryo", minimum: 2001 })).toEqual(
    [],
  );
  expect(
    filterAuditEvidence(rows, "staff", {
      evidence: "transfer",
      counterparty: "player",
      day: "2026-12",
    }).map((row) => row.id),
  ).toEqual(["bank"]);
  expect(
    filterAuditEvidence(rows, "staff", { relationship: "received" }).map(
      (row) => row.id,
    ),
  ).toEqual(["self"]);
  expect(filterAuditEvidence(rows, "staff", { relationship: "unknown" })).toEqual([]);
});

it("uses UTC active-date bins and combines long windows by recorded month", () => {
  expect(
    summarizeAuditEvidence(
      [event(), event({ id: "two", at: new Date("2026-12-10T23:59:59Z") })],
      "staff",
    ).activity,
  ).toEqual([{ date: "2026-12-10", count: 2 }]);
  const summary = summarizeAuditEvidence(
    [event(), event({ id: "old", at: new Date("2025-01-01T00:00:00Z") })],
    "staff",
  );
  expect(summary.interval).toBe("active month");
  expect(summary.activity).toEqual([
    { date: "2025-01", count: 1 },
    { date: "2026-12", count: 1 },
  ]);
});

it("keeps bank-flow evidence and totals separate from signed adjustments, grants and invalid bank amounts", () => {
  const negative = bank({
    id: "negative",
    details: [
      { label: "Amount", value: "-300" },
      { label: "Type", value: "bank" },
    ],
  });
  const rows = [
    bank(),
    event(),
    event({
      id: "reward",
      source: "UserRewards",
      details: [{ label: "Money", value: "9000" }],
    }),
    negative,
  ];
  expect(
    filterAuditEvidence(rows, "staff", { bankOnly: true }).map((row) => row.id),
  ).toEqual(["bank"]);
  expect(summarizeAuditEvidence(rows, "staff").connections[0]?.ryoOut).toBe(2000);
});
