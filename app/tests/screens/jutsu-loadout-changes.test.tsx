import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as loadoutSelector from "@/layout/JutsuLoadoutSelector";
import * as jutsuTile from "@/layout/jutsus/JutsuTile";
import { swapProperty } from "../setup/browserGlobals";
import { makeTag } from "../setup/combat";
import { deferred } from "../setup/deferred";
import {
  answers,
  bar,
  callsOf,
  closeMyJutsu,
  details,
  list,
  NARROW,
  openMyJutsu,
  openTile,
  owned,
  press,
  pressEscape,
  server,
  setWidth,
  show,
  slotNames,
  tile,
} from "../setup/myJutsu";
import { testApi } from "../setup/trpc";

/** What lies under the pointer. */
let under: Element | null = null;
let restoreHitTest: () => void;

beforeEach(() => {
  openMyJutsu();
  under = null;
  restoreHitTest = swapProperty(document, "elementFromPoint", () => under);
});
afterEach(async () => {
  vi.useRealTimers();
  await closeMyJutsu();
  restoreHitTest();
});

const rowsKey = getQueryKey(testApi.jutsu.getUserJutsus);
const changes = () =>
  callsOf("jutsu.arrangeLoadout").map((input) => (input as { change: unknown }).change);
const slot = (jutsuId: string) =>
  document.querySelector<HTMLElement>(`[data-jutsu-slot="${jutsuId}"]`)!;
/** The jutsu of the focused slot, else the words of what has the focus. */
const focused = () => {
  const active = document.activeElement as HTMLElement;
  return active === document.body
    ? "nothing"
    : (active.dataset.jutsuSlot ??
        active.getAttribute("aria-label") ??
        active.textContent);
};
const freePlaces = () => [
  ...document.querySelectorAll<HTMLElement>("[data-jutsu-free]"),
];
const choices = () =>
  [...bar().querySelectorAll("[data-jutsu-choice]")].map((entry) =>
    entry.getAttribute("aria-label"),
  );
const status = () => screen.getByRole("status").textContent;
/** A bar with all of its eight places taken: Worn0 to Worn7, and one more jutsu. */
const fillBar = () => {
  const worn = Array.from({ length: 8 }, (_, index) =>
    owned(`worn${index}`, { equipped: true }),
  );
  server.rows = [...worn, ...server.rows.filter((row) => !row.equipped)];
  server.jutsuIds = worn.map((row) => row.jutsuId);
};
/** Another tab changed the jutsu, which a read brings here. */
const changeRows = (
  queries: Awaited<ReturnType<typeof show>>,
  change: (rows: typeof server.rows) => typeof server.rows,
) =>
  act(async () => {
    server.rows = change(server.rows);
    queries.setQueriesData({ queryKey: rowsKey }, server.rows);
    // The caches tell the page in the next task.
    await new Promise((resolve) => setTimeout(resolve, 5));
  });

