import { afterEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from "@testing-library/react";
import { getDefaultStore } from "jotai";
import * as client from "@/app/_trpc/client";
import * as dialog from "@/components/ui/dialog";
import * as notices from "@/components/ui/use-toast";
import * as combat from "@/hooks/combatEntry";
import * as navigation from "@/hooks/navigation";
import * as pyramid from "@/hooks/useBattlePyramid";
import * as inventory from "@/hooks/useInventoryCacheUpdate";
import * as random from "@/hooks/useRandomMission";
import { useResidentStories } from "@/hooks/useResidentStories";
import { ActivityDock } from "@/layout/ActivityDock";
import * as Logbook from "@/layout/Logbook";
import {
  MissionEncounter,
  type MissionFrame,
  NearbyMissionPost,
  PlacedConversation,
} from "@/layout/MissionEncounter";
import * as companions from "@/layout/PetTasks";
import { MeetingDialog } from "@/layout/VillageMeeting";
import { getGlobeQuestGoals } from "@/libs/mapLocations";
import { getActiveObjective } from "@/libs/objectives";
import * as pagination from "@/libs/pagination";
import { applyQuestResets } from "@/libs/quest";
import { fieldLetter, stageFieldVisit } from "@/libs/quest/fieldVisit";
import {
  mapDialogueActiveAtom,
  missionEncounterAtom,
  missionFocusAtom,
  missionPanelAtom,
} from "@/libs/quest/missionEncounter";
import { getReward } from "@/libs/quest/rewards";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import { storyActorKey, storyPlacementId } from "@/libs/storyActors";
import { missionRouteTargetId } from "@/libs/tutorial";
import {
  ScreenDismissContext,
  type ScreenDismissGuard,
} from "@/screens/ScreenNavigationContext";
import { LayoutContextProvider } from "@/utils/LayoutContext";
import * as routing from "@/utils/routing";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { letterQuest, trackerQuest, trackerUser } from "../setup/quest";
import { sectorMap } from "../setup/sectorMap";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  restoreBrowserGlobals();
  getDefaultStore().set(missionEncounterAtom, null);
  getDefaultStore().set(missionFocusAtom, undefined);
  vi.restoreAllMocks();
});

const inventorySnapshot = { inventory: { revision: 3 }, variants: { revision: 5 } };
type PostSnapshot = { revision: number; inventory: typeof inventorySnapshot };

const scroll = vi.fn();
function mockEncounter(history: unknown[] = []) {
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
  const updateInventory = vi.fn();
  vi.spyOn(inventory, "useInventoryCacheUpdate").mockReturnValue({
    prepareInventoryUpdate: () => inventorySnapshot,
    updateInventory,
  } as never);
  vi.spyOn(random, "useRandomMission").mockReturnValue({ isPending: false } as never);
  vi.spyOn(Logbook, "useCheckRewards").mockReturnValue({
    checkRewards,
    isCheckingRewards: false,
  } as never);
  const useMutation = vi.fn(
    (_options: {
      onMutate: (input: object) => PostSnapshot;
      onSuccess: (
        result: object,
        input: object,
        snapshot: PostSnapshot,
      ) => Promise<void>;
      onError: (error: Error, input: object, snapshot: PostSnapshot) => Promise<void>;
      onSettled: () => void;
    }) => ({ mutate: interact, isPending: false }),
  );
  const catalogue = vi.fn((_input: { questType: string }) => ({}));
  Object.assign(vi.spyOn(client, "api" as never), {
    quests: {
      interactAtPost: { useMutation },
      getAll: { useQuery: catalogue },
      getQuestHistory: {
        useInfiniteQuery: () => ({ data: { pages: [{ data: history }] } }),
      },
      getAchievementCatalogue: { useQuery: () => ({}) },
    },
  });
  return {
    interact,
    checkRewards,
    push,
    prepareCombatEntry,
    loadBattle,
    useMutation,
    updateInventory,
    catalogue,
  };
}

it.each(["sector", "default"] as const)(
  "stages escorts on a %s journey and assembles the full cast at the post",
  async (layout) => {
    mockEncounter();
    const line = { line: "Welcome", questions: [] };
    const guest = { gender: dutyOfficer.gender, clothing: dutyOfficer.clothing };
    const quest = trackerQuest(
      "escort",
      [{ id: "stop", task: "move_to_location" }],
      "mission",
      {
        consecutiveObjectives: true,
        content: {
          encounter: {
            briefing: line,
            steps: [
              {
                ...line,
                objectiveId: "stop",
                anchor: "gate",
                label: "Reach the gate",
                action: "Greet",
                seconds: 0,
                followUp: "",
                supportingCast: [
                  { ...guest, name: "Host" },
                  { ...guest, name: "Scout", follow: true },
                ],
              },
            ],
            handIn: { ...line, objectiveId: "stop", label: "Return" },
          },
        },
      },
    );
    const user = trackerUser(
      [quest],
      [
        {
          id: quest.id,
          goals: [{ id: "stop", sector: 1, longitude: 4, latitude: 3, done: false }],
        },
      ],
      { longitude: 0, latitude: 2, tutorialOn: false },
    );
    mockUserContextValue({ data: user });
    const frame: MissionFrame = {};
    const map = sectorMap(6, 6);
    map.anchors.push({
      key: "gate",
      x: 4,
      y: 3,
      post: { side: 1, resident: dutyOfficer },
    });
    const props = {
      sector: 1,
      map,
      quest: user.userQuests[0]?.quest,
      progress: user.questData?.[0],
      covered: () => false,
      moving: () => false,
      updateFrame: (patch: MissionFrame) => {
        Object.assign(frame, patch);
      },
      walk: vi.fn(),
      lookAt: vi.fn(),
    };
    const scene = () => (
      <LayoutContextProvider value={layout} isPixelLanding={false}>
        <MissionEncounter active {...props} />
      </LayoutContextProvider>
    );
    getDefaultStore().set(missionEncounterAtom, "resume");
    const view = render(scene());
    const escort = frame.dialogue?.guests?.[0];
    if (layout === "sector") {
      expect(frame.dialogue?.trail?.longitude).toBe(4);
      expect(frame.dialogue?.guests).toHaveLength(1);
      expect(escort?.username).toBe("Scout");
      expect(escort?.npcWalk?.follow).toBe(0);
      fireEvent.click(view.getByRole("button", { name: /Reach the gate/ }));
      expect(props.lookAt).toHaveBeenCalledTimes(1);
      expect(props.walk).not.toHaveBeenCalled();
    } else {
      expect(frame.dialogue?.trail).toBeUndefined();
      expect(props.walk).toHaveBeenCalledWith({ x: 4, y: 3 });
    }
    Object.assign(user, { longitude: 4, latitude: 3 });
    view.rerender(scene());
    await waitFor(() => expect(frame.dialogue?.speaker?.company).toHaveLength(2));
    expect(frame.dialogue?.trail).toBeUndefined();
    const scout = frame.dialogue?.guests?.[1];
    expect(scout?.npcWalk?.follow).toBeUndefined();
    if (escort) expect(scout?.userId).toBe(escort.userId);
  },
);

it.each(["guest", "approach", "lead", "cart"] as const)(
  "stages one local visitor on the %s leg and retires the walk before the next speaker",
  async (role) => {
    mockEncounter();
    const line = { line: "Stay close.", questions: [] };
    const map = sectorMap(6, 6);
    const visitor = { ...dutyOfficer, name: "Koume", onVisit: true as const };
    const takesOver = role !== "guest";
    map.anchors.push(
      { key: "start", x: 1, y: 1, post: { side: 0, resident: visitor } },
      {
        key: "end",
        x: 4,
        y: 3,
        post: {
          side: 0,
          ...(takesOver ? { visitorFrom: "start" } : { resident: dutyOfficer }),
          ...(role === "cart"
            ? { prop: "cart" as const, propOnVisit: true as const }
            : {}),
        },
      },
    );
    const quest = trackerQuest(
      "escort",
      [
        { id: "start", task: "move_to_location", nextObjectiveId: "end" },
        { id: "end", task: "move_to_location" },
      ],
      "mission",
      {
        consecutiveObjectives: true,
        content: {
          encounter: {
            briefing: line,
            steps: ["start", "end"].map((id) => ({
              ...line,
              anchor: id,
              objectiveId: id,
              label: id,
              action: "Speak",
              seconds: 0,
              followUp: "",
              escort: id === "end" ? { from: "start", role } : undefined,
            })),
            handIn: { ...line, objectiveId: "end", label: "Finish" },
          },
        },
      },
    );
    const user = trackerUser(
      [quest],
      [
        {
          id: quest.id,
          goals: [
            {
              id: "start",
              sector: 1,
              longitude: 1,
              latitude: 1,
              done: true,
              selectedNextObjectiveId: "end",
            },
            { id: "end", sector: 1, longitude: 4, latitude: 3, done: false },
          ],
        },
      ],
      { longitude: 1, latitude: 1, tutorialOn: false },
    );
    mockUserContextValue({ data: user });
    const frame: MissionFrame = {};
    const people = () =>
      frame.cast
        ?.withCast([], 1, frame.dialogue?.stops, frame.dialogue?.guests)
        .users.filter((u) => u.username === visitor.name);
    const scene = () => (
      <LayoutContextProvider value="sector" isPixelLanding={false}>
        <MissionEncounter
          active
          sector={1}
          map={map}
          quest={user.userQuests[0]?.quest}
          progress={user.questData?.[0]}
          covered={() => false}
          moving={() => false}
          updateFrame={(updates) => Object.assign(frame, updates)}
          walk={vi.fn()}
        />
      </LayoutContextProvider>
    );
    const store = getDefaultStore();
    store.set(missionEncounterAtom, "resume");
    const view = render(scene());
    expect(people()).toHaveLength(1);
    const traveler = people()?.[0];
    if (role === "lead" || role === "cart")
      expect(traveler?.npcWalk?.lead).toEqual({
        destination: { x: 4, y: 3 },
        cart: role === "cart",
      });
    else expect(traveler?.npcWalk?.follow).toBe(0);
    expect(frame.cast?.landmarksFor(frame.dialogue?.visit)).toHaveLength(0);
    Object.assign(user, { longitude: 4, latitude: 3 });
    view.rerender(scene());
    await waitFor(() => expect(store.get(missionEncounterAtom)).toBe("interact"));
    expect(people()).toHaveLength(1);
    expect(people()?.[0]?.npcWalk?.follow).toBeUndefined();
    expect(people()?.[0]?.npcWalk?.lead).toBeUndefined();
    expect(people()?.[0]?.spriteAppearance).toEqual(traveler?.spriteAppearance);
    expect(frame.dialogue?.speaker?.company?.length ?? 0).toBe(takesOver ? 0 : 1);
    expect(frame.cast?.landmarksFor(frame.dialogue?.visit)).toHaveLength(
      role === "cart" ? 1 : 0,
    );
  },
);

