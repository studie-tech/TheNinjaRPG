import { describe, expect, it } from "bun:test";
import {
  JUTSU_TRANSFER_COST,
  JUTSU_TRANSFER_MAX_LEVEL,
  JUTSU_TRANSFER_MINIMUM_LEVEL,
} from "@/drizzle/constants";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import {
  canGiveJutsuLevels,
  getJutsuTransferCost,
  getJutsuTransferTargets,
  getMaxTransferLevels,
} from "@/libs/jutsuTransfer";
import { makeJutsu } from "../setup/combat";

const NOW = Date.UTC(2026, 0, 1);
const owned = (
  id: string,
  level: number,
  jutsu: Partial<UserJutsuWithRelations["jutsu"]> = {},
  row: Partial<UserJutsuWithRelations> = {},
) => ({
  jutsuId: id,
  level,
  equipped: false,
  finishTraining: null,
  ...row,
  jutsu: makeJutsu({ id, name: id, jutsuType: "NORMAL", jutsuRank: "A", ...jutsu }),
});

describe("who can receive levels", () => {
  const giver = owned("giver", 20);
  const targetsOf = (
    rows: ReturnType<typeof owned>[],
    queuedJutsuIds: Set<string> = new Set(),
  ) =>
    getJutsuTransferTargets(giver, [giver, ...rows], {
      serverNow: NOW,
      queuedJutsuIds,
    }).map(({ userJutsu, block }) => [userJutsu.jutsuId, block]);

  it("offers what the server accepts: same type and rank, not evolved, not full", () => {
    expect(
      targetsOf([
        owned("fits", 3),
        owned("otherRank", 3, { jutsuRank: "B" }),
        owned("otherType", 3, { jutsuType: "BLOODLINE" }),
        owned("evolved", 3, { parentJutsuId: "base" }),
        owned("full", JUTSU_TRANSFER_MAX_LEVEL),
        owned("almostFull", JUTSU_TRANSFER_MAX_LEVEL - 1),
      ]),
    ).toEqual([
      ["almostFull", undefined],
      ["fits", undefined],
    ]);
  });

  it("lists the loadout first, then the highest, then by name", () => {
    const rows = [
      owned("b", 5),
      owned("a", 5),
      owned("high", 9),
      owned("worn", 1, {}, { equipped: true }),
    ];
    expect(targetsOf(rows).map(([id]) => id)).toEqual(["worn", "high", "a", "b"]);
  });

  it("says which one has to wait for its training", () => {
    const rows = [
      owned("training", 9, {}, { finishTraining: new Date(NOW + 1) }),
      owned("trained", 8, {}, { finishTraining: new Date(NOW - 1) }),
      owned("queued", 7),
    ];
    expect(targetsOf(rows, new Set(["queued"]))).toEqual([
      ["training", "In training"],
      ["trained", undefined],
      ["queued", "In the queue"],
    ]);
  });
});

it("lets only an unevolved jutsu of the minimum level give", () => {
  expect(canGiveJutsuLevels(owned("a", JUTSU_TRANSFER_MINIMUM_LEVEL))).toBe(true);
  expect(canGiveJutsuLevels(owned("a", JUTSU_TRANSFER_MINIMUM_LEVEL - 1))).toBe(false);
  expect(canGiveJutsuLevels(owned("a", 25, { parentJutsuId: "base" }))).toBe(false);
});

it("leaves the giver one level and stops the receiver at the highest", () => {
  expect(getMaxTransferLevels(owned("a", 12), owned("b", 1))).toBe(11);
  expect(getMaxTransferLevels(owned("a", 25), owned("b", 20))).toBe(
    JUTSU_TRANSFER_MAX_LEVEL - 20,
  );
});

it("costs reputation once the free transfers are used up", () => {
  expect(getJutsuTransferCost({ free: 1, used: 0 }, false)).toBe(0);
  expect(getJutsuTransferCost({ free: 1, used: 1 }, false)).toBe(JUTSU_TRANSFER_COST);
  expect(getJutsuTransferCost({ free: 0, used: 3 }, true)).toBe(0);
});
