import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { replaceEqualDeep } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import {
  type ComponentProps,
  type ReactNode,
  useRef,
  useSyncExternalStore,
} from "react";
import * as client from "@/app/_trpc/client";
import * as tooltip from "@/components/ui/tooltip";
import { MAX_PVP_BRACKET, XP_BRACKETS } from "@/drizzle/constants";
import * as sleep from "@/hooks/sleep";
import * as gameMenu from "@/hooks/useGameMenu";
import * as Avatar from "@/layout/Avatar";
import * as Image from "@/layout/Image";
import * as levelUp from "@/layout/LevelUpBtn";
import * as Link from "@/layout/Link";
import MenuBoxProfile, { ProfilePools } from "@/layout/MenuBoxProfile";
import * as PoolStatusBars from "@/layout/PoolStatusBars";
import * as StatusBar from "@/layout/StatusBar";
import { maskBattle } from "@/libs/combat/masking";
import { calcLevelRequirements } from "@/libs/profile";
import * as userContext from "@/utils/UserContext";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../setup/combat";

const regenAt = new Date("2026-06-01T12:00:00.000Z");
let user: Record<string, unknown>;
let shownPools:
  | ComponentProps<typeof PoolStatusBars.PoolStatusBars>["pools"]
  | undefined;
const listeners = new Set<() => void>();
const renders = { pools: 0, bars: [] as string[], links: [] as string[] };

/** Apply a profile write the way the query cache publishes it to selecting observers. */
const write = (patch: Record<string, unknown>) =>
  act(() => {
    user = { ...user, ...patch };
    for (const listener of listeners) listener();
  });

beforeEach(() => {
  vi.spyOn(sleep, "useSleepToggle").mockReturnValue({
    toggleSleep: vi.fn(),
    isTogglingSleep: false,
  });
  user = {
    userId: "player",
    username: "Player",
    avatar: null,
    status: "AWAKE",
    battleId: null,
    level: 10,
    experience: calcLevelRequirements(9),
    earnedExperience: 0,
    rank: "GENIN",
    regenAt,
    regeneration: 5,
    raidBuffs: [],
    titles: [],
    curHealth: 90,
    maxHealth: 100,
    curChakra: 90,
    maxChakra: 100,
    curStamina: 90,
    maxStamina: 100,
    curEnergy: 90,
    maxEnergy: 100,
    money: 100,
    reputationPoints: 3,
    longitude: 1,
    latitude: 1,
    immunityUntil: new Date(0),
    bracketImmunityLiftedUntil: new Date(0),
    warParticipantUntil: new Date(0),
    dailyMissions: 0,
    dailyErrands: 0,
    dailyMedicalMissions: 0,
    dailyPvpMissions: 0,
  };
  shownPools = undefined;
  renders.pools = 0;
  renders.bars = [];
  renders.links = [];
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  vi.spyOn(tooltip, "TooltipProvider").mockImplementation(Pass as never);
  vi.spyOn(tooltip, "Tooltip").mockImplementation(Pass as never);
  vi.spyOn(tooltip, "TooltipTrigger").mockImplementation(Pass as never);
  vi.spyOn(tooltip, "TooltipContent").mockImplementation(Pass as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    profile: { getSidebarTimers: { useQuery: () => ({ data: undefined }) } },
    travel: { getVillageInSector: { useQuery: () => ({ data: undefined }) } },
    raids: { getUserRaidBuffs: { useQuery: () => ({ data: undefined }) } },
  });
  vi.spyOn(gameMenu, "useGameMenu").mockReturnValue({ location: undefined } as never);
  vi.spyOn(Avatar, "default").mockReturnValue(null as never);
  vi.spyOn(Image, "default").mockReturnValue(null as never);
  vi.spyOn(PoolStatusBars, "PoolStatusBars").mockImplementation(({ pools }) => {
    shownPools = pools;
    renders.pools++;
    return null;
  });
  vi.spyOn(StatusBar, "default").mockImplementation((({ title }: { title: string }) => {
    renders.bars.push(title);
    return null;
  }) as never);
  vi.spyOn(Link, "default").mockImplementation((({
    href,
    children,
  }: {
    href: string;
    children?: ReactNode;
  }) => {
    renders.links.push(href);
    return <a href={href}>{children}</a>;
  }) as never);
  vi.spyOn(userContext, "useUserDataSelector").mockImplementation(((
    select: (profile: never) => unknown,
  ) => {
    const selected = useRef<unknown>(undefined);
    const data = useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      () => {
        selected.current = replaceEqualDeep(selected.current, select(user as never));
        return selected.current;
      },
    );
    return { data, timeDiff: 0 };
  }) as never);
});

