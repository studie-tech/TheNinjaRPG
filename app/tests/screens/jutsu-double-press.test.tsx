import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { flushRadixFocus, swapProperty } from "../setup/browserGlobals";
import {
  answers,
  bar,
  callsOf,
  closeMyJutsu,
  details,
  NARROW,
  openMyJutsu,
  openTile,
  owned,
  press,
  server,
  setWidth,
  show,
  slotNames,
  tile,
} from "../setup/myJutsu";
import { tap } from "../setup/secondPress";

/** What lies at the pressed spot once the first half was heard. */
let under: Element | null;
let restoreHitTest: () => void;

beforeEach(() => {
  openMyJutsu();
  server.user.money = 100_000;
  under = null;
  restoreHitTest = swapProperty(document, "elementFromPoint", () => under);
});
afterEach(async () => {
  await closeMyJutsu();
  restoreHitTest();
});

/** Lets requests go out, answers come and Radix move the focus. */
const settle = () => act(() => flushRadixFocus());
/** When something is pressed that has nothing to do with the presses before. */
const later = () => {
  clock += 5000;
  return clock;
};
let clock = 0;
/** Presses `first`, and 200 ms later what then lies there. */
const doublePress = async (
  first: Element,
  second: () => Element | Promise<Element>,
  pointerType: "mouse" | "touch" = "mouse",
) => {
  const at = later();
  tap(first, { at, pointerType });
  await settle();
  under = await second();
  tap(under, { at: at + 200, pointerType });
  await settle();
};
const pressLater = (target: Element) => tap(target, { at: later() });

const button = (name: string | RegExp, part: HTMLElement = document.body) =>
  within(part).getByRole<HTMLButtonElement>("button", { name, hidden: true });
const slot = (jutsuId: string) =>
  document.querySelector<HTMLElement>(`[data-jutsu-slot="${jutsuId}"]`)!;
const line = () => document.querySelector<HTMLElement>("[data-jutsu-loadout-line]")!;
const sheet = () => screen.queryByRole("dialog", { name: "Loadout" });
const overlay = () =>
  document.querySelector<HTMLElement>("[data-state=open].fixed.inset-0")!;
const enabled = (name: string | RegExp, part: () => HTMLElement) =>
  waitFor(() => {
    const found = button(name, part());
    expect(found.disabled).toBe(false);
    return found;
  });
const train = () => button("Train", details("Gale")!);
const fillBar = () => {
  const worn = Array.from({ length: 8 }, (_, index) =>
    owned(`worn${index}`, { equipped: true }),
  );
  server.rows = [...worn, ...server.rows.filter((row) => !row.equipped)];
  server.jutsuIds = worn.map((row) => row.jutsuId);
};
/** Quake trains, or Gale once it has begun. */
const run = (jutsuId: string) => {
  const row = server.rows.find((entry) => entry.jutsuId === jutsuId)!;
  row.level += 1;
  row.trainingStartedAt = new Date();
  row.finishTraining = new Date(Date.now() + 3_600_000);
};
const wait = (jutsuId: string, level: number) => ({
  id: `wait-${jutsuId}`,
  jutsuId,
  name: jutsuId,
  image: null,
  reservedRyo: 1000,
  level,
  durationSeconds: 3600,
  startsAt: new Date(Date.now() + 3_600_000),
  finishesAt: new Date(Date.now() + 7_200_000),
});
const startTraining = ({ jutsuId }: { jutsuId: string }) => {
  run(jutsuId);
  return {
    success: true,
    message: "Started",
    userPatch: {},
    data: { money: 1, questData: null },
  };
};

