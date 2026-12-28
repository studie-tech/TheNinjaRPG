import { afterEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import * as client from "@/app/_trpc/client";
import * as navigation from "@/hooks/navigation";
import * as inventory from "@/hooks/useInventoryCacheUpdate";
import * as random from "@/hooks/useRandomMission";
import * as Logbook from "@/layout/Logbook";
import { MissionEncounter, type MissionFrame } from "@/layout/MissionEncounter";
import { missionEncounterAtom } from "@/libs/quest/missionEncounter";
import { dutyOfficer } from "@/libs/quest/villageCast";
import { storyActorKey } from "@/libs/storyActors";
import { trackerQuest, trackerUser } from "../setup/quest";
import { sectorMap } from "../setup/sectorMap";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  getDefaultStore().set(missionEncounterAtom, null);
  vi.restoreAllMocks();
});

it.each(["mission", "errand"] as const)(
  "focuses the %s briefing speaker, resumes a saved stop and returns for hand-in",
  async (type) => {
    const interact = vi.fn();
    const checkRewards = vi.fn();
    const walk = vi.fn();
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({
      push: vi.fn(),
    } as never);
    vi.spyOn(inventory, "useInventoryCacheUpdate").mockReturnValue({
      invalidateInventory: vi.fn(),
    } as never);
    vi.spyOn(random, "useRandomMission").mockReturnValue({ isPending: false } as never);
    vi.spyOn(Logbook, "useCheckRewards").mockReturnValue({
      checkRewards,
      isCheckingRewards: false,
    } as never);
    Object.assign(vi.spyOn(client, "api" as never), {
      quests: {
        interactAtPost: { useMutation: () => ({ mutate: interact, isPending: false }) },
      },
    });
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
