import { afterEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import * as client from "@/app/_trpc/client";
import * as combat from "@/hooks/combatEntry";
import * as navigation from "@/hooks/navigation";
import * as inventory from "@/hooks/useInventoryCacheUpdate";
import * as random from "@/hooks/useRandomMission";
import * as Logbook from "@/layout/Logbook";
import { MissionEncounter, type MissionFrame } from "@/layout/MissionEncounter";
import { missionEncounterAtom } from "@/libs/quest/missionEncounter";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import { storyActorKey, storyPlacementId } from "@/libs/storyActors";
import { LayoutContextProvider } from "@/utils/LayoutContext";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { trackerQuest, trackerUser } from "../setup/quest";
import { sectorMap } from "../setup/sectorMap";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
  getDefaultStore().set(missionEncounterAtom, null);
  vi.restoreAllMocks();
});

const scroll = vi.fn();
function mockEncounter() {
  scroll.mockClear();
  installBrowserGlobals({ events: [], scrollIntoView: scroll });
  const interact = vi.fn();
  const checkRewards = vi.fn();
  const push = vi.fn();
  const prepareCombatEntry = vi.fn();
  const loadBattle = vi.fn();
  vi.spyOn(combat, "useCombatEntry").mockReturnValue({
    prepareCombatEntry,
    loadBattle,
  });
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
  vi.spyOn(inventory, "useInventoryCacheUpdate").mockReturnValue({
    invalidateInventory: vi.fn(),
  } as never);
  vi.spyOn(random, "useRandomMission").mockReturnValue({ isPending: false } as never);
  vi.spyOn(Logbook, "useCheckRewards").mockReturnValue({
    checkRewards,
    isCheckingRewards: false,
  } as never);
  const useMutation = vi.fn(
    (_options: {
      onMutate: (input: object) => number;
      onSuccess: (result: object, input: object, revision: number) => Promise<void>;
      onError: (error: Error, input: object, revision: number) => Promise<void>;
    }) => ({ mutate: interact, isPending: false }),
  );
  Object.assign(vi.spyOn(client, "api" as never), {
    quests: { interactAtPost: { useMutation } },
  });
  return { interact, checkRewards, push, prepareCombatEntry, loadBattle, useMutation };
}