describe("the second half of a double press", () => {
  it.each([
    ["Owned", "Gale", "Equip", "mouse"],
    ["Owned", "Gale", "Close", "touch"],
    ["Owned", "Gale", "Train", "touch"],
    ["Train", "Gale", /^Train to level 6/, "touch"],
    ["To learn", "Spark", /^Learn, /, "mouse"],
  ] as const)(
    "on a tile in %s leaves the details of %s alone",
    async (mode, jutsu, control, pointerType) => {
      server.catalogue = [[owned("spark").jutsu]];
      await show();
      if (mode !== "Owned") press(mode);
      await waitFor(() => tile(jutsu));
      await doublePress(
        tile(jutsu),
        () => enabled(control, () => details(jutsu)!),
        pointerType,
      );
      expect(details(jutsu)).toBeTruthy();
      expect(callsOf("jutsu.arrangeLoadout")).toEqual([]);
      expect(callsOf("jutsu.startTraining")).toEqual([]);
      expect(!!document.querySelector("[aria-expanded=true]")).toBe(false);
    },
  );

  it("on a tile does not close the details again beside them", async () => {
    await show();
    await waitFor(() => tile("Gale"));
    await doublePress(tile("Gale"), overlay);
    expect(!!details("Gale")).toBe(true);
    pressLater(overlay());
    await waitFor(() => expect(!!details("Gale")).toBe(false));
  });

  it.each([660, NARROW])(
    "on Equip with a full loadout chooses no place and leaves no page (%ipx)",
    async (width) => {
      setWidth(width);
      fillBar();
      await show();
      const equip = async () => button("Equip", await openTile("Gale"));
      await doublePress(await equip(), () => slot("worn2"));
      expect(slotNames()).not.toContain("Gale");
      expect(within(bar()).getByText("Which one does Gale replace?")).toBeTruthy();
      const followed = vi.fn();
      const link = document.body.appendChild(document.createElement("a"));
      link.addEventListener("click", followed);
      await doublePress(await equip(), () => link);
      link.remove();
      expect(followed).not.toHaveBeenCalled();
      expect(callsOf("jutsu.arrangeLoadout")).toEqual([]);

      // The slot becomes the placed jutsu's, and on phones the list is back behind it.
      await doublePress(slot("worn2"), () => slot("gale"));
      expect(!!document.querySelector("[data-jutsu-details]")).toBe(false);
      await waitFor(() => expect(callsOf("jutsu.arrangeLoadout")).toHaveLength(1));
    },
  );

  it("on a chosen slot opens nothing of the list behind the sheet", async () => {
    setWidth(NARROW);
    fillBar();
    await show();
    pressLater(button("Equip", await openTile("Gale")));
    const at = later();
    tap(slot("worn2"), { at });
    under = tile("Mend");
    tap(under, { at: at + 200 });
    await waitFor(() => expect(callsOf("jutsu.arrangeLoadout")).toHaveLength(1));
    expect(!!details("Mend")).toBe(false);
  });

  it("on Train, Cancel or Start presses neither what comes nor what goes", async () => {
    answers["jutsu.startTraining"] = startTraining;
    await show();
    const gale = await openTile("Gale");
    await enabled("Train", () => gale);
    await doublePress(train(), train);
    expect(train().ariaExpanded).toBe("true");
    await doublePress(button("Cancel", gale), () => button("Equip", gale));
    expect(train().ariaExpanded).toBe("false");
    pressLater(train());
    const start = await enabled(/^Start training/, () => gale);
    await doublePress(start, () => enabled("Equip", () => gale));
    expect(train().ariaExpanded).toBe("false");
    expect(callsOf("jutsu.startTraining")).toHaveLength(1);
    expect(callsOf("jutsu.arrangeLoadout")).toEqual([]);
  });

  it("does not buy the next level when the answer to the first one was quick", async () => {
    answers["jutsu.startTraining"] = startTraining;
    await show();
    press("Train");
    const gale = await openTile("Gale");
    const start = await enabled(/^Train to level 6/, () => gale);
    await doublePress(start, () => enabled(/^Queue level 7|to level 7/, () => gale));
    expect(callsOf("jutsu.startTraining")).toHaveLength(1);
  });

  it("does not take a jutsu out again that was just equipped", async () => {
    await show();
    const gale = await openTile("Gale");
    await doublePress(button("Equip", gale), () => enabled("Unequip", () => gale));
    expect(callsOf("jutsu.arrangeLoadout")).toHaveLength(1);
    pressLater(button("Unequip", gale));
    await waitFor(() => expect(callsOf("jutsu.arrangeLoadout")).toHaveLength(2));
  });

  it("on the loadout's line or a slot opens one thing, and closing opens none", async () => {
    setWidth(NARROW);
    await show();
    await doublePress(line(), () => slot("quake"), "touch");
    expect(!!sheet()).toBe(true);
    expect(!!details("Quake")).toBe(false);
    const shade = () =>
      document.querySelector<HTMLElement>("[data-jutsu-sheet-shade]")!;
    await doublePress(shade(), () => tile("Gale"));
    expect(!!sheet()).toBe(false);
    expect(!!details("Gale")).toBe(false);
    pressLater(line());
    await doublePress(button("Close", sheet()!), () => tile("Gale"));
    expect(!!sheet()).toBe(false);
    expect(!!details("Gale")).toBe(false);
    const gale = await openTile("Gale");
    await doublePress(button("Close", gale), () => tile("Mend"));
    expect(!!document.querySelector("[data-jutsu-details]")).toBe(false);
  });

  it.each([
    ["Forget Gale", "Forget Jutsu", "Forget jutsu"],
    ["Evolve to Typhoon", "Evolve to Typhoon", "Proceed"],
    ["Remove reskin", "Remove Reskin", "Proceed"],
  ])("on %s neither answers its question nor closes it", async (name, title, yes) => {
    const row = server.rows[3]!;
    row.level = 25;
    if (name === "Remove reskin") row.activeReskin = { name: "Zephyr" };
    server.evolutions = [owned("typhoon", { parentJutsuId: "gale" }).jutsu];
    await show();
    const gale = await openTile("Gale");
    const question = () => screen.queryByRole("dialog", { name: title });
    const ask = await enabled(name, () => gale);
    await doublePress(ask, () => button(yes, question()!));
    expect(!!question()).toBe(true);
    pressLater(button("Close", question()!.querySelector("div:last-of-type")!));
    await waitFor(() => expect(!!question()).toBe(false));
    await doublePress(ask, overlayOf(question));
    expect(!!question()).toBe(true);
    for (const path of ["jutsu.forget", "jutsu.evolve", "jutsu.removeReskin"])
      expect(callsOf(path)).toEqual([]);
  });

  it.each([
    ["Unequip all jutsu", "Unequip all jutsu", /^Unequip/],
    ["Purchase extra jutsu slot", "Extra Jutsu Slot", /^Purchase for/],
  ])("on %s in the menu neither answers nor closes it", async (name, title, yes) => {
    await show();
    pressLater(button("Jutsu options"));
    const entry = await screen.findByRole("button", { name });
    const question = () => screen.queryByRole("dialog", { name: title });
    await doublePress(entry, () => button(yes, question()!));
    expect(!!question()).toBe(true);
    expect(callsOf("jutsu.unequipAll")).toEqual([]);
    expect(callsOf("blackmarket.buyJutsuSlot")).toEqual([]);
  });

  it("on a cross of the queue takes out one level, and asks once", async () => {
    run("quake");
    server.waiting = [wait("gale", 6), wait("mend", 6)];
    answers["jutsu.cancelQueuedTraining"] = ({ queueId }: { queueId: string }) => {
      server.waiting = server.waiting.filter(({ id }) => id !== queueId);
      return { success: true, message: "Removed", userDelta: { money: 1000 } };
    };
    await show();
    press("Train");
    await waitFor(() => button(/^Remove Gale/i));
    await doublePress(button(/^Remove Gale/i), async () => {
      await waitFor(() => expect(server.waiting).toHaveLength(1));
      return button(/^Remove Mend/i);
    });
    expect(callsOf("jutsu.cancelQueuedTraining")).toHaveLength(1);
    const cross = document.querySelector<HTMLElement>("[data-jutsu-queue-stop]")!;
    await waitFor(() => expect(cross.getAttribute("aria-disabled")).toBe("false"));
    const question = () =>
      screen.queryByRole("dialog", { name: "Stop jutsu training" });
    await doublePress(cross, overlayOf(question));
    expect(!!question()).toBe(true);
    await doublePress(button("Stop training", question()!), () => tile("Fireball"));
    expect(!!details("Fireball")).toBe(false);
  });

  it("on the chip or the filter's tool leaves them open and chooses nothing", async () => {
    server.grounds = { access: false, deniedMessage: "Travel there first." };
    run("quake");
    await show();
    const chip = button(/^In training: Quake/);
    await doublePress(chip, () => chip, "touch");
    expect(chip.ariaExpanded).toBe("true");
    const queue = () => screen.queryByRole("dialog", { name: "Training queue" });
    pressLater(chip);
    await waitFor(() => expect(!!queue()).toBe(false));

    const tool = button("Filter");
    const filter = () => screen.queryByRole("dialog", { name: "Filter" });
    // The page is out of reach behind it, so the pointer meets the page's root.
    await doublePress(tool, () => document.documentElement);
    expect(!!filter()).toBe(true);
    pressLater(document.documentElement);
    await waitFor(() => expect(!!filter()).toBe(false));
    await doublePress(tool, () => button(/^Damage/, filter()!));
    expect(button(/^Damage/, filter()!).ariaPressed).toBe("false");
    // Neither does closing it beside it open what lay there.
    under = tile("Gale");
    const at = later();
    tap(document.documentElement, { at });
    await waitFor(() => expect(!!filter()).toBe(false));
    tap(tile("Gale"), { at: at + 200 });
    expect(!!details("Gale")).toBe(false);
  });

  it("on a field with several values leaves its list open and chooses nothing", async () => {
    await show();
    pressLater(button("Filter"));
    pressLater(button("More filters"));
    for (const name of ["Effects", "Stat", "Jutsu Type", "Required Rank"]) {
      const field = screen.getByRole("combobox", { name });
      await doublePress(field, () => field, "touch");
      expect(field.ariaExpanded).toBe("true");
      pressLater(field);
      // The list lies below the field, which a finger can miss the second time.
      const at = later();
      tap(field, { at });
      under = field;
      await settle();
      tap(screen.getAllByRole("option")[0]!, { at: at + 200, y: 130 });
      expect(field.ariaExpanded).toBe("true");
      expect(field.textContent).toBe("Select options...");
      pressLater(field);
      await settle();
    }
  });

  it("with Enter does not go on where the window moves the focus by itself", async () => {
    fillBar();
    await show();
    const enter = (key = "Enter") => {
      const target = document.activeElement!;
      // A browser presses what has the focus unless that is prevented.
      if (fireEvent.keyDown(target, { key }) && key === "Enter")
        fireEvent.click(target);
    };
    const gale = await openTile("Gale");
    button("Equip", gale).focus();
    enter();
    expect(document.activeElement).toBe(slot("worn0"));
    enter();
    await settle();
    expect(callsOf("jutsu.arrangeLoadout")).toEqual([]);
    enter("Tab");
    slot("worn1").focus();
    enter();
    await waitFor(() => expect(callsOf("jutsu.arrangeLoadout")).toHaveLength(1));
  });
});

