import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import {
  HomeDock,
  HomePlate,
  HomeSettings,
  HudNotice,
  HudPanel,
  PetPortrait,
} from "@/layout/HomeHud";
import { HomePetHint, HomePetHintPortrait } from "@/layout/HomePetHint";
import * as Image from "@/layout/Image";
import * as Link from "@/layout/Link";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { onLeaveHost, openOverPage, ScreenHost } from "../setup/homeScene";

beforeEach(() => {
  onLeaveHost.mockClear();
  installBrowserGlobals();
  vi.spyOn(Image, "default").mockImplementation(({ alt }) => <img alt={alt} />);
  vi.spyOn(Link, "default").mockImplementation(({ children, href }) => (
    <a href={String(href)}>{children}</a>
  ));
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  await flushRadixFocus();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

const pressEscape = () => fireEvent.keyDown(document.activeElement!, { key: "Escape" });

const dock = (props: Partial<ComponentProps<typeof HomeDock>> = {}) => {
  const view = render(
    <HomeDock
      isAsleep={false}
      isTogglingSleep={false}
      sleepLabel="Sleep"
      canToggleSleep
      isGuest={false}
      onSleep={vi.fn()}
      onStorage={vi.fn()}
      onKitchen={vi.fn()}
      onFarm={vi.fn()}
      {...props}
    />,
  );
  return view.getAllByRole("button").map((button) => ({
    name: button.getAttribute("aria-label") ?? button.textContent,
    text: button.textContent,
  }));
};

it("names the dock's actions with what their badges say", () => {
  expect(
    dock({
      isKitchenNew: true,
      storage: { used: 7, size: 10 },
      farm: { ripe: 3, thirsty: 0 },
    }),
  ).toEqual([
    { name: "Sleep", text: "Sleep" },
    { name: "Storage, 7/10", text: "Storage7/10" },
    { name: "Kitchen, New", text: "KitchenNew" },
    { name: "Farm, 3 ripe", text: "Farm3 ripe" },
  ]);
});

it("shows no badge without anything to tell", () => {
  expect(dock({ farm: { ripe: 0, thirsty: 0 } }).map(({ name }) => name)).toEqual([
    "Sleep",
    "Storage",
    "Kitchen",
    "Farm",
  ]);
});

it.each([
  { ripe: 3, thirsty: 2, badge: "3 ripe" },
  { ripe: 0, thirsty: 2, badge: "2 to water" },
])("puts ripe crops before thirsty plants: $badge", ({ badge, ...farm }) => {
  expect(dock({ farm }).at(-1)?.name).toBe(`Farm, ${badge}`);
});

it("ends a long name inside the plate's box, before the buttons beside it", () => {
  const title = "One Bedroom Apartment";
  const view = render(
    <HomePlate title={title} subtitle="+30%" isAsleep={false} onBack={vi.fn()} />,
  );
  // There is no layout here; the plate ends with its box, and the name inside gives way.
  expect(view.container.firstElementChild!.className).toContain("max-w-full");
  const name = view.getByText(title);
  expect(name.className).toContain("truncate");
  expect(name.parentElement!.className).toContain("min-w-0");
});

it("says which pet is with the player", () => {
  const pet = { image: null, isOpen: false };
  const view = render(
    <>
      <PetPortrait {...pet} name="Miso" isActive />
      <PetPortrait {...pet} name="Pippin" isActive={false} />
    </>,
  );
  expect(
    view.getAllByRole("button").map((button) => button.getAttribute("aria-label")),
  ).toEqual(["Miso, with you", "Pippin"]);
});

it("keeps the notice's live region while its text comes and goes", () => {
  vi.useFakeTimers();
  const onOver = vi.fn();
  const view = render(<HudNotice />);
  const region = view.getByRole("status");
  expect(region.textContent).toBe("");
  view.rerender(<HudNotice notice={{ id: 1, message: "Saved", onOver }} />);
  expect(view.getByRole("status")).toBe(region);
  expect(region.textContent).toBe("Saved");
  act(() => void vi.advanceTimersByTime(1000));
  // A new notice has its whole time; the same one drawn again does not start over.
  view.rerender(<HudNotice notice={{ id: 2, message: "Saved", onOver }} />);
  act(() => void vi.advanceTimersByTime(2000));
  view.rerender(<HudNotice notice={{ id: 2, message: "Saved", onOver }} />);
  act(() => void vi.advanceTimersByTime(199));
  expect(onOver).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(1));
  expect(onOver).toHaveBeenCalledTimes(1);
  view.rerender(<HudNotice />);
  expect(view.getByRole("status")).toBe(region);
  expect(region.textContent).toBe("");
});

it("closes the sheet with the focus on Escape, one per press", () => {
  const closed: string[] = [];
  const sheets = (
    <>
      <HudPanel title="Visitors" onClose={() => closed.push("Visitors")}>
        <input aria-label="Name" />
      </HudPanel>
      <HudPanel title="Settings" onClose={() => closed.push("Settings")}>
        Text
      </HudPanel>
    </>
  );
  const view = render(sheets);
  expect(document.activeElement).toBe(view.getByRole("region", { name: "Settings" }));
  pressEscape();
  expect(closed).toEqual(["Settings"]);
  view.getByLabelText("Name").focus();
  pressEscape();
  expect(closed).toEqual(["Settings", "Visitors"]);
});

it.each(["dialog", "menu"])(
  "closes the sheet before the dialog the page stands in, but after a %s over both",
  (role) => {
    const onClose = vi.fn();
    render(
      <HudPanel title="Settings" onClose={onClose}>
        Text
      </HudPanel>,
      { wrapper: ScreenHost },
    );
    const close = openOverPage(role);
    pressEscape();
    expect(onClose).not.toHaveBeenCalled();
    close();
    onLeaveHost.mockClear();
    pressEscape();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onLeaveHost).not.toHaveBeenCalled();
  },
);

