import { describe, expect, it } from "bun:test";
import { resolveRememberedTab } from "@/layout/NavTabs";
import { getTrainingSections } from "@/libs/train";

describe("training grounds sections", () => {
  it("merges covert training and the sensei system into one section", () => {
    expect(getTrainingSections(true).options).toEqual([
      "Stats",
      "Masteries",
      "Elements",
      "Jutsu",
      "Covert & Sensei",
    ]);
    expect(getTrainingSections(false).options).toEqual([
      "Stats",
      "Masteries",
      "Elements",
      "Jutsu",
      "Covert",
    ]);
  });

  it.each([
    ["Covert", true, "Covert & Sensei"],
    ["Sensei", true, "Covert & Sensei"],
    ["Covert & Sensei", true, "Covert & Sensei"],
    ["Covert", false, "Covert"],
    ["Sensei", false, "Covert"],
    ["Covert & Sensei", false, "Covert"],
    ["Masteries", true, "Masteries"],
    ["Removed", true, "Stats"],
  ])(
    "reopens a saved %s section (sensei eligible: %s) as %s",
    (stored, eligible, tab) => {
      const { options, aliases } = getTrainingSections(eligible);
      expect(resolveRememberedTab(stored, options, aliases)).toBe(tab);
    },
  );
});
