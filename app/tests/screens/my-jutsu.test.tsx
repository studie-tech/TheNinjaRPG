import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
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
import * as contentBox from "@/layout/ContentBox";
import * as link from "@/layout/Link";
import { arrangeJutsuLoadout } from "@/libs/jutsuLoadout";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";
import { makeJutsu, makeTag } from "../setup/combat";
import { deferred } from "../setup/deferred";
import { waitOutSecondPress } from "../setup/secondPress";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const WIDE = 660;
const NARROW = 380;
const userKey = getQueryKey(testApi.profile.getUser, undefined, "query");

type Row = {
  id: string;
  jutsuId: string;
  level: number;
  experience: number;
  equipped: boolean;
  finishTraining: Date | null;
  activeReskin: { name: string } | null;
  jutsu: Jutsu;
};

/** An owned jutsu named after its id: "fireball" is Fireball. */
const owned = (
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
let server: {
  rows: Row[];
  jutsuIds: string[];
  favorites: string[];
  evolutions: Jutsu[];
  user: Record<string, unknown>;
};
let answers: Record<string, (input: never) => unknown>;
let calls: { path: string; input: unknown }[];
let restores: (() => void)[];

const callsOf = (path: string) =>
  calls.filter((call) => call.path === path).map((call) => call.input);

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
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
  vi.spyOn(contentBox, "default").mockImplementation(({ title, children }) => (
    <main aria-label={title}>{children}</main>
  ));
  vi.spyOn(link, "default").mockImplementation((({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>) as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    jutsu: testApi.jutsu,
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
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  for (const restore of restores) restore();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const setWidth = (width: number) => {
  restores = [swapProperty(HTMLElement.prototype, "clientWidth", width)];
};

/** Opens the page over the real caches and waits until the jutsu are there. */
const show = async ({ isLoaded = true } = {}) => {
  const queries = new QueryClient({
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
  mockUserContextValue(
    () =>
      ({
        data: queries.getQueryData<{ userData: unknown }>(userKey)?.userData,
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
      <MyJutsuScreen />
    </TrpcTestProviders>,
  );
  if (isLoaded) await waitFor(() => expect(slots()).toHaveLength(equippedCount()));
  return queries;
};

const equippedCount = () =>
  server.rows.filter((row) => row.equipped && !row.jutsu.hidden).length;
const list = () => screen.getByRole("region", { name: "Jutsu list" });
const bar = () => screen.getByRole("region", { name: "Equipped jutsu" });
const slots = () => within(bar()).queryAllByRole("button", { name: /^Place / });
const slotNames = () => slots().map((slot) => slot.title);
const tile = (name: string) =>
  within(list()).getByRole("button", { name: new RegExp(`^${name}, level`) });
/** The list as headings with the jutsu under them. */
const listed = () =>
  // Read without roles, as an open dialog hides the page behind it from them.
  [...document.querySelectorAll('[aria-label="Jutsu list"] section[aria-label]')].map(
    (section) => [
      section.getAttribute("aria-label"),
      ...[...section.querySelectorAll<HTMLElement>("[data-jutsu-tile]")].map(
        (entry) => entry.dataset.jutsuTile,
      ),
    ],
  );
const details = (name: string) => screen.queryByRole("region", { name });
const press = (name: string | RegExp, within_ = document.body) =>
  fireEvent.click(within(within_).getByRole("button", { name }));
const pressEscape = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

const openTile = async (name: string) => {
  await waitFor(() => tile(name));
  tile(name).focus();
  fireEvent.click(tile(name));
  return details(name)!;
};

describe("the list", () => {
  it("shows owned jutsu by section and leaves equipped ones to the bar", async () => {
    await show();
    await waitFor(() =>
      expect(listed()).toEqual([
        ["General", "mend", "gale"],
        ["Cannot use now", "titan"],
      ]),
    );
    expect(slotNames()).toEqual(["Quake", "Fireball"]);
    expect(within(bar()).getByText("2 of 8 equipped")).toBeTruthy();
    // With no filter set the bar and the list share one read.
    expect(callsOf("jutsu.getUserJutsus")).toEqual([{}]);
  });

  it("names the reason on a jutsu that cannot be used now, once worn gear is read", async () => {
    const items = deferred<unknown[]>();
    answers["item.getUserItems"] = () => items.promise;
    await show();
    expect(within(list()).queryAllByRole("region")).toEqual([]);
    expect(within(list()).getByText("Loading jutsu")).toBeTruthy();
    await act(async () => items.resolve([]));
    await waitFor(() => tile("Titan"));
    expect(tile("Titan").getAttribute("aria-label")).toBe(
      "Titan, level 5, cannot be used now: You do not have the required level to use this jutsu.",
    );
    expect(within(tile("Titan")).getByText("Needs level 90")).toBeTruthy();
  });

  it("narrows by category and by what a jutsu does, which a second press clears", async () => {
    await show();
    await waitFor(() => tile("Mend"));
    const groups = screen.getByRole("group", { name: "What it does" });
    press("Guard", groups);
    expect(listed()).toEqual([["General", "mend"]]);
    expect(
      within(groups)
        .getByRole("button", { name: "Guard" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    press("Guard", groups);
    press("Taijutsu", screen.getByRole("group", { name: "Category" }));
    expect(listed()).toEqual([["General", "gale"]]);
    press("Locked");
    expect(listed()).toEqual([["Cannot use now", "titan"]]);
    press("Favorites");
    await waitFor(() => expect(listed()).toEqual([["General", "gale"]]));
  });

  it("finds equipped jutsu by name and shows the whole list again after Escape", async () => {
    await show();
    await waitFor(() => tile("Mend"));
    press("Search");
    const field = screen.getByRole("searchbox", { name: "Search jutsu by name" });
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: "ma" } });
    expect(screen.getByText("No jutsu matches.")).toBeTruthy();
    fireEvent.change(field, { target: { value: "qua" } });
    expect(listed()).toEqual([["Equipped", "quake"]]);
    pressEscape();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Search" }));
    expect(listed()[0]).toEqual(["General", "mend", "gale"]);
    // Names are matched here, without asking the server.
    expect(callsOf("jutsu.getUserJutsus")).toHaveLength(1);
  });

  it("says when nothing is learned, nothing matches or all of it is equipped", async () => {
    server.rows = server.rows.filter((row) => row.equipped);
    await show();
    await waitFor(() => screen.getByText(/^All of these are equipped/));
    press("Bloodline");
    expect(screen.getByText("No jutsu matches.")).toBeTruthy();
    press("Clear", list());
    expect(screen.getByText(/^All of these are equipped/)).toBeTruthy();
    cleanup();
    server.rows = [];
    await show();
    await waitFor(() => screen.getByText(/^You have not learned any jutsu/));
  });

  it("offers to read again after a failed read", async () => {
    let isDown = true;
    const answer = answers["jutsu.getUserJutsus"]!;
    answers["jutsu.getUserJutsus"] = (input) => {
      if (isDown) throw new Error("down");
      return answer(input);
    };
    await show({ isLoaded: false });
    await waitFor(() => screen.getByText("Your jutsu could not be loaded."));
    expect(within(bar()).queryByText(/0 of/)).toBeNull();
    isDown = false;
    press("Try again");
    await waitFor(() => tile("Mend"));
  });

  it("hides hidden jutsu from players but counts the place they take", async () => {
    server.rows[0]!.jutsu.hidden = true;
    server.rows[2]!.jutsu.hidden = true;
    await show();
    await waitFor(() => tile("Gale"));
    expect(within(list()).queryByRole("button", { name: /^Mend/ })).toBeNull();
    expect(slotNames()).toEqual(["Quake"]);
    expect(within(bar()).getByText("2 of 8 equipped")).toBeTruthy();
    // Eight places: one shown, one hidden, six free.
    expect(bar().querySelectorAll("li")).toHaveLength(7);
  });
});

describe("an opened jutsu", () => {
  it("opens from a tile, closes with Escape and gives the focus back", async () => {
    await show();
    const panel = await openTile("Gale");
    expect(within(panel).getByRole("heading", { name: "Gale" })).toBeTruthy();
    expect(within(panel).getByText("Taijutsu")).toBeTruthy();
    expect(within(panel).getByText("Level 5")).toBeTruthy();
    expect(within(panel).getByText(/^250 of [\d,]+ XP$/)).toBeTruthy();
    expect(tile("Gale").getAttribute("aria-pressed")).toBe("true");
    // Beside the list the keyboard stays where it is.
    expect(document.activeElement).toBe(tile("Gale"));
    expect(screen.queryByRole("group", { name: "What it does" })).toBeNull();
    press("Close", panel);
    expect(details("Gale")).toBeNull();
    expect(document.activeElement).toBe(tile("Gale"));
    await openTile("Gale");
    pressEscape();
    expect(details("Gale")).toBeNull();
    expect(document.activeElement).toBe(tile("Gale"));
  });

  it("moves the focus to the name where the details cover the list", async () => {
    setWidth(NARROW);
    await show();
    const panel = await openTile("Gale");
    expect(document.activeElement).toBe(
      within(panel).getByRole("heading", { name: "Gale" }),
    );
    press("Close", panel);
    expect(document.activeElement).toBe(tile("Gale"));
    await openTile("Gale");
    press("Genjutsu");
    expect(details("Gale")).toBeNull();
  });

  it("leaves Escape to a dialog over the details", async () => {
    await show();
    const panel = await openTile("Gale");
    press("Forget Gale", panel);
    await waitFor(() => screen.getByRole("dialog", { name: "Forget Jutsu" }));
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(details("Gale")).toBeTruthy();
    await flushRadixFocus();
    pressEscape();
    expect(details("Gale")).toBeNull();
  });

  it("compares the level now with the next one and explains the rest in words", async () => {
    server.rows[3] = owned("gale", {
      jutsuWeapon: "SWORD",
      chakraCost: 100,
      chakraCostReducePerLvl: 2,
      cooldown: 7,
      actionCostPerc: 60,
      range: 4,
      target: "OPPONENT",
      effects: [
        makeTag("damage", {
          power: 30,
          powerPerLevel: 1,
          calculation: "formula",
          elements: ["Fire"],
        }),
      ],
    });
    await show();
    await waitFor(() => tile("Gale"));
    const panel = await openTile("Gale");
    const rows = within(panel)
      .getAllByRole("row")
      .map((row) => [...row.children].map((entry) => entry.textContent));
    expect(rows).toEqual([
      ["What it does", "Lv 5", "Lv 6"],
      ["Damage", "35", "▲better: 36"],
      ["Chakra cost", "90", "▲better: 88"],
    ]);
    expect(within(panel).getByText("Fire Ninjutsu")).toBeTruthy();
    for (const text of ["60 AP", "7 rounds", "Opponent"])
      expect(within(panel).getByText(text)).toBeTruthy();
    expect(within(panel).queryByText("Sword")).toBeNull();
    press("More about it", panel);
    expect(within(panel).getByText("Sword")).toBeTruthy();
    expect(within(panel).getByText("Single target")).toBeTruthy();
    expect(within(panel).getByText("−2")).toBeTruthy();
    expect(within(panel).getByText(/\+1 per level/)).toBeTruthy();
    expect(
      within(panel)
        .getByRole("link", { name: "Statistics of this jutsu" })
        .getAttribute("href"),
    ).toBe("/manual/jutsu/statistics/gale");
    expect(within(panel).queryByText("Hidden")).toBeNull();
  });

  it("stars a jutsu for the tile as well, and offers it only for ranked ones", async () => {
    answers["pvpRank.updateRankedLoadout"] = ({
      favoriteJutsuIds,
    }: {
      favoriteJutsuIds: string[];
    }) => {
      server.favorites = favoriteJutsuIds;
      return { success: true, message: "Saved" };
    };
    server.rows[4]!.jutsu.battleUsageType = "PVE";
    await show();
    const star = () =>
      within(details("Mend")!).getByRole("button", { name: "Favorite" });
    await openTile("Mend");
    expect(star().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(star());
    await waitFor(() => expect(star().getAttribute("aria-pressed")).toBe("true"));
    expect(callsOf("pvpRank.updateRankedLoadout")).toEqual([
      { favoriteJutsuIds: ["gale", "mend"] },
    ]);
    expect(tile("Mend").getAttribute("aria-label")).toContain("favorite");
    const panel = await openTile("Titan");
    expect(within(panel).queryByRole("button", { name: "Favorite" })).toBeNull();
  });
});

describe("the loadout", () => {
  it("equips at the end and unequips, each as one change of what the player saw", async () => {
    await show();
    const panel = await openTile("Gale");
    press("Equip", panel);
    await waitFor(() => expect(slotNames()).toEqual(["Quake", "Fireball", "Gale"]));
    await waitFor(() =>
      expect(
        within(panel).getByRole<HTMLButtonElement>("button", { name: "Unequip" })
          .disabled,
      ).toBe(false),
    );
    expect(within(list()).queryByRole("button", { name: /^Gale/ })).toBeNull();
    press("Unequip", panel);
    await waitFor(() => tile("Gale"));
    expect(callsOf("jutsu.arrangeLoadout")).toEqual([
      {
        loadoutId: "main",
        change: { type: "place", jutsuId: "gale" },
        expectedJutsuIds: ["quake", "fireball"],
        expectedEquippedIds: ["fireball", "quake"],
      },
      {
        loadoutId: "main",
        change: { type: "remove", jutsuId: "gale" },
        expectedJutsuIds: ["quake", "fireball", "gale"],
        expectedEquippedIds: ["fireball", "quake", "gale"],
      },
    ]);
  });

  it("returns the focus to the bar when the opened jutsu went there", async () => {
    await show();
    const panel = await openTile("Gale");
    press("Equip", panel);
    await waitFor(() => expect(slots()).toHaveLength(3));
    press("Close", panel);
    expect(document.activeElement).toBe(slots()[2]!);
  });

  it("explains a refusal beside the button until another jutsu is opened", async () => {
    answers["jutsu.arrangeLoadout"] = () => ({
      success: false,
      message: "You cannot equip more than 1 stun jutsu",
    });
    await show();
    const panel = await openTile("Gale");
    press("Equip", panel);
    await waitFor(() =>
      expect(within(panel).getByRole("alert").textContent).toBe(
        "You cannot equip more than 1 stun jutsu",
      ),
    );
    expect(slotNames()).toEqual(["Quake", "Fireball"]);
    await openTile("Mend");
    expect(within(await openTile("Gale")).queryByRole("alert")).toBeNull();
  });

  it("asks to unequip another jutsu first while every place is taken", async () => {
    server.rows = [
      ...Array.from({ length: 8 }, (_, index) =>
        owned(`worn${index}`, { equipped: true }),
      ),
      owned("gale"),
    ];
    server.jutsuIds = server.rows.slice(0, 8).map((row) => row.jutsuId);
    await show();
    const button = within(await openTile("Gale")).getByRole<HTMLButtonElement>(
      "button",
      {
        name: "Unequip other first",
      },
    );
    expect(button.disabled).toBe(true);
    fireEvent.click(slots()[0]!);
    expect(
      within(details("Worn0")!).getByRole<HTMLButtonElement>("button", {
        name: "Unequip",
      }).disabled,
    ).toBe(false);
  });

  it("uses the first loadout before the profile knows of it", async () => {
    server.user.jutsuLoadout = null;
    await show();
    press("Equip", await openTile("Gale"));
    await waitFor(() => expect(callsOf("jutsu.arrangeLoadout")).toHaveLength(1));
    expect(callsOf("jutsu.arrangeLoadout")[0]).toMatchObject({ loadoutId: "main" });
  });

  it("shows battle keys on the slots and opens a jutsu from there", async () => {
    await show();
    await waitFor(() =>
      expect(slots()[0]?.getAttribute("aria-label")).toBe(
        "Place 1: Quake, level 12, key Q",
      ),
    );
    fireEvent.click(slots()[0]!);
    expect(
      within(details("Quake")!).getByRole("button", { name: "Set key" }),
    ).toBeTruthy();
    pressEscape();
    expect(document.activeElement).toBe(slots()[0]!);
    expect(
      within(await openTile("Gale")).queryByRole("button", { name: "Set key" }),
    ).toBeNull();
  });

  it("unequips everything after asking", async () => {
    answers["jutsu.unequipAll"] = () => ({
      success: true,
      message: "Done",
      userPatch: { loadout: { jutsuIds: [] }, jutsus: [] },
    });
    await show();
    press("Jutsu options");
    press("Unequip all jutsu");
    const dialog = await screen.findByRole("dialog", { name: "Unequip all jutsu" });
    expect(within(dialog).getByText(/^Remove all 2 equipped jutsu/)).toBeTruthy();
    server.jutsuIds = [];
    server.rows = server.rows.map((row) => ({ ...row, equipped: false }));
    press("Unequip all", dialog);
    await waitFor(() => expect(slots()).toHaveLength(0));
    expect(within(bar()).getByText("0 of 8 equipped")).toBeTruthy();
    expect(callsOf("jutsu.getUserJutsus")).toHaveLength(1);
  });
});

describe("the filters", () => {
  it("marks the button, asks the server and clears everything with one press", async () => {
    await show();
    await waitFor(() => tile("Mend"));
    press("Filter");
    const dialog = await screen.findByRole("dialog", { name: "Filter" });
    press("Damage", dialog);
    expect(listed()).toEqual([
      ["General", "gale"],
      ["Cannot use now", "titan"],
    ]);
    expect(within(dialog).getByText("Show 2 jutsu")).toBeTruthy();
    for (const label of [
      "Classification",
      "Rarity",
      "Stat",
      "Battle Type",
      "Exclusions",
    ])
      expect(within(dialog).getByText(label)).toBeTruthy();
    fireEvent.input(within(dialog).getByLabelText("Action Cost (%)"), {
      target: { value: "60" },
    });
    await waitFor(
      () =>
        expect(callsOf("jutsu.getUserJutsus")).toEqual([{}, { actionCostPerc: 60 }]),
      { timeout: 3000 },
    );
    // Only editors filter by visibility, and the window has a Clear of its own.
    expect(within(dialog).queryByText("Visibility")).toBeNull();
    expect(within(dialog).queryByText("Reset filters")).toBeNull();
    press("Close", dialog);
    await waitFor(() => screen.getByRole("button", { name: "Filter, 2 on" }));
    await flushRadixFocus();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Filter, 2 on" }),
    );
    press("Filter, 2 on");
    press("Clear", await screen.findByRole("dialog", { name: "Filter" }));
    expect(listed()[0]).toEqual(["General", "mend", "gale"]);
  });
});

describe("the actions", () => {
  it("forgets a jutsu, closes its details and patches the list without a read", async () => {
    answers["jutsu.forget"] = () => ({ success: true, message: "Forgotten" });
    await show();
    press("Forget Gale", await openTile("Gale"));
    const dialog = await screen.findByRole("dialog", { name: "Forget Jutsu" });
    expect(within(dialog).getByText(/lose its 5 levels of training/)).toBeTruthy();
    press("Forget jutsu", dialog);
    await waitFor(() => expect(details("Gale")).toBeNull());
    expect(listed()[0]).toEqual(["General", "mend"]);
    expect(callsOf("jutsu.forget")).toEqual([{ id: "row-gale" }]);
    expect(callsOf("jutsu.getUserJutsus")).toHaveLength(1);
  });

  it("moves levels to another jutsu of the same type and rank and reports it", async () => {
    server.rows = [
      owned("gale", { level: 12 }),
      owned("mend", { level: 3 }),
      owned("rare", { jutsuRank: "A" }),
    ];
    server.jutsuIds = [];
    answers["jutsu.transferLevel"] = () => ({
      success: true,
      message: "Levels moved",
      transfer: {
        fromUserJutsuId: "row-gale",
        fromLevel: 12,
        toUserJutsuId: "row-mend",
        toLevel: 3,
        levels: 1,
      },
    });
    await show();
    const panel = await openTile("Gale");
    press("Transfer Level", panel);
    const dialog = await screen.findByRole("dialog", { name: "Transfer Level" });
    expect(within(dialog).queryByAltText("Rare")).toBeNull();
    expect(
      within(dialog).queryByRole("button", { name: "Confirm Transfer" }),
    ).toBeNull();
    fireEvent.click(within(dialog).getByAltText("Mend"));
    expect(within(dialog).getByText(/new level: 11/)).toBeTruthy();
    press("Confirm Transfer", dialog);
    await waitFor(() => screen.getByText("Levels moved"));
    expect(callsOf("jutsu.transferLevel")).toEqual([
      { fromJutsuId: "gale", toJutsuId: "mend", transferLevels: 1 },
    ]);
    await waitFor(() =>
      expect(within(details("Gale")!).getByText("Level 11")).toBeTruthy(),
    );
    expect(tile("Mend").getAttribute("aria-label")).toStartWith("Mend, level 4");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("forgets a chosen receiver when another jutsu is opened", async () => {
    server.rows = ["gale", "mend", "storm"].map((id) => owned(id, { level: 12 }));
    server.jutsuIds = [];
    await show();
    press("Transfer Level", await openTile("Gale"));
    fireEvent.click(
      within(
        await screen.findByRole("dialog", { name: "Transfer Level" }),
      ).getByAltText("Mend"),
    );
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    press("Transfer Level", await openTile("Storm"));
    const dialog = await screen.findByRole("dialog", { name: "Transfer Level" });
    expect(
      within(dialog).getByText(/^Select a jutsu to transfer the level to/),
    ).toBeTruthy();
  });

  it("evolves a jutsu whose details then close, and says so above the list", async () => {
    server.rows = [owned("gale", { level: 25 })];
    server.jutsuIds = [];
    server.evolutions = [owned("typhoon", { parentJutsuId: "gale" }).jutsu];
    answers["jutsu.evolveJutsu"] = () => {
      server.rows = [owned("typhoon", { level: 1, parentJutsuId: "gale" })];
      return { success: true, message: "Evolved into Typhoon!" };
    };
    await show();
    const panel = await openTile("Gale");
    await waitFor(() =>
      within(panel).getByRole("button", { name: "Evolve to Typhoon" }),
    );
    press("Evolve to Typhoon", panel);
    const dialog = await screen.findByRole("dialog", { name: "Evolve to Typhoon" });
    press("Proceed", dialog);
    await waitFor(() => expect(details("Gale")).toBeNull());
    await waitFor(() => screen.getByText("Evolved into Typhoon!"));
    await waitFor(() => tile("Typhoon"));
    expect(callsOf("jutsu.evolveJutsu")).toEqual([
      { userJutsuId: "row-gale", evolutionJutsuId: "typhoon" },
    ]);
  });

  it("creates a reskin in two steps, with the price of a first one", async () => {
    answers["jutsu.createReskin"] = () => ({ success: true, message: "Created" });
    await show();
    press("Reskin", await openTile("Gale"));
    const form = await screen.findByRole("dialog", { name: "Create Jutsu Reskin" });
    expect(
      within(form).getByText("Creating a reskin costs 60 reputation points!"),
    ).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("Jutsu Name"), {
      target: { value: "Blazing Verdict" },
    });
    const next = within(form).getByRole("button", { name: "Create Reskin" });
    await act(async () => {
      fireEvent.click(next);
    });
    const question = await screen.findByRole("dialog", {
      name: "Confirm Jutsu Reskin",
    });
    waitOutSecondPress();
    press("Confirm", question);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(callsOf("jutsu.createReskin")).toMatchObject([
      { jutsuId: "gale", name: "Blazing Verdict" },
    ]);
  });
});
