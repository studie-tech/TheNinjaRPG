import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import * as popover from "@/components/ui/popover";
import type { QuestType, UserRole } from "@/drizzle/constants";
import { QUEST_LIMIT_UNLIMITED, QuestTypes } from "@/drizzle/constants";
import * as combatEntry from "@/hooks/combatEntry";
import * as logbook from "@/layout/Logbook";
import * as Modal from "@/layout/Modal";
import { questAbandonBlockedMessage } from "@/libs/quest/missionHall";
import { canAbandonQuestType } from "@/utils/permissions";
import { mockUserContextValue } from "../setup/userContext";

type EntryProps = ComponentProps<typeof logbook.LogbookEntry>;

const abandon = vi.fn(async () => ({ success: true, message: "Quest abandoned" }));
const procedure = {
  useQuery: () => ({ data: undefined }),
  useMutation: () => ({ mutate: vi.fn(), mutateAsync: abandon, isPending: false }),
};
/** Router whose procedures are idle, so the entry renders without a server. */
const router = (): unknown =>
  new Proxy(procedure, {
    get: (target, name) => target[name as keyof typeof procedure] ?? router(),
  });

let attempts = 0;
/** Render one quest attempt, each under its own identity since abandoning is remembered. */
const renderEntry = (
  questType: QuestType,
  role: UserRole = "USER",
  props: Partial<EntryProps> = {},
  startedAt: Date | null = new Date(0),
) => {
  const data = {
    userId: "viewer",
    role,
    playsAsPlayer: false,
    status: "AWAKE",
    dailyMissions: 0,
  };
  mockUserContextValue({
    data: { userId: "viewer", role, status: "AWAKE", dailyMissions: 0, level: 51 },
    prepareUserUpdate: () => 1,
    updateUser: vi.fn(),
  } as never);
  attempts += 1;
  const id = `attempt-${attempts}`;
  const quest = {
    id,
    name: "Contract",
    questType,
    description: "",
    content: { objectives: [], reward: {} },
  };
  const entry = () => (
    <logbook.LogbookEntry
      userQuest={{ id, questId: id, quest, startedAt, completed: 0 } as never}
      tracker={{ id, goals: [] } as never}
      hideTitle
      {...props}
    />
  );
  const view = render(entry());
  return {
    ...view,
    setPlayerView: (enabled: boolean) => {
      data.playsAsPlayer = enabled;
      view.rerender(entry());
    },
  };
};
const abandonButton = () => screen.queryByRole("button", { name: "Abandon Contract" });
const lockedReason = () =>
  screen.queryByRole("button", { name: "Why can't I abandon Contract?" });

