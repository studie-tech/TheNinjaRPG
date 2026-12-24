import { describe, expect, it } from "bun:test";
import {
  getFavoriteInventory,
  getPurchasedAllowances,
  withMergeStar,
} from "@/deltas/item";
import { KESSEN_PACK_IDS } from "@/libs/kessen/packs";

const weekly = (itemId: string, purchased: number) => ({
  itemId,
  period: "WEEKLY" as const,
  periodStart: new Date("2026-11-16T00:00:00Z"),
  limit: 3,
  purchased,
  remaining: 3 - purchased,
});

describe("shop purchase allowances", () => {
  it("uses up the bought listing and every listing sharing its limit", () => {
    const hyorin = KESSEN_PACK_IDS.village("HYORIN");
    const akasumi = KESSEN_PACK_IDS.village("AKASUMI");
    const next = getPurchasedAllowances(
      [weekly(hyorin, 1), weekly(akasumi, 1), weekly(KESSEN_PACK_IDS.paper, 0)],
      hyorin,
      2,
    );
    expect(
      next.map((entry) => [entry.itemId, entry.purchased, entry.remaining]),
    ).toEqual([
      [hyorin, 3, 0],
      [akasumi, 3, 0],
      [KESSEN_PACK_IDS.paper, 0, 3],
    ]);
  });

  it("leaves allowances alone for a listing it does not hold", () => {
    const allowances = [weekly(KESSEN_PACK_IDS.paper, 1)];
    expect(getPurchasedAllowances(allowances, "other-item", 1)).toBe(allowances);
  });
});

describe("favorite inventory patch", () => {
  const rows = [
    { id: "a", isFavorite: false },
    { id: "b", isFavorite: true },
  ];

  it("stars only the saved stack", () => {
    expect(getFavoriteInventory(rows, "a", true)).toEqual([
      { id: "a", isFavorite: true },
      { id: "b", isFavorite: true },
    ]);
  });

  it("asks for a read when the stack is not loaded", () => {
    expect(getFavoriteInventory(rows, "missing", true)).toBeUndefined();
  });
});

describe("stars of merged stacks", () => {
  const merged = (rows: [number, boolean][], targets: number[]) =>
    withMergeStar(
      rows.map(([quantity, isFavorite]) => ({ quantity, isFavorite })),
      targets.map((quantity) => ({ quantity })),
    );

  it("stars every stack left that shares units with a starred one", () => {
    const star = { isFavorite: true };
    // 90 starred and 30 plain become 99 and 21, whichever comes first.
    expect(
      merged(
        [
          [30, false],
          [90, true],
        ],
        [99, 21],
      ),
    ).toEqual([{ quantity: 99, ...star }, { quantity: 21 }]);
    expect(
      merged(
        [
          [3, false],
          [3, true],
        ],
        [6, 0],
      ),
    ).toEqual([{ quantity: 6, ...star }, { quantity: 0 }]);
  });

  it("leaves stacks alone that share nothing with a starred one", () => {
    // A full plain stack takes no part in the merge below it.
    expect(
      merged(
        [
          [99, false],
          [90, true],
          [30, false],
        ],
        [99, 99, 21],
      ),
    ).toEqual([{ quantity: 99 }, { quantity: 99 }, { quantity: 21, isFavorite: true }]);
    // Nor does a full starred one.
    const besideStar = [{ quantity: 99 }, { quantity: 80 }, { quantity: 0 }];
    expect(
      merged(
        [
          [99, true],
          [50, false],
          [30, false],
        ],
        [99, 80, 0],
      ),
    ).toEqual(besideStar);
    const targets = [{ quantity: 80 }, { quantity: 0 }];
    const plain = { quantity: 40, isFavorite: false };
    expect(withMergeStar([plain, plain], targets)).toBe(targets);
  });
});
