import { describe, expect, it } from "bun:test";
import {
  applyBountyBoardChange,
  getAddMoneyBountyBoardChange,
  getCollectBountyBoardChange,
  getRetractBountyBoardChange,
  getRetractBountyUserUpdate,
  getSignupBountyBoardChange,
  getStopTrackingBountyBoardChange,
} from "@/deltas/bounty";

type Pages = Parameters<typeof applyBountyBoardChange>[0];

const row = (id: string, overrides: object = {}) => ({
  id,
  status: "OPEN" as const,
  amountRyo: 1000,
  huntersCount: 2,
  youSignedUp: false,
  collectedAt: null,
  huntingUsers: undefined,
  ...overrides,
});

const board = (...rows: ReturnType<typeof row>[]) =>
  ({
    pages: [
      { data: rows.slice(0, 1), nextCursor: 1 },
      { data: rows.slice(1), nextCursor: null },
    ],
    pageParams: [null, 1],
  }) as unknown as Pages;

const rowsOf = (pages: Pages | undefined) => pages!.pages.flatMap((page) => page.data);

describe("bounty board changes", () => {
  it("adds and removes the caller as a hunter on any loaded page", () => {
    const signedUp = applyBountyBoardChange(
      board(row("a"), row("b")),
      getSignupBountyBoardChange({ bountyId: "b" }).bountyChange,
      "OPEN",
    );
    expect(rowsOf(signedUp)[1]).toMatchObject({ huntersCount: 3, youSignedUp: true });
    expect(rowsOf(signedUp)[0]).toMatchObject({ huntersCount: 2, youSignedUp: false });
    const stopped = applyBountyBoardChange(
      signedUp!,
      getStopTrackingBountyBoardChange({ bountyId: "b" }).bountyChange,
      "OPEN",
    );
    expect(rowsOf(stopped)[1]).toMatchObject({ huntersCount: 2, youSignedUp: false });
  });

  it("raises a bounty by the confirmed contribution", () => {
    const raised = applyBountyBoardChange(
      board(row("a")),
      getAddMoneyBountyBoardChange({ bountyId: "a", amountRyo: 250 }).bountyChange,
      "OPEN",
    );
    expect(rowsOf(raised)[0]).toMatchObject({ amountRyo: 1250 });
  });

  it("closes a collected hunt and releases every hunter", () => {
    const collectedAt = new Date("2026-12-01T00:00:00Z");
    const collected = applyBountyBoardChange(
      board(row("a", { status: "CLAIMED", youSignedUp: true })),
      getCollectBountyBoardChange({ bountyId: "a", collectedAt }).bountyChange,
      "CLAIMED",
    );
    expect(rowsOf(collected)[0]).toMatchObject({
      collectedAt,
      huntersCount: 0,
      youSignedUp: false,
    });
  });

  it("refreshes retracted open pages to preserve offsets and patches the all filter", () => {
    const change = getRetractBountyBoardChange({ bountyId: "a" }).bountyChange;
    expect(
      applyBountyBoardChange(board(row("a"), row("b")), change, "OPEN"),
    ).toBeUndefined();
    expect(
      rowsOf(applyBountyBoardChange(board(row("a"), row("b")), change, "all"))[0],
    ).toMatchObject({ status: "CANCELLED", huntersCount: 0 });
  });

  it("keeps uncollected claimed bounties in OPEN and refreshes after collection", () => {
    const current = board(row("a", { status: "CLAIMED", youSignedUp: true }));
    const tracked = getStopTrackingBountyBoardChange({ bountyId: "a" }).bountyChange;
    expect(rowsOf(applyBountyBoardChange(current, tracked, "OPEN"))[0]).toMatchObject({
      status: "CLAIMED",
      youSignedUp: false,
      collectedAt: null,
    });
    expect(
      applyBountyBoardChange(
        current,
        getCollectBountyBoardChange({ bountyId: "a", collectedAt: new Date() })
          .bountyChange,
        "OPEN",
      ),
    ).toBeUndefined();
  });
});

describe("bounty retraction refunds", () => {
  const contributions = [
    { id: "own-1", contributorUserId: "creator" },
    { id: "other", contributorUserId: "helper" },
    { id: "own-2", contributorUserId: "creator" },
  ];

  it("credits the creator's own contributions this pass refunded", () => {
    expect(
      getRetractBountyUserUpdate({
        userId: "creator",
        contributions,
        refunded: [
          { id: "own-1", amountRyo: 1000 },
          { id: "other", amountRyo: 400 },
          { id: "own-2", amountRyo: 300 },
        ],
      }),
    ).toEqual({ userDelta: { money: 1300 } });
  });

  it("withholds the delta when another pass refunded one of them", () => {
    expect(
      getRetractBountyUserUpdate({
        userId: "creator",
        contributions,
        refunded: [{ id: "own-1", amountRyo: 1000 }],
      }),
    ).toEqual({ userDelta: undefined });
  });
});
