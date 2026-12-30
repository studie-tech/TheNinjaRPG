import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import type { QueryKey } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { COST_EXTRA_JUTSU_SLOT } from "@/drizzle/constants";
import { flushRadixFocus } from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import {
  answers,
  bar,
  callsOf,
  closeMyJutsu,
  details,
  openMyJutsu,
  openTile,
  owned,
  press,
  pressEscape,
  server,
  show,
  slotNames,
  slots,
  tile,
} from "../setup/myJutsu";
import { waitOutSecondPress } from "../setup/secondPress";
import { testApi } from "../setup/trpc";

const userKey = getQueryKey(testApi.profile.getUser, undefined, "query");

beforeEach(openMyJutsu);
afterEach(closeMyJutsu);

const refusing = (message: string) => () => ({ success: false, message });

/** Whether something is told anywhere, or in one part of the window. */
const isTold = (message: string, part = document.body) =>
  !!within(part).queryByText(message);
/** Which jutsu or control has the focus. */
const focused = () => {
  const { dataset, tagName, ariaLabel } = document.activeElement as HTMLElement;
  return dataset.jutsuTile ?? dataset.jutsuSlot ?? ariaLabel ?? tagName;
};

/** Opens the dialog from the details and moves one level from Gale to Mend. */
const transferOneLevel = async () => {
  press("Transfer levels", await openTile("Gale"));
  const dialog = await screen.findByRole("dialog", { name: "Transfer levels" });
  press(/^Mend, level 3/, dialog);
  await waitOutSecondPress();
  press("Transfer 1 level", dialog);
  await waitFor(() => expect(callsOf("jutsu.transferLevel")).toHaveLength(1));
};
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
    await waitOutSecondPress();
    press("Forget jutsu", dialog);
    await waitFor(() => expect(!!details("Gale")).toBe(false));
    expect(isTold("Too many stuns")).toBe(false);
  });

  it("keeps a refusal of another jutsu in the bar when details close", async () => {
    answers["jutsu.arrangeLoadout"] = refusing("Too many stuns");
    await show();
    await openTile("Mend");
    fireEvent.contextMenu(tile("Gale"));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Equip/ }));
    await waitFor(() => within(bar()).getByText("Too many stuns"));
    await flushRadixFocus();
    press("Close", details("Mend")!);
    expect(within(bar()).getByText("Too many stuns")).toBeTruthy();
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
      await waitFor(() => expect(!!screen.queryByRole("dialog")).toBe(false));
      if (details("Gale")) press("Close", details("Gale")!);
      expect(!!details("Gale")).toBe(false);
      expect(isTold(message)).toBe(false);
    },
  );
});

describe("the focus", () => {
  it("stays in the search while the opened jutsu leaves the list", async () => {
    server.catalogue = [[owned("spark").jutsu, owned("wave").jutsu]];
    const read = deferred<void>();
    answers["jutsu.getAll"] = ({ name }: { name?: string }) => ({
      data: server.catalogue[0]!.filter((jutsu) =>
        jutsu.name.toLowerCase().includes(name ?? ""),
      ),
    });
    answers["jutsu.get"] = () => read.promise.then(() => server.catalogue[0]![0]);
    await show();
    press("To learn");
    const spark = await waitFor(() => screen.getByRole("button", { name: /^Spark, / }));
    spark.focus();
    fireEvent.click(spark);
    expect(document.activeElement?.textContent).toBe("Spark");
    press("Search");
    const field = screen.getByRole("searchbox");
    field.focus();
    fireEvent.change(field, { target: { value: "wav" } });
    // The search is sent a moment after the typing.
    await waitFor(() => expect(callsOf("jutsu.get")).toHaveLength(1), {
      timeout: 5000,
    });
    // What is known of it stays to be read meanwhile.
    expect(!!details("Spark")).toBe(true);
    await act(async () => read.resolve());
    await act(async () => void (await Promise.resolve()));
    expect(!!details("Spark")).toBe(true);
    expect(focused()).toBe(field.ariaLabel!);
  });

  it("stays with a slot whose jutsu the list to train shows as well", async () => {
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.arrangeLoadout"] = () => answer.promise;
    await show();
    press("Train");
    await waitFor(() =>
      expect(!!document.querySelector('[data-jutsu-tile="quake"]')).toBe(true),
    );
    slots()[0]!.focus();
    fireEvent.contextMenu(slots()[0]!);
    fireEvent.click(screen.getByRole("menuitem", { name: /^Unequip/ }));
    await flushRadixFocus();
    await waitFor(() => expect(slotNames()).not.toContain("Quake"));
    await act(async () => answer.resolve({ success: false, message: "No" }));
    await waitFor(() => expect(slotNames()).toContain("Quake"));
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-jutsu-slot")).toBe("quake"),
    );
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
});

describe("the limits", () => {
  it("marks jutsu under the mouse and keeps a pressed limit marked", async () => {
    await show();
    const limit = await waitFor(() =>
      within(bar()).getByRole("button", { name: /^Heal: / }),
    );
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
      await waitOutSecondPress();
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
    await waitFor(() => expect(!!screen.queryByRole("dialog")).toBe(false));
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
    const dialog = await screen.findByRole("dialog");
    await waitOutSecondPress();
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
