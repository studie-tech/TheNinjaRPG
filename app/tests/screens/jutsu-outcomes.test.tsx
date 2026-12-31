import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { onlineManager, type QueryKey } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { PortalContainerContext } from "@/components/ui/portal-container";
import {
  COST_EXTRA_JUTSU_SLOT,
  JUTSU_TRANSFER_COST,
  JUTSU_TRANSFER_FREE,
} from "@/drizzle/constants";
import * as uploadButton from "@/layout/LazyUploadButton";
import { flushRadixFocus } from "../setup/browserGlobals";
import { makeTag } from "../setup/combat";
import { deferred } from "../setup/deferred";
import {
  alerts,
  answers,
  bar,
  callsOf,
  closeMyJutsu,
  details,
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
import { testApi } from "../setup/trpc";

const userKey = getQueryKey(testApi.profile.getUser, undefined, "query");

beforeEach(openMyJutsu);
afterEach(closeMyJutsu);

const refusing = (message: string) => () => ({ success: false, message });

/** Whether something is told anywhere, or in one part of the window. */
const isTold = (message: string, part = document.body) =>
  !!within(part).queryByText(message);
const alert = () => document.querySelector("[role=alert]")!;
/** Which jutsu or control has the focus. */
const focused = () => {
  const { dataset, tagName, ariaLabel } = document.activeElement as HTMLElement;
  return dataset.jutsuTile ?? dataset.jutsuSlot ?? ariaLabel ?? tagName;
};

/** Opens the dialog from the details and moves one level from Gale to Mend. */
const transferOneLevel = async (beforePress = () => {}) => {
  press("Transfer levels", details("Gale") ?? (await openTile("Gale")));
  const dialog = await screen.findByRole("dialog", { name: "Transfer levels" });
  press(/^Mend, level 3/, dialog);
  beforePress();
  press("Transfer 1 level", dialog);
  await waitFor(() => expect(callsOf("jutsu.transferLevel")).toHaveLength(1));
};
/** The log of a player without a free transfer left. */
const usedUpTransfers = () =>
  Array.from({ length: JUTSU_TRANSFER_FREE.NONE }, () => ({
    changes: ["Used free transfer."],
    createdAt: new Date(),
  }));
const ownTwoToTransfer = () => {
  server.rows = [owned("gale", { level: 12 }), owned("mend", { level: 3 })];
  server.jutsuIds = [];
};

describe("what became of a change", () => {
  it("tells a refusal read in the details nowhere else, however they close", async () => {
    answers["jutsu.arrangeLoadout"] = refusing("Too many stuns");
    answers["jutsu.forget"] = () => {
      server.rows = server.rows.filter((row) => row.jutsuId !== "gale");
      return { success: true, message: "Forgotten" };
    };
    await show();
    const equip = async () => {
      const panel = await openTile("Gale");
      press("Equip", panel);
      await waitFor(() => within(panel).getByText("Too many stuns"));
      return panel;
    };
    await equip();
    press("Close", details("Gale")!);
    expect(isTold("Too many stuns")).toBe(false);
    // It does not come back with its jutsu either.
    expect(isTold("Too many stuns", await openTile("Gale"))).toBe(false);
    press("Close", details("Gale")!);
    press("Forget Gale", await equip());
    const dialog = await screen.findByRole("dialog", { name: "Forget Jutsu" });
    press("Forget jutsu", dialog);
    await waitFor(() => expect(!!details("Gale")).toBe(false));
    expect(isTold("Too many stuns")).toBe(false);
  });

  it.each([
    ["equip", "Owned", "Equip", "jutsu.arrangeLoadout"],
    ["training", "Train", /^Train to level/, "jutsu.startTraining"],
  ] as const)(
    "tells a late refusal (%s) in the open details, naming its jutsu at another one",
    async (_case, mode, button, path) => {
      server.user.money = 100_000;
      server.rows = ["mend", "gale", "storm"].map((id) => owned(id));
      server.jutsuIds = [];
      server.favorites = [];
      const answer = deferred<{ success: boolean; message: string }>();
      answers[path] = () => answer.promise;
      await show();
      if (mode !== "Owned") press(mode);
      const panel = await openTile("Mend");
      fireEvent.click(
        await waitFor(() => within(panel).getByRole("button", { name: button })),
      );
      await waitFor(() => expect(callsOf(path)).toHaveLength(1));
      press("Next jutsu");
      await act(async () => answer.resolve({ success: false, message: "Not now" }));
      await waitFor(() => expect(alerts()).toEqual(["Mend: Not now"]));
      expect(details("Gale")!.contains(alert())).toBe(true);
      // It goes on with a player who steps quickly, until its own jutsu was left.
      press("Next jutsu");
      expect(!!details("Storm")).toBe(true);
      expect(alerts()).toEqual(["Mend: Not now"]);
      press("Next jutsu");
      expect(!!details("Mend")).toBe(true);
      expect(alerts()).toEqual(["Not now"]);
      press("Next jutsu");
      expect(alerts()).toEqual([]);
    },
  );

  it("names a refused jutsu that is not learned", async () => {
    server.user.money = 100_000;
    server.catalogue = [[owned("spark").jutsu, owned("wave").jutsu]];
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.startTraining"] = () => answer.promise;
    await show();
    press("To learn");
    const spark = await openTile("Spark");
    fireEvent.click(
      await waitFor(() => within(spark).getByRole("button", { name: /^Learn, / })),
    );
    press("Next jutsu");
    await act(async () => answer.resolve({ success: false, message: "Not now" }));
    await waitFor(() => expect(alerts()).toEqual(["Spark: Not now"]));
  });

  it("names a refused jutsu also once it was forgotten elsewhere", async () => {
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.arrangeLoadout"] = () => answer.promise;
    const queries = await show();
    press("Equip", await openTile("Gale"));
    press("Previous jutsu");
    await act(async () => {
      server.rows = server.rows.filter(({ jutsuId }) => jutsuId !== "gale");
      answer.resolve({ success: false, message: "Not now" });
    });
    await waitFor(() => expect(alerts()).toEqual(["Gale: Not now"]));
    await act(async () => void (await queries.refetchQueries()));
    await waitFor(() =>
      expect(document.querySelector('[data-jutsu-tile="gale"]')).toBeNull(),
    );
    expect(alerts()).toEqual(["Gale: Not now"]);
  });

  it("does not repeat a refusal of another jutsu once the details close", async () => {
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.arrangeLoadout"] = () => answer.promise;
    await show();
    press("Equip", await openTile("Gale"));
    press("Previous jutsu");
    await act(async () => answer.resolve({ success: false, message: "Not now" }));
    await waitFor(() => expect(alerts()).toEqual(["Gale: Not now"]));
    press("Close", details("Mend")!);
    expect(alerts()).toEqual([]);
    await openTile("Mend");
    expect(alerts()).toEqual([]);
  });

  it("tells it at the loadout when the details were closed before", async () => {
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.arrangeLoadout"] = () => answer.promise;
    await show();
    press("Equip", await openTile("Gale"));
    press("Close", details("Gale")!);
    await act(async () => answer.resolve({ success: false, message: "Not now" }));
    await waitFor(() => expect(isTold("Gale: Not now", bar())).toBe(true));
    expect(alerts()).toEqual(["Gale: Not now"]);
    // Opening a jutsu is going on from it.
    await openTile("Mend");
    expect(alerts()).toEqual([]);
  });

  it("is over at the loadout once a place is chosen or its sheet closes", async () => {
    server.user.money = 100_000;
    const worn = Array.from({ length: 8 }, (_, index) =>
      owned(`worn${index}`, { equipped: true }),
    );
    server.rows = [...worn, owned("gale")];
    server.jutsuIds = worn.map(({ jutsuId }) => jutsuId);
    setWidth(NARROW);
    await show();
    const refuse = async () => {
      const answer = deferred<{ success: boolean; message: string }>();
      answers["jutsu.startTraining"] = () => answer.promise;
      const panel = await openTile("Gale");
      press("Train", panel);
      fireEvent.click(
        await waitFor(() => within(panel).getByRole("button", { name: /^Start/ })),
      );
      press("Close", panel);
      await act(async () => answer.resolve({ success: false, message: "Asleep" }));
      await waitFor(() => expect(alerts()).toEqual(["Gale: Asleep"]));
    };
    await refuse();
    press(/^Loadout, /);
    expect(bar().contains(alert())).toBe(true);
    press("Close", bar());
    expect(alerts()).toEqual([]);

    await refuse();
    fireEvent.contextMenu(tile("Gale"));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Equip/ }));
    await waitFor(() => within(bar()).getByText("Which one does Gale replace?"));
    press("Cancel", bar());
    expect(alerts()).toEqual([]);
  });

  it("stands on the Train bar while that covers the other buttons", async () => {
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.arrangeLoadout"] = () => answer.promise;
    await show();
    const panel = await openTile("Gale");
    press("Equip", panel);
    press("Train", panel);
    await act(async () => answer.resolve({ success: false, message: "Not now" }));
    await waitFor(() => expect(alerts()).toEqual(["Not now"]));
    expect(alert().closest("[inert]") === null).toBe(true);
    press("Cancel", panel);
    expect(alerts()).toEqual(["Not now"]);
    expect(alert().closest("[inert]") === null).toBe(true);
  });

  it("is told while the jutsu gone on to is still being read, and when that fails", async () => {
    server.user.money = 100_000;
    server.capacity = 5;
    const storm = {
      id: "wait-1",
      jutsuId: "storm",
      name: "Storm",
      image: null,
      reservedRyo: 1000,
      level: 1,
      durationSeconds: 3600,
      startsAt: new Date(Date.now() + 3_600_000),
      finishesAt: new Date(Date.now() + 7_200_000),
    };
    server.waiting = [storm];
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.cancelQueuedTraining"] = () => answer.promise;
    const read = deferred<void>();
    answers["jutsu.get"] = () =>
      read.promise.then(() => {
        throw new Error("down");
      });
    await show();
    press("Train");
    fireEvent.click(await screen.findByRole("button", { name: /^Remove Storm/ }));
    press(/^Storm, level 1/);
    expect(!!screen.getByText("Loading jutsu")).toBe(true);
    await act(async () => answer.resolve({ success: false, message: "Not now" }));
    await waitFor(() => expect(alerts()).toEqual(["Not now"]));
    const dialog = document.querySelector("[data-jutsu-details]")!;
    expect(dialog.contains(alert())).toBe(true);
    await act(async () => read.resolve());
    await waitFor(() => screen.getByText("This jutsu could not be loaded."));
    expect(isTold("Not now", dialog as HTMLElement)).toBe(true);
  });

  it("stays silent at another jutsu when a training has started", async () => {
    server.user.money = 100_000;
    const answer = deferred<object>();
    answers["jutsu.startTraining"] = () => answer.promise;
    await show();
    press("Train");
    const gale = await openTile("Gale");
    fireEvent.click(
      await waitFor(() =>
        within(gale).getByRole("button", { name: /^Train to level/ }),
      ),
    );
    press("Next jutsu");
    const message = "You started training: Gale";
    await act(async () =>
      answer.resolve({
        success: true,
        message,
        userPatch: {},
        data: { money: 1, questData: null },
      }),
    );
    const open = document.querySelector<HTMLElement>("[data-jutsu-details]")!;
    await waitFor(() => expect(screen.queryAllByText(message)).not.toEqual([]));
    expect(isTold(message, open)).toBe(false);
  });

  it.each([
    ["Not enough reputation points", refusing("Not enough reputation points")],
    [
      "Levels moved",
      () => ({
        success: true,
        message: "Levels moved",
        transfer: {
          fromUserJutsuId: "row-gale",
          fromLevel: 12,
          toUserJutsuId: "row-mend",
          toLevel: 3,
          levels: 1,
        },
      }),
    ],
  ])(
    "does not repeat a transfer that was reported in the details: %s",
    async (message, answer) => {
      ownTwoToTransfer();
      answers["jutsu.transferLevel"] = answer;
      await show();
      await transferOneLevel();
      await waitFor(() => within(details("Gale")!).getByText(message));
      pressEscape();
      await waitFor(() => expect(!!otherDialog()).toBe(false));
      if (details("Gale")) press("Close", details("Gale")!);
      expect(!!details("Gale")).toBe(false);
      expect(isTold(message)).toBe(false);
    },
  );
});