beforeEach(() => {
  vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
    prepareCombatEntry: vi.fn(),
    loadBattle: vi.fn(),
  });
  vi.spyOn(combatEntry, "useCombatPreload").mockImplementation(() => {});
  vi.clearAllMocks();
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => router(),
    gameAsset: router(),
    quests: router(),
  });
  vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
    checkRewards: vi.fn(),
    isCheckingRewards: false,
  } as never);
  vi.spyOn(Modal, "default").mockImplementation((({
    isOpen,
    onAccept,
    proceed_label,
    children,
  }: {
    isOpen: boolean;
    onAccept?: (event: { preventDefault: () => void }) => void;
    proceed_label?: string;
    children: ReactNode;
  }) =>
    isOpen ? (
      <section>
        {children}
        <button type="button" onClick={(event) => onAccept?.(event)}>
          {proceed_label}
        </button>
      </section>
    ) : null) as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("logbook abandon control", () => {
  it.each(QuestTypes)(
    "offers a regular player abandon on %s per the shared rule",
    (questType) => {
      renderEntry(questType);
      expect(!!abandonButton()).toBe(canAbandonQuestType("USER", questType));
    },
  );

  it.each(QuestTypes)(
    "explains a missing abandon button on %s instead of showing nothing",
    (questType) => {
      renderEntry(questType);
      expect(!!lockedReason()).toBe(!canAbandonQuestType("USER", questType));
    },
  );

  it("tells a player why a starter chapter has no abandon button", async () => {
    // jsdom cannot run Radix focus scopes, so the popover renders its content inline.
    vi.spyOn(popover, "Popover").mockImplementation(({ children }) => <>{children}</>);
    vi.spyOn(popover, "PopoverTrigger").mockImplementation((({
      children,
    }: {
      children?: ReactNode;
    }) => <>{children}</>) as never);
    vi.spyOn(popover, "PopoverContent").mockImplementation((({
      children,
    }: {
      children?: ReactNode;
    }) => <div>{children}</div>) as never);
    renderEntry("starter");
    expect(abandonButton()).toBeNull();
    expect(lockedReason()).toBeTruthy();
    expect(
      await screen.findByText(questAbandonBlockedMessage("starter", "USER") as string),
    ).toBeTruthy();
  });

  it("keeps ANBU quests locked for regular players and open to staff", () => {
    const view = renderEntry("anbu");
    expect(abandonButton()).toBeNull();
    view.unmount();
    const staffView = renderEntry("anbu", "CONTENT");
    expect(abandonButton()).toBeTruthy();
    expect(lockedReason()).toBeNull();
    fireEvent.click(abandonButton() as HTMLElement);
    expect(screen.getByRole("button", { name: "Abandon quest" })).toBeTruthy();
    staffView.setPlayerView(true);
    expect(screen.queryByRole("button", { name: "Abandon quest" })).toBeNull();
    expect(abandonButton()).toBeNull();
    expect(lockedReason()).toBeTruthy();
    staffView.setPlayerView(false);
    expect(abandonButton()).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Abandon quest" })).toBeNull();
  });

  it("hides the control in the compact panel and without a recorded start", () => {
    const view = renderEntry("mission", "USER", { compact: true });
    expect(abandonButton()).toBeNull();
    view.unmount();
    renderEntry("mission", "USER", {}, null);
    expect(abandonButton()).toBeNull();
    cleanup();
    renderEntry("starter", "USER", { compact: true });
    expect(lockedReason()).toBeNull();
  });

  it("keeps a below-level climb paused with its abandon control", () => {
    renderEntry("battlepyramid", "USER", {
      userQuest: {
        id: "paused",
        questId: "tower",
        questType: "battlepyramid",
        startedAt: new Date(),
        completed: 0,
        quest: {
          id: "tower",
          name: "Contract",
          questType: "battlepyramid",
          requiredLevel: 70,
          consecutiveObjectives: true,
          content: {
            objectives: [
              {
                id: "start",
                task: "dialog",
                nextObjectiveId: [{ text: "Climb", nextObjectiveId: "floor" }],
              },
            ],
            reward: {},
          },
        },
      } as never,
    });
    expect(screen.getByText(/Reach level 70 to continue/)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Climb" })).toBeNull();
    expect(abandonButton()).toBeDefined();
  });

  it.each([
    { attempts: 1, limit: 1, warning: "last" },
    { attempts: 2, limit: 2, warning: "last" },
    { attempts: 2, limit: 1, warning: "last" },
    { attempts: 1, limit: 2, warning: "counted" },
    { attempts: 0, limit: 1, warning: "none" },
    { attempts: 1, limit: QUEST_LIMIT_UNLIMITED, warning: "none" },
  ])(
    "warns before abandoning an event with $attempts of $limit attempts used",
    ({ attempts, limit, warning }) => {
      renderEntry("event", "USER", {
        userQuest: {
          id: "run",
          questId: "patrol",
          startedAt: new Date(),
          completed: 0,
          questType: "event",
          previousAttempts: attempts,
          quest: {
            id: "patrol",
            name: "Contract",
            questType: "event",
            maxAttempts: limit,
            retryDelay: "none",
            content: { objectives: [], reward: {} },
          },
        } as never,
      });
      fireEvent.click(abandonButton() as HTMLElement);
      expect(screen.queryByText(/daily limit/)).toBeNull();
      expect(!!screen.queryByText(/cannot take this quest again/)).toBe(
        warning === "last",
      );
      expect(!!screen.queryByText(/toward your attempt limit/)).toBe(
        warning === "counted",
      );
      expect(abandon).not.toHaveBeenCalled();
    },
  );

  it("omits a daily penalty on an unlimited tower", () => {
    renderEntry("battlepyramid", "USER", {
      userQuest: {
        id: "climb",
        questId: "tower",
        startedAt: new Date(),
        completed: 0,
        questType: "battlepyramid",
        quest: {
          id: "tower",
          name: "Contract",
          questType: "battlepyramid",
          maxLevel: 50,
          maxAttempts: QUEST_LIMIT_UNLIMITED,
          retryDelay: "daily",
          content: { objectives: [], reward: {} },
        },
      } as never,
    });
    fireEvent.click(abandonButton() as HTMLElement);
    expect(screen.getByRole("button", { name: "Abandon quest" })).toBeDefined();
    expect(screen.queryByText(/counts toward/)).toBeNull();
    expect(screen.getByText(/cannot restart it at your current level/)).toBeDefined();
  });

  it.each(["gathering", "hunting"] as const)(
    "releases the corresponding field state after an uncapped %s assignment",
    async (type) => {
      const reset = vi.fn(async () => {});
      Object.assign(vi.spyOn(client, "api" as never), {
        useUtils: () => ({
          quests: { allianceBuilding: { invalidate: vi.fn() } },
          gathering: { sources: { reset } },
        }),
      });
      renderEntry(type);
      fireEvent.click(abandonButton() as HTMLElement);
      expect(screen.queryByText(/daily limit/)).toBeNull();
      expect(reset).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Abandon quest" }));
      await waitFor(() => expect(abandonButton()).toBeNull());
      expect(reset).toHaveBeenCalledTimes(type === "gathering" ? 1 : 0);
    },
  );

  it("confirms before abandoning, then removes the control", async () => {
    renderEntry("mission");
    fireEvent.click(abandonButton() as HTMLElement);
    expect(abandon).not.toHaveBeenCalled();
    expect(
      screen.getByText("This attempt still counts toward your daily limit."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Abandon quest" }));
    await waitFor(() => expect(abandon).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(abandonButton()).toBeNull());
  });
});
