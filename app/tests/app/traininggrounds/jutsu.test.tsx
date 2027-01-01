import { afterEach, beforeEach, expect, it } from "bun:test";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
  answers,
  callsOf,
  closeMyJutsu,
  details,
  listed,
  NARROW,
  openMyJutsu,
  press,
  server,
  setWidth,
  show,
} from "../../setup/myJutsu";

beforeEach(() => {
  openMyJutsu();
  localStorage.setItem("trainingTab:player", "Jutsu");
  Object.assign(server.user, { queue: [], money: 10_000 });
  answers["profile.getSidebarTimers"] = () => ({
    jutsuQueue: { count: 0 },
    jutsuTraining: null,
  });
});
afterEach(async () => {
  localStorage.clear();
  await closeMyJutsu();
});

const trainingGrounds = async () => {
  const { default: Page } = await import("@/app/[shell]/traininggrounds/page");
  return (
    <AppRouterContext.Provider value={{} as never}>
      <Page />
    </AppRouterContext.Provider>
  );
};

it.each([660, NARROW])(
  "opens the jutsu window at training in its Jutsu tab (%dpx)",
  async (width) => {
    setWidth(width);
    await show({ page: trainingGrounds });
    await waitFor(() =>
      expect(listed()).toEqual([
        ["In your loadout", "quake", "fireball"],
        ["Gets stronger", "gale"],
        ["Doesn't get stronger", "mend"],
      ]),
    );
    const box = screen.getByRole("main", { name: "Jutsu" });
    expect(within(box).getByRole("button", { name: "Train" }).ariaPressed).toBe("true");
    expect(within(box).getByText("Nothing in training")).toBeTruthy();
    // Being here is enough to start, so nothing asks where the player is.
    press(/^Gale, /, within(box).getByRole("region", { name: "Jutsu list" }));
    const gale = details("Gale")!;
    expect(
      within(gale).getByRole<HTMLButtonElement>("button", { name: /^Train to level 6/ })
        .disabled,
    ).toBe(false);
    expect(callsOf("jutsu.getAll")).toEqual([]);
    // It is for training alone: nothing about the loadout, in the menu as in the details.
    expect(within(gale).queryByRole("button", { name: "Equip" })).toBeNull();
    press("Close", gale);
    await waitFor(() => expect(details("Gale")).toBeFalsy());
    expect(within(box).queryByRole("button", { name: "Owned" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Equipped jutsu" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Battle hotkeys" })).toBeNull();
    fireEvent.contextMenu(within(box).getByRole("button", { name: /^Quake, level/ }));
    const entries = screen.getAllByRole("menuitem").map((entry) => entry.textContent);
    expect(entries.some((entry) => entry?.startsWith("Train to level"))).toBe(true);
    expect(entries.some((entry) => /quip|place|key/.test(entry ?? ""))).toBe(false);
  },
);