describe("what is told of a transfer or evolution", () => {
  /** Moves a level and leaves its details open with the answer in them. */
  const transferred = async (message: string) => {
    server.user.money = 100_000;
    server.rows = [owned("gale", { level: 12 }), owned("mend", { level: 3 })];
    server.jutsuIds = [];
    answers["jutsu.transferLevel"] = refusing(message);
    await show();
    await transferOneLevel();
    await waitFor(() => expect(!!otherDialog()).toBe(false));
    expect(isTold(message, details("Gale")!)).toBe(true);
  };

  it("stands there like any other refusal, and a success in its box", async () => {
    await transferred("Too late");
    expect(alerts()).toEqual(["Too late"]);
    expect(alert().tagName).toBe("P");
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
    press("Transfer levels", details("Gale")!);
    const dialog = await screen.findByRole("dialog", { name: "Transfer levels" });
    press(/^Mend, level 3/, dialog);
    press("Transfer 1 level", dialog);
    const told = await within(details("Gale")!).findByText("Levels moved");
    expect(told.closest("[role=status]")?.tagName).toBe("DIV");
    expect(alerts()).toEqual([]);
  });

  it("is not covered by the words of the button that evolves", async () => {
    server.rows = [owned("gale", { level: 25 })];
    server.jutsuIds = [];
    server.evolutions = [owned("typhoon", { parentJutsuId: "gale" }).jutsu];
    answers["jutsu.evolveJutsu"] = refusing("Too late");
    await show();
    const evolve = { name: "Evolve to Typhoon" };
    const panel = await openTile("Gale");
    const button = await waitFor(() => within(panel).getByRole("button", evolve));
    fireEvent.click(button);
    press("Proceed", await screen.findByRole("dialog", evolve));
    await waitFor(() => expect(alerts()).toEqual(["Too late"]));
    await waitFor(() => expect(document.activeElement === button).toBe(true));
    await act(() => flushRadixFocus());
    expect(!!screen.queryByRole("tooltip")).toBe(false);
  });

  it("is over once another action on the jutsu starts, whatever comes of that", async () => {
    await transferred("Too late");
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.forget"] = () => answer.promise;
    press("Forget Gale", details("Gale")!);
    const dialog = await screen.findByRole("dialog", { name: "Forget Jutsu" });
    // Asking alone changes nothing.
    expect(isTold("Too late")).toBe(true);
    press("Forget jutsu", dialog);
    await waitFor(() => expect(callsOf("jutsu.forget")).toHaveLength(1));
    expect(isTold("Too late")).toBe(false);
    await act(async () => answer.resolve({ success: false, message: "No" }));
    expect(isTold("Too late")).toBe(false);
  });

  it.each([
    ["equipped", /^Equip/, "jutsu.arrangeLoadout"],
    ["trained", /^Start training/, "jutsu.startTraining"],
  ] as const)("is over once the jutsu is %s", async (_case, button, path) => {
    await transferred("Too late");
    const answer = deferred<{ success: boolean; message: string }>();
    answers[path] = () => answer.promise;
    if (path === "jutsu.startTraining") press("Train");
    expect(isTold("Too late")).toBe(true);
    fireEvent.click(
      await waitFor(() =>
        within(details("Gale")!).getByRole("button", { name: button }),
      ),
    );
    await waitFor(() => expect(callsOf(path)).toHaveLength(1));
    expect(isTold("Too late")).toBe(false);
    await act(async () => answer.resolve({ success: false, message: "No" }));
  });

  it.each([
    ["loadout", /^Equip/, "jutsu.arrangeLoadout"],
    ["training", /^Start training/, "jutsu.startTraining"],
  ] as const)(
    "takes the place of a refused change of the %s",
    async (_case, button, path) => {
      ownTwoToTransfer();
      server.user.money = 100_000;
      answers[path] = refusing("Not now");
      const answer = deferred<{ success: boolean; message: string }>();
      answers["jutsu.transferLevel"] = () => answer.promise;
      await show();
      const panel = await openTile("Gale");
      if (path === "jutsu.startTraining") press("Train", panel);
      fireEvent.click(
        await waitFor(() => within(panel).getByRole("button", { name: button })),
      );
      await waitFor(() => within(panel).getByText("Not now"));
      // The other buttons are back once the player leaves the training.
      if (path === "jutsu.startTraining") press("Cancel", panel);
      // Up to the press the refusal stays to be read.
      await transferOneLevel(() => expect(isTold("Not now", panel)).toBe(true));
      await waitFor(() => expect(isTold("Not now")).toBe(false));
      await act(async () => answer.resolve({ success: false, message: "Too late" }));
      await waitFor(() => within(details("Gale")!).getByText("Too late"));
      expect(isTold("Not now")).toBe(false);
    },
  );

  it("leaves its place above the list once something else is done", async () => {
    server.rows = [owned("gale", { level: 25 }), owned("mend")];
    server.jutsuIds = [];
    server.evolutions = [owned("typhoon", { parentJutsuId: "gale" }).jutsu];
    answers["jutsu.evolveJutsu"] = () => {
      server.rows = [owned("typhoon", { level: 1 }), owned("mend")];
      return { success: true, message: "Evolved into Typhoon!" };
    };
    await show();
    const evolve = { name: "Evolve to Typhoon" };
    const panel = await openTile("Gale");
    fireEvent.click(await waitFor(() => within(panel).getByRole("button", evolve)));
    const dialog = await screen.findByRole("dialog", evolve);
    press("Proceed", dialog);
    await waitFor(() => screen.getByText("Evolved into Typhoon!"));
    await waitFor(() => tile("Mend"));
    fireEvent.contextMenu(tile("Mend"));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Equip/ }));
    await waitFor(() => expect(callsOf("jutsu.arrangeLoadout")).toHaveLength(1));
    expect(isTold("Evolved into Typhoon!")).toBe(false);
  });
});

