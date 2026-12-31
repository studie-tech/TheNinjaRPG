import { expect, vi } from "bun:test";
import { notifyManager, QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as client from "@/app/_trpc/client";
import type { UserUpdate, UserUpdateOptions } from "@/deltas/profile";
import type { Jutsu } from "@/drizzle/schema";
import { SECOND_PRESS_MS } from "@/hooks/useSecondPressGuard";
import * as contentBox from "@/layout/ContentBox";
import * as link from "@/layout/Link";
import { arrangeJutsuLoadout } from "@/libs/jutsuLoadout";
import * as UserContext from "@/utils/UserContext";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "./browserGlobals";
import { makeJutsu, makeTag } from "./combat";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "./trpc";
import { mockUserContextValue } from "./userContext";

const WIDE = 660;
export const NARROW = 380;
const userKey = getQueryKey(testApi.profile.getUser, undefined, "query");

type Row = {
  id: string;
  jutsuId: string;
  level: number;
  experience: number;
  equipped: boolean;
  ancestorIds: string[];
  trainingStartedAt: Date | null;
  finishTraining: Date | null;
  activeReskin: { name: string } | null;
  jutsu: Jutsu;
};

type WaitingLevel = {
  id: string;
  jutsuId: string;
  name: string;
  image: string | null;
  reservedRyo: number;
  level: number;
  durationSeconds: number;
  startsAt: Date;
  finishesAt: Date;
};

/** An owned jutsu named after its id: "fireball" is Fireball. */
export const owned = (
  jutsuId: string,
  {
    level = 5,
    equipped = false,
    ...jutsu
  }: Partial<Jutsu> & { level?: number; equipped?: boolean } = {},
): Row => ({
  id: `row-${jutsuId}`,
  jutsuId,
  level,
  experience: 250,
  equipped,
  ancestorIds: [],
  trainingStartedAt: null,
  finishTraining: null,
  activeReskin: null,
  jutsu: makeJutsu({
    id: jutsuId,
    name: jutsuId.charAt(0).toUpperCase() + jutsuId.slice(1),
    requiredRank: "STUDENT",
    jutsuRank: "D",
    image: `https://utfs.io/f/${jutsuId}.webp`,
    jutsuType: "NORMAL",
    battleUsageType: "BOTH",
    statClassification: "Ninjutsu",
    effects: [makeTag("damage", { power: 30, powerPerLevel: 1 })],
    ...jutsu,
  }),
});

/** The server's state; a test changes it before the page reads it. */
export let server: {
  rows: Row[];
  jutsuIds: string[];
  favorites: string[];
  evolutions: Jutsu[];
  limits: {
    category: string;
    unrankedMaxEquipped: number | null;
    rankedMaxEquipped: number | null;
  }[];
  user: Record<string, unknown>;
  /** The levels waiting for training, and how many places there are with the running one. */
  waiting: WaitingLevel[];
  capacity: number;
  /** The pages of all jutsu there are. */
  catalogue: Jutsu[][];
  /** Whether the Training Grounds can be entered now. */
  grounds: { access: boolean; deniedMessage?: string };
};
/** What the server says to each request; a test replaces single ones. */
export let answers: Record<string, (input: never) => unknown>;
let calls: { path: string; input: unknown }[];
let restores: (() => void)[];

export const callsOf = (path: string) =>
  calls.filter((call) => call.path === path).map((call) => call.input);

/** Prepares the page over a fresh server; pair it with `closeMyJutsu` after each test. */
export const openMyJutsu = () => {
  installBrowserGlobals({
    resizeObserver: true,
    scrollIntoView: true,
    animationFrame: true,
  });
  restores = [takeTime()];
  // Answers come whenever they do, also while a test waits for something else.
  notifyManager.setNotifyFunction((notify) => act(() => notify()));
  restores.push(() => notifyManager.setNotifyFunction((notify) => notify()));
  setWidth(WIDE);
  calls = [];
  server = {
    rows: [
      owned("fireball", { equipped: true }),
      owned("quake", { equipped: true, level: 12 }),
      owned("mend", {
        target: "SELF",
        statClassification: "Genjutsu",
        effects: [makeTag("heal", { power: 10 })],
      }),
      owned("gale", { statClassification: "Taijutsu" }),
      owned("titan", { requiredLevel: 90 }),
    ],
    jutsuIds: ["quake", "fireball"],
    favorites: ["gale"],
    evolutions: [],
    limits: [{ category: "heal", unrankedMaxEquipped: 1, rankedMaxEquipped: 1 }],
    user: {
      userId: "player",
      role: "USER",
      rank: "GENIN",
      level: 20,
      federalStatus: "NONE",
      staffAccount: false,
      isOutlaw: false,
      extraJutsuSlots: 0,
      extraReskinSlots: 0,
      reputationPoints: 100,
      money: 500,
      villageId: "leaf",
      bloodlineId: null,
      bloodline: null,
      primaryElement: "Fire",
      items: [],
      userSkills: [],
      jutsuLoadout: "main",
    },
    waiting: [],
    capacity: 3,
    catalogue: [[]],
    grounds: { access: true },
  };
  answers = {
    "jutsu.getUserJutsus": ({ effect }: { effect?: string[] }) =>
      server.rows.filter(
        (row) => !effect || row.jutsu.effects.some(({ type }) => effect.includes(type)),
      ),
    "jutsu.getLoadouts": () => [
      { id: "main", name: "Main", jutsuIds: server.jutsuIds, hotkeys: { quake: "q" } },
    ],
    "jutsu.getUserReskins": () => [],
    "jutsu.getRecentTransfers": () => [],
    "jutsu.getEvolutions": () => server.evolutions,
    "item.getUserItems": () => [],
    "item.getItemLoadouts": () => [],
    "pvpRank.getRankedLoadout": () => ({
      loadout: { favoriteJutsuIds: server.favorites },
    }),
    "misc.getJutsuEquipLimits": () => server.limits,
    "jutsu.getTrainingQueue": () => ({
      capacity: server.capacity,
      waiting: server.waiting,
    }),
    "jutsu.getAll": ({ cursor }: { cursor?: number | null }) => {
      const page = cursor ?? 0;
      return {
        data: server.catalogue[page] ?? [],
        nextCursor: page + 1 < server.catalogue.length ? page + 1 : undefined,
      };
    },
    "jutsu.get": ({ id }: { id: string }) =>
      server.catalogue.flat().find((jutsu) => jutsu.id === id) ?? null,
    "sensei.getStudents": () => [],
    "bloodline.getAllNames": () => [],
    "village.getAllNames": () => [],
    "jutsu.arrangeLoadout": (input: client.RouterInputs["jutsu"]["arrangeLoadout"]) => {
      const { jutsuIds, equippedJutsuIds } = arrangeJutsuLoadout(
        {
          jutsuIds: input.expectedJutsuIds,
          equippedJutsuIds: input.expectedEquippedIds,
        },
        input.change,
      )!;
      server.jutsuIds = jutsuIds;
      server.rows = server.rows.map((row) => ({
        ...row,
        equipped: equippedJutsuIds.includes(row.jutsuId),
      }));
      return {
        success: true,
        message: "Loadout updated",
        data: { loadoutId: "main", jutsuIds, equippedJutsuIds },
        userPatch: {
          loadout: { jutsuIds },
          jutsus: equippedJutsuIds.map((jutsuId) => ({ jutsuId })),
        },
      };
    },
  };
  vi.spyOn(contentBox, "default").mockImplementation(
    ({ title, headerStartContent, children }) => (
      <main aria-label={title}>
        <header>{headerStartContent}</header>
        {children}
      </main>
    ),
  );
  vi.spyOn(link, "default").mockImplementation((({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>) as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    jutsu: testApi.jutsu,
    sensei: testApi.sensei,
    item: testApi.item,
    pvpRank: testApi.pvpRank,
    blackmarket: testApi.blackmarket,
    bloodline: testApi.bloodline,
    village: testApi.village,
    skillTree: testApi.skillTree,
    misc: testApi.misc,
    data: testApi.data,
    profile: testApi.profile,
    useUtils: testApi.useUtils,
  });
};

/**
 * Lets the player press everything a moment after it came up, as one who reads it first. A
 * press in the same moment carries its own time; see stampedAt.
 */
const takeTime = () => {
  const { prototype } = window.Event;
  const stamp = Object.getOwnPropertyDescriptor(prototype, "timeStamp")!;
  Object.defineProperty(prototype, "timeStamp", {
    ...stamp,
    get(this: Event) {
      return stamp.get!.call(this) + SECOND_PRESS_MS + 1;
    },
  });
  return () => void Object.defineProperty(prototype, "timeStamp", stamp);
};

export const closeMyJutsu = async () => {
  cleanup();
  await flushRadixFocus();
  for (const restore of restores.reverse()) restore();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
};

export const setWidth = (width: number) => {
  restores.push(swapProperty(HTMLElement.prototype, "clientWidth", width));
};

/**
 * Opens the page over the real caches and waits until the jutsu are there. `page` stands in
 * for another page with the same window; `client` holds the caches of an earlier visit.
 */
export const show = async ({
  isLoaded = true,
  page,
  client: visited,
}: {
  isLoaded?: boolean;
  page?: () => Promise<React.ReactElement>;
  client?: QueryClient;
} = {}) => {
  const queries =
    visited ??
    new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
  restores.push(() => queries.clear());
  queries.setQueryData(userKey, {
    userData: {
      ...server.user,
      loadout: { jutsuIds: server.jutsuIds },
      jutsus: server.rows
        .filter((row) => row.equipped)
        .map(({ jutsuId }) => ({ jutsuId })),
    },
  });
  const readUser = () => queries.getQueryData<{ userData: unknown }>(userKey)?.userData;
  vi.spyOn(UserContext, "useRequireInVillage").mockImplementation(
    () => ({ userData: readUser(), timeDiff: 0, ...server.grounds }) as never,
  );
  mockUserContextValue(
    () =>
      ({
        data: readUser(),
        timeDiff: 0,
        prepareUserUpdate: () => prepareUserUpdate(queries, userKey),
        updateUser: (update: UserUpdate | undefined, options?: UserUpdateOptions) =>
          updateUserCache(queries, userKey, update, options),
      }) as never,
  );
  const transport = fakeTrpcClient((path, input) => {
    calls.push({ path, input });
    const answer = answers[path];
    if (!answer) throw new Error(`Unexpected request: ${path}`);
    return answer((input ?? {}) as never);
  });
  const { MyJutsuScreen } = await import("@/screens/jutsus/MyJutsuScreen");
  render(
    <TrpcTestProviders client={transport} queryClient={queries}>
      {page ? await page() : <MyJutsuScreen />}
    </TrpcTestProviders>,
  );
  // Another page may show the window without its loadout.
  if (isLoaded && !page)
    await waitFor(() => expect(slots()).toHaveLength(equippedCount()));
  return queries;
};

const equippedCount = () =>
  server.rows.filter((row) => row.equipped && !row.jutsu.hidden).length;
// The details are a dialog, which hides the page behind it from roles.
export const list = () =>
  screen.getByRole("region", { name: "Jutsu list", hidden: true });
/** The loadout, also while the sheet it stands in on phones is closed. */
export const bar = () => {
  const found = document.querySelector<HTMLElement>('[aria-label="Equipped jutsu"]');
  if (!found) throw new Error("There is no loadout here");
  return found;
};
export const slots = () =>
  [...bar().querySelectorAll<HTMLElement>("[data-jutsu-slot]")].filter((slot) =>
    slot.getAttribute("aria-label")?.startsWith("Place "),
  );
export const slotNames = () =>
  slots().map((slot) =>
    (slot.getAttribute("aria-label") ?? "")
      .replace(/^(Place \d+: |Replace |Change places with )/, "")
      .replace(/,.*$/, ""),
  );
export const tile = (name: string) =>
  within(list()).getByRole("button", {
    name: new RegExp(`^${name}(,|$)`),
    hidden: true,
  });
/** The list as headings with the jutsu under them. */
export const listed = () =>
  // Read without roles, as an open dialog hides the page behind it from them.
  [
    ...document.querySelectorAll(
      '[aria-label="Jutsu list"] section:has(> h2):not([aria-label="Training queue"])',
    ),
  ].map((section) => [
    section.getAttribute("aria-label"),
    ...[...section.querySelectorAll<HTMLElement>("[data-jutsu-tile]")].map(
      (entry) => entry.dataset.jutsuTile,
    ),
  ]);
/** The dialog with a jutsu's details, also while another dialog lies over it. */
export const details = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("[data-jutsu-details]")].find(
    (dialog) => dialog.querySelector("h2")?.textContent === name,
  ) ?? null;
/** A dialog on the page or over the details of a jutsu, which are one themselves. */
export const otherDialog = () =>
  document.querySelector<HTMLElement>("[role=dialog]:not([data-jutsu-details])");
export const press = (name: string | RegExp, within_ = document.body) =>
  fireEvent.click(within(within_).getByRole("button", { name }));
export const pressEscape = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

/** Opens a jutsu of the list, as a player does: from the page, without other details. */
export const openTile = async (name: string) => {
  const open = document.querySelector<HTMLElement>("[data-jutsu-details]");
  if (open) press("Close", open);
  await waitFor(() => tile(name));
  tile(name).focus();
  fireEvent.click(tile(name));
  return details(name)!;
};
