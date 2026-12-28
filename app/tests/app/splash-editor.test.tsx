import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import SplashEditorPage from "@/app/[shell]/manual/splash/page";
import { IMG_WALLPAPER_AKIKAZE } from "@/drizzle/constants";
import * as navigation from "@/hooks/navigation";
import * as splash from "@/hooks/useSplash";
import * as ContentImageSelector from "@/layout/ContentImageSelector";
import * as Image from "@/layout/Image";
import * as SuggestChange from "@/layout/SuggestChange";
import { getPrePrompts, REMOVE_BG_TYPES } from "@/libs/imagePrompts";
import * as userContext from "@/utils/UserContext";
import { activityPanel } from "../setup/activityStreakPanel";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { splashEntry } from "../setup/splash";

let selector: ComponentProps<typeof ContentImageSelector.default>;
let entries = [splashEntry()];
let pending = false;
const create = vi.fn();
const update = vi.fn();
const remove = vi.fn();

beforeEach(() => {
  installBrowserGlobals();
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({
    push: vi.fn(),
    back: vi.fn(),
  } as never);
  pending = false;
  entries = [splashEntry()];
  create.mockClear();
  update.mockClear();
  remove.mockClear();
  vi.spyOn(userContext, "useRequiredUserData").mockReturnValue({
    data: { role: "CONTENT-ADMIN" },
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    splash: { getForEdit: { useQuery: () => ({ data: entries }) } },
  });
  vi.spyOn(splash, "useSplashMutations").mockImplementation(
    () =>
      ({
        create: { mutate: create, isPending: pending },
        update: { mutate: update, isPending: false },
        setEnabled: { mutate: vi.fn(), isPending: false },
        remove: { mutate: remove, isPending: pending },
      }) as never,
  );
  vi.spyOn(ContentImageSelector, "default").mockImplementation((props) => {
    selector = props;
    return <button type="button">Edit {props.label}</button>;
  });
  vi.spyOn(Image, "default").mockImplementation(({ src, alt, onError }) => (
    // biome-ignore lint/performance/noImgElement: simulate poster load failures in the editor fixture
    <img src={String(src)} alt={alt} onError={onError} />
  ));
  vi.spyOn(SuggestChange, "SuggestChange").mockReturnValue(null);
  activityPanel.mockImplementation(() => <p>Live daily reward panel</p>);
});
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("toggles the player dialog with rewards and only live entries without persisting dismissal", async () => {
  entries.push(
    splashEntry({ id: "hidden", topicKey: "hidden", name: "Hidden", enabled: false }),
  );
  const beforeDismissal = localStorage.getItem("streakPopupDismissedDateX");
  const view = render(<SplashEditorPage />);
  const toggle = view.getByRole("switch", { name: "Preview splash screen (1/10)" });
  expect(view.queryByRole("dialog")).toBeNull();
  fireEvent.click(toggle);
  const dialog = await view.findByRole("dialog", { name: "Village dispatch" });
  expect(dialog.textContent).toContain("Daily activity rewards");
  fireEvent.click(view.getByText("Daily activity rewards"));
  expect(await view.findByText("Live daily reward panel")).toBeTruthy();
  expect(dialog.textContent).toContain("Defend the village");
  expect(dialog.textContent).not.toContain("Hidden");
  fireEvent.click(view.getByRole("button", { name: "Dismiss for today" }));
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(localStorage.getItem("streakPopupDismissedDateX")).toBe(beforeDismissal);
  fireEvent.click(toggle);
  expect(await view.findByRole("dialog", { name: "Village dispatch" })).toBeTruthy();
  fireEvent.click(view.getAllByRole("button", { name: /^Close$/ })[0]!);
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
});

it("keeps generated draft artwork and its history identity when creating an announcement", async () => {
  const view = render(<SplashEditorPage />);
  fireEvent.click(view.getByRole("button", { name: "Create announcement" }));
  const id = selector.id;
  expect(id).toHaveLength(21);
  expect(selector).toMatchObject({ type: "splash", size: "portrait", maxDim: 1024 });
  expect(REMOVE_BG_TYPES).not.toContain("splash");
  expect(getPrePrompts("splash")).toContain("scene background");
  fireEvent.change(view.getByLabelText("Title"), { target: { value: "Scouting" } });
  fireEvent.change(view.getByLabelText("Topic key"), {
    target: { value: "scout-post" },
  });
  fireEvent.change(view.getByLabelText("Text"), {
    target: { value: "Visit the Scout Post." },
  });
  expect(selector.id).toBe(id);
  expect(selector.prompt).toContain("Scouting. Visit the Scout Post.");
  const image = "https://uploadthing.b-cdn.net/f/scout.webp";
  await act(async () => {
    selector.onUploadComplete(image);
  });
  expect(
    (view.getByLabelText("Image URL (optional, game CDN)") as HTMLInputElement).value,
  ).toBe(image);
  fireEvent.click(view.getByRole("button", { name: "Save announcement" }));
  await waitFor(() => expect(create).toHaveBeenCalled());
  expect(create.mock.calls[0]?.[0]).toMatchObject({ id, data: { image } });
});