it("tells of an evolution no more once a jutsu was opened", async () => {
  server.rows = [owned("gale", { level: 25 }), owned("mend")];
  server.jutsuIds = [];
  server.evolutions = [owned("typhoon", { parentJutsuId: "gale" }).jutsu];
  answers["jutsu.evolveJutsu"] = () => {
    server.rows = [owned("typhoon", { level: 1 }), owned("mend")];
    return { success: true, message: "Evolved into Typhoon!" };
  };
  await show();
  const evolve = { name: "Evolve to Typhoon" };
  const panel = await openTile("Gale");
  fireEvent.click(await waitFor(() => within(panel).getByRole("button", evolve)));
  press("Proceed", await screen.findByRole("dialog", evolve));
  await waitFor(() => expect(!!details("Gale")).toBe(false));
  expect(isTold("Evolved into Typhoon!")).toBe(true);
  await openTile("Mend");
  expect(isTold("Evolved into Typhoon!")).toBe(false);
});

describe("the focus", () => {
  it("stays in the details while a late search takes the opened jutsu out of the list", async () => {
    server.catalogue = [[owned("spark").jutsu, owned("wave").jutsu]];
    const read = deferred<void>();
    // Withdrawn since the list was read.
    answers["jutsu.getAll"] = ({ name }: { name?: string }) => ({
      data: name ? [] : server.catalogue[0]!,
    });
    answers["jutsu.get"] = () => read.promise.then(() => server.catalogue[0]![0]);
    await show();
    press("To learn");
    await waitFor(() => screen.getByRole("button", { name: "Spark" }));
    press("Search");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "spa" } });
    // The search is sent a moment after the typing, and the player is faster.
    press("Spark");
    expect(document.activeElement?.textContent).toBe("Spark");
    await waitFor(() => expect(callsOf("jutsu.get")).toHaveLength(1), {
      timeout: 5000,
    });
    // What is known of it stays to be read meanwhile.
    expect(!!details("Spark")).toBe(true);
    await act(async () => read.resolve());
    await act(async () => void (await Promise.resolve()));
    expect(!!details("Spark")).toBe(true);
    expect(document.activeElement?.textContent).toBe("Spark");
  });

  it("stays with a jutsu whose way out of the loadout is refused", async () => {
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.arrangeLoadout"] = () => answer.promise;
    await show();
    await waitFor(() => tile("Gale"));
    slots()[0]!.focus();
    fireEvent.contextMenu(slots()[0]!);
    fireEvent.click(screen.getByRole("menuitem", { name: /^Unequip/ }));
    await flushRadixFocus();
    await waitFor(() => expect(slotNames()).not.toContain("Quake"));
    await act(async () => answer.resolve({ success: false, message: "No" }));
    await waitFor(() => expect(slotNames()).toContain("Quake"));
    await waitFor(() => expect(focused()).toBe("quake"));
  });

  it("stays with a jutsu whose change from the menu is refused", async () => {
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.arrangeLoadout"] = () => answer.promise;
    await show();
    await waitFor(() => tile("Gale"));
    tile("Gale").focus();
    fireEvent.contextMenu(tile("Gale"));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Equip/ }));
    await flushRadixFocus();
    await waitFor(() => expect(slotNames()).toContain("Gale"));
    await act(async () => answer.resolve({ success: false, message: "No" }));
    await waitFor(() => expect(slotNames()).not.toContain("Gale"));
    await waitFor(() => expect(focused()).toBe("gale"));
  });

  it.each([
    ["learned from its menu", "To learn", null, "spark", /^Learn/],
    ["no longer a favorite", "Owned", "Favorites", "gale", /^Remove favorite/],
  ] as const)(
    "goes to the list when its tile leaves: %s",
    async (_case, mode, category, jutsuId, entry) => {
      server.catalogue = [[owned("spark").jutsu, owned("wave").jutsu]];
      answers["jutsu.startTraining"] = () => {
        server.rows = [...server.rows, owned("spark", { equipped: true, level: 1 })];
        server.jutsuIds = [...server.jutsuIds, "spark"];
        return {
          success: true,
          message: "Started",
          userPatch: {},
          data: { money: 1, questData: null },
          equip: {
            jutsuId: "spark",
            loadout: { id: "main", jutsuIds: ["quake", "fireball"] },
          },
        };
      };
      answers["pvpRank.updateRankedLoadout"] = (input: {
        favoriteJutsuIds: string[];
      }) => {
        server.favorites = input.favoriteJutsuIds;
        return { success: true, message: "Saved" };
      };
      await show();
      press(mode);
      if (category) press(category);
      const control = await waitFor(() => {
        const found = document.querySelector<HTMLElement>(
          `[data-jutsu-tile="${jutsuId}"]`,
        );
        expect(!!found).toBe(true);
        return found!;
      });
      control.focus();
      fireEvent.contextMenu(control);
      // The menu has the focus by the time the player chooses.
      await act(
        async () => void (await new Promise((resolve) => setTimeout(resolve, 20))),
      );
      fireEvent.click(screen.getByRole("menuitem", { name: entry }));
      await flushRadixFocus();
      await waitFor(() => expect(control.isConnected).toBe(false));
      await waitFor(() => expect(focused()).toBe("Jutsu list"));
    },
  );

  it("goes to the list when a button of the empty list has done its part", async () => {
    server.rows = [];
    server.jutsuIds = [];
    server.catalogue = [[owned("spark").jutsu]];
    await show();
    const lead = await waitFor(() =>
      screen.getByRole("button", { name: "See what you can learn" }),
    );
    lead.focus();
    fireEvent.click(lead);
    await waitFor(() => expect(focused()).toBe("Jutsu list"));
  });

  it("stays off the list when the player had left the tile before it went", async () => {
    await show();
    await waitFor(() => tile("Mend"));
    tile("Mend").focus();
    tile("Mend").blur();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve))));
    press("Taijutsu");
    await waitFor(() =>
      expect(!!document.querySelector('[data-jutsu-tile="mend"]')).toBe(false),
    );
    expect(document.activeElement).toBe(document.body);
  });

  it("returns to the button of a change, or to the details when it is gone", async () => {
    const answer = deferred<void>();
    const arrange = answers["jutsu.arrangeLoadout"]!;
    answers["jutsu.arrangeLoadout"] = (input) =>
      answer.promise.then(() => arrange(input));
    await show();
    const panel = await openTile("Gale");
    const equip = within(panel).getByRole<HTMLButtonElement>("button", {
      name: "Equip",
    });
    equip.focus();
    fireEvent.click(equip);
    await waitFor(() => expect(equip.disabled).toBe(true));
    // Browsers take the focus from a button once it is disabled.
    equip.blur();
    await act(async () => answer.resolve());
    await waitFor(() => expect(focused()).toBe("Unequip"));
  });

  it("returns to the loadout menu once the chosen loadout is there", async () => {
    server.user.federalStatus = "GOLD";
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.selectJutsuLoadout"] = () => answer.promise;
    answers["jutsu.getLoadouts"] = () => [
      { id: "main", name: "Main", jutsuIds: server.jutsuIds },
      { id: "arena", name: "Arena", jutsuIds: [] },
    ];
    await show();
    const menu = await waitFor(() =>
      within(bar()).getByRole<HTMLButtonElement>("combobox", { name: "Loadout" }),
    );
    menu.focus();
    fireEvent.keyDown(menu, { key: "Enter" });
    fireEvent.keyDown(screen.getByRole("option", { name: "Main" }), {
      key: "ArrowDown",
    });
    fireEvent.keyDown(screen.getByRole("option", { name: "Arena" }), { key: "Enter" });
    await waitFor(() => expect(menu.disabled).toBe(true));
    // Browsers take the focus from a control once it is disabled.
    menu.blur();
    await flushRadixFocus();
    expect(focused()).toBe("BODY");
    await act(async () => answer.resolve({ success: false, message: "No" }));
    await waitFor(() => expect(focused()).toBe("Loadout"));
  });
});

