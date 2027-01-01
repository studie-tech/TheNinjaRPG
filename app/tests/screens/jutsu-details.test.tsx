import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  act,
  createEvent,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { PortalContainerContext } from "@/components/ui/portal-container";
import { JUTSU_LEVEL_CAP } from "@/drizzle/constants";
import { flushRadixFocus, swapProperty } from "../setup/browserGlobals";
import { makeTag } from "../setup/combat";
import { deferred } from "../setup/deferred";
import {
  answers,
  callsOf,
  closeMyJutsu,
  details,
  openMyJutsu,
  openTile,
  otherDialog,
  owned,
  press,
  pressEscape,
  server,
  show,
  slotNames,
  slots,
  tile,
} from "../setup/myJutsu";

beforeEach(() => {
  openMyJutsu();
  server.user.money = 100_000;
});
afterEach(closeMyJutsu);

/** The name of the opened jutsu. */
const shown = () => document.querySelector("[data-jutsu-details] h2")?.textContent;
/** Where it stands among the others. */
const place = () =>
  document
    .querySelector("[data-jutsu-details] [aria-live]")
    ?.textContent?.replace(/^.*, /, "");
const pressKey = (key: string, target = document.activeElement ?? document.body) =>
  fireEvent.keyDown(target, { key });
const focusedLabel = () => {
  const active = document.activeElement as HTMLElement;
  return active.ariaLabel ?? active.textContent;
};

/** A finger goes down on the open details, takes each step of `way` and is lifted. */
const drag = (panel: HTMLElement, way: [x: number, y: number][]) => {
  Object.defineProperty(panel, "offsetHeight", { value: 600, configurable: true });
  const name = panel.querySelector("h2")!;
  const at = ([x, y]: [number, number]) => [{ clientX: 200 + x, clientY: 200 + y }];
  fireEvent.touchStart(name, { touches: at([0, 0]), changedTouches: at([0, 0]) });
  for (const step of way)
    fireEvent.touchMove(name, { touches: at(step), changedTouches: at(step) });
  fireEvent.touchEnd(name, { touches: [], changedTouches: at(way.at(-1)!) });
};

/** Radix moves the focus a task later, in which answers can arrive as well. */
const settle = () => act(() => flushRadixFocus());