it("keeps an optional walk to an earned ending open for movement, then seats the guest", async () => {
  mockEncounter();
  const quest = trackerQuest(
    "supper",
    [{ id: "work", task: "errands_total", value: 1 }],
    "starter",
    {
      consecutiveObjectives: true,
      content: {
        postDialogue: {
          briefing: { anchor: "hall", line: "A letter.", questions: [] },
          topics: [{ objectiveId: "work", label: "Ask", line: "Look.", questions: [] }],
          ending: {
            label: "Join us for supper",
            line: "Have a seat.",
            questions: [],
            onFoot: true,
            supportingCast: [
              {
                name: "Taro",
                gender: dutyOfficer.gender,
                clothing: dutyOfficer.clothing,
                follow: true,
              },
            ],
          },
        },
      },
    },
  );
  const user = trackerUser(
    [quest],
    [{ id: quest.id, goals: [{ id: "work", done: true }] }],
    {
      longitude: 0,
      latitude: 2,
      status: "AWAKE",
      tutorialOn: false,
      village: { id: "v1", type: "VILLAGE", sector: 1 },
    },
  );
  mockUserContextValue({ data: user });
  const map = sectorMap(6, 6);
  map.anchors.push({
    key: "hall",
    x: 4,
    y: 3,
    post: { side: 1, resident: dutyOfficer },
  });
  const frame: MissionFrame = {};
  const store = getDefaultStore();
  store.set(missionEncounterAtom, {
    post: "hall",
    walking: true,
    selection: { questId: quest.id, attempt: "ending" },
  });
  const scene = () => (
    <LayoutContextProvider value="sector" isPixelLanding={false}>
      <MissionEncounter
        active
        sector={1}
        map={map}
        covered={() => false}
        moving={() => false}
        updateFrame={(changes) => Object.assign(frame, changes)}
        walk={vi.fn()}
      />
    </LayoutContextProvider>
  );
  const view = render(scene());
  expect(store.get(mapDialogueActiveAtom)).toBe(false);
  expect(frame.dialogue?.trail).toMatchObject({ longitude: 4, latitude: 3 });
  const taro = frame.dialogue?.guests?.[0];
  expect(taro?.npcWalk?.follow).toBe(0);
  Object.assign(user, { longitude: 4, latitude: 3 });
  view.rerender(scene());
  await waitFor(() => expect(store.get(mapDialogueActiveAtom)).toBe(true));
  expect(frame.dialogue?.guests?.[0]?.userId).toBe(taro?.userId);
  expect(frame.dialogue?.guests?.[0]?.npcWalk?.follow).toBeUndefined();
  expect(frame.dialogue?.trail).toBeUndefined();
});

