import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { Settings, Shield, UserRound } from "lucide-react";
import * as navigation from "next/navigation";
import { useSyncExternalStore } from "react";
import * as client from "@/app/_trpc/client";
import { WorldShortcutsProvider } from "@/components/layout/WorldShortcuts";
import * as nativeEntry from "@/components/native/NativeSettingsEntry";
import * as audio from "@/layout/GlobalAudioProvider";
import * as Link from "@/layout/Link";
import { ProfileEdit } from "@/layout/ProfileEdit";
import {
  type ProfileSettingsGroup,
  ProfileSettingsNavigation,
} from "@/layout/ProfileSettingsNavigation";
import {
  DEFAULT_MOBILE_NAV_CONFIG,
  MOBILE_NAV_STORAGE_KEY,
} from "@/libs/mobileNavConfig";
import { LayoutContextProvider } from "@/utils/LayoutContext";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

const mounted = vi.fn();
/** Record rendered editors so navigation tests catch hidden forms mounting eagerly. */
function Editor({ name }: { name: string }) {
  mounted(name);
  return (
    <label>
      {name} draft
      <input aria-label={`${name} draft`} />
    </label>
  );
}
const groups: ProfileSettingsGroup[] = [
  {
    id: "appearance",
    title: "Profile & appearance",
    description: "Your public character",
    icon: UserRound,
    settings: [
      {
        id: "avatar",
        title: "Avatar",
        description: "Generate or upload an image",
        keywords: "previous custom photo",
        icon: UserRound,
        content: <Editor name="Avatar" />,
      },
      {
        id: "name",
        title: "Name change",
        description: "Change your username",
        icon: UserRound,
        notice: "Costs reputation points",
        content: <Editor name="Name" />,
      },
    ],
  },
  {
    id: "display",
    title: "Display & navigation",
    description: "Reading preferences and shortcuts",
    icon: Settings,
    settings: [
      {
        id: "reading",
        title: "Reading",
        description: "Text size and fonts",
        icon: Settings,
        content: <Editor name="Reading" />,
      },
    ],
  },
];

const subscribe = (callback: () => void) => {
  window.addEventListener("popstate", callback);
  return () => window.removeEventListener("popstate", callback);
};

beforeEach(() => {
  window.history.replaceState(null, "", "/profile?tab=edit&petId=companion");
  mounted.mockClear();
  vi.spyOn(navigation, "useSearchParams").mockImplementation(() => {
    const search = useSyncExternalStore(subscribe, () => window.location.search);
    return new URLSearchParams(search) as ReturnType<typeof navigation.useSearchParams>;
  });
  const pushState = window.history.pushState.bind(window.history);
  // Notify the search-param double as Next does for its integrated history updates.
  vi.spyOn(window.history, "pushState").mockImplementation((...args) => {
    pushState(...args);
    window.dispatchEvent(new window.PopStateEvent("popstate"));
  });
  vi.spyOn(Link, "default").mockImplementation(
    ({ href, children, onNavigate, prefetch: _prefetch, ...props }) => (
      <a
        {...props}
        href={String(href)}
        onClick={(event) => {
          event.preventDefault();
          onNavigate?.({ preventDefault() {} });
        }}
      >
        {children}
      </a>
    ),
  );
});

afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

const mount = (visibleGroups = groups) =>
  render(<ProfileSettingsNavigation groups={visibleGroups} />);

it("starts with categories and mounts only the selected editor", () => {
  const view = mount();
  expect(mounted).not.toHaveBeenCalled();
  expect(view.queryByRole("textbox", { name: "Name draft" })).toBeNull();
  fireEvent.click(view.getByRole("link", { name: /Profile & appearance/ }));
  expect(mounted).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("link", { name: /Name change/ }));
  expect(view.getByText("Costs reputation points")).toBeTruthy();
  expect(view.getByRole("textbox", { name: "Name draft" })).toBeTruthy();
  expect(mounted.mock.calls.every(([name]) => name === "Name")).toBe(true);
  expect(new URLSearchParams(window.location.search).get("petId")).toBe("companion");
  expect(new URLSearchParams(window.location.search).get("setting")).toBe("name");
  expect(document.activeElement).toBe(
    view.getByRole("heading", { name: "Name change" }),
  );
});

