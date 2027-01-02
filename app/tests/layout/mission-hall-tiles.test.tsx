import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import * as dialog from "@/components/ui/dialog";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import * as navigation from "@/hooks/navigation";
import * as QuestStartCache from "@/hooks/useQuestStartCacheUpdate";
import * as Image from "@/layout/Image";
import * as Link from "@/layout/Link";
import * as Logbook from "@/layout/Logbook";
import MissionHall from "@/layout/MissionHall";
import * as MissionPicker from "@/layout/MissionPicker";
import {
  mapDialogueActiveAtom,
  missionEncounterAtom,
  missionFocusAtom,
  selectMapMissionAtom,
  selectMissionAtom,
} from "@/libs/quest/missionEncounter";
import { LayoutContextProvider } from "@/utils/LayoutContext";
import * as routing from "@/utils/routing";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { trackerQuest, trackerUser } from "../setup/quest";
import { mockUserContextValue } from "../setup/userContext";

type HallUser = ComponentProps<typeof MissionHall>["userData"];
const push = vi.fn();

const hallQuest = (
  id: string,
  questType: string,
  questRank: string,
  requiredVillage: string | null = null,
) => ({
  id,
  name: id,
  image: "",
  questType,
  questRank,
  requiredVillage,
  medicalRank: null,
  hidden: false,
  maxAttempts: 1,
  maxCompletes: 1,
  retryDelay: "none",
  content: { objectives: [], reward: {} },
});

const hallData = [
  hallQuest("d-mission", "mission", "D"),
  hallQuest("d-errand", "errand", "D"),
  hallQuest("d-medical", "medical", "D"),
  hallQuest("d-crime", "crime", "D", VILLAGE_SYNDICATE_ID),
  hallQuest("c-crime", "crime", "C"),
  hallQuest("c-medical", "medical", "C"),
  hallQuest("a-mission", "mission", "A"),
  hallQuest("a-crime", "crime", "A"),
  hallQuest("a-crime-village", "crime", "A", "konoha"),
  hallQuest("a-mission-syndicate", "mission", "A", "syndicate"),
  hallQuest("a-errand", "errand", "A"),
  hallQuest("a-medical", "medical", "A"),
  hallQuest("a-pvp", "pvp", "A"),
];

const user = (overrides: Partial<HallUser> = {}) =>
  ({
    userId: "player",
    sector: 0,
    rank: "JONIN",
    status: "AWAKE",
    level: 50,
    isOutlaw: false,
    villageId: "konoha",
    userQuests: [],
    questData: [],
    medicalExperience: 0,
    dailyMissions: 0,
    dailyErrands: 0,
    dailyMedicalMissions: 0,
    dailyPvpMissions: 0,
    ...overrides,
  }) as unknown as HallUser;

const assignment = (live: boolean, sector = 1, done = false) => {
  const encounter = {
    steps: [{ objectiveId: "pickup" }],
    handIn: { objectiveId: "pickup", label: "Return to the shop" },
  };
  const quest = trackerQuest("delivery", [{ id: "pickup" }], "mission", {
    questRank: "D",
    content: { encounter: live ? encounter : undefined },
  });
  const pickup = { id: "pickup", done, sector: 1, longitude: 0, latitude: 3 };
  return trackerUser([quest], [{ id: quest.id, goals: [pickup] }], {
    status: "AWAKE",
    tutorialOn: false,
    sector,
  }) as HallUser;
};

let pickers: Record<
  string,
  {
    ids: string[];
    count: number;
    disabled: boolean | undefined;
    describe: ComponentProps<typeof MissionPicker.default>["dialogDescription"];
  }
>;

beforeEach(() => {
  installBrowserGlobals();
  push.mockClear();
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
  pickers = {};
  vi.spyOn(Image, "default").mockImplementation(({ alt }) => <img alt={alt} />);
  vi.spyOn(MissionPicker, "default").mockImplementation(
    ({ setting, missions, disabled, dialogDescription }) => {
      // The picker shows how many missions it was given.
      pickers[setting.name] = {
        ids: missions.map((m) => m.id),
        count: missions.length,
        disabled,
        describe: dialogDescription,
      };
      return null;
    },
  );
  vi.spyOn(QuestStartCache, "useQuestStartCacheUpdate").mockReturnValue({
    prepareQuestStartUpdate: () => ({}),
    updateQuestStart: vi.fn(),
  } as never);
  // PvP mission descriptions read the profile for Quick PvP eligibility.
  mockUserContextValue({ data: user(), timeDiff: 0 });
  vi.spyOn(Link, "default").mockImplementation(({ href, children }) => (
    <a href={String(href)}>{children}</a>
  ));
  Object.assign(vi.spyOn(client, "api" as never), {
    travel: { getVillageInSector: { useQuery: () => ({}) } },
    quickPvp: { status: { useQuery: () => ({ data: { enabled: false } }) } },
    territoryWar: { getNotice: { useQuery: () => ({ data: undefined }) } },
    quests: {
      missionHall: { useQuery: () => ({ data: hallData }) },
      startRandom: { useMutation: () => ({ isPending: false }) },
      startQuest: { useMutation: () => ({ mutateAsync: vi.fn() }) },
    },
  });
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
  getDefaultStore().set(selectMissionAtom, undefined);
  vi.restoreAllMocks();
});

