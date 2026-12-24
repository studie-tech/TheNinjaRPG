import { expect, it } from "bun:test";
import { pinnedParts } from "@/hooks/useGearStrip";

const parts = (room: number, { isUsingTools = false, isFolded = false } = {}) => {
  const pins = pinnedParts({
    room,
    rowHeight: 55,
    slotsHeight: 135,
    toolsHeight: 114,
    isFolded,
    isUsingTools,
  });
  return (["row", "slots", "tools"] as const).filter((part) => pins[part]);
};

it("pins row, slots and tools while a row of items stays below them", () => {
  expect(parts(480)).toEqual(["row", "slots", "tools"]);
  expect(parts(479)).toEqual(["row", "slots"]);
  expect(parts(366)).toEqual(["row", "slots"]);
  // Then the lower tools in the slots' place, and last the row alone.
  expect(parts(365)).toEqual(["row", "tools"]);
  expect(parts(315)).toEqual(["row", "tools"]);
  expect(parts(314)).toEqual(["row"]);
  expect(parts(201)).toEqual(["row"]);
  expect(parts(200)).toEqual([]);
});

it("gives the tools the room first while they are in use", () => {
  const isUsingTools = true;
  expect(parts(523, { isUsingTools })).toEqual(["row", "slots", "tools"]);
  expect(parts(522, { isUsingTools })).toEqual(["row", "tools"]);
  expect(parts(315, { isUsingTools })).toEqual(["row", "tools"]);
  expect(parts(314, { isUsingTools })).toEqual(["row"]);
});

it("pins the tools with folded slots where the slots would pin without them", () => {
  const isFolded = true;
  expect(parts(700, { isFolded })).toEqual(["row", "tools"]);
  expect(parts(366, { isFolded })).toEqual(["row", "tools"]);
  expect(parts(314, { isFolded })).toEqual(["row"]);
});

it("asks for more room where larger text makes a row of items higher", () => {
  const pins = (textScale: number) =>
    pinnedParts({
      room: 480,
      rowHeight: 55,
      slotsHeight: 135,
      toolsHeight: 114,
      isFolded: false,
      isUsingTools: false,
      textScale,
    });
  expect(pins(1).tools).toBe(true);
  expect(pins(1.3).tools).toBe(false);
});
