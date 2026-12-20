import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as navigation from "next/navigation";
import { MobileGameNav } from "@/components/layout/shared/MobileGameNav";
import * as sleep from "@/hooks/sleep";
import * as nativeShell from "@/hooks/useNativeShell";
import { ProfileSettingsNavigation } from "@/layout/ProfileSettingsNavigation";
import { useCookieSetting } from "@/layout/profileEdit/useCookieSetting";
import * as cookieConsent from "@/libs/cookieConsent";
import type { MobileNavConfig } from "@/libs/mobileNavConfig";
import { DEFAULT_MOBILE_NAV_CONFIG } from "@/libs/mobileNavConfig";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

const userAgent = Object.getOwnPropertyDescriptor(navigator, "userAgent");
const shortcuts: MobileNavConfig = {
  left: ["academy"],
  right: ["items", "tavern", "settings"],
};
const props = {
  mobileNavConfig: shortcuts,
  location: { name: "Village", href: "/village" },
  yellowButtonClassName: "h-14 w-14",
  mobileNavbarButtonClassName: "h-16 w-16",
};

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true });
  vi.spyOn(nativeShell, "useNativeShell").mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
  if (userAgent) Object.defineProperty(navigator, "userAgent", userAgent);
  else Reflect.deleteProperty(navigator, "userAgent");
});

describe("mobile game navigation", () => {
  it("uses the outer shortcut as a backup while preserving the configured inner shortcut", () => {
    const toggleSleep = vi.fn();
    const hook = vi
      .spyOn(sleep, "useSleepToggle")
      .mockReturnValue({ toggleSleep, isTogglingSleep: false });
    const view = render(<MobileGameNav {...props} status="AWAKE" />);
    const button = view.getByRole("button", { name: /Go to sleep/ });
    expect(view.container.querySelector("button, a")).toBe(button);
    expect(view.queryByRole("link", { name: "Profile" })).toBeNull();
    expect(view.getByRole("link", { name: "Academy" })).toBeTruthy();
    fireEvent.click(button);
    expect(toggleSleep).toHaveBeenCalledWith("AWAKE");
    hook.mockReturnValue({ toggleSleep, isTogglingSleep: true });
    view.rerender(<MobileGameNav {...props} status="AWAKE" />);
    fireEvent.click(button);
    expect(toggleSleep).toHaveBeenCalledTimes(1);
    hook.mockReturnValue({ toggleSleep, isTogglingSleep: false });
    view.rerender(<MobileGameNav {...props} status="ASLEEP" />);
    fireEvent.click(view.getByRole("button", { name: /Wake up/ }));
    expect(toggleSleep).toHaveBeenLastCalledWith("ASLEEP");
    view.rerender(<MobileGameNav {...props} status="BATTLE" />);
    expect(view.queryByRole("button", { name: /Wake up|Go to sleep/ })).toBeNull();
    expect(view.getByRole("link", { name: "Profile" })).toBeTruthy();
  });
  it.each(["AWAKE", "ASLEEP"] as const)(
    "keeps three default controls left of Village when %s",
    (status) => {
      vi.spyOn(sleep, "useSleepToggle").mockReturnValue({
        toggleSleep: vi.fn(),
        isTogglingSleep: false,
      });
      const view = render(
        <MobileGameNav
          {...props}
          status={status}
          mobileNavConfig={DEFAULT_MOBILE_NAV_CONFIG}
        />,
      );
      expect(
        Array.from(view.container.querySelectorAll("a, button"), (control) =>
          control.getAttribute("aria-label"),
        ),
      ).toEqual([
        status === "AWAKE" ? "Awake · Go to sleep" : "Asleep · Wake up",
        "Profile",
        "Activity",
        "Village",
        "Inbox",
        "Tavern",
        "Settings",
      ]);
    },
  );
  it("keeps the sector menu opposite Sleep on phones", () => {
    vi.spyOn(sleep, "useSleepToggle").mockReturnValue({
      toggleSleep: vi.fn(),
      isTogglingSleep: false,
    });
    const view = render(
      <MobileGameNav
        {...props}
        status="AWAKE"
        mobileNavConfig={DEFAULT_MOBILE_NAV_CONFIG}
        travelControls={{
          menuAtEnd: true,
          menu: <button type="button" aria-label="Map controls" />,
          view: <button type="button" aria-label="Show global map" />,
        }}
      />,
    );
    expect(
      Array.from(view.container.querySelectorAll("a, button"), (control) =>
        control.getAttribute("aria-label"),
      ),
    ).toEqual([
      "Awake · Go to sleep",
      "Profile",
      "Activity",
      "Show global map",
      "Village",
      "Inbox",
      "Tavern",
      "Settings",
      "Map controls",
    ]);
  });
  it.each([false, true, undefined])(
    "keeps sector controls in order with the compass centered (native=%s)",
    (native) => {
      vi.spyOn(nativeShell, "useNativeShell").mockReturnValue(native);
      const view = render(
        <MobileGameNav
          {...props}
          mobileNavConfig={DEFAULT_MOBILE_NAV_CONFIG}
          travelControls={{
            menu: <button type="button" aria-label="Map controls" />,
            view: <button type="button" aria-label="Show global map" />,
          }}
        />,
      );
      const names = Array.from(
        view.container.querySelectorAll("a, button"),
        (control) => control.getAttribute("aria-label"),
      );
      expect(names).toEqual([
        "Map controls",
        "Profile",
        "Activity",
        "Show global map",
        "Village",
        "Inbox",
        "Tavern",
        "Settings",
        "Items",
      ]);
    },
  );

  it("publishes the raised center's inset without counting the open travel popup", () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const inset =
        this.getAttribute("aria-label") === "Village"
          ? 80
          : this.textContent === "Quick Travel"
            ? 500
            : 60;
      return new window.DOMRect(0, window.innerHeight - inset, 320, 60);
    });
    render(
      <MobileGameNav
        {...props}
        travelControls={{
          menu: (
            <div>
              <button type="button">Map controls</button>
              <section>
                <button type="button">Quick Travel</button>
              </section>
            </div>
          ),
          view: <button type="button">Show global map</button>,
        }}
      />,
    );
    expect(document.documentElement.style.getPropertyValue("--game-bottom-nav-h")).toBe(
      "80px",
    );
  });

  it("lets the raised center give way to a lesson's spotlight", () => {
    const view = render(<MobileGameNav {...props} />);
    expect(
      view.getByRole("link", { name: "Village" }).hasAttribute("data-spotlight-yields"),
    ).toBe(true);
    view.unmount();
    const travel = render(<MobileGameNav {...props} location={undefined} />);
    expect(
      travel
        .getByRole("link", { name: "Travel" })
        .hasAttribute("data-spotlight-yields"),
    ).toBe(true);
  });

  it("retains four configured shortcuts beside Activity and the village destination", () => {
    const view = render(<MobileGameNav {...props} />);
    expect(
      view
        .getAllByRole("link")
        .map((link) => [link.getAttribute("aria-label"), link.getAttribute("href")]),
    ).toEqual([
      ["Profile", "/profile"],
      ["Academy", "/academy"],
      ["Village", "/village"],
      ["Items", "/items"],
      ["Tavern", "/tavern"],
      ["Settings", "/profile?tab=edit"],
    ]);
    expect(view.getByRole("button", { name: "Activity" })).toBeTruthy();
  });

  it("preserves travel outside a village and hides an unavailable configured travel link", () => {
    const view = render(
      <MobileGameNav
        {...props}
        location={undefined}
        mobileNavConfig={{ ...shortcuts, left: ["travel"] }}
      />,
    );
    expect(view.getAllByRole("link", { name: "Travel" })).toHaveLength(1);
    expect(view.getByRole("link", { name: "Travel" }).getAttribute("href")).toBe(
      "/travel",
    );
    expect(view.queryByRole("link", { name: "Village" })).toBeNull();
    expect(view.queryByRole("link", { name: /Cookie settings/ })).toBeNull();
  });

  it("keeps configured Travel reachable when a compass replaces the location link", () => {
    const view = render(
      <MobileGameNav
        {...props}
        location={undefined}
        mobileNavConfig={{ ...shortcuts, left: ["travel"] }}
        centerControl={<button type="button">Compass</button>}
      />,
    );
    expect(view.getByRole("link", { name: "Travel" }).getAttribute("href")).toBe(
      "/travel",
    );
    expect(view.getByRole("button", { name: "Compass" })).toBeTruthy();
  });
});

