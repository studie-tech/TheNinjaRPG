import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useInsertionEffect } from "react";
import TownHall from "@/app/[shell]/townhall/page";
import * as alliance from "@/layout/AllianceHall";
import * as wars from "@/layout/WarSystem";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

beforeEach(() => {
  installBrowserGlobals();
  mockUserContextValue({ data: { villageId: "home" } });
  vi.spyOn(alliance, "AllianceHall").mockImplementation(({ navTabs }) => (
    <section aria-label="Alliances">{navTabs}</section>
  ));
  vi.spyOn(wars, "WarRoom").mockImplementation(({ navTabs }) => (
    <section aria-label="War room">{navTabs}</section>
  ));
});

afterEach(() => {
  cleanup();
  window.localStorage.removeItem("townhallTab");
  window.localStorage.removeItem("townhallSelection-home");
  window.history.replaceState({}, "", "/");
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

// Next writes the destination URL after rendering the new page, without a hashchange.
const VisitTownHall = ({ href }: { href: string }) => {
  useInsertionEffect(() => {
    window.history.pushState({}, "", href);
  }, [href]);
  return <TownHall />;
};

it.each(["first visit", "saved Alliance tab"])(
  "opens the Wars link and lets the player switch back (%s)",
  async (scenario) => {
    window.history.replaceState({}, "", "/profile");
    if (scenario === "saved Alliance tab") {
      window.localStorage.setItem("townhallTab", '"Alliance"');
    }
    const view = render(<VisitTownHall href="/townhall#Wars" />);
    expect(alliance.AllianceHall).not.toHaveBeenCalled();
    expect(view.getByRole("region", { name: "War room" })).toBeDefined();
    expect(window.location.hash).toBe("#Wars");

    await act(async () =>
      fireEvent.click(view.getByRole("button", { name: "Alliance" })),
    );
    expect(view.getByRole("region", { name: "Alliances" })).toBeDefined();
    expect(window.location.hash).toBe("");
    expect(window.localStorage.getItem("townhallTab")).toBe('"Alliance"');
  },
);

it("uses the saved village selection when only the previous page has a hash", () => {
  window.history.replaceState({}, "", "/battlearena#Training");
  window.localStorage.setItem("townhallSelection-home", "Wars");
  const view = render(<VisitTownHall href="/townhall" />);
  expect(view.getByRole("region", { name: "War room" })).toBeDefined();
});
