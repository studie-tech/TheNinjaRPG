import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import * as battleHotkeys from "@/hooks/useBattleHotkeys";
import { LoadoutHotkeysPanel } from "@/layout/HotkeyControls";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

beforeEach(() => {
  installBrowserGlobals();
  mockUserContextValue({
    data: { role: "USER" },
  } as never);
  vi.spyOn(battleHotkeys, "useBattleHotkeys").mockReturnValue({
    byAction: { sword: "q" },
    hasItemLoadout: true,
    hasJutsuLoadout: true,
    setHotkey: vi.fn(),
    clearAssignmentError: vi.fn(),
  } as never);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("starts a new capture without the previous session's assignment error", async () => {
  vi.spyOn(battleHotkeys, "useBattleHotkeys").mockImplementation(() => {
    const [assignmentError, setAssignmentError] = useState<{
      actionId: string;
      message: string;
    }>();
    return {
      byAction: {},
      hasJutsuLoadout: true,
      hasItemLoadout: false,
      assignmentError,
      setHotkey: () => {
        setAssignmentError({
          actionId: "fireball",
          message: "Loadouts are not ready. Try again shortly.",
        });
        return false;
      },
      clearAssignmentError: () => setAssignmentError(undefined),
    } as never;
  });
  render(
    <LoadoutHotkeysPanel
      kind="jutsu"
      actions={[{ id: "fireball", name: "Fireball" }]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Set hotkey for Fireball" }));
  fireEvent.keyDown(window, { key: "k" });
  expect(screen.getByRole("alert").textContent).toContain("Loadouts are not ready");
  fireEvent.keyDown(document.activeElement ?? window, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await act(async () => undefined);
  fireEvent.click(screen.getByRole("button", { name: "Set hotkey for Fireball" }));
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("puts each key directly before its action's name", () => {
  render(
    <LoadoutHotkeysPanel
      kind="item"
      actions={[
        { id: "sword", name: "Chakra Sword" },
        { id: "bite", name: "Widow's Bite" },
      ]}
    />,
  );
  const rows = screen.getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual(["QChakra Sword", "Widow's Bite"]);
  // An unset key draws a centred plus icon rather than a text glyph.
  expect(rows[1]?.querySelector("button svg")).not.toBeNull();
  expect(rows[0]?.parentElement?.className).toContain("grid");
  expect(rows[0]?.firstElementChild?.getAttribute("aria-label")).toBe(
    "Chakra Sword: hotkey Q",
  );
});