it("uses the saved announcement's image history and removes artwork without deleting it", async () => {
  const view = render(<SplashEditorPage />);
  fireEvent.click(view.getByRole("button", { name: /^Edit$/ }));
  expect(selector.id).toBe(entries[0]!.id);
  expect(selector.imageUrl).toBe(entries[0]!.image);
  fireEvent.click(view.getByRole("button", { name: "Remove image" }));
  expect(selector.imageUrl).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Save announcement" }));
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(update.mock.calls[0]?.[0]).toMatchObject({
    id: entries[0]!.id,
    data: { image: "" },
  });
});

it("disables image operations while an announcement save is pending", () => {
  const view = render(<SplashEditorPage />);
  fireEvent.click(view.getByRole("button", { name: "Create announcement" }));
  pending = true;
  view.rerender(<SplashEditorPage />);
  expect(selector.disabled).toBe(true);
});

it("shows exact creation and last-edit times in UTC and sorts by recency", () => {
  entries = [
    splashEntry({ priority: 100, updatedAt: new Date("2026-12-01T10:15:00Z") }),
    splashEntry({
      id: "recent",
      name: "Recent news",
      priority: 1,
      createdAt: new Date("2026-12-02T11:30:00Z"),
      updatedAt: new Date("2026-12-03T12:45:00Z"),
    }),
  ];
  const view = render(<SplashEditorPage />);
  expect(view.getByText("All dates in UTC")).toBeTruthy();
  expect(view.getByText("2026-12-01 10:15").getAttribute("dateTime")).toBe(
    "2026-12-01T10:15:00.000Z",
  );
  expect(view.getAllByRole("article")[0]!.textContent).toContain("Defend the village");
  for (const value of ["created", "edited"]) {
    fireEvent.change(view.getByLabelText("Sort by"), { target: { value } });
    expect(view.getAllByRole("article")[0]!.textContent).toContain("Recent news");
  }
});