it("restores a bookmarked editor and returns to its category", () => {
  window.history.replaceState(
    null,
    "",
    "/profile?tab=edit&settings=appearance&setting=name",
  );
  const view = mount();
  expect(view.getByRole("textbox", { name: "Name draft" })).toBeTruthy();
  const editor = view.getByRole("region", { name: "Name change" });
  fireEvent.click(within(editor).getByRole("link", { name: "Profile & appearance" }));
  expect(view.queryByRole("textbox", { name: "Name draft" })).toBeNull();
  expect(view.getByRole("navigation", { name: "Profile & appearance" })).toBeTruthy();
});

it("supports browser back and forward between editors and categories", async () => {
  const view = mount();
  fireEvent.click(view.getByRole("link", { name: /Profile & appearance/ }));
  fireEvent.click(view.getByRole("link", { name: /Name change/ }));
  act(() => window.history.back());
  await waitFor(() =>
    expect(view.queryByRole("textbox", { name: "Name draft" })).toBeNull(),
  );
  expect(view.getByRole("navigation", { name: "Profile & appearance" })).toBeTruthy();
  act(() => window.history.forward());
  await waitFor(() =>
    expect(view.getByRole("textbox", { name: "Name draft" })).toBeTruthy(),
  );
});

it("finds settings by keywords and returns from the editor to search results", () => {
  const view = mount();
  fireEvent.change(view.getByRole("searchbox", { name: "Search settings" }), {
    target: { value: "  PHOTO  " },
  });
  expect(view.getByRole("status").textContent).toBe("1 setting found");
  expect(view.queryByRole("link", { name: /Name change/ })).toBeNull();
  expect(
    within(view.getByRole("link", { name: /Avatar/ })).getByText(
      "Profile & appearance",
    ),
  ).toBeTruthy();
  fireEvent.click(view.getByRole("link", { name: /Avatar/ }));
  expect(view.getByRole("textbox", { name: "Avatar draft" })).toBeTruthy();
  fireEvent.click(view.getByRole("link", { name: "Search results" }));
  expect(view.getByRole("searchbox").getAttribute("value")).toBe("  PHOTO  ");
  expect(view.getByRole("status").textContent).toBe("1 setting found");
});

it.each(["Sound & music", "Help & tutorial"])(
  "shows %s once in its search result",
  (title) => {
    const view = mount([
      {
        id: "single",
        title,
        description: "Single editor",
        icon: Settings,
        settings: [
          {
            id: "editor",
            title,
            description: "Editor controls",
            icon: Settings,
            content: <Editor name={title} />,
          },
        ],
      },
    ]);
    fireEvent.change(view.getByRole("searchbox"), { target: { value: title } });
    const row = view.getByRole("link", { name: new RegExp(title) });
    expect(within(row).getAllByText(title)).toHaveLength(1);
  },
);

