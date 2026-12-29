import { afterEach, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { Reward } from "@/layout/Objective";
import { ObjectiveReward } from "@/validators/rewards";

afterEach(cleanup);

it("previews direct item alternatives beside a currency choice", () => {
  const reward = ObjectiveReward.parse({
    reward_money: 1000000,
    reward_items: [
      { ids: ["coffer"], number: 100, quantity: 1 },
      { ids: ["token"], number: 100, quantity: 1 },
    ],
  });
  const view = render(<Reward info={reward} pickCount={1} />);
  expect(view.container.textContent).toContain("1000000 Ryo, 2 item options");
  view.rerender(<Reward info={reward} />);
  expect(view.container.textContent).not.toContain("item option");
});

it("counts a stack as one card and retains the chance warning", () => {
  const reward = ObjectiveReward.parse({
    reward_items: [{ ids: ["crate", "crate"], number: 40, quantity: 3 }],
  });
  const view = render(<Reward info={reward} pickCount={1} />);
  expect(view.container.textContent).toContain("1 item option");
  expect(view.container.textContent).toContain("item drop chances apply");
});
