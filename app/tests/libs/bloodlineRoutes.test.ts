import { expect, it } from "bun:test";
import { routeRewards } from "@/libs/bloodlineRoutes";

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