it("opens the active layout's shortcuts from mobile navigation bookmarks and search", () => {
  installBrowserGlobals();
  window.history.replaceState(
    null,
    "",
    "/profile?tab=edit&settings=display&setting=mobile",
  );
  mockUserContextValue({ data: { userId: "actor", role: "USER", rank: "JONIN" } });
  Object.assign(vi.spyOn(client, "api" as never), {
    misc: { getPersonalEmailReminder: { useQuery: () => ({}) } },
    discord: { getStatus: { useQuery: () => ({}) } },
    profile: { updatePreferences: { useMutation: () => ({ mutate: vi.fn() }) } },
  });
  vi.spyOn(navigation, "useRouter").mockReturnValue({} as never);
  vi.spyOn(audio, "useGlobalAudio").mockReturnValue({} as never);
  vi.spyOn(nativeEntry, "NativeSettingsEntry").mockReturnValue(null as never);
  const view = render(<ProfileEdit />);
  expect(view.getByText("Backup")).toBeTruthy();
  const management = window.localStorage.getItem(MOBILE_NAV_STORAGE_KEY);
  const key = "world-dock-actor";
  const pins = ["bank", "jutsus", "items", "inbox", "tavern", "travel", "settings"];
  window.localStorage.setItem(key, JSON.stringify(pins));
  view.rerender(
    <LayoutContextProvider value="sector" isPixelLanding={false}>
      <WorldShortcutsProvider userId="actor" config={DEFAULT_MOBILE_NAV_CONFIG}>
        <ProfileEdit />
      </WorldShortcutsProvider>
    </LayoutContextProvider>,
  );
  expect(view.queryByText("Backup")).toBeNull();
  const pin = view.getByLabelText("Shortcut 1") as HTMLSelectElement;
  expect(pin.value).toBe("bank");
  fireEvent.change(pin, { target: { value: "hospital" } });
  expect(JSON.parse(window.localStorage.getItem(key) ?? "[]")[0]).toBe("hospital");
  expect(window.localStorage.getItem(MOBILE_NAV_STORAGE_KEY)).toBe(management);
  fireEvent.click(view.getByRole("link", { name: "All settings" }));
  fireEvent.change(view.getByRole("searchbox"), {
    target: { value: "mobile navigation" },
  });
  expect(view.getByRole("status").textContent).toBe("1 setting found");
  expect(
    view.getByRole("link", { name: /Game layout/ }).getAttribute("href"),
  ).toContain("setting=layout");
});

it("finds the graphics controls in the profile catalog by quality and performance terms", () => {
  mockUserContextValue({
    data: { userId: "actor", role: "USER", rank: "JONIN" },
    updateUser: vi.fn(),
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    misc: { getPersonalEmailReminder: { useQuery: () => ({}) } },
    discord: { getStatus: { useQuery: () => ({}) } },
  });
  vi.spyOn(navigation, "useRouter").mockReturnValue({} as never);
  const view = render(<ProfileEdit />);
  for (const query of ["Graphics quality", "resolution", "performance"]) {
    fireEvent.change(view.getByRole("searchbox", { name: "Search settings" }), {
      target: { value: query },
    });
    expect(view.getByRole("link", { name: /Visual effects/ })).toBeTruthy();
  }
});

it("hides the cached email address and settings link when a reminder recheck fails", () => {
  window.history.replaceState(
    null,
    "",
    "/profile?tab=edit&settings=privacy&setting=email",
  );
  mockUserContextValue({
    data: { userId: "actor", role: "USER", rank: "JONIN" },
    updateUser: vi.fn(),
  });
  const reminder = {
    data: { email: "actor@example.com", secret: "test" },
    isError: false,
  };
  Object.assign(vi.spyOn(client, "api" as never), {
    misc: { getPersonalEmailReminder: { useQuery: () => reminder } },
    discord: { getStatus: { useQuery: () => ({}) } },
  });
  vi.spyOn(navigation, "useRouter").mockReturnValue({} as never);
  const view = render(<ProfileEdit />);
  expect(view.getByText(reminder.data.email)).toBeTruthy();
  expect(view.getByRole("link", { name: "Manage Email Settings" })).toBeTruthy();

  reminder.isError = true;
  view.rerender(<ProfileEdit />);
  expect(view.queryByText(reminder.data.email)).toBeNull();
  expect(view.queryByRole("link", { name: "Manage Email Settings" })).toBeNull();
  expect(view.getByRole("navigation", { name: "Connections & privacy" })).toBeTruthy();
});

it("offers a recovery action when a search has no results", () => {
  const view = mount();
  fireEvent.change(view.getByRole("searchbox"), {
    target: { value: "does not exist" },
  });
  expect(view.getByRole("status").textContent).toBe("0 settings found");
  fireEvent.click(view.getByRole("button", { name: "Show all settings" }));
  expect(view.getByRole("navigation", { name: "Settings categories" })).toBeTruthy();
});