it.each(["mission", "errand"] as const)(
  "focuses the %s briefing speaker, resumes a saved stop and returns for hand-in",
  async (type) => {
    const { interact, checkRewards } = mockEncounter();
    const walk = vi.fn();
    const line = { line: "Welcome", questions: [] };
    const speaker = type === "mission" ? "watch" : undefined;
    const encounter = {
      briefing: {
        ...line,
        line: "Pick up the parcel",
        anchor: speaker,
        supportingCast: [
          { name: "Scout", gender: dutyOfficer.gender, clothing: dutyOfficer.clothing },
        ],
      },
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
      frame.cast
        ?.withCast([], 1, frame.dialogue?.stops, frame.dialogue?.guests)
        .users.map((u) => u.username);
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
    // The farm instructor sent the player home. Sector now shows this assignment's prompt.
    const openPrompt = (button: HTMLElement) => {
      expect(button.id).toBe(`tutorial-mission-route-${quest.id}`);
      const store = getDefaultStore();
      store.set(missionFocusAtom, { questId: "farm" });
      const selections: (string | undefined)[] = [];
      const unsubscribe = store.sub(missionEncounterAtom, () => {
        selections.push(store.get(missionFocusAtom)?.questId);
      });
      fireEvent.click(button);
      unsubscribe();
      expect(selections[0]).toBe(quest.id);
    };
    if (speaker) {
      openPrompt(briefing.getByRole("button", { name: /Talk to Keeper/ }));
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
    expect(present()).toEqual([...assigned, "Scout"]);
    expect(frame.dialogue?.guests?.[0]?.npcInteractionType).toBe("AMBIENT");
    expect(frame.dialogue?.speaker?.company).toHaveLength(1);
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
    await view.findByText("Loading world…");
    expect(view.queryByText("Deliver")).toBeNull();
    act(() => frame.dialogue?.speaker?.onFramed?.());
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
    openPrompt(resumed.getByRole("button", { name: /Report back/ }));
    expect(visibleProps()).toEqual(["watchLamp"]);
    expect(present()).toEqual(["Saki", "Runner"]);
    expect(walk).toHaveBeenLastCalledWith({ x: 0, y: 2 });
    Object.assign(user, { longitude: 0, latitude: 2 });
    resumed.rerender(<MissionEncounter active {...props} />);
    await resumed.findByText("Loading world…");
    expect(resumed.queryByText("Collect reward")).toBeNull();
    act(() => frame.dialogue?.speaker?.onFramed?.());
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

function renderCopiesEncounter(
  active: "arrival" | "ask",
  narrated = false,
  onClose?: () => void,
) {
  const { interact, checkRewards, useMutation, updateInventory } = mockEncounter();
  const refreshUser = vi.fn(async () => true);
  const updateUser = vi.fn(async () => true);
  const line = { line: "Which copy?", questions: [] };
  const encounter = {
    briefing: line,
    steps: ["arrival", "ask", "inspect", "report"].map((id) => ({
      line: id === "inspect" ? "Is it sealed?" : line.line,
      objectiveId: id,
      label: id,
      anchor: "desk",
      questions: [{ prompt: "Who signed it?", answer: "The clerk." }],
      action: id === "arrival" ? "Sort copies" : "Choose a reply",
      seconds: id === "arrival" ? 30 : 0,
      followUp: id === "arrival" ? "The copies are ready." : "",
    })),
    handIn: { ...line, objectiveId: "report", label: "Claim" },
  };
  const quest = trackerQuest(
    "copies",
    [
      { id: "arrival", task: "move_to_location", nextObjectiveId: "ask" },
      {
        id: "ask",
        task: "dialog",
        nextObjectiveId: [
          { text: "The original.", nextObjectiveId: "inspect" },
          { text: "The duplicate.", nextObjectiveId: "inspect" },
          { text: "Neither.", nextObjectiveId: "report" },
        ],
      },
      {
        id: "inspect",
        task: "dialog",
        nextObjectiveId: [{ text: "Yes.", nextObjectiveId: "report" }],
      },
      { id: "report", task: "move_to_location" },
    ],
    "mission",
    { consecutiveObjectives: true, content: { encounter } },
  );
  const post = { sector: 1, longitude: 2, latitude: 3 };
  const arrival = {
    ...post,
    id: "arrival",
    done: active === "ask",
    selectedNextObjectiveId: "ask",
  };
  const ask = { ...post, id: "ask", done: false };
  const goals = [arrival, ask];
  const user = trackerUser([quest], [{ id: quest.id, goals }], {
    ...post,
    tutorialOn: false,
  });
  let revision = 0;
  mockUserContextValue({
    data: user,
    updateUser,
    refreshUser,
    prepareUserUpdate: () => ++revision,
  });
  const map = sectorMap(6, 6);
  map.anchors.push({
    key: "desk",
    x: 2,
    y: 3,
    post: { side: 1, resident: narrated ? undefined : dutyOfficer },
  });
  getDefaultStore().set(missionEncounterAtom, "interact");
  const frame: MissionFrame = {};
  const scene = () => (
    <MissionEncounter
      active
      sector={1}
      map={map}
      quest={user.userQuests[0]?.quest}
      progress={structuredClone(user.questData?.[0])}
      covered={() => false}
      moving={() => false}
      updateFrame={(changes) => Object.assign(frame, changes)}
      walk={vi.fn()}
    />
  );
  const viewport = () =>
    onClose ? (
      <MeetingDialog title="Mission Hall" onClose={onClose}>
        {scene()}
      </MeetingDialog>
    ) : (
      scene()
    );
  const view = render(viewport());
  const button = (name: string) => view.getByRole("button", { name });
  return {
    view,
    button,
    frame,
    rerender: () => view.rerender(viewport()),
    interact,
    checkRewards,
    useMutation,
    updateUser,
    refreshUser,
    updateInventory,
    quest,
    post,
    goals,
    arrival,
    ask,
  };
}

it.each(["default", "sector", "temporary"] as const)(
  "offers a free climb at the post and keeps the return tied to an earned clear in %s",
  (surface) => {
    const layout = surface === "temporary" ? "default" : surface;
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/travel");
    const panel = surface === "temporary" ? Symbol() : null;
    const store = getDefaultStore();
    vi.useFakeTimers();
    const { interact, checkRewards, push } = mockEncounter();
    const openQuest = vi.fn();
    const dismiss: { current: ScreenDismissGuard | null } = { current: null };
    const walk = vi.fn();
    const user = trackerUser([], [], {
      sector: 1,
      longitude: 4,
      latitude: 3,
      status: "AWAKE",
      tutorialOn: false,
    });
    mockUserContextValue(() => ({ data: { ...user } }) as never);
    const startQuest = vi.fn(
      (_input: object, _options: { onSuccess: (r: { success: boolean }) => void }) =>
        undefined,
    );
    const tower = {
      id: "tower",
      name: "Red Kennel",
      teamEnabled: false,
      entryRequirements: [],
      content: { isolated: false },
      climb: { petXP: 900 },
    };
    const info = {
      userData: user,
      towers: [tower],
      listing: {},
      startQuest,
      isPending: false,
      activeQuest: undefined,
    };
    const listing = vi
      .spyOn(pyramid, "useBattlePyramid")
      .mockImplementation(() => info as never);
    const frame: MissionFrame = {};
    const map = sectorMap(8, 8);
    const briefing = {
      label: "Two sandals",
      line: "A lead.",
      prompt: "How?",
      answer: "Offer a hand.",
    };
    const ending = {
      label: "Home again?",
      line: "A full kennel.",
      prompt: "Both shoes?",
      answer: "One pup.",
    };
    map.anchors.push({
      key: "kennel",
      x: 2,
      y: 3,
      post: {
        side: 1,
        resident: { ...dutyOfficer, name: "Keeper" },
        pyramid: { questId: tower.id, briefing, ending },
      },
    });
    const setup = () => (
      <LayoutContextProvider value={layout} isPixelLanding={false}>
        <NearbyMissionPost
          greet={(id) => frame.greet?.(id)}
          posts={map.anchors}
          walk={walk}
          sector={1}
          moving={() => false}
        />
        {surface === "sector" && !user.tutorialOn && <ActivityDock>Log</ActivityDock>}
        <ScreenDismissContext value={dismiss}>
          <MissionEncounter
            openQuest={openQuest}
            active
            sector={1}
            map={map}
            covered={() => false}
            moving={() => false}
            updateFrame={(changes) => Object.assign(frame, changes)}
            walk={walk}
          />
        </ScreenDismissContext>
      </LayoutContextProvider>
    );
    const ready = () => {
      act(() => frame.dialogue?.speaker?.onFramed?.());
      act(() => vi.advanceTimersByTime(430));
    };
    const view = render(setup());

    expect(view.queryByText("Talk to Keeper")).toBeNull();
    act(() => {
      if (panel) store.set(missionEncounterAtom, "walking", panel);
      frame.greet?.(storyPlacementId("post:kennel"));
    });
    ready();
    expect(view.queryByText(briefing.label)).toBeNull();
    expect(listing).not.toHaveBeenCalled();
    fireEvent.click(view.getByText("Approach"));
    expect(walk).toHaveBeenLastCalledWith(expect.objectContaining({ x: 2, y: 3 }));
    expect(store.get(missionPanelAtom)).toBe(panel);
    expect(store.get(mapDialogueActiveAtom)).toBe(false);
    if (panel)
      expect(frame.dialogue?.trail).toMatchObject({ longitude: 2, latitude: 3 });
    else expect(store.get(missionEncounterAtom)).toBeNull();
    Object.assign(user, { longitude: 2 });
    view.rerender(setup());
    if (panel) {
      act(() => vi.advanceTimersByTime(100));
      expect(store.get(missionPanelAtom)).toBe(panel);
      expect(store.get(mapDialogueActiveAtom)).toBe(true);
    } else fireEvent.click(view.getByText("Talk to Keeper"));
    ready();
    expect(view.queryByText(ending.label)).toBeNull();
    fireEvent.click(view.getByText(briefing.label));
    expect(view.getByText(briefing.line)).toBeTruthy();
    fireEvent.click(view.getByText(briefing.prompt));
    expect(view.getByText(briefing.answer)).toBeTruthy();
    fireEvent.click(view.getByText("Back"));
    expect(view.getByText(/Only a battle-ready/)).toBeTruthy();
    expect(startQuest).not.toHaveBeenCalled();
    Object.assign(user, { village: { sector: 9 } });
    for (const blocked of [
      { teamEnabled: true, entryRequirements: [], content: { isolated: false } },
      {
        teamEnabled: false,
        entryRequirements: [{ quantity: 1, owned: 2 }],
        content: { isolated: false },
      },
      { teamEnabled: false, entryRequirements: [], content: { isolated: true } },
    ]) {
      Object.assign(tower, blocked);
      view.rerender(setup());
      expect(view.queryByText("Climb tower")).toBeNull();
      expect(view.getByText(/Visit Battle Pyramid in your village/)).toBeTruthy();
    }
    Object.assign(tower, { content: { isolated: false } });
    view.rerender(setup());
    fireEvent.click(view.getByText("Climb tower"));
    expect(startQuest).toHaveBeenCalledWith(
      { questId: tower.id, userSector: 1, supportsAnnouncements: true },
      expect.anything(),
    );
    info.isPending = true;
    view.rerender(setup());
    expect(view.getByText("Back to greeting").hasAttribute("disabled")).toBe(true);
    expect(view.queryByText("Farewell")).toBeNull();
    expect(view.getByText("Please wait…").hasAttribute("disabled")).toBe(true);
    const close = vi.fn();
    const visit = store.get(missionEncounterAtom);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(store.get(missionEncounterAtom)).toBe(visit);
    dismiss.current!(close);
    expect(close).not.toHaveBeenCalled();
    info.isPending = false;
    act(() => startQuest.mock.calls[0]?.[1].onSuccess({ success: true }));
    expect(push).not.toHaveBeenCalled();
    expect(openQuest).toHaveBeenCalledWith(tower.id);
    expect(store.get(missionPanelAtom)).toBe(panel);
    Object.assign(info, {
      activeQuest: { questId: tower.id, previousCompletes: 1, quest: tower },
    });
    view.rerender(setup());
    if (!panel) fireEvent.click(view.getByText("Talk to Keeper"));
    ready();
    fireEvent.click(view.getByText(briefing.label));
    fireEvent.click(view.getByText("Resume climb"));
    expect(openQuest).toHaveBeenCalledTimes(2);
    expect(store.get(missionPanelAtom)).toBe(panel);
    if (!panel) fireEvent.click(view.getByText("Talk to Keeper"));
    ready();
    fireEvent.click(view.getByText(ending.label));
    expect(view.getByText(ending.line)).toBeTruthy();
    expect(view.queryByText("Climb tower")).toBeNull();
    // A reply from a different visit must not open another dialog over this one.
    act(() => startQuest.mock.calls[0]?.[1].onSuccess({ success: true }));
    expect(openQuest).toHaveBeenCalledTimes(2);
    fireEvent.click(view.getByText(ending.prompt));
    expect(view.getByText(ending.answer)).toBeTruthy();
    fireEvent.click(view.getByText("Back"));
    fireEvent.click(view.getByText("Back to greeting"));
    Object.assign(user, { completedQuests: [{ questId: tower.id, completed: 1 }] });
    Object.assign(info, { activeQuest: undefined, towers: [] });
    view.rerender(setup());
    expect(view.getByText(ending.label)).toBeTruthy();
    fireEvent.click(view.getByText("Farewell"));
    Object.assign(user, { tutorialOn: true, tutorialStep: 0 });
    view.rerender(setup());
    expect(view.queryByText("Talk to Keeper")).toBeNull();
    expect(startQuest).toHaveBeenCalledTimes(1);
    expect(interact).not.toHaveBeenCalled();
    expect(checkRewards).not.toHaveBeenCalled();
  },
);

it("finds a roaming giver by their current tile and resumes the local post after departure", () => {
  mockEncounter();
  const user = trackerUser([], [], {
    status: "AWAKE",
    sector: 1,
    longitude: 7,
    latitude: 3,
    tutorialOn: false,
  });
  mockUserContextValue(() => ({ data: { ...user } }) as never);
  const greet = vi.fn();
  const walk = vi.fn();
  const find = vi.fn();
  const setup = (moving: boolean, roaming: boolean) => (
    <NearbyMissionPost
      reader={{
        key: "field:trail",
        x: 2,
        y: 3,
        post: { side: 1, resident: { ...dutyOfficer, name: "Guide" } },
      }}
      findReader={roaming ? find : undefined}
      posts={[]}
      moving={() => moving}
      walk={walk}
      sector={1}
      greet={greet}
    />
  );
  const view = render(setup(true, true));
  fireEvent.click(view.getByText("Find Guide"));
  expect(find).not.toHaveBeenCalled();
  view.rerender(setup(false, true));
  fireEvent.click(view.getByText("Find Guide"));
  expect(find).toHaveBeenCalledTimes(1);
  expect(walk).not.toHaveBeenCalled();
  expect(greet).not.toHaveBeenCalled();
  view.rerender(setup(false, false));
  expect(view.queryByText("Find Guide")).toBeNull();
  Object.assign(user, { longitude: 2 });
  view.rerender(setup(false, false));
  fireEvent.click(view.getByText("Talk to Guide"));
  expect(greet).toHaveBeenCalledWith(storyPlacementId("post:field:trail"));
});

it.each(["default", "sector", "temporary"] as const)(
  "approaches a nearby companion contact before dispatch and reads the return in %s",
  (surface) => {
    const layout = surface === "temporary" ? "default" : surface;
    const panel = surface === "temporary" ? Symbol() : null;
    const store = getDefaultStore();
    vi.useFakeTimers();
    const { interact, checkRewards } = mockEncounter();
    const walk = vi.fn();
    const user = trackerUser([], [], {
      status: "AWAKE",
      sector: 1,
      occupation: "HUNTER",
      longitude: 6,
      latitude: 3,
      tutorialOn: false,
    });
    mockUserContextValue(() => ({ data: { ...user } }) as never);
    const companion = {
      questId: "cargo",
      questType: "hunting" as const,
      prompt: "Open the letter",
      assignment: "Bring back the names.",
      searching: "Waiting for news.",
      returned: "The porters are safe.",
    };
    vi.spyOn(companions, "CompanionPostTask").mockImplementation(({ assignment }) => (
      <span>{assignment.questId}</span>
    ));
    const frame: MissionFrame = {};
    const map = sectorMap(8, 8);
    map.anchors.push({
      key: "clerk",
      x: 2,
      y: 3,
      post: {
        side: 1,
        prop: "letterCrate",
        resident: { ...dutyOfficer, name: "Clerk" },
        companion,
      },
    });
    const setup = () => (
      <LayoutContextProvider value={layout} isPixelLanding={false}>
        <NearbyMissionPost
          greet={(id) => frame.greet?.(id)}
          posts={map.anchors}
          walk={walk}
          sector={1}
          moving={() => false}
        />
        <MissionEncounter
          active
          sector={1}
          map={map}
          covered={() => false}
          moving={() => false}
          updateFrame={(changes) => Object.assign(frame, changes)}
          walk={walk}
        />
      </LayoutContextProvider>
    );
    const ready = () => {
      act(() => frame.dialogue?.speaker?.onFramed?.());
      act(() => vi.advanceTimersByTime(430));
    };
    const view = render(setup());
    expect(view.queryByText("Find Clerk")).toBeNull();
    Object.assign(user, { longitude: 4 });
    view.rerender(setup());
    fireEvent.click(view.getByText("Find Clerk"));
    expect(walk).toHaveBeenLastCalledWith({ x: 2, y: 3 });
    act(() => {
      if (panel) store.set(missionEncounterAtom, "walking", panel);
      frame.greet?.(storyPlacementId("post:clerk"));
    });
    ready();
    fireEvent.click(view.getByText(companion.prompt));
    expect(frame.dialogue?.speaker?.showDetail).toBe(true);
    expect(view.queryByText("cargo")).toBeNull();
    fireEvent.click(view.getByText("Approach"));
    expect(store.get(missionPanelAtom)).toBe(panel);
    expect(store.get(mapDialogueActiveAtom)).toBe(false);
    if (panel)
      expect(frame.dialogue?.trail).toMatchObject({ longitude: 2, latitude: 3 });
    else expect(store.get(missionEncounterAtom)).toBeNull();
    Object.assign(user, { longitude: 2 });
    view.rerender(setup());
    if (panel) {
      act(() => vi.advanceTimersByTime(100));
      expect(store.get(missionPanelAtom)).toBe(panel);
      expect(store.get(mapDialogueActiveAtom)).toBe(true);
    } else fireEvent.click(view.getByText("Talk to Clerk"));
    ready();
    fireEvent.click(view.getByText(companion.prompt));
    expect(view.getByText("cargo")).toBeTruthy();
    Object.assign(user, { occupation: "CRAFTING", petTask: { questId: "cargo" } });
    view.rerender(setup());
    ready();
    expect(view.getByText(companion.searching)).toBeTruthy();
    expect(view.getByText("cargo")).toBeTruthy();
    Object.assign(user, {
      petTask: null,
      completedQuests: [{ questId: "cargo", completed: true }],
    });
    view.rerender(setup());
    ready();
    expect(view.getByText(companion.returned)).toBeTruthy();
    expect(view.queryByText("cargo")).toBeNull();
    expect(interact).not.toHaveBeenCalled();
    expect(checkRewards).not.toHaveBeenCalled();
  },
);

it.each(["default", "sector"] as const)(
  "keeps the offer and the resident's own replies available during a starter greeting in %s",
  (layout) => {
    vi.useFakeTimers();
    const { interact, checkRewards } = mockEncounter();
    const quest = trackerQuest(
      "chapter",
      [{ id: "c1", task: "errands_total", value: 3 }],
      "starter",
      {
        consecutiveObjectives: true,
        content: {
          postDialogue: {
            topics: [
              {
                objectiveId: "c1",
                greetings: [
                  { villageId: "v1", anchor: "hall", line: "A signed slip." },
                ],
              },
            ],
          },
        },
      },
    );
    const user = trackerUser([quest], [{ id: quest.id, goals: [] }], {
      status: "AWAKE",
      tutorialOn: false,
      village: { id: "v1", type: "VILLAGE", sector: 1 },
    });
    mockUserContextValue({ data: user });
    const frame: MissionFrame = {};
    const map = sectorMap(6, 6);
    map.anchors.push({
      key: "hall",
      x: 2,
      y: 3,
      post: { side: 1, resident: { ...dutyOfficer, isDutyOfficer: true } },
    });
    getDefaultStore().set(missionEncounterAtom, "offer");
    const view = render(
      <LayoutContextProvider value={layout} isPixelLanding={false}>
        <MissionEncounter
          active
          sector={1}
          map={map}
          covered={() => false}
          moving={() => false}
          updateFrame={(changes) => Object.assign(frame, changes)}
          walk={vi.fn()}
        />
      </LayoutContextProvider>,
    );
    const ready = () => {
      act(() => frame.dialogue?.speaker?.onFramed?.());
      act(() => vi.advanceTimersByTime(430));
    };
    ready();
    expect(view.getByText("A signed slip.")).toBeTruthy();
    expect(view.getByRole("button", { name: "Draw a random errand" }).id).toBe(
      "tutorial-missionhall-accept",
    );
    const panel = view.container.querySelector(".overflow-y-auto")!;
    const question = view.getByRole("button", { name: "How does it work?" });
    question.focus();
    panel.scrollTop = 120;
    fireEvent.click(question);
    expect(view.getByText(/One errand at a time/)).toBeTruthy();
    expect(panel.scrollTop).toBe(0);
    expect(document.activeElement).toBe(view.getByRole("button", { name: "Back" }));
    panel.scrollTop = 100;
    fireEvent.click(view.getByText("Back"));
    expect(view.getByText("A signed slip.")).toBeTruthy();
    expect(panel.scrollTop).toBe(0);
    expect(scroll).not.toHaveBeenCalled();
    fireEvent.click(view.getByText("Maybe later"));
    act(() => {
      frame.greet?.(storyPlacementId("post:hall"));
    });
    ready();
    expect(view.getByText("A signed slip.")).toBeTruthy();
    expect(view.getByText("Farewell")).toBeTruthy();
    expect(view.queryByText("Draw a random errand")).toBeNull();
    expect(interact).not.toHaveBeenCalled();
    expect(checkRewards).not.toHaveBeenCalled();
  },
);

it.each([
  ["default", 0],
  ["default", 3],
  ["sector", 0],
  ["sector", 3],
] as const)(
  "reads a resident's two-page letter in %s with %i earlier errands",
  (layout, errands) => {
    vi.useFakeTimers();
    const { interact, checkRewards } = mockEncounter();
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/travel");
    const quest = letterQuest();
    const user = trackerUser([quest], [{ id: quest.id, goals: [] }], {
      errands,
      status: "AWAKE",
      tutorialOn: false,
      village: { id: "v1", type: "VILLAGE", sector: 1 },
    });
    mockUserContextValue({ data: user });
    const store = getDefaultStore();
    store.set(missionFocusAtom, { questId: "other" });
    const frame: MissionFrame = {};
    const walk = vi.fn();
    const map = sectorMap(6, 6);
    map.anchors.push({
      key: "academy.tutor",
      x: 2,
      y: 3,
      post: { side: 1, resident: { ...dutyOfficer, name: "Emi" } },
    });
    const scene = () => (
      <LayoutContextProvider value={layout} isPixelLanding={false}>
        {layout === "sector" && <ActivityDock>Log</ActivityDock>}
        <MissionEncounter
          active
          sector={1}
          map={map}
          covered={() => false}
          moving={() => false}
          updateFrame={(changes) => Object.assign(frame, changes)}
          walk={walk}
        />
      </LayoutContextProvider>
    );
    const view = render(scene());
    const ready = () => {
      act(() => frame.dialogue?.speaker?.onFramed?.());
      act(() => vi.advanceTimersByTime(430));
    };
    act(() => {
      frame.greet?.(storyPlacementId("post:academy.tutor"));
    });
    ready();
    fireEvent.click(view.getByText("Read the letter"));
    ready();
    expect(view.getByText("Emi")).toBeTruthy();
    expect(view.getByText("A sealed letter.")).toBeTruthy();
    expect(view.getByText("your eyes only").tagName).toBe("B");
    const visit = store.get(missionEncounterAtom);
    if (layout === "sector") fireEvent.keyDown(document, { key: "Escape" });
    else fireEvent.click(view.getByText("Leave conversation"));
    expect(store.get(missionEncounterAtom)).toBeNull();
    expect(checkRewards).not.toHaveBeenCalled();
    act(() => store.set(missionEncounterAtom, visit));
    ready();
    const answer = (text: string, target: string, refused = false) => {
      fireEvent.click(view.getByText(text));
      fireEvent.keyDown(document, { key: "Escape" });
      expect(store.get(missionEncounterAtom)).toBe(visit);
      const [input, callbacks] = checkRewards.mock.calls.at(-1)!;
      expect(input).toEqual({ questId: quest.id, nextObjectiveId: target });
      act(() => {
        if (!refused) user.questData = getReward(user, quest.id, target).trackers;
        callbacks.onSuccess({ success: !refused, message: "Try again." });
        callbacks.onSettled();
      });
      view.rerender(scene());
    };
    const panel = view.container.querySelector(".overflow-y-auto")!;
    panel.scrollTop = 100;
    answer("Turn it over", "read", true);
    expect(view.getByRole("alert").textContent).toBe("Try again.");
    expect(panel.scrollTop).toBe(100);
    answer("Turn it over", "read");
    expect(view.getByText("Check the back.")).toBeTruthy();
    expect(panel.scrollTop).toBe(0);
    expect(view.getByText("A signature.")).toBeTruthy();
    ready();
    answer("Take the case", "work");
    expect(getActiveObjective(user.userQuests[0]!.quest, user.questData![0]!)?.id).toBe(
      errands >= 3 ? "note" : "work",
    );
    expect(store.get(missionEncounterAtom)).toBeNull();
    expect(store.get(missionFocusAtom)?.questId).toBe("other");
    expect(interact).not.toHaveBeenCalled();
    expect(walk).not.toHaveBeenCalled();
  },
);

it.each(["default", "sector"] as const)(
  "names both letters at a shared resident in %s",
  (layout) => {
    vi.useFakeTimers();
    const { checkRewards } = mockEncounter();
    const quests = [
      {
        ...letterQuest(),
        id: "night",
        name: "The Night Watch",
        questType: "story" as const,
      },
      {
        ...letterQuest(),
        id: "dance",
        name: "Zombie Outbreak",
        questType: "medical" as const,
      },
    ];
    const user = trackerUser(
      quests,
      quests.map(({ id }) => ({ id, goals: [] })),
      {
        status: "AWAKE",
        tutorialOn: false,
        village: { id: "v1", type: "VILLAGE", sector: 1 },
      },
    );
    mockUserContextValue({ data: user });
    const frame: MissionFrame = {};
    const map = sectorMap(6, 6);
    map.anchors.push({
      key: "academy.tutor",
      x: 2,
      y: 3,
      post: { side: 1, resident: dutyOfficer },
    });
    const view = render(
      <LayoutContextProvider value={layout} isPixelLanding={false}>
        <MissionEncounter
          active
          sector={1}
          map={map}
          covered={() => false}
          moving={() => false}
          updateFrame={(changes) => Object.assign(frame, changes)}
          walk={vi.fn()}
        />
      </LayoutContextProvider>,
    );
    const ready = () => {
      act(() => frame.dialogue?.speaker?.onFramed?.());
      act(() => vi.advanceTimersByTime(430));
    };
    for (const quest of quests) {
      act(() => {
        frame.greet?.(storyPlacementId("post:academy.tutor"));
      });
      ready();
      fireEvent.click(view.getByText(`Read the letter · ${quest.name}`));
      ready();
      expect(getDefaultStore().get(missionEncounterAtom)).toMatchObject({
        selection: { questId: quest.id, letter: true },
      });
      expect(view.getByText("Turn it over")).toBeTruthy();
      fireEvent.click(view.getByText("Leave conversation"));
    }
    expect(checkRewards).not.toHaveBeenCalled();
  },
);

it("shows only the public listing of an open event missing its equipped bloodline", () => {
  const quest = trackerQuest(
    "archive",
    [{ id: "private", task: "dialog", description: "Sealed reply" }],
    "event",
    { requiredBloodlineId: "astral", description: "Equip Astral to return." },
  );
  const open = {
    id: "open",
    questId: quest.id,
    questType: quest.questType,
    completed: 0,
    startedAt: new Date(0),
    quest,
  };
  mockEncounter([
    open,
    { ...open, completed: 1 },
    { ...open, endAt: new Date(0) },
    { ...open, questType: "mission" },
    { ...open, quest: { ...quest, questType: "mission" } },
    { ...open, quest: { ...quest, hidden: true } },
    { ...open, quest: { ...quest, description: null } },
    { ...open, quest: { ...quest, requiredBloodlineId: null } },
    { ...open, quest: { ...quest, startsAt: "2099-01-01" } },
    { ...open, quest: { ...quest, endsAt: "2000-01-01" } },
  ]);
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => {});
  const user = trackerUser([]);
  mockUserContextValue({ data: user, timeDiff: 0 });
  const history = () => (
    <LayoutContextProvider value="sector" isPixelLanding={false}>
      <Logbook.LogbookHistory />
    </LayoutContextProvider>
  );
  const view = render(history());
  fireEvent.click(view.getByText("Bloodline not equipped"));
  expect(view.getByText("Equip Astral to return.")).toBeTruthy();
  expect(view.queryByText("Sealed reply")).toBeNull();
  user.bloodlineId = "astral";
  view.rerender(history());
  expect(view.queryByText("Bloodline not equipped")).toBeNull();
  expect(view.queryByText("Equip Astral to return.")).toBeNull();
});

it.each<["starter" | "event", "default" | "sector"]>([
  ["starter", "sector"],
  ["event", "sector"],
  ["event", "default"],
])(
  "replays a claimed %s ending from History in %s without requesting a catalogue",
  (kind, layout) => {
    vi.spyOn(dialog, "Dialog").mockImplementation(() => <div>Village map</div>);
    const quest = trackerQuest(
      "chapter",
      kind === "starter"
        ? [{ id: "work", task: "errands_total", value: 1 }]
        : [
            {
              id: "work",
              task: "defeat_opponents",
              completionOutcome: "Win",
              sectorType: "specific",
              locationType: "specific",
            },
          ],
      kind,
      {
        consecutiveObjectives: true,
        content: {
          postDialogue: {
            briefing: { anchor: "hall", line: "A letter.", questions: [] },
            topics: [
              { objectiveId: "work", label: "Ask", line: "Look.", questions: [] },
            ],
            ending: { label: "Read again", line: "Signed.", questions: [] },
          },
        },
      },
    );
    const receipt = {
      id: "receipt",
      questId: quest.id,
      questType: quest.questType,
      completed: 1,
    };
    const { catalogue } = mockEncounter([
      { ...receipt, quest, startedAt: new Date(0) },
    ]);
    vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => {});
    const user = trackerUser(
      [quest],
      [{ id: quest.id, goals: [{ id: "work", done: true }] }],
      {
        status: "AWAKE",
        tutorialOn: false,
        village: { id: "v1", type: "VILLAGE", sector: 1 },
      },
    );
    mockUserContextValue({ data: user });
    const direct = renderHook(() => useResidentStories({ post: "hall" }, 1, true));
    expect(direct.result.current.stories[0]?.dialogue.line).toBe("Signed.");
    user.userQuests = [];
    user.completedQuests = [receipt];
    direct.rerender();
    expect(direct.result.current.stories).toEqual([]);
    const view = render(
      <LayoutContextProvider value={layout} isPixelLanding={false}>
        <Logbook.LogbookHistory />
      </LayoutContextProvider>,
    );
    fireEvent.click(view.getByRole("button", { name: "Read again" }));
    const visit = getDefaultStore().get(missionEncounterAtom);
    if (!visit || typeof visit !== "object") throw new Error("Missing History visit");
    const replay = renderHook(() => useResidentStories(visit, 1, true));
    expect(replay.result.current.story?.dialogue.line).toBe("Signed.");
    user.completedQuests = [];
    replay.rerender();
    expect(replay.result.current.story).toBeUndefined();
    expect(catalogue.mock.calls.some(([input]) => input.questType === kind)).toBe(
      false,
    );
    view.unmount();
    expect(getDefaultStore().get(missionEncounterAtom)).toBe(
      layout === "default" ? null : visit,
    );
  },
);

it("waits for the resident before enabling replies and allows a greeting if framing fails", () => {
  vi.useFakeTimers();
  const { view, button, frame } = renderCopiesEncounter("ask");
  act(() => vi.advanceTimersByTime(2000));
  expect(view.getByText("Loading world…")).toBeTruthy();
  expect(view.queryByText("Which copy?")).toBeNull();
  act(() => frame.dialogue?.speaker?.onFramed?.());
  expect(button("The original.").hasAttribute("disabled")).toBe(true);
  act(() => vi.advanceTimersByTime(430));
  expect(button("The original.").hasAttribute("disabled")).toBe(false);
  fireEvent.click(button("Leave conversation"));
  act(() => {
    frame.greet?.(storyPlacementId("post:desk"));
  });
  expect(view.getByText("Loading world…")).toBeTruthy();
  act(() => vi.advanceTimersByTime(2500));
  expect(view.getByText(dutyOfficer.greeting)).toBeTruthy();
});

it("holds map input for a timed narration without a resident or prop", () => {
  vi.useFakeTimers();
  const { frame, button } = renderCopiesEncounter("arrival", true);
  act(() => vi.advanceTimersByTime(430));
  expect(button("Sort copies · 30s")).toBeTruthy();
  expect(frame.dialogue?.speaker).toBeUndefined();
  const store = getDefaultStore();
  expect(store.get(mapDialogueActiveAtom)).toBe(true);
  fireEvent.click(button("Leave conversation"));
  expect(store.get(mapDialogueActiveAtom)).toBe(false);
  for (const stage of ["resume", "walking"] as const) {
    act(() => store.set(missionEncounterAtom, stage));
    expect(store.get(mapDialogueActiveAtom)).toBe(false);
  }
});

it("keeps the temporary map open until timed work finishes", async () => {
  vi.useFakeTimers();
  installBrowserGlobals();
  try {
    const close = vi.fn();
    const { button, useMutation, interact, quest, arrival, goals, view, rerender } =
      renderCopiesEncounter("arrival", true, close);
    act(() => vi.advanceTimersByTime(430));
    fireEvent.click(button("Sort copies · 30s"));
    const start = new Date().toISOString();
    const input = { questId: quest.id, objectiveId: arrival.id, action: "start" };
    const handlers = useMutation.mock.calls.at(-1)![0];
    const result = {
      success: true,
      userPatch: { questData: [{ id: quest.id, goals }], updatedAt: new Date() },
    };
    await act(() =>
      handlers.onSuccess({ ...result, start }, input, handlers.onMutate(input)),
    );
    expect(view.getByRole("progressbar")).toBeTruthy();
    fireEvent.click(button("Close"));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    expect(close).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(30000));
    const finish = { ...input, action: "finish", start };
    expect(interact).toHaveBeenLastCalledWith(finish);
    useMutation.mockReturnValue({ mutate: interact, isPending: true });
    await act(() => handlers.onSuccess(result, finish, handlers.onMutate(finish)));
    fireEvent.click(button("Close"));
    expect(close).not.toHaveBeenCalled();
    useMutation.mockReturnValue({ mutate: interact, isPending: false });
    rerender();
    fireEvent.click(button("Close"));
    expect(close).toHaveBeenCalledTimes(1);
    view.unmount();
    act(() => vi.advanceTimersByTime(1));
  } finally {
    restoreBrowserGlobals();
  }
});

it("keeps a confirmed post timer after refreshing a settled craft", async () => {
  vi.useFakeTimers();
  const {
    useMutation,
    interact,
    refreshUser,
    updateUser,
    updateInventory,
    quest,
    arrival,
    view,
  } = renderCopiesEncounter("arrival", true);
  const input = { questId: quest.id, objectiveId: arrival.id, action: "start" };
  const handlers = useMutation.mock.calls.at(-1)![0];
  const start = new Date().toISOString();
  await act(() =>
    handlers.onSuccess(
      { success: true, start, itemsChanged: true },
      input,
      handlers.onMutate(input),
    ),
  );
  expect(refreshUser).toHaveBeenCalledTimes(1);
  expect(updateUser).not.toHaveBeenCalled();
  expect(updateInventory).toHaveBeenCalledTimes(1);
  expect(updateInventory).toHaveBeenCalledWith(undefined, inventorySnapshot);
  expect(view.getByRole("progressbar")).toBeTruthy();
  act(() => vi.advanceTimersByTime(30000));
  expect(interact).toHaveBeenLastCalledWith({ ...input, action: "finish", start });
});

it("clears the timer and open question as another tab advances at the same post", async () => {
  const {
    view,
    button,
    frame,
    rerender,
    interact,
    useMutation,
    quest,
    post,
    goals,
    arrival,
    ask,
  } = renderCopiesEncounter("arrival");
  act(() => frame.dialogue?.speaker?.onFramed?.());
  const sort = () => button("Sort copies · 30s");
  await waitFor(() => expect(sort().hasAttribute("disabled")).toBe(false));
  fireEvent.click(sort());
  const input = { questId: quest.id, objectiveId: arrival.id, action: "start" };
  expect(interact).toHaveBeenCalledWith(expect.objectContaining(input));
  const start = new Date().toISOString();
  Object.assign(arrival, { timestamp: start });
  const handlers = useMutation.mock.calls.at(-1)![0];
  await act(() =>
    handlers.onSuccess(
      {
        success: true,
        start,
        userPatch: { questData: [{ id: quest.id, goals }], updatedAt: new Date() },
      },
      input,
      handlers.onMutate(input),
    ),
  );
  rerender();
  expect(view.getByRole("progressbar")).toBeTruthy();

  arrival.done = true;
  rerender();
  expect(view.queryByRole("progressbar")).toBeNull();
  expect(view.getByText("Which copy?")).toBeTruthy();
  expect(button("Leave conversation")).toBeTruthy();
  fireEvent.click(button("Who signed it?"));
  expect(view.getByText("The clerk.")).toBeTruthy();

  Object.assign(ask, { done: true, selectedNextObjectiveId: "inspect" });
  goals.push({ ...post, id: "inspect", done: false });
  rerender();
  expect(view.getByText("Is it sealed?")).toBeTruthy();
  expect(button("Yes.")).toBeTruthy();
  expect(interact).toHaveBeenCalledTimes(1);
});

it("keeps the previous stop's follow-up after the local action finishes", async () => {
  const { view, frame, rerender, useMutation, quest, goals, arrival } =
    renderCopiesEncounter("arrival");
  act(() => frame.dialogue?.speaker?.onFramed?.());
  const handlers = useMutation.mock.calls.at(-1)![0];
  arrival.done = true;
  const input = { questId: quest.id, objectiveId: arrival.id, action: "finish" };
  await act(() =>
    handlers.onSuccess(
      {
        success: true,
        userPatch: { questData: [{ id: quest.id, goals }], updatedAt: new Date() },
      },
      input,
      handlers.onMutate(input),
    ),
  );
  rerender();
  expect(view.getByText("The copies are ready.")).toBeTruthy();
});

it("waits for one explicit reply at the post and keeps replies that lead to the same stop", async () => {
  const {
    view,
    button,
    frame,
    interact,
    checkRewards,
    useMutation,
    updateUser,
    quest,
    goals,
    post,
  } = renderCopiesEncounter("ask");
  act(() => frame.dialogue?.speaker?.onFramed?.());
  expect(button("The original.").hasAttribute("disabled")).toBe(true);
  expect(view.getByRole("group", { name: "Choose a reply" })).toBeTruthy();
  expect(view.queryByRole("button", { name: "Choose a reply" })).toBeNull();
  await waitFor(() => expect(button("Neither.").hasAttribute("disabled")).toBe(false));
  fireEvent.click(button("Who signed it?"));
  expect(view.getByText("The clerk.")).toBeTruthy();
  expect(view.queryByText("Neither.")).toBeNull();
  fireEvent.click(button("Back"));
  expect(button("The duplicate.").hasAttribute("disabled")).toBe(true);
  await waitFor(() =>
    expect(button("The duplicate.").hasAttribute("disabled")).toBe(false),
  );
  expect(interact).not.toHaveBeenCalled();
  // A second tap can land before React Query has reported its pending state.
  interact.mockImplementationOnce(() => fireEvent.click(button("Neither.")));
  fireEvent.click(button("The duplicate."));
  expect(interact).toHaveBeenCalledTimes(1);
  const input = {
    questId: "copies",
    objectiveId: "ask",
    action: "finish",
    nextObjectiveId: "inspect",
  };
  expect(interact).toHaveBeenCalledWith(input);
  expect(button("Please wait…").getAttribute("aria-busy")).toBe("true");
  expect(button("Neither.").hasAttribute("disabled")).toBe(true);
  const handlers = useMutation.mock.calls.at(-1)![0];
  await act(async () => {
    await handlers.onSuccess(
      { success: false, message: "Try again." },
      input,
      handlers.onMutate(input),
    );
    handlers.onSettled();
  });
  expect(view.getByRole("alert").textContent).toBe("Try again.");
  fireEvent.click(button("Neither."));
  const retry = { ...input, nextObjectiveId: "report" };
  expect(interact).toHaveBeenLastCalledWith(retry);
  const questData = [
    {
      id: quest.id,
      goals: [
        goals[0],
        { ...post, id: "ask", done: true, selectedNextObjectiveId: "report" },
        { ...post, id: "report", done: false },
      ],
    },
  ];
  const patch = { success: true, userPatch: { questData, updatedAt: new Date() } };
  await act(async () => {
    await handlers.onSuccess(patch, retry, handlers.onMutate(retry));
    handlers.onSettled();
  });
  expect(updateUser).toHaveBeenLastCalledWith(patch, { revision: 2 });
  expect(getDefaultStore().get(missionEncounterAtom)).toBe("walking");
  expect(checkRewards).not.toHaveBeenCalled();
});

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
    const cast = frame.cast?.withCast([], 1, frame.dialogue?.stops);
    const people = cast?.users;
    expect(cast?.residents).toEqual(people);
    expect(frame.cast?.withCast([], 2, frame.dialogue?.stops).residents).toBe(
      cast?.residents,
    );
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
  act(() => frame.dialogue?.speaker?.onFramed?.());
  expect(view.getByRole("heading").textContent).toBe("Merchant");
});

