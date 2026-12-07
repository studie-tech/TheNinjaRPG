import { expect, it, vi } from "bun:test";
import {
  createMotionHold,
  preferredCharacterPreviewResolution,
} from "@/libs/rendering/scenes/characterPreview";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("holds the preview still until appearance changes pause, then wakes it once", async () => {
  const wake = vi.fn();
  const hold = createMotionHold(30, wake);
  expect(hold.isHeld()).toBe(false);
  hold.hold();
  await wait(15);
  // A further change restarts the pause.
  hold.hold();
  await wait(20);
  expect(hold.isHeld()).toBe(true);
  expect(wake).not.toHaveBeenCalled();
  await wait(25);
  expect(hold.isHeld()).toBe(false);
  expect(wake).toHaveBeenCalledTimes(1);
  hold.hold();
  hold.dispose();
  await wait(40);
  expect(hold.isHeld()).toBe(false);
  expect(wake).toHaveBeenCalledTimes(1);
});

it("previews gameplay artwork on touch and low-memory devices", () => {
  expect(preferredCharacterPreviewResolution({ isCoarsePointer: false })).toBe(
    "preview",
  );
  expect(
    preferredCharacterPreviewResolution({ isCoarsePointer: false, memory: 8 }),
  ).toBe("preview");
  expect(
    preferredCharacterPreviewResolution({ isCoarsePointer: false, memory: 4 }),
  ).toBe("gameplay");
  expect(
    preferredCharacterPreviewResolution({ isCoarsePointer: true, memory: 8 }),
  ).toBe("gameplay");
});