describe("choosing a place", () => {
  it("asks which one to replace with a full bar and puts the jutsu exactly there", async () => {
    fillBar();
    await show();
    press("Equip", await openTile("Gale"));
    // The details make room for the slots.
    expect(details("Gale")).toBeNull();
    expect(within(bar()).getByText("Which one does Gale replace?")).toBeTruthy();
    expect(choices()).toHaveLength(8);
    expect(choices()[2]).toBe("Replace Worn2");
    expect(focused()).toBe("worn0");
    fireEvent.click(slot("worn2"));
    await waitFor(() => expect(status()).toBe("Gale replaces Worn2"));
    expect(changes()).toEqual([
      { type: "place", jutsuId: "gale", targetJutsuId: "worn2" },
    ]);
    expect(slotNames().slice(1, 4)).toEqual(["Worn1", "Gale", "Worn3"]);
    await waitFor(() => expect(focused()).toBe("gale"));
    expect(choices()).toEqual([]);
    expect(within(bar()).getByText("8 of 8 equipped")).toBeTruthy();
  });

  it("keeps the focus with the placed jutsu while its change is being saved", async () => {
    fillBar();
    const arrange = answers["jutsu.arrangeLoadout"]!;
    const answer = deferred<void>();
    answers["jutsu.arrangeLoadout"] = (input) =>
      answer.promise.then(() => arrange(input));
    await show();
    press("Equip", await openTile("Gale"));
    slot("worn2").focus();
    fireEvent.click(slot("worn2"));
    await waitFor(() => expect(focused()).toBe("gale"));
    await act(async () => answer.resolve());
    await waitFor(() => expect(status()).toBe("Gale replaces Worn2"));
    expect(focused()).toBe("gale");
  });

  it("dims a place that breaks a limit and says why when it is pressed", async () => {
    const heal = { effects: [makeTag("heal", { power: 10 })] };
    fillBar();
    server.rows[3] = owned("worn3", { equipped: true, ...heal });
    await show();
    press("Equip", await openTile("Mend"));
    await waitFor(() =>
      expect(choices()[0]).toBe("Replace Worn0, not possible: Heal: 1 of 1"),
    );
    expect(slot("worn0").getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(slot("worn0"));
    expect(within(bar()).getByRole("alert").textContent).toBe(
      "Mend: You cannot equip more than 1 heal jutsu",
    );
    expect(changes()).toEqual([]);
    expect(choices()[3]).toBe("Replace Worn3");
    fireEvent.click(slot("worn3"));
    await waitFor(() => expect(slotNames()[3]).toBe("Mend"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("starts at the first possible place and says when there is none", async () => {
    const heal = { effects: [makeTag("heal", { power: 10 })] };
    fillBar();
    server.rows[3] = owned("worn3", { equipped: true, ...heal });
    server.user.effectiveMasteries = {};
    const queries = await show();
    await waitFor(() =>
      expect(queries.isFetching({ queryKey: [["misc"]] }) === 0).toBe(true),
    );
    press("Equip", await openTile("Mend"));
    expect(focused()).toBe("worn3");
    // Missing requirements stay missing whatever leaves the loadout.
    press(/^Cannot use now \(/);
    const titan = within(await openTile("Titan"));
    expect(
      titan.getByRole<HTMLButtonElement>("button", {
        name: "Cannot equip: Needs level 90",
      }).disabled,
    ).toBe(true);
  });

  it("says when a jutsu can replace none of them", async () => {
    fillBar();
    server.limits = [
      { category: "heal", unrankedMaxEquipped: 0, rankedMaxEquipped: 0 },
    ];
    const queries = await show();
    await waitFor(() => expect(queries.isFetching()).toBe(0));
    press("Equip", await openTile("Mend"));
    expect(
      within(bar()).getByText("Mend cannot replace any of these. Heal: 0 of 0"),
    ).toBeTruthy();
    expect(focused()).toBe("Cancel");
  });

  it("changes places and moves to the end from an equipped jutsu", async () => {
    server.rows[2]!.equipped = true;
    server.jutsuIds = ["quake", "fireball", "mend"];
    await show();
    fireEvent.click(slot("quake"));
    press("Move", details("Quake")!);
    expect(
      within(bar()).getByText("Which one does Quake change places with?"),
    ).toBeTruthy();
    expect(choices().slice(0, 3)).toEqual([
      "Change places with Fireball",
      "Change places with Mend",
      "Move to the end",
    ]);
    // Its own slot answers nothing.
    fireEvent.click(slot("quake"));
    expect(details("Quake")).toBeNull();
    expect(choices()).toHaveLength(7);
    expect(freePlaces().map((place) => place.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    fireEvent.click(slot("mend"));
    await waitFor(() => expect(slotNames()).toEqual(["Mend", "Fireball", "Quake"]));
    await waitFor(() => expect(focused()).toBe("quake"));

    fireEvent.click(slot("quake"));
    press("Move", details("Quake")!);
    // Last already, so the end is no choice.
    expect(choices()).toEqual([
      "Change places with Mend",
      "Change places with Fireball",
    ]);
    fireEvent.click(slot("fireball"));
    await waitFor(() => expect(slotNames()).toEqual(["Mend", "Quake", "Fireball"]));
    await waitFor(() => expect(focused()).toBe("quake"));
    fireEvent.click(slot("quake"));
    press("Move", details("Quake")!);
    fireEvent.click(freePlaces()[3]!);
    await waitFor(() => expect(slotNames()).toEqual(["Mend", "Fireball", "Quake"]));
    expect(changes()).toEqual([
      { type: "place", jutsuId: "quake", targetJutsuId: "mend" },
      { type: "place", jutsuId: "quake", targetJutsuId: "fireball" },
      { type: "place", jutsuId: "quake" },
    ]);
  });

  it("offers no other place to the only equipped jutsu", async () => {
    server.rows[1]!.equipped = false;
    server.jutsuIds = ["fireball"];
    await show();
    fireEvent.click(slot("fireball"));
    expect(
      within(details("Fireball")!).queryByRole("button", { name: "Move" }),
    ).toBeNull();
  });

  it("ends with Cancel or Escape and goes on with the jutsu it was for", async () => {
    fillBar();
    await show();
    press("Equip", await openTile("Gale"));
    press("Cancel", bar());
    expect(choices()).toEqual([]);
    expect(focused()).toStartWith("Gale, level 5");
    press("Equip", await openTile("Gale"));
    pressEscape();
    expect(choices()).toEqual([]);
    expect(focused()).toStartWith("Gale, level 5");
    fireEvent.click(slot("worn3"));
    press("Move", details("Worn3")!);
    pressEscape();
    expect(focused()).toBe("worn3");
    expect(changes()).toEqual([]);
  });

  it.each([
    ["a jutsu is opened", async () => void (await openTile("Mend"))],
    [
      "another list is shown",
      async () => {
        press("Train");
        press("Owned");
      },
    ],
    [
      "the jutsu is forgotten elsewhere",
      (queries: Awaited<ReturnType<typeof show>>) =>
        changeRows(queries, (rows) => rows.filter(({ jutsuId }) => jutsuId !== "gale")),
    ],
    [
      "a place became free",
      (queries: Awaited<ReturnType<typeof show>>) =>
        changeRows(queries, (rows) =>
          rows.map((row) =>
            row.jutsuId === "worn1" ? { ...row, equipped: false } : row,
          ),
        ),
    ],
  ])("ends for good when %s", async (_name, act_) => {
    fillBar();
    const queries = await show();
    press("Equip", await openTile("Gale"));
    expect(choices()).toHaveLength(8);
    await act_(queries);
    expect(choices()).toEqual([]);
    const open = details("Mend");
    if (open) press("Close", open);
    expect(choices()).toEqual([]);
  });

  it("offers to replace one while places are free but a limit is reached", async () => {
    server.rows[0] = owned("fireball", {
      equipped: true,
      effects: [makeTag("heal", { power: 10 })],
    });
    const queries = await show();
    await waitFor(() => expect(queries.isFetching()).toBe(0));
    const panel = await openTile("Mend");
    const button = within(panel).getByRole("button", { name: "Replace one" });
    expect(button.textContent).toContain("Heal: 1 of 1");
    fireEvent.click(button);
    // A free place would only add to what is over the limit.
    expect(screen.queryByRole("button", { name: "Equip in a free place" })).toBeNull();
    expect(bar().querySelector("button[data-jutsu-free]")).toBeNull();
    expect(focused()).toBe("fireball");
    expect(changes()).toEqual([]);
    fireEvent.click(slot("fireball"));
    await waitFor(() => expect(slotNames()).toContain("Mend"));
    expect(slotNames()).not.toContain("Fireball");
  });

  it("leaves the decision to the server while the limits cannot be read", async () => {
    answers["misc.getJutsuEquipLimits"] = () => {
      throw new Error("down");
    };
    server.rows[0] = owned("fireball", {
      equipped: true,
      effects: [makeTag("heal", { power: 10 })],
    });
    await show();
    press("Equip", await openTile("Mend"));
    await waitFor(() => expect(changes()).toHaveLength(1));
  });
});

type PointerFields = {
  x?: number;
  y?: number;
  pointerType?: "mouse" | "touch" | "pen";
  pointerId?: number;
  isPrimary?: boolean;
  button?: number;
  buttons?: number;
  ctrlKey?: boolean;
};
/** jsdom builds pointer events without their fields, so they are set on the event itself. */
const pointer = (
  type: "down" | "move" | "up" | "cancel",
  target: Element,
  { x = 0, y = 0, ...fields }: PointerFields = {},
) =>
  act(() => {
    fireEvent(
      target,
      Object.assign(new Event(`pointer${type}`, { bubbles: true, cancelable: true }), {
        clientX: x,
        clientY: y,
        pointerType: "mouse",
        pointerId: 1,
        isPrimary: true,
        button: 0,
        buttons: 1,
        ctrlKey: false,
        ...fields,
      }),
    );
  });
/** Waits for the frame in which the pointer's place is read. */
const nextFrame = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)));
/** A mouse drag from `source` to stand over `target`. */
const dragOver = async (source: Element, target: Element | null) => {
  pointer("down", source);
  pointer("move", source, { x: 30 });
  under = target;
  pointer("move", document.body, { x: 60, y: 40 });
  await nextFrame();
};
const letGo = (fields: PointerFields = {}) =>
  pointer("up", under ?? document.body, { x: 60, y: 40, ...fields });
/** Lets go, upon which the browser clicks what both ends of the drag stand in. */
const drop = (fields?: PointerFields) => {
  letGo(fields);
  fireEvent.click(document.body);
};
const follower = () => document.querySelector('[data-jutsu-drag="active"]');
const label = () =>
  [...(follower()?.lastElementChild?.children ?? [])].map((line) => line.textContent);

describe("dragging", () => {
  it.each([
    ["mouse", 6, false],
    ["mouse", 7, true],
    ["pen", 7, true],
  ] as const)("a %s moved by %ipx drags: %p", async (pointerType, x, isDragging) => {
    await show();
    await waitFor(() => tile("Gale"));
    pointer("down", tile("Gale"), { pointerType });
    expect(follower()).toBeNull();
    pointer("move", tile("Gale"), { pointerType, x });
    expect(!!follower()).toBe(isDragging);
  });

  it.each([
    ["another button", { button: 2, buttons: 2 }],
    ["Control on a Mac", { ctrlKey: true }],
    ["a second finger", { isPrimary: false }],
  ])("does not start with %s", async (_name, fields) => {
    await show();
    pointer("down", slot("quake"), fields);
    pointer("move", slot("quake"), { ...fields, x: 40 });
    expect(follower()).toBeNull();
  });

  it.each([
    [
      "a tile on a slot replaces",
      "gale",
      () => slot("quake"),
      ["Gale", "Replaces Quake"],
      { type: "place", jutsuId: "gale", targetJutsuId: "quake" },
      ["Gale", "Fireball"],
    ],
    [
      "a tile on a free place equips",
      "gale",
      () => freePlaces()[4]!,
      ["Gale", "Equip"],
      { type: "place", jutsuId: "gale" },
      ["Quake", "Fireball", "Gale"],
    ],
    [
      "a slot on a slot changes places",
      "quake",
      () => slot("fireball"),
      ["Quake", "Changes places with Fireball"],
      { type: "place", jutsuId: "quake", targetJutsuId: "fireball" },
      ["Fireball", "Quake"],
    ],
    [
      "a slot on a free place goes to the end",
      "quake",
      () => freePlaces()[0]!,
      ["Quake", "Moves to the end"],
      { type: "place", jutsuId: "quake" },
      ["Fireball", "Quake"],
    ],
    [
      "a slot on the list unequips",
      "quake",
      () => list(),
      ["Quake", "Unequip"],
      { type: "remove", jutsuId: "quake" },
      ["Fireball"],
    ],
  ] as const)("%s", async (_name, jutsuId, target, said, change, names) => {
    await show();
    await waitFor(() => tile("Gale"));
    const source = document.querySelector(
      `[data-jutsu-slot="${jutsuId}"],[data-jutsu-tile="${jutsuId}"]`,
    )!;
    await dragOver(source, target());
    expect(label()).toEqual([...said]);
    drop();
    expect(follower()).toBeNull();
    await waitFor(() => expect(slotNames()).toEqual([...names]));
    expect(changes()).toEqual([change]);
  });

  it.each([
    ["itself", "quake", () => slot("quake")],
    ["nothing", "quake", () => document.body],
    ["the list it came from", "gale", () => list()],
  ] as const)("does nothing over %s", async (_name, jutsuId, target) => {
    await show();
    await waitFor(() => tile("Gale"));
    await dragOver(jutsuId === "gale" ? tile("Gale") : slot("quake"), target());
    expect(label()).toHaveLength(1);
    drop();
    expect(changes()).toEqual([]);
  });

  it("drops where a quick move of the mouse went at once", async () => {
    await show();
    await waitFor(() => tile("Gale"));
    pointer("down", tile("Gale"));
    under = slot("quake");
    pointer("move", document.body, { x: 60, y: 40 });
    expect(label()).toEqual(["Gale", "Replaces Quake"]);
    drop();
    await waitFor(() => expect(slotNames()).toEqual(["Gale", "Fireball"]));
  });

  it("marks the target, dims the source and frames the list", async () => {
    await show();
    await dragOver(slot("quake"), slot("fireball"));
    expect(slot("fireball").className).toContain("ring-success");
    expect(slot("quake").className).toContain("opacity-35");
    const frame = () => document.querySelector<HTMLElement>("[data-jutsu-list-drop]");
    expect(frame()?.dataset.jutsuListDrop).toBe("");
    under = list();
    pointer("move", document.body, { x: 80 });
    await nextFrame();
    expect(frame()?.dataset.jutsuListDrop).toBe("over");
    expect(slot("fireball").className).not.toContain("ring-success");
    expect(pressEscape()).toBe(false);
    expect(frame()).toBeNull();
    expect(slot("quake").className).not.toContain("opacity-35");
  });

  it("refuses a drop that breaks a limit, says so at the pointer and in the bar", async () => {
    server.rows[0] = owned("fireball", {
      equipped: true,
      effects: [makeTag("heal", { power: 10 })],
    });
    server.limits.push({
      category: "damage",
      unrankedMaxEquipped: 5,
      rankedMaxEquipped: 5,
    });
    const queries = await show();
    await waitFor(() => expect(queries.isFetching()).toBe(0));
    await waitFor(() => tile("Mend"));
    const limits = () =>
      [...bar().querySelectorAll("[data-jutsu-limits] li")].map(
        (entry) => entry.textContent,
      );
    pointer("down", tile("Mend"));
    pointer("move", tile("Mend"), { x: 30 });
    expect(limits()).toEqual(["Heal1/1", "Damage1/5"]);
    under = slot("quake");
    pointer("move", document.body, { x: 60 });
    await nextFrame();
    expect(label()).toEqual(["Mend", "Heal: 1 of 1"]);
    expect(slot("quake").className).toContain("ring-destructive");
    expect(limits()).toEqual(["Heal2/1", "Damage0/5"]);
    drop();
    expect(changes()).toEqual([]);
    expect(within(bar()).getByRole("alert").textContent).toBe(
      "Mend: You cannot equip more than 1 heal jutsu",
    );
    await openTile("Gale");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("explains the server's refusal in the bar until the next try", async () => {
    const accept = answers["jutsu.arrangeLoadout"]!;
    answers["jutsu.arrangeLoadout"] = () => ({ success: false, message: "Not now" });
    await show();
    await waitFor(() => tile("Gale"));
    await dragOver(tile("Gale"), slot("quake"));
    drop();
    await waitFor(() =>
      expect(within(bar()).getByRole("alert").textContent).toBe("Gale: Not now"),
    );
    expect(slotNames()).toEqual(["Quake", "Fireball"]);
    answers["jutsu.arrangeLoadout"] = accept;
    await dragOver(tile("Gale"), slot("quake"));
    drop();
    await waitFor(() => expect(status()).toBe("Gale replaces Quake"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("starts nothing while a change is being saved", async () => {
    const saved = deferred<unknown>();
    const accept = answers["jutsu.arrangeLoadout"]!;
    answers["jutsu.arrangeLoadout"] = async (input) => {
      const answer = accept(input);
      await saved.promise;
      return answer;
    };
    await show();
    await waitFor(() => tile("Gale"));
    await dragOver(tile("Gale"), slot("quake"));
    drop();
    await waitFor(() => expect(changes()).toHaveLength(1));
    await dragOver(slot("fireball"), slot("gale"));
    expect(follower()).toBeNull();
    drop();
    fireEvent.click(slot("fireball"));
    const change = within(details("Fireball")!).getByRole<HTMLButtonElement>("button", {
      name: "Move",
    });
    expect(change.disabled).toBe(true);
    await act(async () => saved.resolve(null));
    await waitFor(() => expect(change.disabled).toBe(false));
    expect(changes()).toHaveLength(1);
  });

  it("opens no jutsu with the click that ends a drag, but with the next one", async () => {
    await show();
    await dragOver(slot("quake"), slot("quake"));
    letGo();
    fireEvent.click(slot("quake"));
    expect(details("Quake")).toBeNull();
    fireEvent.click(slot("quake"));
    expect(details("Quake")).toBeTruthy();
  });

  it("counts a click when none followed the drag", async () => {
    await show();
    vi.useFakeTimers();
    pointer("down", slot("quake"));
    pointer("move", slot("quake"), { x: 30 });
    letGo();
    act(() => void vi.advanceTimersByTime(60));
    fireEvent.click(slot("quake"));
    expect(details("Quake")).toBeTruthy();
    press("Close", details("Quake")!);
    pointer("down", slot("quake"));
    pointer("move", slot("quake"), { x: 30 });
    letGo();
    // A new press comes before the time is over.
    pointer("down", slot("quake"));
    pointer("up", slot("quake"));
    fireEvent.click(slot("quake"));
    expect(details("Quake")).toBeTruthy();
  });

  it.each([
    ["Escape", () => void pressEscape()],
    ["pointercancel", () => pointer("cancel", document.body)],
    ["another finger", () => pointer("down", document.body, { pointerId: 2 })],
    ["a lost window", () => act(() => void window.dispatchEvent(new Event("blur")))],
    [
      "a hidden page",
      () => {
        const restore = swapProperty(document, "hidden", true);
        act(() => void document.dispatchEvent(new Event("visibilitychange")));
        restore();
      },
    ],
    [
      "a button released outside",
      () => pointer("move", document.body, { x: 90, buttons: 0 }),
    ],
  ])("ends without effect on %s", async (_name, end) => {
    await show();
    press("Search");
    await dragOver(slot("quake"), slot("fireball"));
    end();
    expect(follower()).toBeNull();
    // Escape belonged to the drag, so the search is still open.
    expect(screen.getByRole("searchbox")).toBeTruthy();
    letGo();
    fireEvent.click(slot("fireball"), { detail: 1 });
    expect(details("Fireball")).toBeNull();
    expect(changes()).toEqual([]);
  });

  it("lets the keyboard press a jutsu after a drag whose release went unheard", async () => {
    await show();
    await dragOver(slot("quake"), slot("fireball"));
    act(() => void window.dispatchEvent(new Event("blur")));
    expect(follower()).toBeNull();
    fireEvent.click(slot("fireball"), { detail: 0 });
    await waitFor(() => expect(details("Fireball")).toBeTruthy());
  });

  it("ends an open choice", async () => {
    fillBar();
    await show();
    press("Equip", await openTile("Gale"));
    await dragOver(slot("worn1"), null);
    expect(choices()).toEqual([]);
    pressEscape();
    expect(follower()).toBeNull();
    expect(choices()).toEqual([]);
  });

  it("follows what happens to the jutsu under it and to its own", async () => {
    const queries = await show();
    await waitFor(() => tile("Gale"));
    await dragOver(tile("Gale"), slot("quake"));
    expect(label()).toEqual(["Gale", "Replaces Quake"]);
    // The slot under the pointer that stands still is another one now.
    under = slot("fireball");
    await changeRows(queries, (rows) =>
      rows.map((row) => (row.jutsuId === "quake" ? { ...row, equipped: false } : row)),
    );
    expect(label()).toEqual(["Gale", "Replaces Fireball"]);
    await changeRows(queries, (rows) =>
      rows.filter(({ jutsuId }) => jutsuId !== "gale"),
    );
    expect(follower()).toBeNull();
    drop();
    expect(changes()).toEqual([]);
  });

  it("does not render the list again", async () => {
    await show();
    await waitFor(() => tile("Gale"));
    const render = vi.spyOn(jutsuTile, "JutsuTile");
    await dragOver(slot("quake"), slot("fireball"));
    under = list();
    pointer("move", document.body, { x: 90 });
    await nextFrame();
    expect(label()).toEqual(["Quake", "Unequip"]);
    expect(render).not.toHaveBeenCalled();
  });

  it("leaves nothing behind when the page goes away", async () => {
    const removed: string[] = [];
    await show();
    await dragOver(slot("quake"), slot("fireball"));
    const original = window.removeEventListener;
    const restore = swapProperty(
      window,
      "removeEventListener",
      function (this: Window, ...args: Parameters<typeof original>) {
        removed.push(args[0]);
        return original.apply(this, args);
      },
    );
    cleanup();
    restore();
    expect(document.querySelector("[data-jutsu-drag]")).toBeNull();
    for (const type of ["pointermove", "pointerup", "pointercancel", "contextmenu"])
      expect(removed).toContain(type);
    pointer("up", document.body);
    expect(changes()).toEqual([]);
  });
});

describe("dragging with a finger", () => {
  const touch = { pointerType: "touch" } as const;
  const touchMove = () => {
    const event = new Event("touchmove", { bubbles: true, cancelable: true });
    Object.assign(event, { touches: [], changedTouches: [] });
    act(() => void fireEvent(slot("quake"), event));
    return event.defaultPrevented;
  };

  it("takes the jutsu after a hold of 280 ms and keeps the page from scrolling then", async () => {
    await show();
    vi.useFakeTimers();
    pointer("down", slot("quake"), touch);
    pointer("move", slot("quake"), { ...touch, x: 10 });
    act(() => void vi.advanceTimersByTime(279));
    expect(follower()).toBeNull();
    expect(touchMove()).toBe(false);
    act(() => void vi.advanceTimersByTime(1));
    expect(follower()).not.toBeNull();
    expect(touchMove()).toBe(true);
    // The browser's menu for a long press would end the touch.
    const menu = new Event("contextmenu", { bubbles: true, cancelable: true });
    act(() => void fireEvent(slot("quake"), menu));
    expect(menu.defaultPrevented).toBe(true);
    pointer("cancel", slot("quake"), touch);
    expect(touchMove()).toBe(false);
  });

  it("scrolls when the finger moves on before that", async () => {
    await show();
    vi.useFakeTimers();
    pointer("down", slot("quake"), touch);
    pointer("move", slot("quake"), { ...touch, x: 11 });
    act(() => void vi.advanceTimersByTime(1000));
    expect(follower()).toBeNull();
    expect(touchMove()).toBe(false);
  });

  it("opens the jutsu with a short tap", async () => {
    await show();
    pointer("down", slot("quake"), touch);
    pointer("up", slot("quake"), touch);
    fireEvent.click(slot("quake"));
    expect(details("Quake")).toBeTruthy();
  });

  it("stands above the finger and drops where it is lifted", async () => {
    await show();
    vi.useFakeTimers();
    pointer("down", slot("quake"), { ...touch, x: 200, y: 300 });
    act(() => void vi.advanceTimersByTime(280));
    expect((follower() as HTMLElement).style.transform).toBe(
      "translate3d(200px, 272px, 0px)",
    );
    vi.useRealTimers();
    under = slot("fireball");
    drop(touch);
    await waitFor(() => expect(slotNames()).toEqual(["Fireball", "Quake"]));
  });
});

describe("the limits", () => {
  const limits = () =>
    [...bar().querySelectorAll("[data-jutsu-limits] li")].map(
      (entry) => entry.textContent,
    );
  beforeEach(() => {
    server.limits.push(
      { category: "damage", unrankedMaxEquipped: 5, rankedMaxEquipped: 5 },
      { category: "stun", unrankedMaxEquipped: 2, rankedMaxEquipped: 2 },
    );
  });

  it("fold those away that nothing counts toward", async () => {
    await show();
    const more = await waitFor(() =>
      within(bar()).getByRole("button", { name: "+2 unused" }),
    );
    expect(limits()).toEqual(["Damage2/5"]);
    fireEvent.click(more);
    expect(limits()).toEqual(["Heal0/1", "Damage2/5", "Stun0/2"]);
    press(/^Heal: 0 of 1/, bar());
    press("Hide unused", bar());
    // A pressed one marks the slots, so it stays to be pressed again.
    expect(limits()).toEqual(["Heal0/1", "Damage2/5"]);
    press(/^Heal: 0 of 1/, bar());
    expect(limits()).toEqual(["Damage2/5"]);
  });

  it("leave no slot dimmed when a limit is folded away under the mouse", async () => {
    await show();
    const more = await waitFor(() =>
      within(bar()).getByRole("button", { name: "+2 unused" }),
    );
    fireEvent.click(more);
    const heal = within(bar()).getByRole("button", { name: /^Heal: 0 of 1/ });
    const isDimmed = () =>
      [slot("quake"), slot("fireball")].some(({ className }) =>
        className.includes("opacity-30"),
      );
    fireEvent.click(heal);
    press("Hide unused", bar());
    const over = new MouseEvent("pointerover", { bubbles: true });
    fireEvent(heal, Object.defineProperty(over, "pointerType", { value: "mouse" }));
    expect(isDimmed()).toBe(true);
    // Released it goes, and the mouse cannot leave it any more.
    fireEvent.click(heal);
    expect(heal.isConnected).toBe(false);
    expect(isDimmed()).toBe(false);
    // It does not come back marked either.
    press("+2 unused", bar());
    expect(isDimmed()).toBe(false);
  });

  it("show those of a dragged jutsu wherever it is held", async () => {
    await show();
    await waitFor(() => tile("Mend"));
    await waitFor(() => expect(limits()).toEqual(["Damage2/5"]));
    await dragOver(tile("Mend"), null);
    expect(limits()).toEqual(["Heal0/1", "Damage2/5"]);
    under = slot("quake");
    pointer("move", document.body, { x: 80 });
    await nextFrame();
    expect(limits()).toEqual(["Heal1/1", "Damage1/5"]);
    pressEscape();
    expect(limits()).toEqual(["Damage2/5"]);
  });
});

describe("the loadout of a narrow window", () => {
  const touch = { pointerType: "touch" } as const;
  const line = () =>
    document.querySelector<HTMLButtonElement>("[data-jutsu-loadout-line]")!;
  const sheet = () => screen.queryByRole("dialog", { name: "Loadout" });
  const isInView = () => getComputedStyle(bar()).visibility !== "hidden";
  const isListInReach = () => !list().closest("[inert]");
  /** Rests a finger on `source` until it drags. */
  const hold = (source: Element) => {
    vi.useFakeTimers();
    pointer("down", source, touch);
    act(() => void vi.advanceTimersByTime(280));
    vi.useRealTimers();
  };
  const moveTo = async (target: Element | null, x = 60) => {
    under = target;
    pointer("move", document.body, { ...touch, x });
    await nextFrame();
  };
  beforeEach(() => setWidth(NARROW));

  it("is one line, which opens a sheet and has the focus again after it", async () => {
    await show();
    expect(line().getAttribute("aria-label")).toBe("Loadout, 2 of 8 equipped");
    expect(line().textContent).toBe("2/8 equipped");
    expect(line().querySelectorAll("img")).toHaveLength(2);
    expect(line().querySelector(".grayscale")).toBeNull();
    expect(isInView()).toBe(false);
    for (const close of [
      () => press("Close", sheet()!),
      () => void pressEscape(),
      () => fireEvent.click(document.querySelector("[data-jutsu-sheet-shade]")!),
    ]) {
      fireEvent.click(line());
      expect(isInView()).toBe(true);
      expect(isListInReach()).toBe(false);
      expect(document.activeElement).toBe(sheet());
      expect(within(sheet()!).getByText("2 of 8 equipped")).toBeTruthy();
      within(sheet()!).getByRole("button", { name: "Jutsu options" });
      close();
      expect(sheet()).toBeNull();
      expect(isInView()).toBe(false);
      expect(isListInReach()).toBe(true);
      expect(document.activeElement).toBe(line());
    }
  });

  it("tells how many of its jutsu cannot be used now", async () => {
    server.rows.push(owned("tide", { equipped: true, requiredLevel: 90 }));
    server.jutsuIds.push("tide");
    await show();
    await waitFor(() =>
      expect(line().getAttribute("aria-label")).toBe(
        "Loadout, 3 of 8 equipped, 1 cannot be used now",
      ),
    );
    expect(line().textContent).toBe("3/8 equipped1");
    expect(line().querySelectorAll(".lucide-lock")).toHaveLength(1);
    const pictures = [...line().querySelectorAll("img")];
    expect(pictures.map((picture) => picture.matches(".grayscale"))).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("opens at its top each time", async () => {
    await show();
    fireEvent.click(line());
    sheet()!.scrollTop = 60;
    press("Close", sheet()!);
    fireEvent.click(line());
    expect(sheet()!.scrollTop).toBe(0);
    // Its first row stays while the slots pass, with the focus clear of it.
    const row = within(sheet()!)
      .getByText("2 of 8 equipped")
      .closest(".flex.items-center");
    expect(row?.className).toContain("@max-[600px]:sticky");
    expect(sheet()!.className).toContain("scroll-pt-");
  });

  it("closes its options with it and gives the focus to its line", async () => {
    await show();
    Object.defineProperty(panel(), "offsetHeight", { value: 300 });
    fireEvent.click(line());
    press("Jutsu options", sheet()!);
    const entry = await screen.findByRole("button", { name: "Export loadout" });
    entry.focus();
    finger.down();
    finger.moveTo(200);
    finger.lift(200);
    expect(sheet()).toBeNull();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Export loadout" })).toBeNull(),
    );
    await waitFor(() => expect(document.activeElement === line()).toBe(true));
    // They do not come back with it either.
    fireEvent.click(line());
    expect(screen.queryByRole("button", { name: "Export loadout" })).toBeNull();
  });

  it("keeps the focus when the jutsu that had it leaves the loadout", async () => {
    const queries = await show();
    fireEvent.click(line());
    slot("quake").focus();
    await changeRows(queries, (rows) =>
      rows.map((row) => (row.jutsuId === "quake" ? { ...row, equipped: false } : row)),
    );
    // Its tile and the line lie under the sheet.
    await waitFor(() => tile("Quake"));
    expect(document.activeElement === sheet()).toBe(true);
  });

  it("goes after a choice that was asked for in it, too", async () => {
    await show();
    fireEvent.click(line());
    fireEvent.contextMenu(slot("quake"));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Change place/ }));
    await waitFor(() => expect(choices()).not.toEqual([]));
    fireEvent.click(slot("fireball"));
    await waitFor(() => expect(slotNames()).toEqual(["Fireball", "Quake"]));
    expect(sheet()).toBeNull();
  });

  it("gives way to the details of a jutsu in it", async () => {
    await show();
    fireEvent.click(line());
    fireEvent.click(slot("quake"));
    expect(sheet()).toBeNull();
    press("Close", details("Quake")!);
    expect(document.activeElement).toBe(line());
  });

  it("comes up by itself to choose a place and goes once it is chosen", async () => {
    fillBar();
    await show();
    press("Equip", await openTile("Gale"));
    expect(details("Gale")).toBeNull();
    expect(within(sheet()!).getByText("Which one does Gale replace?")).toBeTruthy();
    expect(focused()).toBe("worn0");
    pressEscape();
    expect(sheet()).toBeNull();
    expect(focused()).toStartWith("Gale, level 5");
    press("Equip", await openTile("Gale"));
    fireEvent.click(slot("worn2"));
    // It is not left open by the choice, nor by what opened it before.
    expect(sheet()).toBeNull();
    await waitFor(() => expect(status()).toBe("Gale replaces Worn2"));
    await waitFor(() => expect(document.activeElement).toBe(line()));
  });

  it("tells a refusal over the line while the sheet is closed", async () => {
    fillBar();
    answers["jutsu.arrangeLoadout"] = () => ({ success: false, message: "Not now" });
    await show();
    press("Equip", await openTile("Gale"));
    fireEvent.click(slot("worn2"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Gale: Not now");
    expect(bar().contains(alert)).toBe(false);
    await waitFor(() => expect(focused()).toStartWith("Gale, level 5"));
    fireEvent.click(line());
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(within(bar()).getByRole("alert").textContent).toBe("Gale: Not now");
    // Read in the sheet, it is not told over the line again.
    press("Close", sheet()!);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows its places while a jutsu is dragged out of the list", async () => {
    await show();
    await waitFor(() => tile("Gale"));
    // The places come up under the finger, which has not chosen the one there.
    under = slot("quake");
    hold(tile("Gale"));
    expect(follower()).not.toBeNull();
    expect(isInView()).toBe(true);
    expect(sheet()).toBeNull();
    expect(isListInReach()).toBe(true);
    expect(label()).toEqual(["Gale"]);
    await moveTo(slot("quake"), 23);
    expect(label()).toEqual(["Gale"]);
    letGo({ ...touch, x: 23, y: 0 });
    expect(changes()).toEqual([]);
    expect(isInView()).toBe(false);

    hold(tile("Gale"));
    await moveTo(slot("quake"), 24);
    expect(label()).toEqual(["Gale", "Replaces Quake"]);
    drop(touch);
    expect(isInView()).toBe(false);
    await waitFor(() => expect(status()).toBe("Gale replaces Quake"));
    expect(changes()).toEqual([
      { type: "place", jutsuId: "gale", targetJutsuId: "quake" },
    ]);
  });

  it("takes a jutsu out wherever it is let go above the sheet, also without a list there", async () => {
    await show();
    fireEvent.click(line());
    const tab = screen.getByRole("button", { name: "To learn", hidden: true });
    hold(slot("quake"));
    const frame = document.querySelector<HTMLElement>("[data-jutsu-list-drop]")!;
    // It ends where the sheet begins.
    expect(frame.parentElement!.nextElementSibling === panel()).toBe(true);
    await moveTo(tab);
    expect(label()).toEqual(["Quake", "Unequip"]);
    expect(frame.dataset.jutsuListDrop).toBe("over");
    // The sheet itself is no place to leave it.
    await moveTo(panel(), 90);
    expect(label()).toEqual(["Quake"]);
    await moveTo(tab);
    drop(touch);
    await waitFor(() =>
      expect(changes()).toEqual([{ type: "remove", jutsuId: "quake" }]),
    );
    expect(document.querySelector("[data-jutsu-list-drop]")).toBeNull();
    // One from the list has nothing to leave.
    press("Close", sheet()!);
    await waitFor(() => tile("Gale"));
    hold(tile("Gale"));
    expect(document.querySelector("[data-jutsu-list-drop]")).toBeNull();
    await moveTo(tab);
    expect(label()).toEqual(["Gale"]);
    drop(touch);
    expect(changes()).toHaveLength(1);
  });

  it("lets a jutsu be dragged out of the sheet onto the list", async () => {
    await show();
    fireEvent.click(line());
    hold(slot("quake"));
    expect(isListInReach()).toBe(true);
    expect(document.querySelector("[data-jutsu-sheet-shade]")).toBeNull();
    await moveTo(list());
    expect(label()).toEqual(["Quake", "Unequip"]);
    drop(touch);
    await waitFor(() => expect(changes()).toHaveLength(1));
    expect(changes()).toEqual([{ type: "remove", jutsuId: "quake" }]);
    // The player goes on in the sheet.
    expect(sheet()).toBeTruthy();
  });

  /** A finger moves over the open sheet from its first slot. */
  const finger = {
    down: () =>
      fireEvent.touchStart(slot("quake"), {
        touches: [{ clientX: 0, clientY: 0 }],
        changedTouches: [{ clientX: 0, clientY: 0 }],
      }),
    moveTo: (y: number) =>
      fireEvent.touchMove(slot("quake"), {
        touches: [{ clientX: 0, clientY: y }],
        changedTouches: [{ clientX: 0, clientY: y }],
        cancelable: true,
      }),
    lift: (y: number) =>
      fireEvent.touchEnd(slot("quake"), {
        touches: [],
        changedTouches: [{ clientX: 0, clientY: y }],
      }),
  };
  const panel = () => bar().parentElement!;

  it("closes with a pull down and opens again in its place", async () => {
    await show();
    Object.defineProperty(panel(), "offsetHeight", { value: 300 });
    const open = () => {
      fireEvent.click(line());
      expect(sheet()).toBe(panel());
      expect(panel().style.transform).toBe("");
      finger.down();
    };
    // Closed, there is nothing to pull.
    finger.down();
    finger.moveTo(200);
    finger.lift(200);
    expect(panel().style.transform).toBe("");

    open();
    // The page behind stays where it is.
    expect(finger.moveTo(20)).toBe(false);
    expect(panel().style.transform).toBe("translateY(20px)");
    finger.lift(20);
    expect(panel().style.transform).toBe("");
    expect(sheet()).toBeTruthy();

    finger.down();
    finger.moveTo(200);
    expect(panel().style.transform).toBe("translateY(200px)");
    finger.lift(200);
    expect(sheet()).toBeNull();
    expect(isInView()).toBe(false);
    expect(document.activeElement).toBe(line());
    open();
    finger.lift(0);
  });

  it("goes back to its place once a jutsu is dragged out of it", async () => {
    await show();
    fireEvent.click(line());
    vi.useFakeTimers();
    pointer("down", slot("quake"), touch);
    finger.down();
    // The hold allows some 10px, more than a pull needs to set out.
    pointer("move", slot("quake"), { ...touch, y: 9 });
    finger.moveTo(9);
    expect(panel().style.transform).toBe("translateY(9px)");
    act(() => void vi.advanceTimersByTime(280));
    vi.useRealTimers();
    expect(follower()).not.toBeNull();
    finger.moveTo(120);
    expect(panel().style.transform).toBe("");
    finger.moveTo(200);
    finger.lift(200);
    expect(sheet()).toBeTruthy();
    expect(panel().style.transform).toBe("");
    pointer("cancel", document.body, touch);
  });

  it("keeps Tab to itself while it is open", async () => {
    await show();
    fireEvent.click(line());
    const tab = (shiftKey = false) =>
      fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey });
    const first = within(sheet()!).getByRole("button", { name: "Jutsu options" });
    // From the sheet itself backwards as well, which has the focus as it opens.
    expect(tab(true)).toBe(false);
    const last = document.activeElement as HTMLElement;
    expect(last).not.toBe(first);
    expect(sheet()!.contains(last)).toBe(true);
    expect(tab()).toBe(false);
    expect(document.activeElement).toBe(first);
    // Between its ends the browser moves on.
    expect(tab()).toBe(true);
    expect(tab(true)).toBe(false);
    expect(document.activeElement).toBe(last);
    // The menu that opens from it has a way of its own.
    fireEvent.click(first);
    const entry = await screen.findByRole("button", { name: "Export loadout" });
    entry.focus();
    expect(tab()).toBe(true);
    pressEscape();
    // A drag leads out of it.
    hold(slot("quake"));
    last.focus();
    expect(tab()).toBe(true);
    pointer("cancel", document.body, touch);
  });

  it("leaves Escape to a dialog of its menu, which outlives a turned phone", async () => {
    const reports = new Set<(entries: object[]) => void>();
    const restore = swapProperty(
      globalThis,
      "ResizeObserver",
      class {
        constructor(report: (entries: object[]) => void) {
          reports.add(report);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    try {
      await show();
      fireEvent.click(line());
      const ask = async () => {
        press("Jutsu options", bar());
        press("Unequip all jutsu");
        return screen.findByRole("dialog", { name: "Unequip all jutsu" });
      };
      await ask();
      pressEscape();
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Unequip all jutsu" })).toBeNull(),
      );
      expect(sheet()).toBeTruthy();
      await ask();
      act(() => {
        for (const report of reports) report([{ contentRect: { width: 660 } }]);
      });
      expect(line()).toBeNull();
      expect(isInView()).toBe(true);
      expect(screen.getByRole("dialog", { name: "Unequip all jutsu" })).toBeTruthy();
    } finally {
      restore();
    }
  });
});

describe("the lists for training", () => {
  it("have no loadout, and nothing to drag into it", async () => {
    await show();
    press("Train");
    await waitFor(() => tile("Gale"));
    expect(document.querySelector("[data-jutsu-bar]")).toBeNull();
    await dragOver(tile("Gale"), list());
    expect(follower()).toBeNull();
    fireEvent.contextMenu(tile("Gale"));
    expect(screen.queryByRole("menuitem", { name: /^Equip/ })).toBeNull();
    expect(screen.getByRole("menuitem", { name: /^Show details/ })).toBeTruthy();
  });

  it.each([660, NARROW])(
    "tell what became of a change that ends there (%ipx)",
    async (width) => {
      setWidth(width);
      const answer = deferred<void>();
      answers["jutsu.arrangeLoadout"] = () =>
        answer.promise.then(() => ({ success: false, message: "Not now" }));
      await show();
      await waitFor(() => tile("Gale"));
      await dragOver(tile("Gale"), slot("quake"));
      drop();
      press("Train");
      await act(async () => answer.resolve());
      expect((await screen.findByRole("alert")).textContent).toBe("Gale: Not now");
    },
  );
});

describe("the loadout menu", () => {
  let select: (isSelecting: boolean) => void;
  beforeEach(() => {
    vi.spyOn(loadoutSelector, "default" as never).mockImplementation(((props: {
      onSelecting: typeof select;
      renamable: boolean;
      disabled: boolean;
    }) => {
      select = props.onSelecting;
      return (
        <span data-testid="menu" data-disabled={props.disabled}>
          {props.renamable ? "renamable" : "plain"}
        </span>
      );
    }) as never);
    server.user.federalStatus = "GOLD";
  });
  const entry = async (name: string) => {
    press("Jutsu options");
    return screen.queryByRole("button", { name });
  };

  it("stands in the bar of a wide window with its own rename button", async () => {
    await show();
    expect(screen.getAllByTestId("menu")).toHaveLength(1);
    expect(within(bar()).getByTestId("menu").textContent).toBe("renamable");
    expect(await entry("Rename loadout")).toBeNull();
  });

  it("stands once in the page's title row on a phone, with rename in the options", async () => {
    setWidth(NARROW);
    answers["jutsu.renameLoadout"] = () => ({ success: true, message: "Renamed" });
    await show();
    expect(screen.getAllByTestId("menu")).toHaveLength(1);
    expect(screen.getByTestId("menu").textContent).toBe("plain");
    expect(screen.getByTestId("menu").closest("header")).toBeTruthy();
    expect(within(bar()).queryByTestId("menu")).toBeNull();
    press(/^Loadout, /);
    fireEvent.click((await entry("Rename loadout"))!);
    const dialog = await screen.findByRole("dialog", { name: "Rename loadout" });
    const field = within(dialog).getByRole<HTMLInputElement>("textbox", {
      name: "Loadout name",
    });
    expect(field.value).toBe("Main");
    fireEvent.change(field, { target: { value: " Fire " } });
    press("Save name", dialog);
    await waitFor(() =>
      expect(callsOf("jutsu.renameLoadout")).toEqual([{ id: "main", name: "Fire" }]),
    );
  });

  it("keeps its room in the title row of a phone in the lists for training", async () => {
    setWidth(NARROW);
    await show();
    const menu = screen.getByTestId("menu");
    for (const mode of ["Train", "To learn"]) {
      press(mode);
      expect(screen.getByTestId("menu") === menu).toBe(true);
      expect(menu.closest("header")).toBeTruthy();
      // There, though neither seen nor reached.
      expect(menu.closest("[inert].invisible")).toBeTruthy();
    }
    press("Owned");
    expect(screen.getByTestId("menu").closest("[inert], .invisible")).toBeNull();
  });

  it("works in the title row with the slots in view, and so does the training there", async () => {
    setWidth(NARROW);
    server.grounds = { access: false, deniedMessage: "Travel there first." };
    const quake = server.rows.find(({ jutsuId }) => jutsuId === "quake")!;
    quake.trainingStartedAt = new Date();
    quake.finishTraining = new Date(Date.now() + 3_600_000);
    await show();
    press(/^Loadout, /);
    expect(screen.getByTestId("menu").closest("[inert]")).toBeNull();
    const chip = screen.getByRole("button", { name: /^In training: Quake/ });
    expect(chip.closest("[inert]")).toBeNull();
    fireEvent.click(chip);
    const queue = await screen.findByRole("dialog", { name: "Training queue" });
    // The sheet has the keyboard again once the queue is folded up.
    const quakeSheet = screen.queryByRole("dialog", { name: "Loadout" });
    act(() => queue.focus());
    pressEscape();
    await waitFor(() => expect(document.activeElement === quakeSheet).toBe(true));
    expect(screen.queryByRole("dialog", { name: "Training queue" })).toBeNull();
    fireEvent.click(chip);
    // The details take the place of both, so the focus finds its way back after them.
    press(
      /^Quake, in training/,
      await screen.findByRole("dialog", { name: "Training queue" }),
    );
    press("Close", details("Quake")!);
    expect(!!screen.queryByRole("dialog", { name: "Loadout" })).toBe(false);
    expect(document.activeElement).not.toBe(document.body);
  });

  it("gives the focus back to the open sheet, not to its place in the title row", async () => {
    setWidth(NARROW);
    vi.spyOn(loadoutSelector, "default" as never).mockImplementation((() => (
      <button type="button">Main</button>
    )) as never);
    await show();
    const menu = screen.getByRole("button", { name: "Main" });
    menu.focus();
    expect(document.activeElement).toBe(menu);
    press(/^Loadout, /);
    act(() => menu.focus());
    expect(
      document.activeElement === screen.getByRole("dialog", { name: "Loadout" }),
    ).toBe(true);
  });

  it("cannot be used again anywhere before a selection is answered", async () => {
    await show();
    act(() => select(true));
    expect(screen.getByTestId("menu").dataset.disabled).toBe("true");
    // Without its loadout the list for training has no menu, and Owned brings a new one.
    press("Train");
    expect(screen.queryByTestId("menu")).toBeNull();
    press("Owned");
    expect(screen.getByTestId("menu").dataset.disabled).toBe("true");
    act(() => select(false));
    expect(screen.getByTestId("menu").dataset.disabled).toBe("false");
  });

  it("ends a choice and forgets a refusal when another loadout is selected", async () => {
    server.user.federalStatus = "NONE";
    fillBar();
    answers["jutsu.arrangeLoadout"] = () => ({ success: false, message: "Not now" });
    await show();
    await waitFor(() => tile("Gale"));
    await dragOver(tile("Gale"), slot("worn0"));
    drop();
    await waitFor(() => expect(within(bar()).getByRole("alert")).toBeTruthy());
    act(() => select(true));
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => select(false));
    press("Equip", await openTile("Gale"));
    expect(choices()).toHaveLength(8);
    act(() => select(true));
    expect(choices()).toEqual([]);
    await dragOver(slot("worn1"), slot("worn2"));
    expect(follower()).toBeNull();
    drop();
    act(() => select(false));
    expect(choices()).toEqual([]);
  });
});