it.each(["default", "sector"] as const)(
  "travels from the village speaker to a rolled battle and back to the saved hand-in in %s",
  async (layout) => {
    const { push, interact } = mockEncounter();
    const line = { line: "Check the ridge.", questions: [] };
    const encounter = {
      briefing: { ...line, anchor: "dispatch" },
      steps: ["ridge", "dispatch"].map((id) => ({
        ...line,
        objectiveId: id,
        anchor: id,
        label: id,
        action: "Approach",
        seconds: 0,
        followUp: "",
      })),
      handIn: { ...line, objectiveId: "dispatch", label: "Report back" },
    };
    const quest = trackerQuest(
      "patrol",
      [
        {
          id: "ridge",
          task: "defeat_opponents",
          sectorType: "from_list",
          sectorList: ["3", "4"],
          nextObjectiveId: "dispatch",
        },
        { id: "dispatch", task: "move_to_location", sectorType: "specific", sector: 1 },
      ],
      "mission",
      { consecutiveObjectives: true, content: { encounter } },
    );
    const field = {
      id: "ridge",
      // An earned single-stop save has no selected successor. A new run reports in person.
      selectedNextObjectiveId: layout === "default" ? undefined : "dispatch",
      sector: 4,
      longitude: 0,
      latitude: 3,
      done: false,
      locationChecked: true,
      checkedPost: "ridge",
    };
    const home = { id: "dispatch", sector: 1, longitude: 2, latitude: 0, done: false };
    const user = trackerUser([quest], [{ id: quest.id, goals: [field, home] }], {
      tutorialOn: false,
    });
    mockUserContextValue({ data: user });
    const frame: MissionFrame = {};
    const walk = vi.fn();
    const updateFrame = (changes: MissionFrame) => Object.assign(frame, changes);
    const viewport = (sector: number, missing = false) => {
      Object.assign(user, { sector });
      const map = sectorMap(6, 6, undefined, { sector });
      const village = sector === home.sector;
      const post = village ? home : field;
      if (!missing)
        map.anchors.push({
          key: post.id,
          x: post.longitude,
          y: post.latitude,
          post: {
            side: 1,
            resident: {
              ...dutyOfficer,
              name: village ? "Officer" : "Scout",
              onVisit: true,
            },
          },
        });
      return (
        <LayoutContextProvider value={layout} isPixelLanding={false}>
          <MissionEncounter
            active
            sector={sector}
            map={map}
            quest={user.userQuests[0]?.quest}
            progress={structuredClone(user.questData?.[0])}
            covered={() => false}
            moving={() => false}
            updateFrame={updateFrame}
            walk={walk}
          />
        </LayoutContextProvider>
      );
    };
    const view = render(viewport(home.sector));
    expect(getGlobeQuestGoals(user)).toMatchObject([
      { sector: 4, tile: { col: 0, row: 3 } },
    ]);
    fireEvent.click(view.getByRole("button", { name: /Talk to Officer/ }));
    expect(frame.dialogue?.stops).toEqual(["dispatch"]);
    act(() => frame.dialogue?.speaker?.onFramed?.());
    const outbound = () => view.getByRole("button", { name: /Travel to sector 4/ });
    await waitFor(() => expect(outbound().hasAttribute("disabled")).toBe(false));
    fireEvent.click(outbound());
    expect(push).toHaveBeenLastCalledWith("/travel?sector=4&longitude=0&latitude=3");
    expect(getDefaultStore().get(missionEncounterAtom)).toBeNull();
    expect(walk).not.toHaveBeenCalled();

    view.rerender(viewport(field.sector, true));
    const unavailable = view.getByRole("button", { name: /unavailable/ });
    expect(unavailable.hasAttribute("disabled")).toBe(true);
    expect(unavailable.hasAttribute("id")).toBe(false);
    expect(frame.dialogue?.stops).toEqual([]);
    act(() => getDefaultStore().set(missionEncounterAtom, "resume"));
    expect(getDefaultStore().get(missionEncounterAtom)).toBe("walking");
    expect(walk).not.toHaveBeenCalled();

    view.rerender(viewport(field.sector));
    expect(frame.dialogue?.stops).toEqual(["ridge"]);
    expect(view.queryByText(/Talk to Officer/)).toBeNull();
    const ridge = view.getByRole("button", { name: /ridge/ });
    expect(ridge.id).toBe(missionRouteTargetId(quest.id));
    expect(walk).not.toHaveBeenCalled();
    fireEvent.click(ridge);
    expect(walk).toHaveBeenCalledWith({ x: 0, y: 3 });
    expect(interact).not.toHaveBeenCalled();
    view.unmount();

    field.done = true;
    getDefaultStore().set(missionEncounterAtom, null);
    const won = render(viewport(field.sector));
    const report = field.selectedNextObjectiveId ? "dispatch" : "Report back";
    expect(getGlobeQuestGoals(user)).toMatchObject([
      { sector: 1, tile: { col: 2, row: 0 }, goal: report },
    ]);
    fireEvent.click(
      won.getByRole("button", { name: `Travel to sector 1 · ${report}` }),
    );
    expect(push).toHaveBeenLastCalledWith("/travel?sector=1&longitude=2&latitude=0");
    won.rerender(viewport(home.sector));
    fireEvent.click(won.getByRole("button", { name: `Quest patrol · ${report}` }));
    expect(walk).toHaveBeenLastCalledWith({ x: 2, y: 0 });
  },
);