describe("quick presses that are meant", () => {
  /** Presses it so many times in one place, 90 ms apart. */
  const quickly = (times: number, target: () => Element) => {
    const at = later();
    for (let index = 0; index < times; index++) tap(target(), { at: at + index * 90 });
  };

  it("go on to the next jutsu, and count levels", async () => {
    server.rows = ["mend", "gale", "storm", "wave"].map((id) => owned(id));
    server.jutsuIds = [];
    server.favorites = [];
    await show();
    const mend = await openTile("Mend");
    quickly(5, () => button("Next jutsu"));
    expect(!!details("Gale")).toBe(true);
    quickly(2, () => button("Previous jutsu"));
    expect(!!details("Wave")).toBe(true);
    pressLater(button("Train", mend));
    await enabled(/^Start training/, () => mend);
    quickly(2, () => button("One level more"));
    expect(button(/^Start training: Train to level 8/)).toBeTruthy();
  });

  /** Presses `first` and at once `second` beside it, while nothing covers the first one. */
  const pressNeighbours = (first: Element, second: Element) => {
    const at = later();
    tap(first, { at });
    under = first;
    tap(second, { at: at + 100, x: 124 });
  };

  it("change a filter, and choose two values from one list", async () => {
    await show();
    pressLater(button("Filter"));
    const filter = screen.getByRole("dialog", { name: "Filter" });
    const genjutsu = button(/^Genjutsu/, filter);
    const taijutsu = button(/^Taijutsu/, filter);
    pressNeighbours(genjutsu, taijutsu);
    expect(genjutsu.ariaPressed).toBe("false");
    expect(taijutsu.ariaPressed).toBe("true");
    pressLater(button("More filters"));
    const field = screen.getByRole("combobox", { name: "Effects" });
    pressLater(field);
    await settle();
    const [one, two] = screen.getAllByRole("option");
    pressNeighbours(one!, two!);
    expect(field.textContent).toContain(one!.textContent!);
    expect(field.textContent).toContain(two!.textContent!);
  });

  it("go on to the next jutsu and back", async () => {
    server.rows = ["mend", "gale", "storm", "wave"].map((id) => owned(id));
    server.jutsuIds = [];
    await show();
    await openTile("Gale");
    pressNeighbours(button("Next jutsu"), button("Previous jutsu"));
    expect(!!details("Gale")).toBe(true);
    pressNeighbours(button("Favorite"), button("Close"));
    expect(!!details("Gale")).toBe(false);
  });

  it("mark a limit and take the mark away again", async () => {
    server.limits = [
      { category: "damage", unrankedMaxEquipped: 5, rankedMaxEquipped: 5 },
    ];
    await show();
    const limit = await waitFor(() => button(/^Damage: /, bar()));
    quickly(3, () => limit);
    expect(limit.ariaPressed).toBe("true");
    quickly(1, () => limit);
    expect(limit.ariaPressed).toBe("false");
  });

  it("change the list, and open another tile right after the details close", async () => {
    await show();
    const at = later();
    tap(button("Train"), { at });
    under = button("Train");
    tap(button("Owned"), { at: at + 100, x: 80 });
    expect(button("Owned").ariaPressed ?? button("Owned").ariaSelected).toBe("true");
    const gale = await openTile("Gale");
    const closed = later();
    tap(button("Close", gale), { at: closed });
    tap(tile("Mend"), { at: closed + 100, x: 200 });
    expect(!!details("Mend")).toBe(true);
  });

  it("choose levels right after Train opened the bar", async () => {
    await show();
    const gale = await openTile("Gale");
    await enabled("Train", () => gale);
    const at = later();
    tap(train(), { at });
    tap(button("One level more"), { at: at + 100, y: 400 });
    expect(button(/^Start training: Train to level 7/)).toBeTruthy();
  });
});

/** The shade behind a question, which is the last one opened. */
const overlayOf = (question: () => HTMLElement | null) => () => {
  expect(!!question()).toBe(true);
  const shades = document.querySelectorAll<HTMLElement>(
    "[data-state=open].fixed.inset-0",
  );
  return shades[shades.length - 1]!;
};