function PrivacySettings() {
  const setting = useCookieSetting();
  return setting ? (
    <ProfileSettingsNavigation
      groups={[
        {
          id: "privacy",
          title: "Connections & privacy",
          description: "Privacy",
          icon: setting.icon,
          settings: [setting],
        },
      ]}
    />
  ) : null;
}

describe("cookie preferences in Settings", () => {
  beforeEach(() => {
    vi.spyOn(navigation, "useSearchParams").mockReturnValue(
      new URLSearchParams("settings=privacy") as ReturnType<
        typeof navigation.useSearchParams
      >,
    );
  });
  it("opens preferences without leaving the player's current page", () => {
    const open = vi
      .spyOn(cookieConsent, "openCookieConsentDialog")
      .mockReturnValue(true);
    const view = render(<PrivacySettings />);
    const link = view.getByRole("link", { name: /Cookie settings/ });
    expect(link.getAttribute("aria-haspopup")).toBe("dialog");
    expect(fireEvent.click(link)).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("keeps a navigable consent page fallback when the manager is unavailable", () => {
    const open = vi
      .spyOn(cookieConsent, "openCookieConsentDialog")
      .mockReturnValue(false);
    let isNavigationPrevented: boolean | undefined;
    const view = render(
      <div
        onClick={(event) => {
          isNavigationPrevented = event.defaultPrevented;
          event.preventDefault();
        }}
      >
        <PrivacySettings />
      </div>,
    );
    const link = view.getByRole("link", { name: /Cookie settings/ });
    expect(link.getAttribute("href")).toBe("/consent");
    fireEvent.click(link);
    expect(open).toHaveBeenCalledTimes(1);
    expect(isNavigationPrevented).toBe(false);
  });

  it.each([undefined, true])(
    "keeps web consent out of an unconfirmed or native shell (%s)",
    (native) => {
      vi.spyOn(nativeShell, "useNativeShell").mockReturnValue(native);
      const view = render(<PrivacySettings />);
      expect(view.queryByRole("link", { name: /Cookie settings/ })).toBeNull();
    },
  );

  it("keeps web consent out of a native user agent when the bridge is unavailable", () => {
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 TNR-Native/1.0.0 (ios)",
    });
    const view = render(<PrivacySettings />);
    expect(view.queryByRole("link", { name: /Cookie settings/ })).toBeNull();
  });
});