it.each(["mission", "errand"] as const)(
  "focuses the %s briefing speaker, resumes a saved stop and returns for hand-in",
  async (type) => {
    const { interact, checkRewards } = mockEncounter();
    const walk = vi.fn();
    const line = { line: "Welcome", questions: [] };
    const speaker = type === "mission" ? "watch" : undefined;
    const encounter = {
      briefing: { ...line, line: "Pick up the parcel", anchor: speaker },
      steps: ["pickup", "delivery"].map((id) => ({
        ...line,
        objectiveId: id,
        anchor: id,
        pendingProp: id === "pickup" ? ("coldLamp" as const) : undefined,
        label: id,
        seconds: 0,
        action: "Deliver",
        followUp: "",
      })),
      handIn: { ...line, objectiveId: "pickup", label: "Report back" },
    };
    const quest = trackerQuest(
      "parcel",
      [
        { id: "pickup", task: "move_to_location", nextObjectiveId: "delivery" },
        { id: "delivery", task: "move_to_location" },
      ],
      type,
      { consecutiveObjectives: true, content: { encounter } },
    );
    const pickup = {
      id: "pickup",
      done: false,
      selectedNextObjectiveId: "delivery",
      sector: 1,
      longitude: 0,
      latitude: 2,
    };
    const delivery = {
      id: "delivery",
      done: false,
      sector: 1,
      longitude: 4,
      latitude: 3,
    };
    const user = trackerUser([quest], [{ id: quest.id, goals: [pickup, delivery] }], {
      longitude: pickup.longitude,
      latitude: pickup.latitude,
      tutorialOn: false,
    });
    mockUserContextValue({ data: user });
    const frame: MissionFrame = {};
    const updateFrame = vi.fn((changes: MissionFrame) => Object.assign(frame, changes));
    const visibleProps = () =>
      frame.cast?.landmarksFor(frame.dialogue?.visit).map((l) => l.kind);
    const present = () =>
      frame.cast?.withCast([], 1, frame.dialogue?.stops).map((u) => u.username);
    const map = sectorMap(6, 6);
    map.anchors.push({
      key: "watch",
      x: 2,
      y: 3,
      post: { side: 1, resident: { ...dutyOfficer, name: "Keeper", onVisit: true } },
    });
    map.anchors.push({
      key: "dispatch",
      x: 3,
      y: 2,
      post: {
        side: 1,
        resident: { ...dutyOfficer, isDutyOfficer: true, name: "Saki" },
      },
    });
    map.anchors.push(
      {
        key: "pickup",
        x: 0,
        y: 2,
        post: {
          side: 1,
          prop: "watchLamp",
          resident: { ...dutyOfficer, name: "Runner", onVisit: true },
        },
      },
      {
        key: "delivery",
        x: 4,
        y: 3,
        post: {
          side: 1,
          prop: "cat",
          propOnVisit: true,
          resident: { ...dutyOfficer, name: "Owner", onVisit: true },
        },
      },
    );
    const props = {
      sector: 1,
      map,
      hall: { longitude: 1, latitude: 1 },
      quest: user.userQuests[0]?.quest,
      progress: user.questData?.[0],
      covered: () => false,
      moving: () => false,
      updateFrame,
      walk,
    };
    // A remote assignment arrives via the map without the hall's transient state.
    if (!speaker) getDefaultStore().set(missionEncounterAtom, "briefing");
    const briefing = render(<MissionEncounter active {...props} />);
    if (speaker) {
      fireEvent.click(briefing.getByRole("button", { name: /Talk to Keeper/ }));
      expect(walk).not.toHaveBeenCalled();
    }
    expect(briefing.queryByText("Pick up the parcel")).toBeNull();
    expect(
      briefing.getByText("Loading world…").closest("[data-mission-scene]"),
    ).toBeTruthy();
    act(() => frame.dialogue?.speaker?.onFramed?.());
    expect(briefing.getByText("Pick up the parcel")).toBeTruthy();
    expect(briefing.getByRole("heading").textContent).toBe(speaker ? "Keeper" : "Saki");
    expect(updateFrame).toHaveBeenCalledWith({
      dialogue: expect.objectContaining({
        speaker: expect.objectContaining({
          key: storyActorKey(speaker ? "post:watch" : "post:dispatch"),
        }),
      }),
    });
    expect(visibleProps()).toEqual(["coldLamp"]);
    const assigned = speaker ? ["Saki", "Runner", "Keeper"] : ["Saki", "Runner"];
    expect(present()).toEqual(assigned);
    act(() => getDefaultStore().set(missionEncounterAtom, null));
    expect(present()).toEqual(assigned);
    pickup.done = true;
    briefing.rerender(
      <MissionEncounter active {...props} progress={structuredClone(props.progress)} />,
    );
    expect(visibleProps()).toEqual(["watchLamp", "cat"]);
    briefing.unmount();
    getDefaultStore().set(missionEncounterAtom, "resume");
    const view = render(<MissionEncounter active {...props} />);
    expect(walk).toHaveBeenCalledWith({ x: 4, y: 3 });
    expect(visibleProps()).toEqual(["watchLamp", "cat"]);
    expect(present()).toEqual(["Saki", "Owner"]);
    expect(view.queryByText("Pick up the parcel")).toBeNull();
    Object.assign(user, { longitude: 4, latitude: 3 });
    view.rerender(<MissionEncounter active {...props} />);
    await waitFor(() =>
      expect(
        view.getByRole("button", { name: "Deliver" }).hasAttribute("disabled"),
      ).toBe(false),
    );
    fireEvent.click(view.getByRole("button", { name: "Deliver" }));
    expect(interact).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "finish",
        questId: "parcel",
        objectiveId: "delivery",
      }),
    );
    view.unmount();

    // Reload after completing the delivery, with no transient conversation state.
    getDefaultStore().set(missionEncounterAtom, null);
    delivery.done = true;
    const resumed = render(<MissionEncounter active {...props} />);
    fireEvent.click(resumed.getByRole("button", { name: /Report back/ }));
    expect(visibleProps()).toEqual(["watchLamp"]);
    expect(present()).toEqual(["Saki", "Runner"]);
    expect(walk).toHaveBeenLastCalledWith({ x: 0, y: 2 });
    Object.assign(user, { longitude: 0, latitude: 2 });
    resumed.rerender(<MissionEncounter active {...props} />);
    await waitFor(() =>
      expect(
        resumed
          .getByRole("button", { name: "Collect reward" })
          .hasAttribute("disabled"),
      ).toBe(false),
    );
    fireEvent.click(resumed.getByRole("button", { name: "Collect reward" }));
    expect(checkRewards).toHaveBeenCalledWith({ questId: "parcel" });
  },
);

