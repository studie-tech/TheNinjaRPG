import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import * as QuestStartCache from "@/hooks/useQuestStartCacheUpdate";
import * as Image from "@/layout/Image";
import * as Link from "@/layout/Link";
import MissionHall from "@/layout/MissionHall";
import * as MissionPicker from "@/layout/MissionPicker";
import { LayoutContextProvider } from "@/utils/LayoutContext";
import { mockUserContextValue } from "../setup/userContext";

type HallUser = ComponentProps<typeof MissionHall>["userData"];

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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Mission Hall tiles", () => {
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
    render(<MissionHall userData={user({ isOutlaw: true })} />);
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
    expect(confirmation([{ task: "pvp_kills" }])).toContain(
      "Win in the War-Torn Battleground",
    );
    expect(confirmation([{ task: "arena_kills" }])).not.toContain(
      "War-Torn Battleground",
    );
  });

  it("limits medical tiles to the letter ranks a player can take", () => {
    render(<MissionHall userData={user({ rank: "GENIN" })} />);
    expect(pickers.Medical?.ids.sort()).toEqual(["c-medical", "d-medical"]);
  });
});
