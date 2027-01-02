import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import * as navigation from "@/hooks/navigation";
import * as QuestStartCache from "@/hooks/useQuestStartCacheUpdate";
import * as Image from "@/layout/Image";
import * as Logbook from "@/layout/Logbook";
import MissionHall from "@/layout/MissionHall";
import * as MissionPicker from "@/layout/MissionPicker";
import * as toast from "@/libs/toast";
import { LayoutContextProvider } from "@/utils/LayoutContext";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { letterQuest, trackerUser } from "../setup/quest";
import { mockUserContextValue } from "../setup/userContext";

type StartResult = RouterOutputs["quests"]["startQuest"];
let drawOptions: NonNullable<
  Parameters<typeof client.api.quests.startRandom.useMutation>[0]
>;
let selectMission: ComponentProps<typeof MissionPicker.default>["onMissionSelect"];
const startQuest = vi.fn<() => Promise<StartResult>>();
const updateUser = vi.fn(async () => true);
const invalidate = vi.fn(async () => undefined);
const shown = vi.fn<typeof toast.showMutationToast>(() => undefined);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({
    push: vi.fn(),
  } as never);
  vi.spyOn(Image, "default").mockImplementation(({ alt }) => <img alt={alt} />);
  vi.spyOn(MissionPicker, "default").mockImplementation(({ onMissionSelect }) => {
    selectMission = onMissionSelect;
    return null;
  });
  vi.spyOn(toast, "showMutationToast").mockImplementation(shown);
  vi.spyOn(QuestStartCache, "useQuestStartCacheUpdate").mockReturnValue({
    prepareQuestStartUpdate: () => ({}),
    updateQuestStart: invalidate,
  } as never);
  mockUserContextValue({
    prepareUserUpdate: () => 7,
    updateUser,
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ quests: { missionHall: { invalidate } } }),
    quests: {
      missionHall: { useQuery: () => ({ data: [] }) },
      startRandom: {
        useMutation: (options: typeof drawOptions) => {
          drawOptions = options;
          return { isPending: false };
        },
      },
      startQuest: { useMutation: () => ({ mutateAsync: startQuest }) },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([false, true])(
  "refreshes an auto-wake draw only when the assignment was not projected (applied=%p)",
  async (applied) => {
    const user = trackerUser([], [], { status: "ASLEEP", tutorialOn: false });
    render(<MissionHall userData={user} />);
    const input = {
      type: "errand",
      rank: "D",
      userSector: user.sector,
      userLevel: user.level,
    } as const;
    const result = {
      success: true,
      message: "Quest started",
      userRecovery: { userId: user.userId, activity: { status: "AWAKE" } },
    } as const;
    updateUser.mockResolvedValueOnce(applied);
    const snapshot = await drawOptions.onMutate?.(input, {} as never);
    await drawOptions.onSuccess?.(result, input, snapshot, {} as never);
    await drawOptions.onSettled?.(result, null, input, snapshot, {} as never);
    expect(updateUser).toHaveBeenNthCalledWith(1, result, { revision: 7 });
    expect(updateUser).toHaveBeenCalledTimes(applied ? 1 : 2);
    if (!applied)
      expect(updateUser).toHaveBeenLastCalledWith(undefined, { revision: 7 });
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith(result, {}, applied);
  },
);

it.each([
  ["default", -100, 1],
  ["default", 12, 0],
  ["default", 700, 0],
  ["sector", -100, 0],
] as const)(
  "reveals an accepted medical card in %s only when its heading is clipped at %i",
  async (layout, top, count) => {
    const scroll = vi.fn();
    installBrowserGlobals({ events: [], scrollIntoView: scroll });
    try {
      vi.spyOn(Logbook, "LogbookEntry").mockImplementation(() => (
        <button type="button">Read the letter</button>
      ));
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
        () => ({ top, bottom: top + 132 }) as DOMRect,
      );
      const quest = { ...letterQuest(), questType: "medical" as const };
      const accepted = trackerUser([quest], [{ id: quest.id, goals: [] }], {
        status: "AWAKE",
        tutorialOn: false,
        village: { id: "v1", type: "VILLAGE", sector: 1 },
      });
      const scene = (userData: typeof accepted) => (
        <LayoutContextProvider value={layout} isPixelLanding={false}>
          <MissionHall userData={userData} />
        </LayoutContextProvider>
      );
      const view = render(scene({ ...accepted, userQuests: [], questData: [] }));
      startQuest.mockResolvedValueOnce({ success: true, message: "Quest started" });
      await act(async () => {
        await selectMission({ id: quest.id, name: quest.name });
      });
      view.rerender(scene(accepted));
      expect(scroll).toHaveBeenCalledTimes(count);
      if (count)
        expect(scroll).toHaveBeenCalledWith({ block: "start", behavior: "instant" });
      view.rerender(scene({ ...accepted, userQuests: [...accepted.userQuests] }));
      expect(scroll).toHaveBeenCalledTimes(count);
    } finally {
      restoreBrowserGlobals();
    }
  },
);

it.each(["same context", "changed sector", "changed account"] as const)(
  "delivers consumed quest announcements only to their account after %s",
  async (context) => {
    const user = {
      userId: "mission-player",
      sector: 0,
      rank: "JONIN",
      status: "AWAKE",
      level: 50,
      isOutlaw: false,
      userQuests: [],
      questData: [],
      medicalExperience: 0,
      dailyMissions: 0,
      dailyErrands: 0,
      dailyMedicalMissions: 0,
      dailyPvpMissions: 0,
    } as unknown as ComponentProps<typeof MissionHall>["userData"];
    const response: StartResult = {
      success: true,
      message: "Quest started",
      announcements: ["Mission announcement"],
      userPatch: { unreadNotifications: 0, unreadRecruitRewards: 0 },
    };
    let finish!: (result: StartResult) => void;
    startQuest.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(<MissionHall userData={user} />);
    let pending!: ReturnType<typeof selectMission>;
    act(() => {
      pending = selectMission({ id: "mission", name: "Mission" });
    });
    expect(startQuest).toHaveBeenCalledWith({
      questId: "mission",
      userSector: 0,
      supportsAnnouncements: true,
    });
    if (context !== "same context")
      view.rerender(
        <MissionHall
          userData={{
            ...user,
            sector: context === "changed sector" ? 1 : 0,
            userId: context === "changed account" ? "another-player" : user.userId,
          }}
        />,
      );
    let accepted: boolean | void = false;
    await act(async () => {
      finish(response);
      accepted = await pending;
    });
    expect(accepted).toBe(context === "same context");
    expect(shown).toHaveBeenCalledTimes(context === "changed account" ? 0 : 1);
    if (context !== "changed account")
      expect(shown).toHaveBeenCalledWith(response, { hideSuccess: true });
    expect(updateUser).toHaveBeenCalledTimes(context === "same context" ? 1 : 0);
    expect(invalidate).toHaveBeenCalledTimes(context === "same context" ? 1 : 0);
  },
);
