import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import * as useSize from "@radix-ui/react-use-size";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { MouseEvent } from "react";
import { CollapsibleNotifications } from "@/components/layout/shared/LayoutNotifications";
import { shouldCloseRightSidebar } from "@/components/layout/shared/layoutUtils";
import type { NavBarDropdownLink } from "@/libs/menus";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

const boosts: NavBarDropdownLink[] = [
  {
    href: "/profile",
    name: "War: +20% regen | 2 days",
    color: "green",
    group: "Active boosts",
  },
  {
    href: "/shrine",
    name: "Shrine: +10% training gains",
    color: "green",
    group: "Active boosts",
  },
];

/** The game menu's delegated click handler, as GameLayoutController wires it. */
const renderInGameMenu = () => {
  const closeMenu = vi.fn();
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    if (shouldCloseRightSidebar(event.target as HTMLElement)) closeMenu();
  };
  const view = render(
    <div onClick={onClick}>
      <CollapsibleNotifications notifications={boosts} />
    </div>,
  );
  return { view, closeMenu };
};

beforeEach(() => {
  installBrowserGlobals();
  localStorage.removeItem("notificationsCollapsed");
  vi.spyOn(useSize, "useSize").mockReturnValue({ width: 0, height: 0 });
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

describe("grouped notifications in the game menu", () => {
  it("keeps the menu open while the group opens and is read, and closes it on a pick", async () => {
    const { view, closeMenu } = renderInGameMenu();

    fireEvent.click(view.getByRole("button", { name: "Active boosts (2)" }));
    const heading = await waitFor(() =>
      view.getByRole("heading", { name: "Active boosts" }),
    );
    expect(closeMenu).not.toHaveBeenCalled();

    // A tap on the popover's text or padding bubbles through the portal to the menu.
    fireEvent.click(heading);
    fireEvent.click(heading.parentElement as HTMLElement);
    expect(closeMenu).not.toHaveBeenCalled();

    fireEvent.click(view.getByText("Shrine: +10% training gains"));
    expect(closeMenu).toHaveBeenCalledTimes(1);
  });
});

describe("shouldCloseRightSidebar", () => {
  it("lets the nearest keep-open mark decide", () => {
    const view = render(
      <>
        <div data-sidebar-keep-open="true">
          <button type="button">Tab</button>
          <a href="/profile" data-sidebar-keep-open="false">
            Go
          </a>
        </div>
        <button type="button">Plain</button>
      </>,
    );
    expect(shouldCloseRightSidebar(view.getByRole("button", { name: "Tab" }))).toBe(
      false,
    );
    expect(shouldCloseRightSidebar(view.getByRole("link", { name: "Go" }))).toBe(true);
    expect(shouldCloseRightSidebar(view.getByRole("button", { name: "Plain" }))).toBe(
      true,
    );
  });
});