it("requires confirmation before deleting and retains the dialog on failure", async () => {
  let feedback: Parameters<typeof splash.useSplashMutations>[0];
  vi.spyOn(splash, "useSplashMutations").mockImplementation((callbacks) => {
    feedback = callbacks;
    return {
      create: { mutate: create },
      update: { mutate: update },
      setEnabled: {},
      remove: { mutate: remove, isPending: pending },
    } as never;
  });
  const view = render(<SplashEditorPage />);
  fireEvent.click(view.getByRole("button", { name: "Delete" }));
  const dialog = await view.findByRole("dialog", { name: "Delete announcement?" });
  expect(dialog.textContent).toContain("Defend the village");
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: "Delete announcement" }));
  expect(remove).toHaveBeenCalledWith({ id: "tower-dispatch" });
  await act(async () =>
    feedback.onSuccess({ success: false, message: "Could not delete" }),
  );
  expect(view.getByRole("alert").textContent).toBe("Could not delete");
  expect(view.getByRole("dialog")).toBeTruthy();
  pending = true;
  view.rerender(<SplashEditorPage />);
  expect(
    (view.getByRole("button", { name: "Deleting…" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  await act(async () =>
    feedback.onSuccess({ success: true, message: "Announcement deleted" }),
  );
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  expect(view.getByText("Announcement deleted")).toBeTruthy();
});

it("uses the current YouTube thumbnail when staff clear the custom poster", async () => {
  entries = [splashEntry({ videoUrl: "https://youtu.be/FozRfi7-OWc" })];
  const view = render(<SplashEditorPage />);
  fireEvent.click(view.getByRole("button", { name: /^Edit$/ }));
  const poster = () =>
    view.getByRole("button", { name: /Play video/ }).querySelector("img")!;
  expect(poster().getAttribute("src")).toBe(entries[0]!.image);
  fireEvent.click(view.getByRole("button", { name: "Use YouTube thumbnail" }));
  expect(poster().getAttribute("src")).toBe("/api/splash/thumbnail?id=FozRfi7-OWc");
  fireEvent.error(poster());
  expect(poster().getAttribute("src")).toBe(IMG_WALLPAPER_AKIKAZE);
  fireEvent.change(view.getByLabelText("YouTube video (optional)"), {
    target: { value: "https://youtu.be/abcdefghijk?t=42" },
  });
  expect(poster().getAttribute("src")).toBe("/api/splash/thumbnail?id=abcdefghijk");
  expect(document.querySelector("iframe")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Save announcement" }));
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(update.mock.calls[0]?.[0]).toMatchObject({ data: { image: "" } });
});

it("previews a video on demand and keeps the editor open after playback", async () => {
  const view = render(<SplashEditorPage />);
  fireEvent.click(view.getByRole("button", { name: /^Edit$/ }));
  const input = view.getByLabelText("YouTube video (optional)");
  fireEvent.change(input, {
    target: { value: "https://youtu.be/FozRfi7-OWc?t=71s&si=ignore" },
  });
  expect(selector.size).toBe("landscape");
  expect(view.getByText(/Plays from the beginning/)).toBeTruthy();
  expect(view.getByRole("link", { name: "Play Tower Defense" })).toBeTruthy();
  expect(document.querySelector("iframe")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: /Play video/ }));
  const frame = document.querySelector("iframe");
  expect(frame?.title).toBe("Defend the village");
  const url = new URL(frame!.src);
  expect(url.origin).toBe("https://www.youtube-nocookie.com");
  expect(url.pathname).toBe("/embed/FozRfi7-OWc");
  expect(url.searchParams.get("start")).toBe("0");
  expect(url.searchParams.has("si")).toBe(false);
  expect(
    view.getByRole("link", { name: "Watch on YouTube" }).getAttribute("href"),
  ).toBe("https://www.youtube.com/watch?v=FozRfi7-OWc");
  fireEvent.click(view.getByRole("button", { name: "Close video" }));
  await waitFor(() => expect(document.querySelector("iframe")).toBeNull());
  expect(update).not.toHaveBeenCalled();
  fireEvent.change(view.getByLabelText("Game destination (optional)"), {
    target: { value: "" },
  });
  expect(view.queryByRole("link", { name: "Play Tower Defense" })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Save announcement" }));
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(update.mock.calls[0]?.[0]).toMatchObject({
    data: { href: "", videoUrl: "https://www.youtube.com/watch?v=FozRfi7-OWc" },
  });
});

it("removes a video without losing its artwork or game link", async () => {
  entries = [splashEntry({ videoUrl: "https://www.youtube.com/watch?v=FozRfi7-OWc" })];
  const view = render(<SplashEditorPage />);
  fireEvent.click(view.getByRole("button", { name: /^Edit$/ }));
  expect(view.getByRole("button", { name: /Play video/ })).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Remove video" }));
  expect(view.queryByRole("button", { name: /Play video/ })).toBeNull();
  expect(selector.size).toBe("portrait");
  fireEvent.click(view.getByRole("button", { name: "Save announcement" }));
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(update.mock.calls[0]?.[0]).toMatchObject({
    data: { href: "/towerDefense", image: entries[0]!.image, videoUrl: "" },
  });
});

// Each letter represents a video (v) or a regular text announcement (t) in priority order.
it.each([
  ["vtt", "vtt"],
  ["ttv", "ttv"],
  ["tvt", "tvt"],
  ["vtttt", "vtttt"],
  ["vttvtt", "vtt vtt"],
  ["vt", "v t"],
  ["vv", "vv"],
  ["tttt", "tttt"],
])(
  "groups %s without stretching or reordering neighboring stories",
  async (pattern, expected) => {
    entries = Array.from(pattern, (kind, index) =>
      splashEntry({
        id: String(index),
        name: `${kind}${index}`,
        priority: pattern.length - index,
        videoUrl: kind === "v" ? "https://youtu.be/FozRfi7-OWc" : "",
      }),
    );
    const view = render(<SplashEditorPage />);
    fireEvent.click(view.getByRole("switch", { name: /Preview splash screen/ }));
    const dialog = await view.findByRole("dialog", { name: "Village dispatch" });
    const board = dialog.querySelector(".splash-board")!;
    expect(
      Array.from(board.querySelectorAll("h3"), (title) => title.textContent),
    ).toEqual(entries.map((entry) => entry.name));
    const groups = Array.from(board.children, (group) => {
      const kinds = Array.from(
        group.querySelectorAll("h3"),
        (title) => title.textContent?.[0],
      ).join("");
      const mixed = kinds.includes("v") && kinds.includes("t");
      expect(group.querySelectorAll(".splash-story-video")).toHaveLength(mixed ? 1 : 0);
      return kinds;
    });
    expect(groups.join(" ")).toBe(expected);
  },
);
