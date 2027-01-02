import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import * as farmControllerModule from "@/hooks/farm-controller";
import * as FarmCanvas from "@/layout/FarmCanvas";
import * as FarmHUD from "@/layout/FarmHUD";
import * as Logbook from "@/layout/Logbook";
import OccupationFarming from "@/layout/OccupationFarming";
import type { FarmPlotState, FarmStateResponse } from "@/validators/farming";
import { QuestTracker } from "@/validators/objectives";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";
import { trackerQuest, trackerUser } from "../setup/quest";
import { testRouter } from "../setup/router";

const refetch = vi.fn(async () => undefined);
const query = {
  data: undefined,
  isLoading: false,
  isFetching: false,
  refetch,
};
const setSelectedSlotIndex = vi.fn();
const controller = {
  farmState: null as FarmStateResponse | null,
  summary: { ready: 0, growing: 0, empty: 0, waterable: 0, fertilizable: 0 },
};

const farmControllerState = () => ({
  farmState: controller.farmState,
  selectedSlotIndex: null,
  selectedPlot: null,
  setSelectedSlotIndex,
  query,
  summary: controller.summary,
  now: new Date(),
  timeDiff: 0,
  pendingBulkAction: null,
  pendingPlotSlots: new Set(),
  pendingInventoryKeys: new Set(),
  announcement: "",
  effectEvent: null,
});

const router = testRouter("farm-test");

const renderFarm = () =>
  render(
    <AppRouterContext.Provider value={router}>
      <OccupationFarming embedded />
    </AppRouterContext.Provider>,
  );

const emptyPlot = (slotIndex: number): FarmPlotState => ({
  id: `plot-${slotIndex}`,
  slotIndex,
  seedItemId: null,
  seedName: null,
  cropName: null,
  cropImage: null,
  plantedAt: null,
  finishAt: null,
  lastWateredAt: null,
  fertilizerApplied: false,
  isReady: false,
  canWater: false,
  nextWateringAt: null,
  growthProgress: 0,
  growthStage: 0,
});

const newFarm = {
  farmingLevel: 1,
  farmingExperience: 0,
  farmCurrency: 50,
  totalPlots: 2,
  farmExtractorsOwned: 0,
  plots: [emptyPlot(0), emptyPlot(1)],
  availableSeeds: [],
  storedFertilizers: [],
  availableFertilizers: [],
  shopEntries: [],
  sellableCrops: [],
  extractableCrops: [],
  activeSeedExtractions: [],
  collectionLog: { collected: 0, total: 3, items: [] },
} as unknown as FarmStateResponse;

// Later suites read these browser APIs, so each stub is undone after its test.
const stubbedProperties: (() => void)[] = [];
const stubProperty = (target: object, key: string, value: unknown) =>
  stubbedProperties.push(swapProperty(target, key, value));

beforeEach(() => {
  vi.clearAllMocks();
  query.data = undefined;
  query.isFetching = false;
  controller.farmState = null;
  stubProperty(window, "matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  stubProperty(Element.prototype, "scrollIntoView", vi.fn());
  stubProperty(window, "scrollBy", vi.fn());
  installBrowserGlobals({ events: [], resizeObserver: true });
  // The controller's transport is isolated so load failures and farm states can be set directly.
  vi.spyOn(farmControllerModule, "useFarmController").mockImplementation(
    farmControllerState as never,
  );
  // WebGL rendering and the day/night clock are outside this layout's contract.
  vi.spyOn(FarmCanvas, "FarmCanvas").mockImplementation((() => (
    <div data-testid="farm-canvas" />
  )) as never);
  vi.spyOn(FarmHUD, "FarmHUD").mockImplementation(() => <div data-testid="farm-hud" />);
});
afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
  for (const restore of stubbedProperties.splice(0).reverse()) restore();
  vi.restoreAllMocks();
});

