import { expect, it } from "bun:test";
import { characterMapDetail } from "@/libs/rendering/characterDetail";

it("selects map density from physical pixels, retaining detail for high-density displays and zoom", () => {
  expect(characterMapDetail(24)).toBe(32);
  expect(characterMapDetail(24 * 2)).toBe(64);
  expect(characterMapDetail(24 * 3)).toBe(128);
  expect(characterMapDetail(128)).toBe(128);
  expect(characterMapDetail(Number.NaN)).toBe(128);
});
it("promotes before undersampling and requires headroom to demote a retained tier", () => {
  expect(characterMapDetail(32, 32)).toBe(32);
  expect(characterMapDetail(33, 32)).toBe(64);
  expect(characterMapDetail(30, 64)).toBe(64);
  expect(characterMapDetail(24, 64)).toBe(32);
  expect(characterMapDetail(65, 64)).toBe(128);
  expect(characterMapDetail(60, 128)).toBe(128);
  expect(characterMapDetail(48, 128)).toBe(64);
});