it("keeps a visiting merchant and cart together from briefing through unloading", () => {
  mockEncounter();
  const line = { line: "Stay close.", questions: [] };
  const encounter = {
    briefing: { ...line, anchor: "departure" },
    steps: ["waystation", "arrival"].map((id) => ({
      ...line,
      objectiveId: id,
      anchor: id,
      label: id,
      action: "Continue",
      seconds: 0,
      followUp: "",
    })),
    handIn: { ...line, objectiveId: "arrival", label: "Claim" },
  };
  const quest = trackerQuest(
    "escort",
    [
      { id: "waystation", task: "move_to_location", nextObjectiveId: "arrival" },
      { id: "arrival", task: "move_to_location" },
    ],
    "mission",
    { consecutiveObjectives: true, content: { encounter } },
  );
  const map = sectorMap(6, 6);
  const cart = { side: 1, prop: "cart", propOnVisit: true } as const;
  map.anchors.push({
    key: "departure",
    x: 0,
    y: 3,
    post: { ...cart, resident: { ...dutyOfficer, name: "Merchant", onVisit: true } },
  });
  const goals = encounter.steps.map(({ anchor }, i) => {
    const x = 2 + i * 2;
    map.anchors.push({
      key: anchor,
      x,
      y: 3,
      post: { ...cart, visitorFrom: "departure" },
    });
    return {
      id: anchor,
      sector: 1,
      longitude: x,
      latitude: 3,
      done: false,
      selectedNextObjectiveId: encounter.steps[i + 1]?.objectiveId,
    };
  });
  const user = trackerUser([quest], [{ id: quest.id, goals }], { tutorialOn: false });
  mockUserContextValue({ data: user });
  const frame: MissionFrame = {};
  const props = {
    sector: 1,
    map,
    quest: user.userQuests[0]?.quest,
    covered: () => false,
    moving: () => false,
    updateFrame: (changes: MissionFrame) => Object.assign(frame, changes),
    walk: vi.fn(),
  };
  const viewport = () => (
    <MissionEncounter
      active
      {...props}
      progress={structuredClone(user.questData?.[0])}
    />
  );
  const expectMerchant = (anchor: string, unloaded = false) => {
    const people = frame.cast?.withCast([], 1, frame.dialogue?.stops);
    expect(people?.map((p) => p.npcPlacementId)).toEqual([
      storyPlacementId(`post:${anchor}`),
    ]);
    const landmarks = frame.cast?.landmarksFor(frame.dialogue?.visit);
    expect(landmarks?.map((site) => [site.kind, site.key])).toEqual(
      unloaded ? [] : [["cart", storyActorKey(`post:${anchor}`)]],
    );
  };
  getDefaultStore().set(missionEncounterAtom, "briefing");
  const view = render(viewport());
  expectMerchant("departure");
  act(() => getDefaultStore().set(missionEncounterAtom, "walking"));
  expectMerchant("waystation");
  goals[0]!.done = true;
  view.rerender(viewport());
  expectMerchant("arrival");
  Object.assign(user, { longitude: 4, latitude: 3 });
  goals[1]!.done = true;
  view.rerender(viewport());
  act(() => getDefaultStore().set(missionEncounterAtom, "reward"));
  expectMerchant("arrival", true);
  expect(view.getByRole("heading").textContent).toBe("Merchant");
});