/** Initial farm failures must leave loading and remain recoverable inside a residence. */
describe("OccupationFarming load recovery", () => {
  it("offers retry when the initial request fails without farm data", () => {
    const view = renderFarm();
    expect(view.getByRole("alert").textContent).toContain("Could not load the farm.");
    expect(view.queryByText("Loading farm...")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("blocks duplicate retries while a refetch is in flight", () => {
    query.isFetching = true;
    const view = renderFarm();
    expect(view.getByRole("alert").textContent).toContain("Could not load the farm.");
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    expect(refetch).not.toHaveBeenCalled();
  });
});

describe("OccupationFarming layout", () => {
  it("leaves the residence dialog's title as the only farm heading", () => {
    controller.farmState = newFarm;
    controller.summary = {
      ready: 0,
      growing: 0,
      empty: 2,
      waterable: 0,
      fertilizable: 0,
    };
    const view = renderFarm();
    expect(view.queryByText("Your Farm")).toBeNull();
    expect(view.getByRole("heading", { name: "Your fields" })).toBeTruthy();
    expect(
      view.getByRole("tab", { name: "Market" }).getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("guides a new farm to the market from the overview", () => {
    controller.farmState = newFarm;
    controller.summary = {
      ready: 0,
      growing: 0,
      empty: 2,
      waterable: 0,
      fertilizable: 0,
    };
    const view = renderFarm();
    fireEvent.mouseDown(view.getByRole("tab", { name: "Upgrades" }));
    expect(
      view.getByRole("tab", { name: "Upgrades" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(setSelectedSlotIndex).toHaveBeenCalledWith(null);
    // The tab bar is already in view where it was pressed, so switching tabs keeps the page still.
    expect(window.scrollBy).not.toHaveBeenCalled();
    setSelectedSlotIndex.mockClear();
    fireEvent.click(view.getByRole("button", { name: "Buy seeds" }));
    expect(
      view.getByRole("tab", { name: "Market" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(setSelectedSlotIndex).toHaveBeenCalledWith(null);
    // Only scrolling containers move; scrollIntoView would also shift a clipped dialog frame.
    expect(window.scrollBy).toHaveBeenCalled();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });
});

it("holds the next field note for a supply claim and resumes it beside the plots", () => {
  const questId = "farm";
  const quest = trackerUser([
    trackerQuest(
      questId,
      [
        {
          id: "plant",
          task: "seeds_planted",
          value: 2,
          reward_money: 1,
          nextObjectiveId: "note",
        },
        {
          id: "note",
          task: "dialog",
          description: "Water growing crops.",
          nextObjectiveId: [{ text: "Read the fold", nextObjectiveId: "water" }],
        },
        { id: "water", task: "plants_watered", value: 2 },
      ],
      "starter",
      { consecutiveObjectives: true },
    ),
  ]).userQuests[0]?.quest;
  const tracker = QuestTracker.parse({
    id: questId,
    goals: [
      { id: "plant", done: true, value: 2, selectedNextObjectiveId: "note" },
      { id: "note" },
      { id: "water" },
    ],
  });
  controller.farmState = newFarm;
  const checkRewards = vi.fn();
  vi.spyOn(Logbook, "useCheckRewards").mockReturnValue({
    checkRewards,
    isCheckingRewards: false,
  });
  vi.spyOn(farmControllerModule, "useFarmController").mockImplementation((() => ({
    ...farmControllerState(),
    lesson: { quest, tracker, blocked: null },
  })) as never);
  const view = renderFarm();
  expect(view.queryByText("Read the fold")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Collect supplies" }));
  expect(checkRewards).toHaveBeenCalledWith({ questId });
  view.unmount();
  const first = tracker.goals[0];
  if (first) first.collected = true;
  const reopened = renderFarm();
  expect(reopened.getByTestId("farm-canvas")).toBeTruthy();
  fireEvent.click(reopened.getByRole("button", { name: "Read the fold" }));
  expect(checkRewards).toHaveBeenCalledWith({ questId, nextObjectiveId: "water" });
});