describe("the way through the jutsu", () => {
  beforeEach(() => {
    server.rows = ["mend", "gale", "storm"].map((id) => owned(id));
    server.rows.push(owned("quake", { equipped: true }));
    server.rows.push(owned("fireball", { equipped: true }));
    server.rows.push(owned("titan", { requiredLevel: 90 }));
  });

  it("leads round the list as it is shown, and keeps the focus at the top", async () => {
    await show();
    await openTile("Mend");
    expect(focusedLabel()).toBe("Mend");
    expect(place()).toBe("1 of 3");
    const next = screen.getByRole("button", { name: "Next jutsu" });
    next.focus();
    const seen = [];
    for (let step = 0; step < 3; step++) {
      fireEvent.click(next);
      seen.push(shown());
      expect(document.activeElement).toBe(next);
    }
    // Titan is folded away.
    expect(seen).toEqual(["Gale", "Storm", "Mend"]);
    press("Previous jutsu");
    expect([shown(), place()]).toEqual(["Storm", "3 of 3"]);
    press("Close");
    expect(shown()).toBeUndefined();
    expect(document.activeElement).toBe(tile("Storm"));
  });

  it("follows the loadout from a slot, and the arrow keys", async () => {
    await show();
    fireEvent.click(slots()[0]!);
    expect([shown(), place()]).toEqual(["Quake", "1 of 2"]);
    pressKey("ArrowRight");
    expect(shown()).toBe("Fireball");
    // The name had the focus and is another one now.
    expect(focusedLabel()).toBe("Fireball");
    pressKey("ArrowLeft");
    pressKey("ArrowLeft");
    expect(shown()).toBe("Fireball");
    // With another key they belong to the browser, such as its way back.
    for (const key of ["altKey", "ctrlKey", "metaKey", "shiftKey"])
      fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft", [key]: true });
    expect(shown()).toBe("Fireball");
    pressEscape();
    expect(shown()).toBeUndefined();
    expect(document.activeElement).toBe(slots()[1]!);
  });

  it("leaves the arrow keys to a stepper and to a dialog over it", async () => {
    await show();
    const mend = await openTile("Mend");
    press("Train", mend);
    await waitFor(() => screen.getByRole("group", { name: "Levels at once" }));
    screen.getByRole("button", { name: "One level more" }).focus();
    pressKey("ArrowRight");
    expect(shown()).toBe("Mend");
    press("Cancel", mend);
    press("Forget Mend", mend);
    await screen.findByRole("dialog", { name: "Forget Jutsu" });
    pressKey("ArrowRight");
    pressKey("ArrowRight", document.body);
    expect(shown()).toBe("Mend");
  });

  it("goes on with a swipe that sets out sideways, wherever the text is scrolled to", async () => {
    await show();
    const panel = await openTile("Mend");
    const body = panel.querySelector("h2")!.closest<HTMLElement>(".overflow-y-auto")!;
    for (const scrolled of [0, 40]) {
      body.scrollTop = scrolled;
      drag(panel, [[-60, 0]]);
      drag(panel, [[-90, 80]]);
      // A curved scroll ends far to the side, too.
      drag(panel, [
        [-3, -12],
        [-120, -30],
      ]);
      expect(shown()).toBe("Mend");
      drag(panel, [
        [3, 12],
        [120, 30],
      ]);
      expect(shown()).toBe("Mend");
      // A first move this small says nothing yet.
      drag(panel, [
        [-1, 4],
        [-12, 5],
        [-90, 10],
      ]);
      expect(shown()).toBe("Gale");
      body.scrollTop = scrolled;
      drag(panel, [[90, 10]]);
      expect(shown()).toBe("Mend");
    }
  });

  it("goes on for one finger only, whose touch the browser leaves to it", async () => {
    await show();
    const name = (await openTile("Mend")).querySelector("h2")!;
    const at = (x: number) => ({ clientX: 200 + x, clientY: 200 });
    const lift = () =>
      fireEvent.touchEnd(name, { touches: [], changedTouches: [at(-120)] });
    fireEvent.touchStart(name, { touches: [at(0)], changedTouches: [at(0)] });
    fireEvent.touchStart(name, { touches: [at(0), at(50)], changedTouches: [at(50)] });
    lift();
    fireEvent.touchStart(name, { touches: [at(0)], changedTouches: [at(0)] });
    fireEvent.touchCancel(name, { touches: [], changedTouches: [at(-120)] });
    lift();
    expect(shown()).toBe("Mend");
  });

  it("leads on to what cannot be used now only while that is unfolded", async () => {
    await show();
    press(/^Cannot use now \(/);
    await openTile("Mend");
    expect(place()).toBe("1 of 4");
    press("Previous jutsu");
    expect([shown(), place()]).toEqual(["Titan", "4 of 4"]);
  });

  it("closes when a finger pulls it down far or fast enough, only as a sheet", async () => {
    await show();
    const pull = async (
      way: number,
      { ms = 1000, bottom = window.innerHeight, scrolled = 0, sideways = 0 } = {},
    ) => {
      const panel = await openTile("Mend");
      const name = panel.querySelector("h2")!;
      Object.defineProperty(panel, "offsetHeight", { value: 600, configurable: true });
      panel.getBoundingClientRect = () => ({ bottom }) as DOMRect;
      const body = name.closest<HTMLElement>(".overflow-y-auto")!;
      body.scrollTop = scrolled;
      const at = (type: string, y: number, timeStamp: number) => {
        const touch = { clientX: 200 + (y ? sideways : 0), clientY: 200 + y };
        const event = createEvent[type as "touchStart"](name, {
          touches: type === "touchEnd" ? [] : [touch],
          changedTouches: [touch],
        });
        Object.defineProperty(event, "timeStamp", { value: timeStamp });
        fireEvent(name, event);
      };
      at("touchStart", 0, 1);
      at("touchMove", way / 2, ms / 2);
      at("touchMove", way, ms);
      const moved = panel.style.transform;
      at("touchEnd", way, 1 + ms);
      const isClosed = !shown();
      const left = panel.style.transform;
      if (!isClosed) {
        press("Close", panel);
        await waitFor(() => expect(shown()).toBeUndefined());
      }
      return { isClosed, moved, left };
    };
    expect(await pull(200)).toMatchObject({
      isClosed: true,
      moved: "translateY(200px)",
    });
    expect(await pull(60, { ms: 80 })).toMatchObject({ isClosed: true });
    // Let go early, it goes back up.
    expect(await pull(60)).toEqual({
      isClosed: false,
      moved: "translateY(60px)",
      left: "",
    });
    const stays = { isClosed: false, moved: "", left: "" };
    expect(await pull(200, { bottom: window.innerHeight - 100 })).toEqual(stays);
    expect(await pull(200, { scrolled: 30 })).toEqual(stays);
    expect(await pull(200, { sideways: 300 })).toMatchObject({ isClosed: false });
    expect(await pull(-200)).toEqual(stays);
  });

  it("closes with a pull down where the game's layer ends above the window's edge", async () => {
    const layer = document.createElement("div");
    document.body.append(layer);
    const bottom = window.innerHeight - 60;
    layer.getBoundingClientRect = () => ({ left: 0, top: 57, bottom }) as DOMRect;
    try {
      await show({
        page: async () => {
          const { MyJutsuScreen } = await import("@/screens/jutsus/MyJutsuScreen");
          return (
            <PortalContainerContext value={layer}>
              <MyJutsuScreen />
            </PortalContainerContext>
          );
        },
      });
      const panel = await openTile("Mend");
      expect(layer.contains(panel)).toBe(true);
      // Standing in the middle of the layer, it is no sheet.
      panel.getBoundingClientRect = () => ({ bottom: bottom - 20 }) as DOMRect;
      drag(panel, [[0, 300]]);
      expect(shown()).toBe("Mend");
      panel.getBoundingClientRect = () => ({ bottom }) as DOMRect;
      drag(panel, [[0, 300]]);
      expect(shown()).toBeUndefined();
    } finally {
      await closeMyJutsu();
      layer.remove();
    }
  });

  it("takes one touch for one gesture, by the way it sets out", async () => {
    await show();
    const panel = await openTile("Mend");
    panel.getBoundingClientRect = () => ({ bottom: window.innerHeight }) as DOMRect;
    // Down first, then far to the side: a pull that comes to nothing.
    drag(panel, [
      [2, 12],
      [120, 35],
    ]);
    expect([shown(), panel.style.transform]).toEqual(["Mend", ""]);
    // To the side first: a swipe, which a way down does not turn into a pull.
    drag(panel, [
      [-12, 2],
      [-40, 300],
    ]);
    expect([shown(), panel.style.transform]).toEqual(["Mend", ""]);
    drag(panel, [
      [-12, 2],
      [-120, 45],
    ]);
    expect([shown(), panel.style.transform]).toEqual(["Gale", ""]);
    // A quick pull closes it and goes on to no other jutsu.
    drag(panel, [
      [2, 12],
      [120, 60],
    ]);
    expect(shown()).toBeUndefined();
  });

  it("leaves a finger on a dialog over the details to that dialog", async () => {
    await show();
    const mend = await openTile("Mend");
    mend.getBoundingClientRect = () => ({ bottom: window.innerHeight }) as DOMRect;
    press("Forget Mend", mend);
    const question = await screen.findByRole("dialog", { name: "Forget Jutsu" });
    drag(question, [
      [-12, 2],
      [-120, 10],
    ]);
    drag(question, [[0, 300]]);
    expect([shown(), mend.style.transform]).toEqual(["Mend", ""]);
    expect(question.isConnected).toBe(true);
  });

  it("brings the tile of the jutsu gone on to into view as the details close", async () => {
    const seen: (string | undefined)[] = [];
    const restore = swapProperty(
      HTMLElement.prototype,
      "scrollIntoView",
      function (this: HTMLElement) {
        seen.push(this.dataset.jutsuTile);
      },
    );
    try {
      await show();
      await openTile("Mend");
      press("Close");
      expect(seen).toEqual([]);
      await openTile("Mend");
      press("Next jutsu");
      press("Close");
      expect(seen).toEqual(["gale"]);
    } finally {
      restore();
    }
  });

  it("asks what a jutsu evolves into only where the player stays", async () => {
    server.evolutions = [owned("typhoon", { parentJutsuId: "gale" }).jutsu];
    const asked = () =>
      callsOf("jutsu.getEvolutions").map(
        (input) => (input as { jutsuId: string }).jutsuId,
      );
    await show();
    await openTile("Mend");
    await waitFor(() => screen.getByRole("group", { name: "Evolutions" }));
    press("Next jutsu");
    press("Next jutsu");
    press("Previous jutsu");
    expect(screen.queryByRole("group", { name: "Evolutions" })).toBeNull();
    await waitFor(() => screen.getByRole("group", { name: "Evolutions" }));
    expect([shown(), ...asked()]).toEqual(["Gale", "mend", "gale"]);
    // It comes over the other buttons, which stay where they are.
    const [first, second] = [
      ...document.querySelectorAll("[data-jutsu-details] fieldset"),
    ].map((group) => group.getAttribute("aria-label"));
    expect([first, second]).toEqual(["Evolutions", "Actions"]);
    // The open Train bar needs no room for it.
    const hasRow = () =>
      !!screen.queryByRole("group", { name: "Evolutions", hidden: true });
    press("Train", details("Gale")!);
    expect(hasRow()).toBe(false);
    press("Cancel", details("Gale")!);
    expect(hasRow()).toBe(true);
    press("Close");
    // The lists for training offer none, but name them among all details.
    press("Train");
    await openTile("Storm");
    await waitFor(() => screen.getByText("Evolves into"));
    expect(asked()).toEqual(["mend", "gale", "storm"]);
  });

  it("remembers the place of a jutsu that was equipped meanwhile", async () => {
    await show();
    const panel = await openTile("Gale");
    press("Equip", panel);
    await waitFor(() => within(panel).getByRole("button", { name: "Unequip" }));
    expect(place()).toBe("2 of 3");
    press("Next jutsu");
    expect([shown(), place()]).toEqual(["Storm", "2 of 2"]);
  });

  it("has no way where the jutsu stands alone", async () => {
    server.rows = [owned("gale")];
    server.jutsuIds = [];
    await show();
    await openTile("Gale");
    expect(screen.queryByRole("button", { name: "Next jutsu" })).toBeNull();
    pressKey("ArrowRight");
    expect(shown()).toBe("Gale");
  });

  it("says everything about a jutsu without another press", async () => {
    server.rows[1]!.jutsu.description = "<p>A cutting wind.</p>";
    await show();
    await openTile("Mend");
    press("Next jutsu");
    const all = within(screen.getByRole("region", { name: "All details" }));
    expect(all.getByText("A cutting wind.")).toBeTruthy();
    expect(all.getByText("250 of 1,000 XP")).toBeTruthy();
  });
});

describe("training an owned jutsu", () => {
  const start = () =>
    screen.getByRole<HTMLButtonElement>("button", { name: /^Start training/ });
  const values = () =>
    screen.queryAllByText("better:").map((word) => word.parentElement?.textContent);

  it("shows the values of the next level only while the player looks at it", async () => {
    await show();
    const gale = await openTile("Gale");
    expect(values()).toEqual([]);
    const train = within(gale).getByRole("button", { name: "Train" });
    const body = gale.querySelector<HTMLElement>(".overflow-y-auto")!;
    body.scrollTop = 80;
    expect(screen.queryByRole("button", { name: /^Start training/ })).toBeNull();
    press("Train", gale);
    expect(train.getAttribute("aria-expanded")).toBe("true");
    // What changes stands at the top.
    expect(body.scrollTop).toBe(0);
    await waitFor(() => within(gale).getByText("Train to level 6"));
    expect(values()).toEqual(["▲ better: 36"]);
    // The buttons under it are out of reach, and stay where they are.
    expect(screen.queryByRole("button", { name: "Equip" })).toBeNull();
    press("One level more", gale);
    expect(values()).toEqual(["▲ better: 37"]);
    const cancel = within(gale).getByRole("button", { name: "Cancel" });
    cancel.focus();
    fireEvent.click(cancel);
    expect(values()).toEqual([]);
    expect(document.activeElement).toBe(train);
    expect(screen.getByRole("button", { name: "Equip" })).toBeTruthy();
    // What was chosen is forgotten.
    press("Train", gale);
    expect(values()).toEqual(["▲ better: 36"]);
    press("Train", gale);
    expect(values()).toEqual([]);
  });

  it("closes once it has started and says when the level is done", async () => {
    answers["jutsu.startTraining"] = () => {
      server.rows = server.rows.map((row) =>
        row.jutsuId === "gale"
          ? {
              ...row,
              level: row.level + 1,
              trainingStartedAt: new Date(),
              finishTraining: new Date(Date.now() + 1_800_000),
            }
          : row,
      );
      return {
        success: true,
        message: "Started",
        userPatch: {},
        data: { money: 1, questData: null },
      };
    };
    await show();
    const gale = await openTile("Gale");
    press("Train", gale);
    await waitFor(() => expect(start().disabled).toBe(false));
    start().focus();
    fireEvent.click(start());
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^Start training/ })).toBeNull(),
    );
    expect(shown()).toBe("Gale");
    expect(within(gale).getByText(/6 at (\w+ )?\d\d:\d\d$/)).toBeTruthy();
    expect(within(gale).getByText("Level 5")).toBeTruthy();
    expect(focusedLabel()).toBe("Train");
  });

  it("stays open with the reason when it is refused", async () => {
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.startTraining"] = () => answer.promise;
    await show();
    const gale = await openTile("Gale");
    press("Train", gale);
    await waitFor(() => expect(start().disabled).toBe(false));
    const button = start();
    button.focus();
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    // Browsers take the focus from a button once it is disabled.
    button.blur();
    await act(async () => answer.resolve({ success: false, message: "Asleep" }));
    await waitFor(() =>
      expect(within(gale).getByRole("alert").textContent).toBe("Asleep"),
    );
    expect(document.activeElement).toBe(start());
    press("Next jutsu");
    expect(screen.queryByText("Asleep")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Start training/ })).toBeNull();
  });

  it.each([
    [19, {}, ["Train"], []],
    [20, {}, [], ["Fully trained"]],
    [24, {}, [], ["Fully trained"]],
    [25, {}, [], ["Max"]],
    [25, { requiredRank: "ELITE JONIN" }, [], ["Fully trained"]],
  ] as const)(
    "is offered below the cap, else says how far it is: level %i",
    async (level, jutsu, buttons, words) => {
      server.rows = [owned("gale", { level, ...jutsu })];
      server.jutsuIds = [];
      await show();
      const gale = await openTile("Gale");
      expect(
        within(gale)
          .queryAllByRole("button", { name: "Train" })
          .map((button) => button.textContent),
      ).toEqual([...buttons]);
      expect(
        within(gale)
          .queryAllByText(/^(Max|Fully trained)$/)
          .map((word) => word.textContent),
      ).toEqual([...words]);
    },
  );

  it("says beforehand when no level makes it stronger", async () => {
    const flat = { effects: [makeTag("heal", { power: 10, powerPerLevel: 0 })] };
    server.rows = [
      owned("mend", flat),
      owned("gale"),
      owned("wind", { ...flat, level: 20 }),
    ];
    server.jutsuIds = [];
    await show();
    const isTold = () => !!screen.queryByText("Training won't make it stronger");
    await openTile("Mend");
    expect(isTold()).toBe(true);
    press("Next jutsu");
    expect([shown(), isTold()]).toEqual(["Gale", false]);
    press("Next jutsu");
    expect([shown(), isTold()]).toEqual(["Wind", false]);
  });

  it("tells it apart when higher levels only worsen its drawback", async () => {
    const recoil = { power: 10, powerPerLevel: 1, rounds: 2, target: "SELF" as const };
    server.rows = [owned("mend", { effects: [makeTag("recoil", recoil)] })];
    server.jutsuIds = [];
    await show();
    const mend = await openTile("Mend");
    const note = within(mend).getByText("Training won't make it stronger");
    expect(note.parentElement?.textContent).toEndWith(
      "Higher levels only make its drawback stronger.",
    );
    expect(screen.queryByText(/same at every level/)).toBeNull();
    press("Train", mend);
    const worse = await waitFor(() => within(mend).getByText("worse:"));
    // Its number rises all the same.
    expect(worse.parentElement?.textContent).toBe("▲ worse: 16%");
  });

  it("says it before learning only once more than the first level is chosen", async () => {
    server.catalogue = [
      [owned("spark", { effects: [makeTag("heal", { powerPerLevel: 0 })] }).jutsu],
    ];
    await show();
    press("To learn");
    const spark = await openTile("Spark");
    const isTold = () => !!within(spark).queryByText("Training won't make it stronger");
    await waitFor(() => within(spark).getByText("Learn it"));
    expect(isTold()).toBe(false);
    fireEvent.click(
      await within(spark).findByRole("button", { name: "One level more" }),
    );
    expect(isTold()).toBe(true);
    press("One level less", spark);
    expect(isTold()).toBe(false);
  });

  it("shows the classic view once asked for, also for the next jutsu and next time", async () => {
    server.evolutions = [owned("typhoon", { parentJutsuId: "mend" }).jutsu];
    await show();
    await openTile("Mend");
    const toggle = () => screen.getByRole("switch", { name: "Classic view" });
    expect(screen.queryByText(/^Effect 1/)).toBeNull();
    fireEvent.click(toggle());
    expect(screen.getByText(/^Effect 1/)).toBeTruthy();
    expect(screen.getByText("250 of 1,000 XP")).toBeTruthy();
    expect(screen.queryByText("Needs rank")).toBeNull();
    await waitFor(() => screen.getByText("Evolutions"));
    press("Next jutsu");
    expect(screen.getByText(/^Effect 1/)).toBeTruthy();
    press("Close");
    await openTile("Mend");
    expect(toggle().ariaChecked).toBe("true");
    fireEvent.click(toggle());
    expect(screen.getByText("Needs rank")).toBeTruthy();
  });

  it("does not call a bloodline unknown while its name is being read", async () => {
    server.rows = [owned("gale", { bloodlineId: "storm" })];
    server.jutsuIds = [];
    const names = deferred<{ id: string; name: string }[]>();
    answers["bloodline.getAllNames"] = () => names.promise;
    await show();
    const row = within(await openTile("Gale")).getByText("Needs bloodline");
    expect(row.nextElementSibling?.textContent).toBe("…");
    await act(async () => names.resolve([{ id: "storm", name: "Storm Eyes" }]));
    await waitFor(() => expect(row.nextElementSibling?.textContent).toBe("Storm Eyes"));
  });

  it("names the cap of the Training Grounds for Elite Jonin jutsu", async () => {
    server.rows = [owned("gale", { requiredRank: "ELITE JONIN" })];
    server.rows[0]!.equipped = true;
    server.jutsuIds = ["gale"];
    await show();
    fireEvent.click(slots()[0]!);
    expect(screen.getByText(/^Elite Jonin jutsu take/).textContent).toEndWith(
      `Training Grounds cap: level ${JUTSU_LEVEL_CAP}.`,
    );
  });
});