it.each(["default", "sector"] as const)(
  "waits for the fight choice, recovers a failed launch and resumes the route in %s",
  async (layout) => {
    const { interact, push, loadBattle, prepareCombatEntry, useMutation } =
      mockEncounter();
    const updateUser = vi.fn(async () => true);
    const line = { line: "A false seal", questions: [] };
    const encounter = {
      briefing: line,
      steps: ["desk", "escort", "report"].map((id) => ({
        ...line,
        objectiveId: id,
        anchor: id,
        label: id,
        questions: [
          { prompt: "Inspect stamp", answer: "A bolt", showDetail: true as const },
          { prompt: "Who paid you?", answer: "The guard" },
        ],
        action: "Intercept",
        seconds: 0,
        followUp: "",
      })),
      handIn: { ...line, objectiveId: "report", label: "Claim" },
    };
    const quest = trackerQuest(
      "courier",
      [
        { id: "desk", task: "move_to_location", nextObjectiveId: "escort" },
        { id: "escort", task: "defeat_opponents", nextObjectiveId: "report" },
        { id: "report", task: "move_to_location" },
      ],
      "mission",
      { consecutiveObjectives: true, content: { encounter } },
    );
    const post = { sector: 1, longitude: 2, latitude: 3 };
    const escort = {
      ...post,
      id: "escort",
      done: false,
      selectedNextObjectiveId: "report",
    };
    const goals = [
      { ...post, id: "desk", done: true, selectedNextObjectiveId: "escort" },
      escort,
      { ...post, id: "report", longitude: 4, done: false },
    ];
    const user = trackerUser([quest], [{ id: quest.id, goals }], {
      ...post,
      tutorialOn: false,
    });
    mockUserContextValue({ data: user, updateUser, prepareUserUpdate: () => 7 });
    const walk = vi.fn();
    const map = sectorMap(6, 6);
    map.anchors.push({
      key: "escort",
      x: 2,
      y: 3,
      post: { side: 1, resident: dutyOfficer, prop: "sealedCargo" },
    });
    const frame: MissionFrame = {};
    const updateFrame = (changes: MissionFrame) => Object.assign(frame, changes);
    const viewport = () => (
      <LayoutContextProvider value={layout} isPixelLanding={false}>
        <MissionEncounter
          active
          sector={1}
          map={map}
          quest={user.userQuests[0]?.quest}
          progress={user.questData?.[0]}
          covered={() => false}
          moving={() => false}
          updateFrame={updateFrame}
          walk={walk}
        />
      </LayoutContextProvider>
    );
    getDefaultStore().set(missionEncounterAtom, "resume");
    const view = render(viewport());
    const fight = () => view.getByRole("button", { name: "Intercept" });
    await waitFor(() => expect(fight().hasAttribute("disabled")).toBe(false));
    expect(interact).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Inspect stamp" }));
    expect(frame.dialogue?.speaker?.showDetail).toBe(true);
    expect(view.queryByRole("button", { name: "Intercept" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Back" }));
    expect(frame.dialogue?.speaker?.showDetail).toBeFalsy();
    fireEvent.click(view.getByRole("button", { name: "Who paid you?" }));
    expect(frame.dialogue?.speaker?.showDetail).toBeFalsy();
    fireEvent.click(view.getByRole("button", { name: "Back" }));
    expect(view.getByText("A false seal")).toBeTruthy();
    expect(scroll).toHaveBeenCalledTimes(layout === "sector" ? 0 : 1);
    expect(interact).not.toHaveBeenCalled();
    fireEvent.click(fight());
    const input = { questId: "courier", objectiveId: "escort", action: "finish" };
    expect(interact).toHaveBeenCalledWith(expect.objectContaining(input));
    const handlers = useMutation.mock.calls.at(-1)![0];
    const revision = handlers.onMutate(input);
    expect(prepareCombatEntry).toHaveBeenCalledTimes(1);
    if (layout === "sector") {
      await act(() => handlers.onError(new Error("offline"), input, revision));
      expect(view.getByRole("alert").textContent).toContain("Could not confirm");
    } else {
      await act(() =>
        handlers.onSuccess(
          { success: false, message: "Recover first" },
          input,
          revision,
        ),
      );
      expect(view.getByRole("alert").textContent).toBe("Recover first");
    }
    expect(updateUser).toHaveBeenCalledWith(undefined, { revision: 7 });
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(fight());
    expect(interact).toHaveBeenCalledTimes(2);
    const battleId = `escort-${layout}`;
    const result = {
      success: true,
      battleId,
      userPatch: { status: "BATTLE", battleId },
    };
    await act(() => handlers.onSuccess(result, input, revision));
    expect(loadBattle).toHaveBeenCalledWith(battleId);
    expect(updateUser).toHaveBeenLastCalledWith(result, { revision: 7 });
    expect(push).toHaveBeenCalledWith("/combat");
    expect(getDefaultStore().get(missionEncounterAtom)).toBeNull();
    view.unmount();

    escort.done = true;
    const returned = render(viewport());
    fireEvent.click(returned.getByRole("button", { name: /report/ }));
    expect(walk).toHaveBeenCalledWith({ x: 4, y: 3 });
    expect(interact).toHaveBeenCalledTimes(2);
  },
);
