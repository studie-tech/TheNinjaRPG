import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import * as client from "@/app/_trpc/client";
import * as navigation from "@/hooks/navigation";
import * as random from "@/hooks/useRandomMission";
import * as Logbook from "@/layout/Logbook";
import { MissionEncounter } from "@/layout/MissionEncounter";
import { missionEncounterAtom } from "@/libs/quest/missionEncounter";
import { trackerQuest, trackerUser } from "../setup/quest";
import { sectorMap } from "../setup/sectorMap";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  getDefaultStore().set(missionEncounterAtom, null);
  vi.restoreAllMocks();
});

it.each(["mission", "errand"] as const)(
  "resumes the saved %s stop and returns to the first post for hand-in",
  async (type) => {
    const interact = vi.fn();
    const checkRewards = vi.fn();
    const walk = vi.fn();
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({
      push: vi.fn(),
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
    const encounter = {
      briefing: { ...line, line: "Pick up the parcel" },
      steps: ["pickup", "delivery"].map((id) => ({
        ...line,
        objectiveId: id,
        anchor: id,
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
      done: true,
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
    const props = {
      sector: 1,
      map: sectorMap(6, 6),
      quest: user.userQuests[0]?.quest,
      covered: () => false,
      moving: () => false,
      updateFrame: () => {},
      walk,
    };
    getDefaultStore().set(missionEncounterAtom, "resume");
    const view = render(<MissionEncounter active {...props} />);
    expect(walk).toHaveBeenCalledWith({ x: 4, y: 3 });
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