it.each(["default", "sector"] as const)(
  "recovers unknown post actions and limits refreshes on known rejections in %s",
  async (layout) => {
    const { useMutation, updateInventory } = mockEncounter();
    const updateUser = vi.fn(async () => true);
    const quest = trackerQuest(
      "parcel",
      [
        { id: "delivery", task: "move_to_location" },
        { id: "pickup", task: "collect_item" },
      ],
      "mission",
    );
    const user = trackerUser([quest], [], { tutorialOn: false });
    mockUserContextValue({ data: user, updateUser, prepareUserUpdate: () => 7 });
    render(
      <LayoutContextProvider value={layout} isPixelLanding={false}>
        <MissionEncounter
          active
          sector={1}
          map={sectorMap(6, 6)}
          quest={user.userQuests[0]?.quest}
          covered={() => false}
          moving={() => false}
          updateFrame={vi.fn()}
          walk={vi.fn()}
        />
      </LayoutContextProvider>,
    );
    const handlers = useMutation.mock.calls.at(-1)![0];
    const delivery = { questId: quest.id, objectiveId: "delivery", action: "finish" };
    const snapshot = handlers.onMutate(delivery);
    for (const action of ["start", "cancel", "finish"]) {
      await act(() =>
        handlers.onError(new Error("offline"), { ...delivery, action }, snapshot),
      );
      expect(updateUser).toHaveBeenCalledWith(undefined, { revision: 7 });
      expect(updateInventory).toHaveBeenCalledTimes(1);
      expect(updateInventory).toHaveBeenCalledWith(undefined, inventorySnapshot);
      updateUser.mockClear();
      updateInventory.mockClear();
    }
    await act(() =>
      handlers.onSuccess({ success: false, message: "Expired" }, delivery, snapshot),
    );
    expect(updateUser).toHaveBeenCalledTimes(1);
    expect(updateInventory).not.toHaveBeenCalled();
    await act(() =>
      handlers.onSuccess(
        { success: false, message: "Expired" },
        { ...delivery, objectiveId: "pickup" },
        snapshot,
      ),
    );
    expect(updateUser).toHaveBeenCalledTimes(2);
    expect(updateInventory).toHaveBeenCalledTimes(1);
    await act(() =>
      handlers.onSuccess(
        { success: false, message: "Expired", itemsChanged: true },
        { ...delivery, action: "cancel" },
        snapshot,
      ),
    );
    expect(updateUser).toHaveBeenCalledTimes(2);
    expect(updateInventory).toHaveBeenCalledTimes(2);
    expect(updateInventory).toHaveBeenLastCalledWith(undefined, inventorySnapshot);
  },
);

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
    await view.findByText("Loading world…");
    act(() => frame.dialogue?.speaker?.onFramed?.());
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
    expect(scroll).not.toHaveBeenCalled();
    expect(interact).not.toHaveBeenCalled();
    fireEvent.click(fight());
    const input = { questId: "courier", objectiveId: "escort", action: "finish" };
    expect(interact).toHaveBeenCalledWith(expect.objectContaining(input));
    const handlers = useMutation.mock.calls.at(-1)![0];
    const snapshot = handlers.onMutate(input);
    expect(prepareCombatEntry).toHaveBeenCalledTimes(1);
    if (layout === "sector") {
      await act(() => handlers.onError(new Error("offline"), input, snapshot));
      expect(view.getByRole("alert").textContent).toContain("Could not confirm");
    } else {
      await act(() =>
        handlers.onSuccess(
          { success: false, message: "Recover first" },
          input,
          snapshot,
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
      battle: { id: battleId, background: "ocean" },
      userPatch: { status: "BATTLE", battleId },
    };
    await act(() => handlers.onSuccess(result, input, snapshot));
    expect(loadBattle).toHaveBeenCalledWith(battleId, result.battle);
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

it.each([
  ["default", true],
  ["default", false],
  ["sector", false],
] as const)(
  "directs a %s visit to the written reply when its speaker is unavailable (return to card: %s)",
  (layout, returnToCard) => {
    const { checkRewards } = mockEncounter();
    const shown = vi.spyOn(notices, "toast").mockReturnValue("field");
    Object.assign(shown, { dismiss: vi.fn() });
    const openQuest = vi.fn();
    const meeting = {
      placementId: "guide",
      sector: 1,
      longitude: 2,
      latitude: 2,
      label: "Ask the guide",
    };
    const quest = trackerQuest("shore", letterQuest().content.objectives, "event", {
      consecutiveObjectives: true,
      content: { postDialogue: { topics: [], meeting } },
    });
    const user = trackerUser([quest], [{ id: quest.id, goals: [] }], {
      status: "AWAKE",
    });
    mockUserContextValue({ data: user });
    const { post, selection } = fieldLetter(
      user.userQuests[0]!,
      user.questData![0],
    )!.story;
    const store = getDefaultStore();
    store.set(missionEncounterAtom, {
      post,
      selection,
      returnToCard: returnToCard || undefined,
    });
    const map = sectorMap(6, 6);
    const scene = (pending: boolean) => (
      <LayoutContextProvider value={layout} isPixelLanding={false}>
        <MissionEncounter
          openQuest={openQuest}
          active
          sector={1}
          map={map}
          fieldPending={pending}
          covered={() => false}
          moving={() => false}
          updateFrame={vi.fn()}
          walk={vi.fn()}
        />
      </LayoutContextProvider>
    );
    const view = render(scene(true));
    expect(shown).not.toHaveBeenCalled();
    view.rerender(scene(false));
    expect(store.get(missionEncounterAtom)).toBeNull();
    expect(shown).toHaveBeenCalledTimes(1);
    const { description, action } = shown.mock.calls[0]![0];
    const notice = render(
      <>
        {description}
        {action}
      </>,
    );
    expect(notice.getByText(/speaker is unavailable/)).toBeTruthy();
    expect(!!notice.queryByText(/Read and answer here/)).toBe(layout === "default");
    if (returnToCard) expect(action).toBeFalsy();
    else {
      fireEvent.click(notice.getByRole("button", { name: "Open Logbook" }));
      expect(openQuest).toHaveBeenCalledWith(quest.id);
    }
    expect(checkRewards).not.toHaveBeenCalled();
  },
);

it.each(["default", "sector"] as const)(
  "reads a private examiner's next question away from home in %s",
  (layout) => {
    vi.useFakeTimers();
    const { checkRewards } = mockEncounter();
    const quest = letterQuest();
    const reader = { ...dutyOfficer, name: "Masked proctor" };
    const openQuest = vi.fn();
    const shown = vi.spyOn(notices, "toast").mockReturnValue("field");
    Object.assign(shown, { dismiss: vi.fn() });
    const reset = layout === "default";
    const nextObjectiveId = reset ? "retry" : "work";
    Object.assign(quest.content.objectives[1]!, {
      nextObjectiveId: [{ text: "Take the case", nextObjectiveId }],
    });
    quest.content.objectives.push({
      id: "retry",
      task: "reset_quest",
      resetObjectiveId: "open",
      description: "Try the paper again.",
    });
    Object.assign(quest.content.objectives[2]!, {
      task: "move_to_location",
      locationType: "specific",
      sectorType: "specific",
      sector: 5,
      longitude: 2,
      latitude: 2,
      description: "Travel to the marked spot.",
    });
    const move = { id: "arrival", task: "move_to_location", nextObjectiveId: "read" };
    Object.assign(quest.content.objectives[0]!, {
      nextObjectiveId: [{ text: "Travel", nextObjectiveId: move.id }],
    });
    quest.content.objectives.splice(1, 0, move);
    Object.assign(quest.content, {
      postDialogue: {
        field: { after: move.id, resident: reader },
        topics: [
          {
            objectiveId: "open",
            greetings: [{ villageId: "v1", anchor: "home", line: "A letter" }],
          },
        ],
      },
    });
    const user = trackerUser(
      [quest],
      [
        {
          id: quest.id,
          goals: [
            { id: "open", done: true, selectedNextObjectiveId: move.id },
            {
              id: move.id,
              done: true,
              sector: 1,
              longitude: 2,
              latitude: 2,
              selectedNextObjectiveId: "read",
            },
            { id: "read", done: false },
          ],
        },
      ],
      {
        status: "AWAKE",
        tutorialOn: false,
        sector: 1,
        village: { id: "v1", sector: 2, type: "VILLAGE" },
      },
    );
    mockUserContextValue({ data: user });
    const map = sectorMap(6, 6),
      frame: MissionFrame = {};
    const field = stageFieldVisit(map, user.userQuests, user.questData!, () => false)!;
    const scene = (arrived: boolean, fieldPending = false) => (
      <LayoutContextProvider value={layout} isPixelLanding={false}>
        <MissionEncounter
          active
          sector={1}
          fieldPending={fieldPending}
          map={arrived ? field.map : map}
          field={arrived ? field.story : undefined}
          openQuest={openQuest}
          covered={() => false}
          moving={() => false}
          updateFrame={(changes) => Object.assign(frame, changes)}
          walk={vi.fn()}
        />
      </LayoutContextProvider>
    );
    const visit = { post: field.story.post, selection: field.story.selection };
    const store = getDefaultStore();
    if (layout === "default") store.set(missionEncounterAtom, visit);
    const view = render(layout === "default" ? scene(false, true) : scene(true));
    if (layout === "default") {
      expect(store.get(missionEncounterAtom)).toBe(visit);
      view.rerender(scene(true));
    } else {
      act(() => {
        frame.greet?.(storyPlacementId(`post:${field.story.post}`));
      });
    }
    act(() => frame.dialogue?.speaker?.onFramed?.());
    act(() => vi.advanceTimersByTime(430));
    expect(view.getByText("Masked proctor")).toBeTruthy();
    expect(view.getByText("A signature.")).toBeTruthy();
    fireEvent.click(view.getByText("Take the case"));
    expect(checkRewards).toHaveBeenCalledTimes(1);
    expect(checkRewards.mock.calls[0]?.[0]).toEqual({
      questId: quest.id,
      nextObjectiveId,
    });
    expect(shown).not.toHaveBeenCalled();
    const result = getReward(user, quest.id, nextObjectiveId);
    user.questData = applyQuestResets(
      result.trackers,
      result.consequences.filter((c) => c.type === "reset_quest"),
    );
    view.rerender(scene(false));
    expect(shown).toHaveBeenCalledTimes(1);
    const notice = shown.mock.calls[0]![0];
    const action = render(
      <>
        {notice.description}
        {notice.action}
      </>,
    );
    expect(
      action.getByText(reset ? "Try the paper again." : "Travel to the marked spot."),
    ).toBeTruthy();
    fireEvent.click(
      action.getByRole("button", { name: reset ? "Read letter" : "Show route" }),
    );
    expect(openQuest).toHaveBeenCalledWith(quest.id);
    expect(checkRewards).toHaveBeenCalledTimes(1);
  },
);

it.each([true, false])(
  "keeps the same replies even when the camera misses the speaker (framed: %s)",
  (framed) => {
    vi.useFakeTimers();
    mockEncounter();
    const frame: MissionFrame = {};
    const key = "npc:guide:1:0";
    const choose = vi.fn();
    const turn = (id: string) => (
      <LayoutContextProvider value="sector" isPixelLanding={false}>
        <PlacedConversation
          turn={id}
          dialog={{ description: "Which way?" }}
          name="Guide"
          speaker={{ key, questName: "Journey", at: 500 }}
          answers={[{ text: "Uphill", choose }]}
          isPending={false}
          onClose={vi.fn()}
          updateFrame={(updates) => Object.assign(frame, updates)}
        />
      </LayoutContextProvider>
    );
    const view = render(turn("greet"));
    expect(frame.npcSpeaker).toMatchObject({ key, holdAt: 500 });
    expect(getDefaultStore().get(mapDialogueActiveAtom)).toBe(true);
    expect(
      view.getByText("Loading world…").closest("[data-mission-scene]"),
    ).toBeTruthy();
    if (framed) act(() => frame.npcSpeaker?.onFramed?.());
    act(() => vi.advanceTimersByTime(2800));
    expect(view.getByRole("heading", { name: "Guide" })).toBeTruthy();
    expect(view.getByText("Which way?")).toBeTruthy();
    if (framed) {
      const panel = () => view.container.querySelector(".overflow-y-auto")!;
      panel().scrollTop = 320;
      view.rerender(turn("answer"));
      expect(panel().scrollTop).toBe(0);
    } else expect(frame.npcSpeaker).toBeUndefined();
    fireEvent.click(view.getByRole("button", { name: "Uphill" }));
    expect(choose).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(frame.npcSpeaker).toBeUndefined();
    expect(getDefaultStore().get(mapDialogueActiveAtom)).toBe(false);
  },
);

it("prevents closing the temporary map while a roaming speaker waits for a reply", async () => {
  installBrowserGlobals();
  const close = vi.fn();
  const meeting = (isPending: boolean) => (
    <MeetingDialog title="Journey" onClose={close}>
      <PlacedConversation
        turn="greet"
        dialog={{ description: "Which way?" }}
        name="Guide"
        answers={[{ text: "Uphill", choose: vi.fn() }]}
        isPending={isPending}
        onClose={vi.fn()}
        updateFrame={() => {}}
      />
    </MeetingDialog>
  );
  const view = render(meeting(false));
  view.rerender(meeting(true));
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.click(view.getByRole("button", { name: "Close" }));
  expect(close).not.toHaveBeenCalled();
  view.rerender(meeting(false));
  fireEvent.keyDown(document, { key: "Escape" });
  expect(close).toHaveBeenCalledTimes(1);
  view.unmount();
  await act(flushRadixFocus);
});