it("keeps the buttons in a sheet readable at every text size", () => {
  const view = render(
    <HudPanel title="Visitors" onClose={vi.fn()}>
      <button type="button">Make public</button>
    </HudPanel>,
  );
  const button = view.getByRole("button", { name: "Make public" });
  expect(button.closest("[class*=':is(a,button)]:text-scaled-12/18']")).not.toBeNull();
});

it("opens managing the home from the settings", () => {
  const onManage = vi.fn();
  const view = render(
    <HomeSettings
      hasPets={false}
      isWalking
      isPetsMoving
      onWalkingChange={vi.fn()}
      onPetsMovingChange={vi.fn()}
      onManage={onManage}
    />,
  );
  const button = view.getByRole("button", { name: "Manage home" });
  fireEvent.click(button);
  expect(onManage).toHaveBeenCalledWith(button);
  expect(view.queryByRole("switch", { name: "Pets move about" })).toBeNull();
});

/** The scene owns whether the hint is open; this stands in for it. */
const PetHint = (props: Partial<ComponentProps<typeof HomePetHint>>) => {
  const [isOpen, setIsOpen] = useState(false);
  const state = {
    isLoading: false,
    isOnWakeIsland: false,
    canTravel: true,
    onRetry: vi.fn(),
    ...props,
  };
  return (
    <>
      <HomePetHintPortrait
        isLoading={state.isLoading}
        error={props.error}
        data-home-control="pet:hint"
        isOpen={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      />
      {isOpen && <HomePetHint {...state} onClose={() => setIsOpen(false)} />}
    </>
  );
};

it("keeps the pet hint and the focus in it while pets are read again", () => {
  const onRetry = vi.fn();
  const error = "The kennel is closed.";
  const view = render(<PetHint error={error} onRetry={onRetry} />);
  fireEvent.click(view.getByRole("button", { name: "Your pets could not be loaded" }));
  const sheet = view.getByRole("region");
  for (let tries = 1; tries <= 2; tries++) {
    view.getByRole("button", { name: "Try again" }).focus();
    fireEvent.click(view.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(tries);
    view.rerender(<PetHint isLoading onRetry={onRetry} />);
    expect(document.activeElement).toBe(sheet);
    expect(within(sheet).getByRole("status").textContent).toBe("Loading your pets");
    expect(within(sheet).queryByText(/first companion/)).toBeNull();
    view.rerender(<PetHint error={error} onRetry={onRetry} />);
    expect(document.activeElement).toBe(sheet);
    expect(view.getByRole("alert").textContent).toBe(error);
  }
});

it("only turns a wheel while pets load behind a closed hint", () => {
  const view = render(<PetHint isLoading />);
  expect(view.getByRole("status").textContent).toBe("Loading your pets");
  expect(view.queryByRole("button")).toBeNull();
});

it.each(["Escape", "the close button"])("closes the pet hint with %s", (way) => {
  const title = "Your pets could not be loaded";
  const view = render(<PetHint error="The kennel is closed." />);
  fireEvent.click(view.getByRole("button", { name: title }));
  expect(view.getByRole("alert").textContent).toBe("The kennel is closed.");
  view.getByRole("button", { name: "Try again" }).focus();
  if (way === "Escape") pressEscape();
  else fireEvent.click(view.getByRole("button", { name: `Close ${title}` }));
  expect(view.queryByRole("region")).toBeNull();
});