describe("the text under the mouse", () => {
  const restOn = async (target: HTMLElement) => {
    fireEvent.pointerOver(target, { pointerType: "mouse" });
    return screen.findByRole("tooltip");
  };

  it("goes with its tile when that leaves the list", async () => {
    await show();
    await waitFor(() => tile("Mend"));
    await restOn(tile("Mend"));
    press("Taijutsu");
    await waitFor(() => expect(!!screen.queryByRole("tooltip")).toBe(false));
  });

  it("counts from the corner of the layer it is drawn in", async () => {
    const layer = document.body.appendChild(document.createElement("div"));
    layer.getBoundingClientRect = () =>
      ({ left: 10, top: 57, right: 1000, bottom: 700 }) as DOMRect;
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
    await waitFor(() => tile("Mend"));
    const target = tile("Mend");
    target.getBoundingClientRect = () =>
      ({
        left: 100,
        right: 180,
        width: 80,
        top: 200,
        bottom: 300,
        height: 100,
      }) as DOMRect;
    const text = await restOn(target);
    expect(text.parentElement).toBe(layer);
    // Right under the picture, 280px down the window.
    expect(Number.parseFloat(text.style.top)).toBeCloseTo(280 + 6 - 57, 0);
    layer.remove();
  });
});

describe("the star", () => {
  const star = (name: string) =>
    within(details(name)!).getByRole("button", { name: "Favorite" });

  it("shows at once and holds back another one until it is saved", async () => {
    const answer = deferred<void>();
    answers["pvpRank.updateRankedLoadout"] = ({
      favoriteJutsuIds,
    }: {
      favoriteJutsuIds: string[];
    }) =>
      answer.promise.then(() => {
        server.favorites = favoriteJutsuIds;
        return { success: true, message: "Saved" };
      });
    await show();
    await openTile("Mend");
    fireEvent.click(star("Mend"));
    expect(star("Mend").getAttribute("aria-pressed")).toBe("true");
    await openTile("Gale");
    expect(star("Gale").getAttribute("aria-disabled")).toBe("true");
    await act(async () => answer.resolve());
    await waitFor(() =>
      expect(star("Gale").getAttribute("aria-disabled")).toBe("false"),
    );
    expect(server.favorites).toEqual(["gale", "mend"]);
  });

  it("shows what the player wants, whatever another device did to it meanwhile", async () => {
    const saved = deferred<{ success: boolean; message: string }>();
    answers["pvpRank.updateRankedLoadout"] = () => saved.promise;
    await show();
    await openTile("Mend");
    server.favorites = ["gale", "mend"];
    fireEvent.click(star("Mend"));
    await waitFor(() => expect(callsOf("pvpRank.updateRankedLoadout")).toHaveLength(1));
    expect(star("Mend").getAttribute("aria-pressed")).toBe("true");
    await act(async () => saved.resolve({ success: true, message: "Saved" }));
    expect(star("Mend").getAttribute("aria-pressed")).toBe("true");
  });

  it("goes back when it is refused, and is not saved up while offline", async () => {
    answers["pvpRank.updateRankedLoadout"] = refusing("No");
    await show();
    await openTile("Mend");
    onlineManager.setOnline(false);
    try {
      fireEvent.click(star("Mend"));
      expect(star("Mend").getAttribute("aria-pressed")).toBe("true");
      await waitFor(() =>
        expect(star("Mend").getAttribute("aria-pressed")).toBe("false"),
      );
      expect(callsOf("pvpRank.updateRankedLoadout")).toHaveLength(1);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("is not there for jutsu that ranked loadouts drop again", async () => {
    server.rows = [
      owned("gale", { jutsuType: "BLOODLINE" }),
      owned("mend", { effects: [makeTag("summon")] }),
    ];
    server.jutsuIds = [];
    await show();
    for (const name of ["Gale", "Mend"])
      expect(
        !!within(await openTile(name)).queryByRole("button", { name: "Favorite" }),
      ).toBe(false);
  });
});

describe("changes made elsewhere or offline", () => {
  it("adds a favorite to the ranked loadout as it is stored now", async () => {
    const stored = { jutsuIds: ["old"], favoriteJutsuIds: ["gale"] };
    answers["pvpRank.getRankedLoadout"] = () => ({ loadout: { ...stored } });
    answers["pvpRank.updateRankedLoadout"] = () => ({
      success: true,
      message: "Saved",
    });
    await show();
    const panel = await openTile("Mend");
    stored.jutsuIds = ["rebuilt on the phone"];
    press("Favorite", panel);
    await waitFor(() => expect(callsOf("pvpRank.updateRankedLoadout")).toHaveLength(1));
    expect(callsOf("pvpRank.updateRankedLoadout")).toEqual([
      { jutsuIds: ["rebuilt on the phone"], favoriteJutsuIds: ["gale", "mend"] },
    ]);
  });

  it("shows a waiting level that the first read of the queue has started", async () => {
    // Away from the grounds the window itself tells what trains.
    server.grounds = { access: false, deniedMessage: "Travel there first." };
    const running = {
      trainingStartedAt: new Date(),
      finishTraining: new Date(Date.now() + 600_000),
    };
    let isStarted = false;
    answers["jutsu.getUserJutsus"] = () =>
      server.rows.map((row) =>
        isStarted && row.jutsuId === "gale" ? { ...row, ...running } : row,
      );
    answers["jutsu.getTrainingQueue"] = async () => {
      await Promise.resolve();
      isStarted = true;
      return {
        capacity: 3,
        waiting: [],
        hasStarted: callsOf("jutsu.getTrainingQueue").length === 1,
      };
    };
    const queries = await show();
    await waitFor(() => screen.getByRole("button", { name: /^In training: Gale/ }));
    expect(callsOf("jutsu.getUserJutsus")).toHaveLength(2);
    // Another visit finds nothing new in the same answer.
    cleanup();
    await show({ client: queries });
    await waitFor(() => screen.getByRole("button", { name: /^In training: Gale/ }));
    expect(callsOf("jutsu.getUserJutsus")).toHaveLength(2);
  });

  it("reads the jutsu again when their first read was under way as a level started", async () => {
    // Away from the grounds the window itself tells what trains.
    server.grounds = { access: false, deniedMessage: "Travel there first." };
    const isRead = deferred<void>();
    answers["jutsu.getUserJutsus"] = async () => {
      const isFirst = callsOf("jutsu.getUserJutsus").length === 1;
      if (isFirst) await isRead.promise;
      return server.rows.map((row) =>
        !isFirst && row.jutsuId === "gale"
          ? {
              ...row,
              trainingStartedAt: new Date(),
              finishTraining: new Date(Date.now() + 600_000),
            }
          : row,
      );
    };
    answers["jutsu.getTrainingQueue"] = () => ({
      capacity: 3,
      waiting: [],
      hasStarted: callsOf("jutsu.getTrainingQueue").length === 1,
    });
    const queries = await show({ isLoaded: false });
    const queueKey = getQueryKey(testApi.jutsu.getTrainingQueue, undefined, "query");
    await waitFor(() => expect(queries.getQueryData(queueKey)).toBeTruthy());
    await act(async () => void (await flushRadixFocus()));
    expect(callsOf("jutsu.getUserJutsus")).toHaveLength(1);
    await act(async () => isRead.resolve());
    await waitFor(() => screen.getByRole("button", { name: /^In training: Gale/ }));
    expect(callsOf("jutsu.getUserJutsus")).toHaveLength(2);
  });

  it("reads no more after a lost training request than it takes to see the server is gone", async () => {
    answers["jutsu.startTraining"] = () => {
      answers["jutsu.getTrainingQueue"] = down;
      throw new Error("lost");
    };
    const down = () => {
      throw new Error("down");
    };
    await show();
    press("Train");
    const panel = await openTile("Gale");
    fireEvent.click(
      await waitFor(() =>
        within(panel).getByRole("button", { name: /^Train to level/ }),
      ),
    );
    await waitFor(() => expect(callsOf("jutsu.getTrainingQueue")).toHaveLength(2));
    await waitFor(() => within(panel).getByRole("alert"));
    expect(callsOf("jutsu.getUserJutsus")).toHaveLength(1);
  });
});

describe("the limits", () => {
  it("marks jutsu under the mouse and keeps a pressed limit marked", async () => {
    await show();
    await waitFor(() => press("+1 unused", bar()));
    const limit = within(bar()).getByRole("button", { name: /^Heal: / });
    const isMarked = () =>
      slots().some((slot) => slot.className.includes("opacity-30"));
    const move = (type: "pointerover" | "pointerout") => {
      const event = new MouseEvent(type, { bubbles: true });
      Object.defineProperty(event, "pointerType", { value: "mouse" });
      fireEvent(limit, event);
    };
    move("pointerover");
    expect(isMarked()).toBe(true);
    fireEvent.click(limit);
    move("pointerout");
    expect(isMarked()).toBe(true);
    fireEvent.click(limit);
    expect(isMarked()).toBe(false);
  });
});

describe("paid and permanent actions", () => {
  it("reads everything again when a transfer gets no answer", async () => {
    ownTwoToTransfer();
    answers["jutsu.transferLevel"] = () => {
      server.rows = [owned("gale", { level: 11 }), owned("mend", { level: 4 })];
      throw new Error("lost");
    };
    await show();
    const before = callsOf("jutsu.getUserJutsus").length;
    await transferOneLevel();
    await waitFor(() =>
      expect(callsOf("jutsu.getUserJutsus").length).toBeGreaterThan(before),
    );
    expect(callsOf("jutsu.getRecentTransfers").length).toBeGreaterThan(1);
    await waitFor(() =>
      expect(document.querySelector('[data-jutsu-tile="mend"]')?.ariaLabel).toStartWith(
        "Mend, level 4",
      ),
    );
  });

  it("moves levels for staff at no price, whatever was used of the free ones", async () => {
    ownTwoToTransfer();
    server.user.role = "CONTENT-ADMIN";
    answers["jutsu.getRecentTransfers"] = usedUpTransfers;
    answers["jutsu.transferLevel"] = refusing("No");
    await show();
    await transferOneLevel();
    expect(callsOf("jutsu.transferLevel")).toMatchObject([{ expectedCost: 0 }]);
  });

  it("looks at the price again after a refusal", async () => {
    ownTwoToTransfer();
    answers["jutsu.transferLevel"] = () => {
      answers["jutsu.getRecentTransfers"] = usedUpTransfers;
      return { success: false, message: "The price of this transfer is now 20" };
    };
    const queries = await show();
    await transferOneLevel();
    await waitFor(() => expect(!!otherDialog()).toBe(false));
    press("Transfer levels", details("Gale")!);
    const dialog = await screen.findByRole("dialog", { name: "Transfer levels" });
    expect(within(dialog).getByText(`${JUTSU_TRANSFER_COST} reputation`)).toBeTruthy();
    // The support tier decides it as well.
    expect(queries.getQueryState(userKey)?.isInvalidated).toBe(true);
  });

  it("shows what moves until the window closes, also when that fills the receiver", async () => {
    server.rows = [owned("gale", { level: 12 }), owned("mend", { level: 24 })];
    server.jutsuIds = [];
    answers["jutsu.transferLevel"] = () => ({
      success: true,
      message: "Levels moved",
      transfer: {
        fromUserJutsuId: "row-gale",
        fromLevel: 12,
        toUserJutsuId: "row-mend",
        toLevel: 24,
        levels: 1,
      },
    });
    await show();
    press("Transfer levels", await openTile("Gale"));
    const dialog = await screen.findByRole("dialog", { name: "Transfer levels" });
    press(/^Mend, level 24/, dialog);
    const text = dialog.textContent;
    const log = deferred<unknown[]>();
    answers["jutsu.getRecentTransfers"] = () => log.promise;
    press("Transfer 1 level", dialog);
    await waitFor(() => expect(callsOf("jutsu.getRecentTransfers")).toHaveLength(2));
    await waitFor(() =>
      expect(document.querySelector('[data-jutsu-tile="mend"]')?.ariaLabel).toContain(
        "level 25",
      ),
    );
    expect(dialog.textContent).toContain(text);
    await act(async () => log.resolve([]));
    await waitFor(() => expect(!!otherDialog()).toBe(false));
    expect(within(details("Gale")!).getByText("Level 11")).toBeTruthy();
  });

  it("lets nothing about a transfer be changed while it is saved", async () => {
    server.rows = [
      owned("gale", { level: 12 }),
      owned("mend", { level: 3 }),
      owned("storm", { level: 3 }),
    ];
    server.jutsuIds = [];
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.transferLevel"] = () => answer.promise;
    await show();
    press("Transfer levels", await openTile("Gale"));
    const dialog = await screen.findByRole("dialog", { name: "Transfer levels" });
    press(/^Mend, level 3/, dialog);
    press("One level more", dialog);
    press("Transfer 2 levels", dialog);
    await waitFor(() => expect(callsOf("jutsu.transferLevel")).toHaveLength(1));
    const sent = dialog.textContent;
    expect(sent).toContain("Transfer 2 levels");
    for (const name of [/^Storm, /, "One level less", "One level more", "Max 11"]) {
      const control = within(dialog).getByRole("button", { name });
      control.focus();
      fireEvent.click(control);
      expect(dialog.textContent).toBe(sent);
      // It says so and stays where the keyboard is.
      expect(control.getAttribute("aria-disabled")).toBe("true");
      expect(document.activeElement === control).toBe(true);
    }
    expect(
      within(dialog)
        .getByRole("button", { name: /^Mend, / })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await act(async () => answer.resolve({ success: false, message: "No" }));
    await waitFor(() => expect(!!otherDialog()).toBe(false));
  });

  it("offers no hidden jutsu as a receiver, which the player could not open", async () => {
    ownTwoToTransfer();
    server.rows.push(owned("secret", { level: 3, hidden: true }));
    await show();
    press("Transfer levels", await openTile("Gale"));
    const dialog = await screen.findByRole("dialog", { name: "Transfer levels" });
    expect(!!within(dialog).queryByRole("button", { name: /^Mend/ })).toBe(true);
    expect(!!within(dialog).queryByRole("button", { name: /^Secret/ })).toBe(false);
  });

  it.each([
    ["a first one costs reputation", [], true],
    ["an update is free", [{ id: "skin", jutsuId: "gale" }], false],
  ] as const)(
    "reads the profile after a reskin only when needed: %s",
    async (_case, reskins, isRead) => {
      vi.spyOn(uploadButton, "LazyUploadButton").mockImplementation(() => <i />);
      answers["jutsu.getUserReskins"] = () => reskins;
      answers["jutsu.createReskin"] = () => ({ success: true, message: "Created" });
      const queries = await show();
      press("Reskin", await openTile("Gale"));
      const next = await screen.findByRole("button", {
        name: /^(Create|Update) Reskin$/,
      });
      await act(async () => void fireEvent.click(next));
      const question = await screen.findByRole("dialog", {
        name: /^Confirm Jutsu Reskin/,
      });
      press("Confirm", question);
      await waitFor(() => expect(!!otherDialog()).toBe(false));
      expect(!!queries.getQueryState(userKey)?.isInvalidated).toBe(isRead);
    },
  );

  it("sells no slot without the reputation for it", async () => {
    server.user.reputationPoints = COST_EXTRA_JUTSU_SLOT - 1;
    await show();
    press("Jutsu options");
    press("Purchase extra jutsu slot");
    const dialog = await screen.findByRole("dialog", { name: "Extra Jutsu Slot" });
    expect(
      within(dialog).getByRole<HTMLButtonElement>("button", {
        name: "Need 1 more reps",
      }).disabled,
    ).toBe(true);
  });

  it("says when the next free transfer comes, once one is used", async () => {
    answers["jutsu.getRecentTransfers"] = usedUpTransfers;
    await show();
    const box = await waitFor(() =>
      screen.getByRole("main", { name: "Free Transfer Status" }),
    );
    const all = JUTSU_TRANSFER_FREE.NONE;
    expect(box.textContent).toContain(`You have used ${all}/${all} free transfers.`);
  });

  it.each([
    ["below the highest level", 24, {}],
    ["without the rank it asks for", 25, { requiredRank: "JONIN" }],
  ] as const)("does not evolve %s", async (_case, level, needs) => {
    server.rows = [owned("gale", { level })];
    server.jutsuIds = [];
    server.evolutions = [owned("typhoon", { parentJutsuId: "gale", ...needs }).jutsu];
    await show();
    const evolve = { name: "Evolve to Typhoon" };
    const panel = await openTile("Gale");
    fireEvent.click(await waitFor(() => within(panel).getByRole("button", evolve)));
    const dialog = await screen.findByRole("dialog", evolve);
    expect(
      within(dialog).getByRole<HTMLButtonElement>("button", { name: "Proceed" })
        .disabled,
    ).toBe(true);
  });

  it.each(["SPECIAL", "BLOODLINE"] as const)(
    "offers no reskin of %s jutsu",
    async (jutsuType) => {
      server.rows = [owned("gale", { jutsuType })];
      server.jutsuIds = [];
      await show();
      const panel = await openTile("Gale");
      expect(
        within(panel).getByRole<HTMLButtonElement>("button", { name: "Reskin" })
          .disabled,
      ).toBe(true);
      fireEvent.contextMenu(tile("Gale"));
      expect(!!screen.queryByRole("menuitem", { name: /^Reskin/ })).toBe(false);
    },
  );

  it("lets nothing else start until it is read again, and leaves the rest for later when that fails", async () => {
    ownTwoToTransfer();
    answers["jutsu.transferLevel"] = () => {
      throw new Error("lost");
    };
    const queries = await show();
    const read = deferred<unknown[]>();
    answers["jutsu.getUserJutsus"] = () => read.promise;
    await transferOneLevel();
    const isBusy = () =>
      within(details("Gale")!).getByRole<HTMLButtonElement>("button", {
        name: "Forget Gale",
        hidden: true,
      });
    await waitFor(() =>
      expect(callsOf("jutsu.getUserJutsus").length).toBeGreaterThan(1),
    );
    expect(isBusy().matches(":disabled, [aria-disabled=true]")).toBe(true);
    await act(async () => read.reject(new Error("down")));
    await waitFor(() =>
      expect(isBusy().matches(":disabled, [aria-disabled=true]")).toBe(false),
    );
    expect(callsOf("jutsu.getRecentTransfers")).toHaveLength(1);
    const isStale = (queryKey: QueryKey) =>
      queries.getQueryState(queryKey)?.isInvalidated;
    expect(
      isStale(getQueryKey(testApi.jutsu.getRecentTransfers, undefined, "query")),
    ).toBe(true);
    expect(isStale(getQueryKey(testApi.jutsu.getLoadouts, undefined, "query"))).toBe(
      true,
    );
  });

  it("buys a slot at its price and keeps the question open when it is refused", async () => {
    server.user.reputationPoints = COST_EXTRA_JUTSU_SLOT;
    answers["blackmarket.buyJutsuSlot"] = refusing("Not enough reputation");
    const queries = await show();
    press("Jutsu options");
    press("Purchase extra jutsu slot");
    const dialog = await screen.findByRole("dialog", { name: "Extra Jutsu Slot" });
    const buy = async (times: number) => {
      press(`Purchase for ${COST_EXTRA_JUTSU_SLOT} reps`, dialog);
      await waitFor(() =>
        expect(callsOf("blackmarket.buyJutsuSlot")).toHaveLength(times),
      );
      await act(async () => void (await Promise.resolve()));
    };
    await buy(1);
    expect(!!screen.queryByRole("dialog", { name: "Extra Jutsu Slot" })).toBe(true);
    answers["blackmarket.buyJutsuSlot"] = () => ({
      success: true,
      message: "Bought",
      userDelta: { reputationPoints: -COST_EXTRA_JUTSU_SLOT, extraJutsuSlots: 1 },
    });
    await buy(2);
    await waitFor(() => expect(!!otherDialog()).toBe(false));
    expect(
      queries.getQueryData<{ userData: unknown }>(userKey)?.userData,
    ).toMatchObject({ reputationPoints: 0, extraJutsuSlots: 1 });
  });

  it("removes a reskin after asking", async () => {
    server.rows[3]!.activeReskin = { name: "Zephyr" };
    answers["jutsu.removeReskin"] = () => {
      server.rows[3]!.activeReskin = null;
      return { success: true, message: "Removed" };
    };
    await show();
    press(/remove reskin/i, await openTile("Gale"));
    const dialog = await screen.findByRole("dialog", { name: "Remove Reskin" });
    press("Proceed", dialog);
    await waitFor(() => expect(callsOf("jutsu.removeReskin")).toHaveLength(1));
    await waitFor(() =>
      within(details("Gale")!).getByRole("button", { name: "Reskin" }),
    );
    await flushRadixFocus();
    // The button that opened the dialog is gone.
    expect(document.activeElement?.textContent).toBe("Gale");
  });
});
