import { expect, it } from "bun:test";
import { handOver, nextIn } from "@/hooks/usePinnedBlock";

type Scroll = { isByHand?: boolean; isUsed?: boolean; end?: number };

/**
 * Scrolls a page through the places, whose own tools end at 734; returns after each
 * whether a block of 190px over tools of 114px is in.
 */
const follow = (
  places: number[],
  { isByHand = true, isUsed = false, end = 6000 }: Scroll = {},
  from: { isIn: boolean; turn: number } = { isIn: false, turn: 2000 },
) => {
  let state = from;
  return places.map((y) => {
    state = nextIn({
      ...state,
      y,
      end,
      edge: 0,
      last: 734 - y,
      away: -304,
      height: 190,
      isByHand,
      isUsed: () => isUsed,
    });
    return state.isIn;
  });
};
const shown = { isIn: true, turn: 2000 };

it("never comes in on the way down, and after 10px on the way up", () => {
  expect(follow([100, 700, 900, 1500], {}, { isIn: false, turn: 0 })).toEqual([
    false,
    false,
    false,
    false,
  ]);
  expect(follow([1991, 1990])).toEqual([false, true]);
});

it("leaves after 24px down, measured from the last turn", () => {
  expect(follow([2010, 2023, 2024], {}, shown)).toEqual([true, true, false]);
  expect(follow([1900, 1920, 1924], {}, shown)).toEqual([true, true, false]);
  // A trembling finger moves nothing.
  expect(follow([2015, 2005, 2015, 2005, 2018], {}, shown)).not.toContain(false);
});

it("stays out where the page's own tools are about to come into sight", () => {
  expect(follow([915, 900, 700], {}, { isIn: false, turn: 930 })).not.toContain(true);
});

it("leaves the page's own scrolling and the spring at the ends out", () => {
  expect(follow([3000, 1500], { isByHand: false })).toEqual([false, false]);
  expect(follow([3000], { isByHand: false }, shown)).toEqual([true]);
  expect(follow([6040, 6000], {}, { isIn: false, turn: 5990 })).toEqual([false, false]);
});

it("comes in at the end of a list hardly longer than the screen", () => {
  expect(follow([800, 895, 900], { end: 900 }, { isIn: false, turn: 0 })).toEqual([
    false,
    true,
    true,
  ]);
  // A longer one ends without it.
  expect(follow([1500], { end: 1500 }, { isIn: false, turn: 0 })).toEqual([false]);
});

it("stays while something in it is used", () => {
  expect(follow([2100, 2300], { isUsed: true }, shown)).toEqual([true, true]);
});

it("is pushed out as far as the page's own slots come nearer", () => {
  const push = (first: number) => handOver({ edge: 0, first, height: 190, gone: -190 });
  expect(push(-400)).toBe(0);
  expect(push(-190)).toBe(0);
  expect(push(-180)).toBe(-10);
  expect(push(-90)).toBe(-100);
  // Gone when they come in under the top edge.
  expect(push(0)).toBe(-190);
  expect(push(300)).toBe(-190);
});
