import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
  vi,
} from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import {
  KAGE_CHALLENGER_DAILY_LIMIT,
  KAGE_DEFENSE_CHECK_IN_MINUTES,
  KAGE_DEFENSE_GRACE_MINUTES,
  KAGE_DEFENSE_INSTANT_REQUEST_MINUTES,
  KAGE_PRESTIGE_COST,
} from "@/drizzle/constants";
import * as combatEntry from "@/hooks/combatEntry";
import * as ContentBox from "@/layout/ContentBox";
import { KageDefense } from "@/layout/KageDefense";
import { KageHall } from "@/layout/KageHall";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

const publish = vi.fn();
let hall: Record<string, unknown>;

beforeEach(() => {
  vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
    prepareCombatEntry: vi.fn(),
    loadBattle: vi.fn(),
  });
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  publish.mockClear();
  hall = {
    kageId: "kage",
    kage: { isAi: false },
    queue: [],
    history: [],
    setupDeadline: new Date("2031-03-20T12:00:00Z"),
    schedule: {
      publishedAt: null,
      windows: [],
      paused: false,
      instantChallenge: null,
      missedStarts: 0,
      predecessor: null,
      vacancy: null,
    },
  };
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  const mutation = { useMutation: () => ({ mutate: vi.fn(), isPending: false }) };
  // React Query keeps the result stable between renders; so does this stub.
  const defenses = { isPending: false, data: { hall } };
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ kage: { getDefenses: {} }, village: { get: {} } }),
    village: { get: { useQuery: () => ({ data: { villageData: { kageId: null } } }) } },
    kage: new Proxy(
      {
        getDefenses: { useQuery: () => defenses },
        publishSchedule: { useMutation: () => ({ mutate: publish, isPending: false }) },
      },
      { get: (target, key) => (key in target ? target[key as never] : mutation) },
    ),
  });
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push: vi.fn() } as never);
  mockUserContextValue({
    updateUser: vi.fn(),
    prepareUserUpdate: vi.fn(),
    timeDiff: 0,
  } as never);
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

const kage = { userId: "kage", villageId: "village", rank: "JONIN" } as never;
const select = (view: ReturnType<typeof render>, label: string) =>
  view.getByRole("combobox", { name: label });
const chooseOption = async (
  view: ReturnType<typeof render>,
  label: string,
  option: string,
) => {
  fireEvent.keyDown(select(view, label), { key: "Enter" });
  const choice = await view.findByRole("option", { name: option });
  await act(async () => fireEvent.click(choice));
};

it("requires a fresh staff takeover and reason after returning from player view", () => {
  const townHall = (playsAsPlayer: boolean) => (
    <KageHall
      user={
        {
          userId: "visitor",
          villageId: "village",
          role: "OWNER",
          playsAsPlayer,
        } as never
      }
      navTabs={null}
    />
  );
  const view = render(townHall(false));
  const open = () =>
    fireEvent.click(view.getByRole("button", { name: "Take kage as Staff" }));
  const reason = () =>
    view.getByRole("textbox", { name: /Reason/ }) as HTMLInputElement;
  open();
  fireEvent.change(reason(), { target: { value: "Replace an absent leader" } });
  expect(reason().value).toBe("Replace an absent leader");
  for (const playsAsPlayer of [true, false]) {
    view.rerender(townHall(playsAsPlayer));
    expect(view.queryByRole("dialog")).toBeNull();
  }
  open();
  expect(reason().value).toBe("");
});

describe("kage defense schedule editor", () => {
  it("starts from two default windows and publishes the edited schedule", async () => {
    const view = render(<KageDefense user={kage} />);
    expect(select(view, "Defense day 1").textContent).toBe("Monday");
    expect(select(view, "Defense start time 1").textContent).toBe("12:00");
    expect(select(view, "Defense day 2").textContent).toBe("Thursday");
    expect(view.queryByRole("button", { name: "Remove day 1" })).toBeNull();
    await chooseOption(view, "Defense day 1", "Tuesday");
    await chooseOption(view, "Defense start time 2", "08:00");
    fireEvent.click(view.getByRole("button", { name: "Add day" }));
    expect(select(view, "Defense day 3").textContent).toBe("Sunday");
    fireEvent.click(view.getByRole("button", { name: "Remove day 1" }));
    fireEvent.click(view.getByRole("button", { name: "Publish schedule" }));
    expect(publish).toHaveBeenCalledWith({
      villageId: "village",
      windows: [
        { day: 4, hour: 8 },
        { day: 0, hour: 12 },
      ],
    });
  });

  it("keeps the editor from Kage-less viewers", () => {
    const view = render(
      <KageDefense user={{ userId: "visitor", villageId: "village" } as never} />,
    );
    expect(view.queryByRole("button", { name: "Publish schedule" })).toBeNull();
  });

  it.each([false, true])(
    "explains who starts the match when the Kage is AI: %s",
    (isAi) => {
      hall.kage = { isAi };
      const view = render(<KageDefense user={kage} />);
      const rules = view.getByText(
        new RegExp(`Challengers may fight ${KAGE_CHALLENGER_DAILY_LIMIT} time`),
      ).parentElement!;
      expect(rules.className).toBe(
        "space-y-2 border-t pt-3 text-muted-foreground text-sm",
      );
      expect(rules.children).toHaveLength(4);
      expect(rules.children[1]!.textContent).toContain(
        `${isAi ? "The challenger" : "The Kage"} starts at the appointed time with a ${KAGE_DEFENSE_GRACE_MINUTES}-minute grace period.`,
      );
      expect(rules.children[2]!.textContent).toContain(
        `after ${KAGE_DEFENSE_INSTANT_REQUEST_MINUTES} minutes`,
      );
      expect(rules.children[3]!.textContent).toContain(
        `${KAGE_PRESTIGE_COST.toLocaleString()} prestige`,
      );
    },
  );
});

describe("kage defense check-in window", () => {
  it("opens check-in when its boundary passes without a per-second clock", () => {
    const start = Date.UTC(2031, 2, 20, 12);
    vi.useFakeTimers();
    setSystemTime(start);
    try {
      const at = new Date(start + (KAGE_DEFENSE_CHECK_IN_MINUTES + 1) * 60_000);
      hall.queue = [
        {
          id: "match",
          challengerId: "challenger",
          username: "Challenger",
          scheduledAt: at,
          status: "SCHEDULED",
          checkedInAt: null,
          aiRequested: false,
          aiAccepted: false,
          hospitalDeferred: false,
          rescheduled: false,
        },
      ];
      const view = render(
        <KageDefense user={{ userId: "challenger", villageId: "village" } as never} />,
      );
      const checkIn = () => view.getByRole("button", { name: "Check in" });
      expect(checkIn().hasAttribute("disabled")).toBe(true);
      act(() => vi.advanceTimersByTime(30_000));
      expect(checkIn().hasAttribute("disabled")).toBe(true);
      act(() => vi.advanceTimersByTime(31_000));
      expect(checkIn().hasAttribute("disabled")).toBe(false);
    } finally {
      vi.useRealTimers();
      setSystemTime();
    }
  });
});