describe("the lists for training", () => {
  it("offer training alone, with the next level at once", async () => {
    await show();
    press("Train");
    const quake = await openTile("Quake");
    expect(within(quake).queryByRole("group", { name: "Actions" })).toBeNull();
    expect(within(quake).queryByRole("button", { name: /equip/i })).toBeNull();
    await waitFor(() => within(quake).getByText("To level 13"));
    expect(within(quake).getByText("better:").parentElement?.textContent).toBe(
      "▲ better: 43",
    );
    expect(
      within(quake).getByRole("button", { name: /^Train to level 13, / }).textContent,
    ).toBe("Train");
  });

  it("still open the dialog that a menu asks for, and go on from there", async () => {
    server.rows = [owned("gale", { level: 12 }), owned("mend", { level: 3 })];
    server.jutsuIds = [];
    await show();
    press("Train");
    await waitFor(() => tile("Gale"));
    fireEvent.contextMenu(tile("Gale"));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Transfer levels/ }));
    await screen.findByRole("dialog", { name: "Transfer levels" });
    await settle();
    pressEscape();
    await waitFor(() => expect(!!otherDialog()).toBe(false));
    await settle();
    expect(shown()).toBe("Gale");
    expect(focusedLabel()).toBe("Transfer levels");
    // Training is offered beside it, as in the list of owned jutsu.
    press("Train", details("Gale")!);
    expect(screen.getByRole("button", { name: /^Start training/ })).toBeTruthy();
    press("Next jutsu");
    expect(screen.queryByRole("group", { name: "Actions" })).toBeNull();
  });
});

