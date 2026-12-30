import { afterEach, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { EventTimer, Reward } from "@/layout/Objective";
import { QuestReward } from "@/validators/rewardPackages";
import { ObjectiveReward } from "@/validators/rewards";

afterEach(cleanup);

it("distinguishes open-ended events from upcoming, timed and ended ones", () => {
  const timer = (startsAt: string | null, endsAt: string | null) => (
    <EventTimer quest={{ startsAt, endsAt }} />
  );
  const view = render(timer("2000-01-01", null));
  expect(view.container.textContent).toBe("");
  view.rerender(timer(null, null));
  expect(view.container.textContent).toBe("");
  view.rerender(timer("2099-01-01", null));
  expect(view.container.textContent).toContain("Starts in");
  view.rerender(timer("2000-01-01", "2099-01-01"));
  expect(view.container.textContent).toContain("Time Left");
  view.rerender(timer(null, "2000-01-01"));
  expect(view.container.textContent).toBe("Event Ended");
});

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

it("previews a jutsu alongside three item alternatives and a badge", () => {
  const reward = ObjectiveReward.parse({
    reward_items: [
      { ids: ["hoard"], number: 100, quantity: 1 },
      { ids: ["coffer"], number: 100, quantity: 3 },
      { ids: ["fragment"], number: 100, quantity: 1 },
    ],
    reward_jutsus: ["lastlight", "lastlight"],
    reward_badges: ["crownbreaker"],
  });
  const view = render(<Reward info={reward} pickCount={1} />);
  expect(
    view.getByText("3 item options, 1 jutsu option, 1 Badge", { exact: false }),
  ).toBeDefined();
  view.rerender(<Reward info={reward} />);
  expect(view.container.textContent).toContain("1 Badge");
  expect(view.container.textContent).not.toContain("option");
});

it("counts distinct titles across this reward and its packages", () => {
  const reward = QuestReward.parse({
    reward_money: 250000,
    reward_seichi_silver: 2,
    reward_titles: ["collector"],
  });
  const view = render(<Reward info={reward} />);
  expect(
    view.getByText("250000 Ryo, 1 Title, 2 Seichi Silver", { exact: false }),
  ).toBeDefined();
  const combined = QuestReward.parse({
    ...reward,
    reward_packages: [
      {
        id: "extra",
        name: "Extra",
        rewards: { reward_titles: ["collector", "artisan"] },
      },
    ],
  });
  view.rerender(<Reward info={combined} />);
  expect(view.getByText("2 Titles", { exact: false })).toBeDefined();
  view.rerender(<Reward info={ObjectiveReward.parse({ reward_badges: ["smith"] })} />);
  expect(view.container.textContent).not.toContain("Title");
});

it("keeps a package's jutsu out of the direct choice count", () => {
  const reward = QuestReward.parse({
    reward_jutsus: ["flame", "frost"],
    reward_packages: [
      {
        id: "school",
        name: "School",
        rewards: { reward_jutsus: ["wind"] },
      },
    ],
  });
  const view = render(<Reward info={reward} pickCount={1} />);
  expect(view.container.textContent).toContain("2 jutsu options");
});
