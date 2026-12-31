import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { onlineManager } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { JUTSU_TRANSFER_FREE } from "@/drizzle/constants";
import * as uploadButton from "@/layout/LazyUploadButton";
import { flushRadixFocus } from "../setup/browserGlobals";
import { makeTag } from "../setup/combat";
import { deferred } from "../setup/deferred";
import {
  answers,
  bar,
  callsOf,
  closeMyJutsu,
  details,
  list,
  listed,
  NARROW,
  openMyJutsu,
  openTile,
  otherDialog,
  owned,
  press,
  pressEscape,
  server,
  setWidth,
  show,
  slotNames,
  slots,
  tile,
} from "../setup/myJutsu";

beforeEach(openMyJutsu);
afterEach(closeMyJutsu);

describe("the list", () => {
  it("shows owned jutsu by section and leaves equipped ones to the bar", async () => {
    server.rows.push(
      owned("blood", { jutsuType: "BLOODLINE", battleUsageType: "PVP" }),
      owned("raid", { battleUsageType: "PVE" }),
    );
    await show();
    await waitFor(() =>
      expect(listed()).toEqual([
        ["Bloodline", "blood"],
        ["General", "mend", "gale", "raid"],
        ["Cannot use now"],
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
    await waitFor(() => tile("Gale"));
    unfold();
    expect(tile("Titan").getAttribute("aria-label")).toBe(
      "Titan, level 5, cannot be used now: You do not have the required level to use this jutsu.",
    );
    expect(tile("Titan").textContent).toBe("5Titan");
    expect(tile("Gale").textContent).toBe("5Gale");
  });

  it("folds away what cannot be used now, unless a search finds nothing else", async () => {
    await show();
    await waitFor(() => tile("Gale"));
    const fold = () => screen.queryByRole("button", { name: "Cannot use now (1)" });
    expect(fold()?.getAttribute("aria-expanded")).toBe("false");
    unfold();
    expect(fold()?.getAttribute("aria-expanded")).toBe("true");
    expect(listed().at(-1)).toEqual(["Cannot use now", "titan"]);
    // It stays as the player left it.
    press("Taijutsu");
    press("All");
    expect(listed().at(-1)).toEqual(["Cannot use now", "titan"]);
    unfold();
    expect(listed().at(-1)).toEqual(["Cannot use now"]);
    press("Search");
    const search = (value: string) =>
      fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
    search("tit");
    expect(listed()).toEqual([["Cannot use now", "titan"]]);
    expect(fold()).toBeNull();
    search("t");
    expect(listed().at(-1)).toEqual(["Cannot use now", "titan"]);
    search("");
    expect(listed().at(-1)).toEqual(["Cannot use now"]);
  });

  it("marks the highest level, and only in words what is equipped or reskinned", async () => {
    server.rows[3]!.level = 25;
    server.rows[3]!.activeReskin = { name: "Storm" };
    await show();
    await waitFor(() => tile("Gale"));
    expect(tile("Gale").textContent).toBe("MaxGale");
    await waitFor(() =>
      expect(tile("Gale").getAttribute("aria-label")).toBe(
        "Gale, level 25, favorite, reskinned",
      ),
    );
  });

  it("leaves the release or style at the start of a name out on phones", async () => {
    const names = {
      gale: "Fire Release: Inferno",
      mend: "Eight Fist Style: Dance of Interception",
      storm: "Water Release Crushing Tides",
      wave: "Summoning: Titanoboa",
      ember: "Fire Release:",
    };
    server.rows = Object.entries(names).map(([id, name]) => owned(id, { name }));
    server.jutsuIds = [];
    await show();
    await waitFor(() => tile("Fire Release: Inferno"));
    const parts = Object.keys(names).map((id) => {
      const entry = document.querySelector<HTMLElement>(`[data-jutsu-tile="${id}"]`)!;
      const text = entry.lastElementChild!;
      expect(text.textContent).toBe(names[id as keyof typeof names]);
      expect(entry.ariaLabel).toStartWith(
        `${names[id as keyof typeof names]}, level 5`,
      );
      const isSmall = text.className.includes("@max-[600px]:text-scaled-11/16");
      return [text.querySelector(".\\@max-\\[600px\\]\\:hidden")?.textContent, isSmall];
    });
    expect(parts).toEqual([
      ["Fire Release: ", false],
      // Its size goes by the words that are left.
      ["Eight Fist Style: ", true],
      [undefined, false],
      [undefined, false],
      [undefined, false],
    ]);
  });

  it("narrows by category", async () => {
    await show();
    await waitFor(() => tile("Mend"));
    const categories = screen.getByRole("group", { name: "Category" });
    expect(
      within(categories)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual([
      "All",
      "Favorites",
      "Bloodline",
      "Ninjutsu",
      "Genjutsu",
      "Taijutsu",
      "Bukijutsu",
    ]);
    press("Taijutsu", categories);
    expect(listed()).toEqual([["General", "gale"]]);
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
    expect(
      bar().querySelectorAll("li:has([data-jutsu-slot], [data-jutsu-free])"),
    ).toHaveLength(7);
  });
});

/** Unfolds the jutsu that cannot be used now, or folds them again. */
const unfold = () => press(/^Cannot use now \(/);

describe("an opened jutsu", () => {
  it.each([660, NARROW])(
    "opens from a tile, takes the focus and gives it back (%ipx)",
    async (width) => {
      setWidth(width);
      await show();
      const panel = await openTile("Gale");
      const heading = within(panel).getByRole("heading", { name: "Gale" });
      expect(within(panel).getByText("Taijutsu")).toBeTruthy();
      expect(within(panel).getByText("Level 5")).toBeTruthy();
      expect(tile("Gale").getAttribute("aria-pressed")).toBe("true");
      await waitFor(() => expect(document.activeElement).toBe(heading));
      press("Close", panel);
      expect(details("Gale")).toBeNull();
      expect(document.activeElement).toBe(tile("Gale"));
      await openTile("Gale");
      pressEscape();
      expect(details("Gale")).toBeNull();
      expect(document.activeElement).toBe(tile("Gale"));
    },
  );

  it("leaves Escape to a dialog over the details", async () => {
    await show();
    const panel = await openTile("Gale");
    press("Forget Gale", panel);
    await waitFor(() => screen.getByRole("dialog", { name: "Forget Jutsu" }));
    pressEscape();
    await waitFor(() => expect(otherDialog()).toBeNull());
    expect(details("Gale")).toBeTruthy();
    await flushRadixFocus();
    pressEscape();
    expect(details("Gale")).toBeNull();
  });

  it("compares the level now with the one to train to and explains the rest in words", async () => {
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
          rounds: 0,
          calculation: "formula",
          elements: ["Fire"],
        }),
      ],
    });
    await show();
    await waitFor(() => tile("Mend"));
    // The sword is missing.
    unfold();
    const panel = await openTile("Gale");
    const effects = () =>
      within(within(panel).getByRole("region", { name: "What it does" }))
        .getAllByRole("listitem")
        .map((row) => row.textContent);
    expect(effects()).toEqual([expect.stringMatching(/^Damage: .* 35 power/)]);
    expect(effects()[0]).not.toContain("36");
    const cost = () => within(panel).getByText("Chakra").closest("div")?.textContent;
    expect(cost()).toBe("Chakra90");
    press("Train", panel);
    expect(effects()[0]).toContain("36");
    expect(cost()).toContain("88");
    for (const text of ["60 AP", "7 rounds"])
      expect(within(panel).getByText(text)).toBeTruthy();
    expect(within(panel).queryByText("Sword")).toBeNull();
    press("More about it", panel);
    expect(within(panel).getByText("Sword")).toBeTruthy();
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
    press("Close", details("Mend")!);
    unfold();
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

  it("asks to unequip another jutsu first while more are equipped than there are places", async () => {
    server.rows = [
      ...Array.from({ length: 9 }, (_, index) =>
        owned(`worn${index}`, { equipped: true }),
      ),
      owned("gale"),
    ];
    server.jutsuIds = server.rows.slice(0, 9).map((row) => row.jutsuId);
    await show();
    const button = within(await openTile("Gale")).getByRole<HTMLButtonElement>(
      "button",
      { name: "Cannot equip: Unequip other first" },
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
    expect(within(details("Quake")!).getByRole("button", { name: "Key" })).toBeTruthy();
    pressEscape();
    expect(document.activeElement).toBe(slots()[0]!);
    expect(
      within(await openTile("Gale")).queryByRole("button", { name: "Key" }),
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
    pressTwice("Unequip all", dialog);
    await waitFor(() => expect(slots()).toHaveLength(0));
    expect(within(bar()).getByText("0 of 8 equipped")).toBeTruthy();
    expect(callsOf("jutsu.unequipAll")).toHaveLength(1);
    expect(callsOf("jutsu.getUserJutsus")).toHaveLength(1);
  });
});

describe("the summary under the mouse", () => {
  const point = (target: HTMLElement, pointerType = "mouse") =>
    fireEvent.pointerOver(target, { pointerType });

  it("describes the jutsu once the mouse rests, and goes with it", async () => {
    const { jutsu } = server.rows.find((row) => row.jutsuId === "gale")!;
    jutsu.description = "<p>A cutting wind.</p>";
    await show();
    await waitFor(() => tile("Gale"));
    point(tile("Gale"));
    // It waits until the mouse rests.
    expect(screen.queryByRole("tooltip")).toBeNull();
    const summary = await screen.findByRole("tooltip");
    expect(summary.textContent).toBe("GaleA cutting wind.");
    // It is out of the way at once and comes back where the mouse rests again.
    point(tile("Mend"));
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect((await screen.findByRole("tooltip")).textContent).toContain("Mend");
    fireEvent.pointerDown(tile("Mend"));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("leaves the opened jutsu to its details, and touch to them as well", async () => {
    await show();
    await waitFor(() => tile("Gale"));
    await openTile("Gale");
    vi.useFakeTimers();
    try {
      for (const [name, pointer] of [
        ["Gale", "mouse"],
        ["Mend", "touch"],
      ] as const) {
        point(tile(name), pointer);
        act(() => void vi.advanceTimersByTime(1000));
        expect(!!screen.queryByRole("tooltip")).toBe(false);
      }
      point(tile("Mend"));
      act(() => void vi.advanceTimersByTime(1000));
      expect(!!screen.queryByRole("tooltip")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the right-click menu", () => {
  const openMenu = (control: HTMLElement) => {
    fireEvent.contextMenu(control);
    return screen.getAllByRole("menuitem").map((entry) => entry.textContent);
  };
  const choose = async (name: RegExp) => {
    fireEvent.click(screen.getByRole("menuitem", { name }));
    await flushRadixFocus();
  };

  it("offers a listed jutsu what its details do, and equips it", async () => {
    await show();
    await waitFor(() => tile("Gale"));
    const entries = openMenu(tile("Gale"));
    expect(entries).toContain("EquipIn slot 3 of 8");
    expect(entries).not.toContain("Change place…");
    await choose(/^Equip/);
    await waitFor(() => expect(slotNames()).toContain("Gale"));
    expect(details("Gale")).toBeNull();
  });

  it("says why a jutsu cannot be equipped", async () => {
    // What the server counts toward the requirements is known.
    server.user.effectiveMasteries = {};
    await show();
    await waitFor(() => tile("Gale"));
    unfold();
    expect(openMenu(tile("Titan"))).toContain("Cannot equipNeeds level 90");
    expect(
      screen
        .getByRole("menuitem", { name: /^Cannot equip/ })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("goes on in the details where more is asked", async () => {
    await show();
    await waitFor(() => tile("Gale"));
    openMenu(slots()[0]!);
    await choose(/^Change place/);
    await waitFor(() => within(bar()).getByText(/^Which one does .* change places/));
    press("Cancel", bar());
    openMenu(tile("Gale"));
    await choose(/^Forget/);
    expect(await screen.findByRole("dialog", { name: "Forget Jutsu" })).toBeTruthy();
    expect(details("Gale")).toBeTruthy();
  });

  it("leaves a long press on touch to the drag", async () => {
    await show();
    await waitFor(() => tile("Gale"));
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "pointerType", { value: "touch" });
    fireEvent(tile("Gale"), event);
    expect(event.defaultPrevented).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

it("shows which jutsu count toward a limit", async () => {
  server.limits[0]!.category = "damage";
  await show();
  const limit = await waitFor(() =>
    within(bar()).getByRole("button", { name: /^Damage: 2 of 1/ }),
  );
  fireEvent.click(limit);
  expect(limit.getAttribute("aria-pressed")).toBe("true");
  expect(slots().every((slot) => /opacity-30|ring-warning/.test(slot.className))).toBe(
    true,
  );
  fireEvent.click(limit);
  expect(slots().some((slot) => slot.className.includes("opacity-30"))).toBe(false);
});

describe("what a menu, a refusal or a lost answer leaves behind", () => {
  it("opens a dialog asked for from the menu only once", async () => {
    server.rows = [owned("gale", { level: 12 }), owned("mend", { level: 3 })];
    server.jutsuIds = [];
    const queries = await show();
    await waitFor(() => tile("Gale"));
    fireEvent.contextMenu(tile("Gale"));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Transfer levels/ }));
    await screen.findByRole("dialog", { name: "Transfer levels" });
    press("Close", screen.getByRole("dialog", { name: "Transfer levels" }));
    // Below the level that can give its button goes, and comes back with the next level.
    for (const level of [9, 10]) {
      server.rows[0]!.level = level;
      await act(async () => void (await queries.refetchQueries()));
    }
    await waitFor(() =>
      within(details("Gale")!).getByRole("button", { name: "Transfer levels" }),
    );
    expect(otherDialog()).toBeNull();
  });

  it("keeps the focus with a jutsu that is opened, equipped or taken out by menu", async () => {
    await show();
    await waitFor(() => tile("Gale"));
    const choose = async (control: HTMLElement, name: RegExp) => {
      control.focus();
      fireEvent.contextMenu(control);
      fireEvent.click(screen.getByRole("menuitem", { name }));
      await flushRadixFocus();
    };
    await choose(tile("Gale"), /^Equip/);
    await waitFor(() => expect(slotNames()).toContain("Gale"));
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-jutsu-slot")).toBe("gale"),
    );
    await choose(document.activeElement as HTMLElement, /^Unequip/);
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-jutsu-tile")).toBe("gale"),
    );
    await choose(tile("Gale"), /^Show details/);
    expect(document.activeElement).not.toBe(document.body);
  });

  it("names no price before the free transfers are known, and offers to read them again", async () => {
    server.rows = [owned("gale", { level: 12 }), owned("mend", { level: 3 })];
    server.jutsuIds = [];
    let isDown = true;
    answers["jutsu.getRecentTransfers"] = () => {
      if (isDown) throw new Error("down");
      return [];
    };
    await show();
    press("Transfer levels", await openTile("Gale"));
    const dialog = await screen.findByRole("dialog", { name: "Transfer levels" });
    press(/^Mend, level 3/, dialog);
    await waitFor(() => within(dialog).getByText("The price could not be loaded."));
    expect(within(dialog).queryByText("Free")).toBeNull();
    const confirm = () =>
      within(dialog).getByRole<HTMLButtonElement>("button", {
        name: "Transfer 1 level",
      });
    expect(confirm().disabled).toBe(true);
    isDown = false;
    fireEvent.click(within(dialog).getByRole("button", { name: /again/i }));
    await waitFor(() => expect(confirm().disabled).toBe(false));
  });

  it("does not hold a permanent action back until the connection returns", async () => {
    await show();
    onlineManager.setOnline(false);
    try {
      press("Forget Gale", await openTile("Gale"));
      const dialog = await screen.findByRole("dialog", { name: "Forget Jutsu" });
      press("Forget jutsu", dialog);
      await waitFor(() => expect(callsOf("jutsu.forget")).toHaveLength(1));
    } finally {
      onlineManager.setOnline(true);
    }
  });
});

describe("the filters", () => {
  it("marks the button, asks the server and clears everything with one press", async () => {
    await show();
    await waitFor(() => tile("Mend"));
    press("Filter");
    const dialog = await screen.findByRole("dialog", { name: "Filter" });
    // Equipped jutsu stand in the bar, so they are not counted.
    press("Damage, 2", dialog);
    expect(listed()).toEqual([["General", "gale"], ["Cannot use now"]]);
    expect(within(dialog).getByText("Show 2 jutsu")).toBeTruthy();
    for (const label of ["Class", "Element", "Jutsu rank", "Works in"])
      expect(within(dialog).getByRole("group", { name: label })).toBeTruthy();
    expect(within(dialog).queryByText("Stat")).toBeNull();
    press("More filters", dialog);
    for (const label of ["Stat", "Bloodline", "Exclusions"])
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
    press("Show 2 jutsu", dialog);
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
  // The uploader needs more of a browser than the tests have.
  beforeEach(
    () =>
      void vi.spyOn(uploadButton, "LazyUploadButton").mockImplementation(() => <i />),
  );

  it("forgets a jutsu, closes its details and patches the list without a read", async () => {
    answers["jutsu.forget"] = () => ({ success: true, message: "Forgotten" });
    await show();
    press("Forget Gale", await openTile("Gale"));
    const dialog = await screen.findByRole("dialog", { name: "Forget Jutsu" });
    expect(within(dialog).getByText(/lose its 5 levels of training/)).toBeTruthy();
    pressTwice("Forget jutsu", dialog);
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
    press("Transfer levels", panel);
    const dialog = await screen.findByRole("dialog", { name: "Transfer levels" });
    expect(within(dialog).queryByRole("button", { name: /^Rare/ })).toBeNull();
    const confirm = within(dialog).getByRole<HTMLButtonElement>("button", {
      name: "Choose a jutsu",
    });
    expect(confirm.disabled).toBe(true);
    press(/^Mend, level 3/, dialog);
    const side = (name: string) => within(dialog).getByRole("region", { name });
    expect(side("Gives").textContent).toEndWith("Lv 12 →  becomes 11");
    expect(side("Receives").textContent).toEndWith("Lv 3 →  becomes 4");
    press("Max 11", dialog);
    expect(side("Gives").textContent).toEndWith("becomes 1");
    expect(
      within(dialog).getByRole("button", { name: "Transfer 11 levels" }),
    ).toBeTruthy();
    for (let step = 0; step < 10; step++) press("One level less", dialog);
    pressTwice("Transfer 1 level", dialog);
    await waitFor(() => screen.getByText("Levels moved"));
    expect(callsOf("jutsu.transferLevel")).toEqual([
      { fromJutsuId: "gale", toJutsuId: "mend", transferLevels: 1, expectedCost: 0 },
    ]);
    await waitFor(() =>
      expect(within(details("Gale")!).getByText("Level 11")).toBeTruthy(),
    );
    expect(tile("Mend").getAttribute("aria-label")).toStartWith("Mend, level 4");
    expect(otherDialog()).toBeNull();
  });

  it("forgets a chosen receiver when another jutsu is opened", async () => {
    server.rows = ["gale", "mend", "storm"].map((id) => owned(id, { level: 12 }));
    server.jutsuIds = [];
    await show();
    press("Transfer levels", await openTile("Gale"));
    press(
      /^Mend, level 12/,
      await screen.findByRole("dialog", { name: "Transfer levels" }),
    );
    pressEscape();
    await waitFor(() => expect(otherDialog()).toBeNull());
    press("Transfer levels", await openTile("Storm"));
    const dialog = await screen.findByRole("dialog", { name: "Transfer levels" });
    expect(within(dialog).getByText("Choose below")).toBeTruthy();
  });

  it("says why no levels can be moved, and what is missing to pay for it", async () => {
    server.rows = [owned("gale", { level: 12 })];
    server.jutsuIds = [];
    server.user.reputationPoints = 5;
    answers["jutsu.getRecentTransfers"] = () =>
      Array.from({ length: JUTSU_TRANSFER_FREE.NONE }, () => ({
        changes: ["Used free transfer."],
        createdAt: new Date(),
      }));
    await show();
    press("Transfer levels", await openTile("Gale"));
    const dialog = await screen.findByRole("dialog", { name: "Transfer levels" });
    expect(
      within(dialog).getByText(/^None of your jutsu can receive these levels/),
    ).toBeTruthy();
    expect(within(dialog).getByText("20 reputation")).toBeTruthy();
    expect(within(dialog).getByText("You need 15 more")).toBeTruthy();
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
    pressTwice("Proceed", dialog);
    await waitFor(() => expect(details("Gale")).toBeNull());
    await waitFor(() => screen.getByText("Evolved into Typhoon!"));
    await waitFor(() => tile("Typhoon"));
    expect(callsOf("jutsu.evolveJutsu")).toEqual([
      { userJutsuId: "row-gale", evolutionJutsuId: "typhoon" },
    ]);
  });

  it("keeps the texts of a reskin that is refused or not confirmed", async () => {
    answers["jutsu.createReskin"] = () => ({
      success: false,
      message: "Not enough reputation points",
    });
    await show();
    press("Reskin", await openTile("Gale"));
    const form = () => screen.findByRole("dialog", { name: "Create Jutsu Reskin" });
    fireEvent.change(within(await form()).getByLabelText("Jutsu Name"), {
      target: { value: "Blazing Verdict" },
    });
    const next = async () => {
      const button = within(await form()).getByRole("button", {
        name: "Create Reskin",
      });
      await act(async () => void fireEvent.click(button));
      return screen.findByRole("dialog", { name: "Confirm Jutsu Reskin" });
    };
    const name = async () =>
      within(await form()).getByLabelText<HTMLInputElement>("Jutsu Name").value;
    pressEscape();
    press("Reskin", details("Gale")!);
    fireEvent.change(within(await form()).getByLabelText("Jutsu Name"), {
      target: { value: "Blazing Verdict" },
    });
    await next();
    pressEscape();
    expect(await name()).toBe("Blazing Verdict");
    const question = await next();
    press("Confirm", question);
    await waitFor(() => expect(callsOf("jutsu.createReskin")).toHaveLength(1));
    expect(await name()).toBe("Blazing Verdict");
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
    pressTwice("Confirm", question);
    await waitFor(() => expect(otherDialog()).toBeNull());
    expect(callsOf("jutsu.createReskin")).toMatchObject([
      { jutsuId: "gale", name: "Blazing Verdict" },
    ]);
  });
});

/** A double click, whose second half comes before the first one has changed anything. */
const pressTwice = (name: string, within_: HTMLElement) => {
  const button = within(within_).getByRole("button", { name });
  act(() => {
    button.click();
    button.click();
  });
};