describe("Mission Hall tiles", () => {
  it.each([
    { type: "mission", live: true },
    { type: "mission", live: false },
    { type: "crime", live: true },
    { type: "crime", live: false },
  ] as const)(
    "settles the random $type before opening its briefing (live=$live)",
    ({ type, live }) => {
      const mutate = vi.fn(
        (
          _input: unknown,
          options: {
            onSuccess: (result: { success: boolean }) => void;
            onSettled: () => void;
          },
        ) => {
          options.onSuccess({ success: true });
          options.onSettled();
        },
      );
      Object.assign(client.api.quests, {
        startRandom: { useMutation: () => ({ mutate, isPending: false }) },
      });
      vi.spyOn(Logbook, "LogbookEntry").mockImplementation(({ showNarrative }) =>
        showNarrative ? <div>Quest narrative</div> : null,
      );
      const hall = (profile: HallUser) => (
        <LayoutContextProvider value="sector" isPixelLanding={false}>
          <MissionHall userData={profile} />
        </LayoutContextProvider>
      );
      const profile = assignment(live);
      const crime = type === "crime";
      if (crime) {
        profile.isOutlaw = true;
        profile.villageId = VILLAGE_SYNDICATE_ID;
        const quest = profile.userQuests[0]?.quest;
        if (!quest) throw new Error("Missing test assignment");
        quest.questType = type;
        quest.requiredVillage = VILLAGE_SYNDICATE_ID;
        if (quest.content.encounter)
          quest.content.encounter.briefing = {
            anchor: "board",
            line: "A job.",
            questions: [],
          };
      }
      const view = render(hall({ ...profile, userQuests: [], questData: [] }));
      fireEvent.click(view.getByText("D-rank"));
      fireEvent.click(
        view.getByRole("button", { name: crime ? "Accept Crime" : "Accept Mission" }),
      );
      expect(mutate.mock.calls[0]?.[0]).toMatchObject({
        type,
        rank: "D",
        userVillageId: profile.villageId,
      });
      expect(push).not.toHaveBeenCalled();
      view.rerender(hall(profile));
      expect(getDefaultStore().get(missionEncounterAtom)).toBe(
        live ? "briefing" : null,
      );
      expect(!!view.queryByText("Quest narrative")).toBe(!live);
      if (live) expect(push).toHaveBeenCalledWith("/travel");
      else expect(push).not.toHaveBeenCalled();
    },
  );

  it("follows the board contact even when a faction member lives elsewhere", () => {
    vi.spyOn(Logbook, "LogbookEntry").mockImplementation(() => null);
    const profile = assignment(true);
    const quest = profile.userQuests[0]?.quest;
    if (!quest?.content.encounter) throw new Error("Missing test assignment");
    quest.questType = "errand";
    quest.requiredVillage = "board";
    quest.content.encounter.briefing = {
      line: "A request",
      questions: [],
      anchor: "clerk",
    };
    const visitor = {
      ...profile,
      isOutlaw: true,
      villageId: "hideout",
      village: { ...profile.village, sector: 2 },
    } as HallUser;
    const hall = (sector: number) => (
      <LayoutContextProvider value="sector" isPixelLanding={false}>
        <MissionHall userData={{ ...visitor, sector }} />
      </LayoutContextProvider>
    );
    const view = render(hall(2));
    fireEvent.click(view.getByRole("button", { name: /Travel to continue/ }));
    expect(push).toHaveBeenCalledWith("/travel?sector=1&longitude=0&latitude=3");
    view.rerender(hall(1));
    fireEvent.click(view.getByRole("button", { name: /Continue Quest delivery/ }));
    expect(getDefaultStore().get(missionEncounterAtom)).toBe("briefing");
  });

  it("releases a temporary offer and its later mission stages when leaving the hall", () => {
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/missionhall");
    vi.spyOn(dialog, "Dialog").mockImplementation(() => <div>Village map</div>);
    const store = getDefaultStore();
    const profile = { ...assignment(true), userQuests: [], questData: [] };
    const open = () => {
      const view = render(<MissionHall userData={profile} />);
      fireEvent.click(view.getByText("Errand"));
      expect(view.getByText("Village map")).toBeTruthy();
      expect(store.get(missionEncounterAtom)).toBe("offer");
      expect(store.get(mapDialogueActiveAtom)).toBe(true);
      return view;
    };
    const first = open();
    first.unmount();
    expect(store.get(missionEncounterAtom)).toBeNull();
    expect(store.get(mapDialogueActiveAtom)).toBe(false);

    const next = open();
    act(() => store.set(missionFocusAtom, { questId: "delivery" }));
    act(() => store.set(missionEncounterAtom, "briefing"));
    act(() => store.set(selectMapMissionAtom, "delivery", "walking"));
    act(() => store.set(missionEncounterAtom, "interact"));
    expect(next.getByText("Village map")).toBeTruthy();
    next.unmount();
    expect(store.get(missionEncounterAtom)).toBeNull();

    const detour = open();
    act(() => store.set(missionEncounterAtom, "walking"));
    act(() => store.set(missionEncounterAtom, { post: "gate" }));
    expect(detour.getByText("Village map")).toBeTruthy();
    act(() => store.set(selectMapMissionAtom, "other", "resume"));
    expect(detour.getByText("Village map")).toBeTruthy();
    expect(store.get(missionFocusAtom)?.questId).toBe("other");
    detour.unmount();
    expect(store.get(missionEncounterAtom)).toBeNull();

    const last = open();
    act(() => store.set(selectMissionAtom, undefined, "offer"));
    expect(last.queryByText("Village map")).toBeNull();
    last.unmount();
    expect(store.get(missionEncounterAtom)).toBe("offer");
  });

  it("uses the saved home destination from an allied hall", () => {
    vi.spyOn(Logbook, "LogbookEntry").mockImplementation(() => null);
    const profile = assignment(true, 2, true);
    const view = render(<MissionHall userData={profile} />);
    fireEvent.click(view.getByRole("button", { name: /Travel home to continue/ }));
    expect(push).toHaveBeenCalledWith("/travel?sector=1&longitude=0&latitude=3");
    expect(getDefaultStore().get(missionEncounterAtom)).toBeNull();
  });

  it("briefs at the village hall and sends a retry to the saved field post", () => {
    vi.spyOn(Logbook, "LogbookEntry").mockImplementation(() => null);
    const quest = trackerQuest(
      "patrol",
      [
        {
          id: "fight",
          task: "defeat_opponents",
          sectorType: "from_list",
          sectorList: ["3", "4"],
          nextObjectiveId: "report",
        },
        { id: "report", task: "move_to_location", sectorType: "specific", sector: 1 },
      ],
      "mission",
      {
        consecutiveObjectives: true,
        content: {
          encounter: {
            briefing: { anchor: "dispatch" },
            steps: [
              { objectiveId: "fight", anchor: "camp" },
              { objectiveId: "report", anchor: "dispatch" },
            ],
            handIn: { objectiveId: "report" },
          },
        },
      },
    );
    const fight = {
      id: "fight",
      sector: 4,
      longitude: 0,
      latitude: 2,
      done: false,
      locationChecked: true,
      checkedPost: "camp",
    };
    const report = { id: "report", sector: 1, longitude: 2, latitude: 3, done: false };
    const hall = (sector: number, hasRetriedEncounter?: true) => (
      <LayoutContextProvider value="sector" isPixelLanding={false}>
        <MissionHall
          userData={
            trackerUser(
              [quest],
              [{ id: quest.id, goals: [fight, report], hasRetriedEncounter }],
              { sector, status: "AWAKE", tutorialOn: false },
            ) as HallUser
          }
        />
      </LayoutContextProvider>
    );
    const view = render(hall(1));
    const resume = () =>
      fireEvent.click(view.getByRole("button", { name: /Continue Quest patrol/ }));
    resume();
    expect(getDefaultStore().get(missionEncounterAtom)).toBe("briefing");
    expect(push).toHaveBeenLastCalledWith("/travel");
    view.rerender(hall(4));
    resume();
    expect(getDefaultStore().get(missionEncounterAtom)).toBe("resume");
    view.rerender(hall(1, true));
    fireEvent.click(view.getByRole("button", { name: /Travel to sector 4/ }));
    expect(push).toHaveBeenLastCalledWith("/travel?sector=4&longitude=0&latitude=2");
  });

  it("resumes a saved assignment without replaying the opening briefing", () => {
    vi.spyOn(Logbook, "LogbookEntry").mockImplementation(() => null);
    const view = render(
      <LayoutContextProvider value="sector" isPixelLanding={false}>
        <MissionHall userData={assignment(true, 1, true)} />
      </LayoutContextProvider>,
    );
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: /Continue Quest delivery/ }));
    expect(getDefaultStore().get(missionEncounterAtom)).toBe("resume");
    expect(push).toHaveBeenCalledWith("/travel");
  });

  it("leaves the lesson's errand and acceptance controls in place during the tutorial", () => {
    vi.spyOn(Logbook, "LogbookEntry").mockImplementation(() => null);
    const profile = { ...assignment(true), tutorialOn: true, tutorialStep: 0 };
    const view = render(<MissionHall userData={profile} />);
    expect(view.queryByRole("button", { name: /Continue Quest delivery/ })).toBeNull();
    view.rerender(
      <MissionHall userData={{ ...profile, userQuests: [], questData: [] }} />,
    );
    fireEvent.click(view.getByText("Errand"));
    expect(view.getByRole("button", { name: "Accept Mission" }).id).toBe(
      "tutorial-missionhall-accept",
    );
    expect(getDefaultStore().get(missionEncounterAtom)).toBeNull();
  });

  it("keeps illustrated mission tiles and the lesson target without the World Centric banner", () => {
    const hall = (value: "default" | "sector") => (
      <LayoutContextProvider value={value} isPixelLanding={false}>
        <MissionHall userData={user()} />
      </LayoutContextProvider>
    );
    const view = render(hall("default"));
    expect(view.getByAltText("welcome")).toBeTruthy();
    view.rerender(hall("sector"));
    expect(view.queryByAltText("welcome")).toBeNull();
    const errand = view.getByRole("button", { name: /Errand/ });
    expect(errand.querySelector("img")).toBeTruthy();
    expect(errand.id).toBe("tutorial-missionhall-errand");
    expect(errand.textContent).toContain("1 available · random");
    expect(errand.hasAttribute("disabled")).toBe(false);
  });

  it("counts only the tile's quest type on random tiles", () => {
    const view = render(<MissionHall userData={user()} />);
    const tile = (name: string) => view.getByText(name).closest("button");
    expect(tile("Errand")?.textContent).toContain("1 available · random");
    expect(tile("D-rank")?.textContent).toContain("1 available · random");
    // A C-rank crime is not a mission, so a village player's tile has nothing to draw.
    expect(tile("C-rank")?.textContent).toContain("0 available · random");
    expect(tile("C-rank")?.hasAttribute("disabled")).toBe(true);
  });

  it("keeps the A-rank picker on type plus village-locked quests of the other classifier", () => {
    render(<MissionHall userData={user()} />);
    expect(pickers["A-rank"]?.ids.sort()).toEqual(
      ["a-crime-village", "a-mission", "a-mission-syndicate"].sort(),
    );
    expect(pickers["A-rank"]?.count).toBe(3);
  });

  it("leaves unstartable A-rank errands off every picker", () => {
    render(<MissionHall userData={user()} />);
    expect(Object.values(pickers).flatMap((picker) => picker.ids)).not.toContain(
      "a-errand",
    );
  });

  it("uses crime as the type for outlaws", () => {
    const view = render(<MissionHall userData={user({ isOutlaw: true })} />);
    expect(view.queryByText(/at the Mission Hall/)).toBeNull();
    fireEvent.click(view.getByText("Errand"));
    expect(view.getByRole("button", { name: "Accept Errand" })).toBeDefined();
    expect(pickers["A-rank"]?.ids.sort()).toEqual(
      ["a-crime", "a-crime-village", "a-mission-syndicate"].sort(),
    );
  });

  it("gives medical and PvP quests moved off the A-rank picker a home on their own tiles", () => {
    render(<MissionHall userData={user()} />);
    expect(pickers.Medical?.ids.sort()).toEqual([
      "a-medical",
      "c-medical",
      "d-medical",
    ]);
    expect(pickers.Medical?.count).toBe(3);
    expect(pickers.PvP?.ids).toEqual(["a-pvp"]);
  });

  it("says where wins count before accepting a PvP mission that needs them", () => {
    const confirmation = (objectives: { task: string }[]) => {
      Object.assign(client.api.quests, {
        missionHall: {
          useQuery: () => ({
            data: [{ ...hallQuest("a-pvp", "pvp", "A"), content: { objectives } }],
          }),
        },
      });
      render(<MissionHall userData={user()} />);
      cleanup();
      const description = pickers.PvP?.describe({ id: "a-pvp", name: "a-pvp" });
      const text = render(<>{description}</>).container.textContent;
      cleanup();
      return text;
    };
    const pvp = confirmation([{ task: "pvp_kills" }]);
    const arena = confirmation([{ task: "arena_kills" }]);
    expect(pvp).toContain("Win in the War-Torn Battleground");
    for (const location of ["War-Torn Battleground", "Territory War"]) {
      expect(pvp).toContain(location);
      expect(arena).not.toContain(location);
    }
  });

  it("limits medical tiles to the letter ranks a player can take", () => {
    render(<MissionHall userData={user({ rank: "GENIN" })} />);
    expect(pickers.Medical?.ids.sort()).toEqual(["c-medical", "d-medical"]);
  });
});