it("opens single-setting categories directly and returns to the overview", () => {
  const view = mount();
  fireEvent.click(view.getByRole("link", { name: /Display & navigation/ }));
  expect(view.getByRole("textbox", { name: "Reading draft" })).toBeTruthy();
  const editor = view.getByRole("region", { name: "Reading" });
  fireEvent.click(within(editor).getByRole("link", { name: "All settings" }));
  expect(view.getByRole("searchbox")).toBeTruthy();
});

it("matches multiple search terms across names and keywords", () => {
  const view = mount();
  fireEvent.change(view.getByRole("searchbox"), { target: { value: "custom avatar" } });
  expect(view.getByRole("status").textContent).toBe("1 setting found");
  expect(view.getByRole("link", { name: /Avatar/ })).toBeTruthy();
});

it("recovers from unknown or no-longer-permitted destinations without mounting them", () => {
  window.history.replaceState(
    null,
    "",
    "/profile?tab=edit&settings=staff&setting=management",
  );
  const staffGroup: ProfileSettingsGroup = {
    id: "staff",
    title: "Staff tools",
    description: "Management",
    icon: Shield,
    settings: [
      {
        id: "management",
        title: "Management commands",
        description: "Manage game",
        icon: Shield,
        content: <Editor name="Staff" />,
      },
    ],
  };
  const view = mount([...groups, staffGroup]);
  expect(view.getByRole("textbox", { name: "Staff draft" })).toBeTruthy();
  mounted.mockClear();
  view.rerender(<ProfileSettingsNavigation groups={groups} />);
  expect(view.queryByRole("textbox", { name: "Staff draft" })).toBeNull();
  expect(view.getByRole("navigation", { name: "Settings categories" })).toBeTruthy();
  expect(mounted).not.toHaveBeenCalled();
  fireEvent.change(view.getByRole("searchbox"), { target: { value: "management" } });
  expect(view.getByRole("status").textContent).toBe("0 settings found");
});

it("falls back to a known category when a setting link is stale", () => {
  window.history.replaceState(
    null,
    "",
    "/profile?tab=edit&settings=appearance&setting=unknown",
  );
  const view = mount();
  expect(view.getByRole("navigation", { name: "Profile & appearance" })).toBeTruthy();
  expect(mounted).not.toHaveBeenCalled();
});

it("offers staff the player view under Staff tools, also while it is on", () => {
  Object.assign(vi.spyOn(client, "api" as never), {
    misc: { getPersonalEmailReminder: { useQuery: () => ({}) } },
    discord: { getStatus: { useQuery: () => ({}) } },
  });
  vi.spyOn(navigation, "useRouter").mockReturnValue({} as never);
  const find = (user: { role: string; playsAsPlayer: boolean }) => {
    mockUserContextValue({
      data: { userId: "actor", rank: "JONIN", ...user },
      updateUser: vi.fn(),
    } as never);
    const view = render(<ProfileEdit />);
    fireEvent.change(view.getByRole("searchbox", { name: "Search settings" }), {
      target: { value: "regular player" },
    });
    const text = view.queryByRole("link", {
      name: /Play as a regular player/,
    })?.textContent;
    fireEvent.change(view.getByRole("searchbox", { name: "Search settings" }), {
      target: { value: "swap village" },
    });
    const swapsVillage = !!view.queryByRole("link", { name: /Swap village/ });
    view.unmount();
    return { text, swapsVillage };
  };
  expect(find({ role: "USER", playsAsPlayer: false })).toEqual({
    text: undefined,
    swapsVillage: false,
  });
  const off = find({ role: "CONTENT", playsAsPlayer: false });
  expect(off.text).toContain("Off: you see staff controls");
  expect(off.swapsVillage).toBe(true);
  const on = find({ role: "CONTENT", playsAsPlayer: true });
  expect(on.text).toContain("On: you see the game as a player does");
  expect(on.swapsVillage).toBe(false);
});