afterEach(() => {
  cleanup();
  listeners.clear();
  vi.restoreAllMocks();
});

/** Clear the render log after mounting so each write reports only what it re-rendered. */
const mount = () => {
  const view = render(<MenuBoxProfile />);
  renders.pools = 0;
  renders.bars = [];
  renders.links = [];
  return view;
};

describe("profile sidebar sections", () => {
  it("keeps supplemental details without duplicating the character HUD", () => {
    const view = render(<MenuBoxProfile presentation="supplemental" />);
    expect(view.container.querySelector("[data-profile-social]")).toBeNull();
    expect(Avatar.default).not.toHaveBeenCalled();
    expect(view.container.textContent).not.toContain("Bracket:");
    expect(view.container.textContent).not.toContain("Time:");
    expect(view.container.textContent).not.toContain("Status:");
    expect(view.container.textContent).not.toContain("Village:");
    expect(renders.pools).toBe(0);
    expect(renders.bars).toEqual([]);
    expect(renders.links).toEqual([]);
  });

  it("retains advancement actions in the supplemental sidebar", () => {
    vi.spyOn(levelUp, "default").mockReturnValue(
      <button type="button">Level up</button>,
    );
    user = { ...user, experience: calcLevelRequirements(10) };
    const view = render(<MenuBoxProfile presentation="supplemental" />);
    expect(view.getByRole("button", { name: "Level up" })).toBeTruthy();
    expect(renders.pools).toBe(0);
    expect(renders.bars).toEqual([]);
  });

  it("keeps unassigned XP and Elite Jonin milestones accessible without progress bars", () => {
    user = { ...user, strength: 1, earnedExperience: 200 };
    const view = render(<MenuBoxProfile presentation="supplemental" />);
    expect(view.getByText(/200 unassigned XP/)).toBeTruthy();
    write({ rank: "ELITE JONIN", level: 151 });
    expect(view.getByText(/^Milestones:/)).toBeTruthy();
    expect(renders.pools).toBe(0);
    expect(renders.bars).toEqual([]);
  });

  it("re-renders only the money row for a money write", () => {
    const view = mount();
    write({ money: 250 });
    expect(view.container.textContent).toContain("250");
    expect(renders).toEqual({ pools: 0, bars: [], links: ["/profile"] });
  });

  it("re-renders only the pool bars for a pool write", () => {
    mount();
    write({ curHealth: 80 });
    expect(renders).toEqual({ pools: 1, bars: ["EP"], links: [] });
  });

  it("keeps the player's pools and modifiers on the visible hit until playback catches up", () => {
    const store = createStore();
    const before = maskBattle(
      makeCompleteBattle({
        id: "duel",
        usersState: [
          makeBattleUser("player", {
            curHealth: 76,
            maxHealth: 100,
            curChakra: 52,
            curStamina: 28,
          }),
        ],
        usersEffects: [
          makeEffect(
            "increasemaxpools",
            { power: 20, poolsAffected: ["Health"] },
            { targetId: "player" },
          ),
        ],
      }),
      "player",
    );
    const settled = {
      ...before,
      version: before.version + 1,
      usersState: before.usersState.map((u) => ({
        ...u,
        curHealth: 0,
        curChakra: 22,
        curStamina: 10,
      })),
      usersEffects: [],
    };
    user = { ...user, status: "BATTLE", battleId: before.id };
    store.set(userContext.userBattleAtom, settled);
    store.set(userContext.combatPresentedBattleAtom, before);
    render(
      <Provider store={store}>
        <ProfilePools />
      </Provider>,
    );
    expect(shownPools).toMatchObject({
      curHealth: 76,
      maxHealth: 120,
      curChakra: 52,
      curStamina: 28,
    });
    expect(store.get(userContext.userBattleAtom)).toBe(settled);
    act(() => store.set(userContext.combatPresentedBattleAtom, null));
    expect(shownPools).toMatchObject({
      curHealth: 0,
      maxHealth: 100,
      curChakra: 22,
      curStamina: 10,
    });
    act(() =>
      store.set(userContext.combatPresentedBattleAtom, { ...before, id: "other" }),
    );
    expect(shownPools?.curHealth).toBe(0);
  });

  it("uses live pools after healing only for the matching settled battle and player", () => {
    const store = createStore();
    const held = maskBattle(
      makeCompleteBattle({
        id: "finished",
        usersState: [makeBattleUser("player", { curHealth: 26 })],
      }),
      "player",
    );
    const next = maskBattle(
      makeCompleteBattle({
        id: "next",
        usersState: [makeBattleUser("player", { curHealth: 17 })],
      }),
      "player",
    );
    store.set(userContext.userBattleAtom, held);
    render(
      <Provider store={store}>
        <ProfilePools />
      </Provider>,
    );
    expect(shownPools?.curHealth).toBe(26);

    write({ curHealth: 36 });
    expect(shownPools?.curHealth).toBe(26);
    act(() =>
      store.set(userContext.combatResultHealingAtom, {
        battleId: held.id,
        selectedId: "potion",
        status: "current",
        userId: "another",
      }),
    );
    expect(shownPools?.curHealth).toBe(26);
    act(() =>
      store.set(userContext.combatResultHealingAtom, {
        battleId: held.id,
        selectedId: "potion",
        status: "current",
        userId: "player",
      }),
    );
    expect(shownPools?.curHealth).toBe(36);
    expect(store.get(userContext.userBattleAtom)).toBe(held);

    act(() => store.set(userContext.userBattleAtom, next));
    expect(shownPools?.curHealth).toBe(17);
    act(() => store.set(userContext.userBattleAtom, held));
    write({ status: "BATTLE", battleId: next.id });
    expect(shownPools?.curHealth).toBe(26);
  });

  it("re-renders only the pool bars for a regeneration timestamp write", () => {
    mount();
    write({ regenAt: new Date(regenAt.getTime() + 60_000) });
    expect(renders).toEqual({ pools: 1, bars: ["EP"], links: [] });
  });

  it("re-renders nothing for a position write", () => {
    mount();
    write({ longitude: 2, latitude: 3 });
    expect(renders).toEqual({ pools: 0, bars: [], links: [] });
  });

  it("re-renders the level progress for an experience write", () => {
    mount();
    write({ experience: calcLevelRequirements(9) + 1 });
    expect(renders.bars).toEqual(["XP"]);
    expect(renders.pools).toBe(0);
  });

  it("lists the bracket below the reputation points", () => {
    const view = mount();
    const points = view.container.querySelector('a[href="/points"]');
    expect(points?.nextElementSibling).toBe(view.getByText("Bracket:").parentElement);
  });

  it("updates the bracket when experience crosses a bracket boundary", () => {
    user = { ...user, rank: "CHUNIN", level: 45, experience: XP_BRACKETS[0].max };
    const view = mount();
    expect(view.container.textContent).toContain(`Bracket: 1/${MAX_PVP_BRACKET}`);

    write({ experience: XP_BRACKETS[0].max + 1 });

    expect(view.container.textContent).toContain(`Bracket: 2/${MAX_PVP_BRACKET}`);
  });
});
