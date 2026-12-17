import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import * as designs from "@/hooks/characterModels";
import * as access from "@/hooks/useRequireRole";
import * as preview from "@/layout/CharacterPreview";
import * as thumbnail from "@/layout/CharacterThumbnail";
import * as content from "@/layout/ContentBox";
import { defaultCharacterPlaygroundRecipe } from "@/libs/characterSprites/playground";
import { CharacterPlaygroundScreen } from "@/screens/manual/character_playground/CharacterPlaygroundScreen";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { characterAssets } from "../../setup/characterSprites";
import { deferred } from "../../setup/deferred";

beforeEach(() => installBrowserGlobals());

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.removeItem("character-playground:staff-preview");
  localStorage.removeItem("character-playground:another-staff-preview");
  restoreBrowserGlobals();
});

/** Retain the real wardrobe, history and playback controls; only scene/media and staff access are substituted. */
const Preview = ({
  onAnimationDuration,
  inspection,
  appearance,
}: Parameters<typeof preview.CharacterPreview>[0]) => {
  useEffect(() => {
    onAnimationDuration?.(1.237);
  }, [onAnimationDuration]);
  return (
    <output data-testid="native-inspection">
      {JSON.stringify({ inspection, appearance })}
    </output>
  );
};

it("inspects native motion and retains each staff character’s look across remounts", async () => {
  let now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  setupPlayground();
  const view = render(<CharacterPlaygroundScreen />),
    slider = view.getByLabelText("Animation position") as HTMLInputElement,
    read = () => JSON.parse(view.getByTestId("native-inspection").textContent!);
  await waitFor(() => expect(Number(slider.max)).toBe(1.237));
  expect(read().appearance.body).toBe("male");
  expect(view.queryByText("256px preview")).toBeNull();
  expect(view.queryByText("128px gameplay")).toBeNull();
  fireEvent.change(slider, { target: { value: "0.73" } });
  expect(read().inspection).toMatchObject({ time: 0.73, playing: false, direction: 3 });
  fireEvent.click(view.getByRole("button", { name: "Rotate right" }));
  expect(read().inspection.time).toBe(0.73);
  expect(read().inspection.direction).not.toBe(3);
  fireEvent.click(view.getByRole("button", { name: "Female" }));
  expect(read().appearance.body).toBe("female");
  expect(read().inspection.time).toBe(0.73);
  act(() => {
    fireEvent.click(view.getByRole("button", { name: "Hair color: Red" }));
    fireEvent.click(view.getByRole("button", { name: "Male" }));
    fireEvent.click(view.getByRole("button", { name: "Rotate right" }));
  });
  expect(read().appearance.body).toBe("male");
  expect(
    read().appearance.layers.find((layer: { slot: string }) => layer.slot === "hair")
      .color,
  ).toBe("red");
  expect(read().inspection.time).toBe(0.73);
  fireEvent.click(view.getByRole("button", { name: "Female" }));
  now = 6000;
  fireEvent.click(view.getByRole("button", { name: "Play animation" }));
  expect(read().inspection).toMatchObject({ playing: true, origin: 5270 });
  now = 6100;
  fireEvent.click(view.getByRole("button", { name: "Pause animation" }));
  expect(read().inspection.time).toBeCloseTo(0.83);
  expect(read().inspection.playing).toBe(false);
  view.unmount();
  const restored = render(<CharacterPlaygroundScreen />);
  expect(
    JSON.parse(restored.getByTestId("native-inspection").textContent!).appearance.body,
  ).toBe("female");
  restored.unmount();
  vi.spyOn(access, "useRequireRole").mockReturnValue({
    hasAccess: true,
    userData: { userId: "another-staff-preview" },
  } as ReturnType<typeof access.useRequireRole>);
  const other = render(<CharacterPlaygroundScreen />);
  expect(
    JSON.parse(other.getByTestId("native-inspection").textContent!).appearance.body,
  ).toBe("male");
  localStorage.removeItem("character-playground:another-staff-preview");
});

function setupPlayground() {
  vi.spyOn(access, "useRequireRole").mockReturnValue({
    hasAccess: true,
    userData: { userId: "staff-preview" },
  } as ReturnType<typeof access.useRequireRole>);
  vi.spyOn(designs, "useCharacterDesigns").mockReturnValue({
    data: characterAssets.map((asset) => ({ ...asset, hidden: false })),
    isPending: false,
    error: null,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof designs.useCharacterDesigns>);
  vi.spyOn(preview, "CharacterPreview").mockImplementation(Preview);
  vi.spyOn(content, "default").mockImplementation(({ children }) => (
    <section>{children}</section>
  ));
  vi.spyOn(thumbnail, "CharacterThumbnail").mockImplementation(({ label }) => (
    <span>{label}</span>
  ));
}

it("reviews a bounded local look before applying it and keeps the previous draft for undo", async () => {
  setupPlayground();
  const view = render(<CharacterPlaygroundScreen />);
  const read = () =>
    JSON.parse(view.getByTestId("native-inspection").textContent!).appearance;
  const before = read();
  fireEvent.click(view.getByRole("button", { name: "Share look" }));
  const file = await view.findByLabelText("Open a JSON look");
  const load = view.getByRole("button", { name: "Load look" });
  const choose = (value: Partial<File>) =>
    fireEvent.change(file, { target: { files: [value] } });
  const text = vi.fn(async () => "");
  choose({ size: 65537, text });
  expect((await view.findByRole("alert")).textContent).toContain("64 KB");
  expect(text).not.toHaveBeenCalled();
  choose({
    size: 1,
    text: async () => {
      throw new Error("read failed");
    },
  });
  await view.findByText(/could not read/i);
  choose({ size: 0, text: async () => "" });
  await view.findByText(/file is empty/i);
  choose({ size: 1, text: async () => "{" });
  await view.findByDisplayValue("{");
  fireEvent.click(load);
  await view.findByText(/not valid JSON/i);
  expect(read()).toEqual(before);
  const slow = deferred<string>();
  choose({ size: 3, text: () => slow.promise });
  const recipe = { ...defaultCharacterPlaygroundRecipe(), body: "female" };
  const raw = JSON.stringify(recipe);
  choose({ size: raw.length, text: async () => raw });
  await view.findByDisplayValue(raw);
  await act(async () => slow.resolve("old"));
  expect(view.getByDisplayValue(raw)).toBeTruthy();
  expect(read()).toEqual(before);
  fireEvent.click(load);
  await view.findByText("Look imported");
  expect(read().body).toBe("female");
  fireEvent.click(view.getByRole("button", { name: "Undo" }));
  expect(read()).toEqual(before);
});
