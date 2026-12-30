import { afterEach, expect, it, setSystemTime, vi } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as gathering from "@/hooks/useGathering";
import { FieldAction } from "@/layout/map/FieldAction";
import { DecreaseGatheringTime } from "@/validators/combat";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  setSystemTime();
});

const site: gathering.FieldSite = {
  timer: undefined,
  x: 4,
  y: 3,
  sector: 10,
  mapId: "map",
  revision: 1,
  generation: 0,
  questId: "ore",
  seconds: 12,
  appearance: {
    kind: "ore",
    name: "Copper",
    habitat: "rock",
    accent: "#fed",
    color: "#fea",
  },
};

it("previews the collection duration at server time without sending a client discount", () => {
  const timeDiff = 4000;
  vi.useFakeTimers();
  setSystemTime(new Date(10_000));
  const interact = vi.fn();
  vi.spyOn(gathering, "useGathering").mockReturnValue({
    near: { site, at: true },
    pending: false,
    interact,
    timeDiff,
    issue: undefined,
  });
  const meal = {
    itemId: "pie",
    createdAt: new Date(1000),
    expiresAt: new Date(8000),
    effects: [DecreaseGatheringTime.parse({ power: 30 })],
  };
  const data = {
    raidBuffs: [meal],
    bloodline: { effects: [DecreaseGatheringTime.parse({ power: 10 })] },
  };
  mockUserContextValue({ data, timeDiff });
  const field = () => (
    <FieldAction
      sites={[site]}
      sector={site.sector}
      walk={vi.fn()}
      moving={() => false}
    />
  );
  const view = render(field());
  fireEvent.click(view.getByRole("button", { name: "Mine · 8s" }));
  expect(interact).toHaveBeenCalledWith(site, "start");
  expect(site.seconds).toBe(12);
  act(() => {
    vi.advanceTimersByTime(3100);
  });
  expect(view.getByRole("button", { name: "Mine · 11s" })).toBeTruthy();
});

it("limits the label to the saved duration while still waiting for the server deadline", () => {
  vi.useFakeTimers();
  setSystemTime(new Date(10_000));
  const active = {
    ...site,
    timer: { id: "job", start: 6500, deadline: 15500, bonus: 0 },
  };
  vi.spyOn(gathering, "useGathering").mockReturnValue({
    near: { site: active, at: true },
    pending: false,
    interact: vi.fn(),
    timeDiff: 4000,
    issue: undefined,
  });
  const view = render(
    <FieldAction
      sites={[active]}
      sector={site.sector}
      walk={vi.fn()}
      moving={() => false}
    />,
  );
  expect(view.getByText("Mining · 9s")).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(9000);
  });
  expect(view.getByText("Mining · 1s")).toBeTruthy();
  expect(view.queryByRole("button", { name: "Collect" })).toBeNull();
  act(() => {
    vi.advanceTimersByTime(500);
  });
  expect(view.getByRole("button", { name: "Collect" })).toBeTruthy();
});