describe("the dialog", () => {
  it("makes room for the slots while a place is chosen", async () => {
    await show();
    fireEvent.click(slots()[0]!);
    press("Move", details("Quake")!);
    expect(shown()).toBeUndefined();
    await waitFor(() =>
      expect(document.activeElement?.hasAttribute("data-jutsu-choice")).toBe(true),
    );
    fireEvent.click(document.activeElement!);
    await waitFor(() => expect(slotNames()).toEqual(["Fireball", "Quake"]));
    expect(callsOf("jutsu.arrangeLoadout")).toHaveLength(1);
  });

  it("goes to the name when a button in it that had the focus is gone", async () => {
    server.rows = [owned("gale", { level: 10 }), owned("mend", { level: 3 })];
    server.jutsuIds = [];
    answers["jutsu.transferLevel"] = () => ({
      success: true,
      message: "Levels moved",
      transfer: {
        fromUserJutsuId: "row-gale",
        fromLevel: 10,
        toUserJutsuId: "row-mend",
        toLevel: 3,
        levels: 1,
      },
    });
    await show();
    press("Transfer levels", await openTile("Gale"));
    const dialog = await screen.findByRole("dialog", { name: "Transfer levels" });
    press(/^Mend, level 3/, dialog);
    press("Transfer 1 level", dialog);
    await waitFor(() => expect(!!otherDialog()).toBe(false));
    await settle();
    // Below level 10 there is nothing more to give.
    expect(screen.queryByRole("button", { name: "Transfer levels" })).toBeNull();
    expect(focusedLabel()).toBe("Gale");
  });

  it("says who joins the player, for how long and how strong", async () => {
    server.rows = [
      owned("gale", {
        effects: [
          makeTag("summon", {
            aiId: "snake",
            aiHp: 1500,
            power: 40,
            powerPerLevel: 0.4,
            rounds: 4,
          }),
        ],
      }),
      owned("mend", { effects: [makeTag("clone", { power: 100, rounds: 2 })] }),
    ];
    server.jutsuIds = [];
    await show();
    const facts = () =>
      [...document.querySelectorAll('[aria-label="What it does"] dl > div')].map(
        (fact) => fact.textContent,
      );
    const gale = await openTile("Gale");
    expect(within(gale).getByText("An ally joins you in battle")).toBeTruthy();
    expect(facts()).toEqual(["Health1,500", "Power42%", "Stays for4 rounds"]);
    // The round of the cast comes on top of the four.
    expect(
      within(gale).getByText(/It has your level and acts on its own/).textContent,
    ).toBe(
      "+0.4% per level. Current round and the next 4. It has your level and acts on its own",
    );
    press("Next jutsu");
    expect(screen.getByText("A copy of you joins you in battle")).toBeTruthy();
    expect(facts()).toEqual(["Power100%", "Stays for2 rounds"]);
  });
});
