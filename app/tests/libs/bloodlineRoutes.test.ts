import { expect, it } from "bun:test";
import { bloodlineAccess, routeRewards } from "@/libs/bloodlineRoutes";

it("preserves package and item chance without treating impossible drops as paths", () => {
  expect(
    routeRewards(
      {
        reward_bloodlines: ["line"],
        reward_packages: [
          {
            name: "Pack",
            rewards: {
              reward_items: [
                { ids: ["roll"], number: 15 },
                { ids: ["none"], number: 0 },
              ],
            },
          },
        ],
      },
      "Complete",
    ),
  ).toEqual([
    { id: "line", kind: "line", stage: "Complete" },
    { id: "roll", kind: "item", stage: "Complete · package Pack · 1× at 15% drop" },
  ]);
});

it("distinguishes starter, purchase and Science routes for every rank", () => {
  expect(bloodlineAccess.filter((r) => r.starter).map((r) => r.rank)).toEqual(["D"]);
  expect(bloodlineAccess.filter((r) => r.price !== null).map((r) => r.rank)).toEqual([
    "D",
    "C",
    "B",
    "A",
  ]);
  expect(bloodlineAccess.filter((r) => r.science > 0).map((r) => r.rank)).toEqual([
    "C",
    "B",
    "A",
    "S",
  ]);
  expect(bloodlineAccess.find((r) => r.rank === "H")).toMatchObject({
    starter: false,
    price: null,
    science: 0,
  });
});
