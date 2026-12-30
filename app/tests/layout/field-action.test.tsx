import { afterEach, expect, it, setSystemTime, vi } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as gathering from "@/hooks/useGathering";
import { FieldAction } from "@/layout/map/FieldAction";
import { DecreaseGatheringTime } from "@/validators/combat";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  setSystemTime();
  await flushRadixFocus();
  restoreBrowserGlobals();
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
  fireEvent.click(
    view.getByRole("button", { name: "Mine · 8s", description: "Copper" }),
  );
  expect(interact).toHaveBeenCalledWith(site, "start");
  expect(site.seconds).toBe(12);
  expect(view.queryByText("Stay until you collect.")).toBeNull();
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
  expect(view.getByText("Stay until you collect.").closest("[aria-live]")).toBeNull();
  expect(view.getByText("Mining · 9s").closest("[aria-live]")).toBeNull();
  expect(
    view.getByRole("button", { name: "Stop mining", description: "Copper" }),
  ).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(9000);
  });
  expect(view.getByText("Mining · 1s")).toBeTruthy();
  expect(view.queryByRole("button", { name: "Collect" })).toBeNull();
  act(() => {
    vi.advanceTimersByTime(500);
  });
  expect(
    view.getByRole("button", { name: "Collect", description: "Copper" }),
  ).toBeTruthy();
  expect(view.getByText("Stay until you collect.")).toBeTruthy();
});

it("exposes the nearby name for voice selection and labels the walk list", async () => {
  installBrowserGlobals({ resizeObserver: true });
  vi.spyOn(gathering, "useGathering").mockReturnValue({
    near: { site, at: false },
    pending: false,
    interact: vi.fn(),
    timeDiff: 0,
    issue: undefined,
  });
  const walk = vi.fn();
  const view = render(
    <FieldAction
      sites={[
        site,
        {
          ...site,
          questId: "iron",
          x: 9,
          appearance: { ...site.appearance, name: "Iron" },
        },
      ]}
      sector={site.sector}
      walk={walk}
      moving={() => false}
    />,
  );
  expect(
    view.getByRole("button", { name: "Approach", description: "Copper" }),
  ).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: /^Copper.*resources/i }));
  await view.findByRole("dialog", { name: "In this sector" });
  fireEvent.click(view.getByRole("button", { name: /Iron.*Walk/ }));
  expect(walk).toHaveBeenCalledWith({ x: 9, y: 3 });
});
